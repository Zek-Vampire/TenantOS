'use strict';

const { auditDeadline } = require('./retention');
const { validPassword } = require('./password');
const { createRepositories } = require('./repositories');
const { failure, requireMethods, validId } = require('./errors');
const { hasFields, input, normalizeEmail, validName } = require('./validation');

function credentials(value, registration = false) {
  const { tenantId, password } = input(value, ['tenantId', 'email', 'password'], registration ? ['name'] : []);
  const email = normalizeEmail(value.email);
  if (!validId(tenantId) || !email || !validPassword(password) ||
      (Object.hasOwn(value, 'name') && !validName(value.name))) throw failure('INVALID_CREDENTIALS');
  return { tenantId, email, password };
}

function activeSession(row, expected = {}) {
  if (!row || !validId(row.sessionId) || !validId(row.userId) ||
      !(row.expiresAt instanceof Date) || !(row.expiresAt.getTime() > Date.now()) ||
      (expected.sessionId && row.sessionId !== expected.sessionId) ||
      (expected.userId && row.userId !== expected.userId) ||
      (expected.expiresAt && row.expiresAt.getTime() !== expected.expiresAt.getTime())) {
    throw failure('SESSION_INVALID');
  }
  if (row.revokedAt !== null) throw failure('SESSION_REVOKED');
  return row;
}

// Keep the raw refresh credential available to the HTTP owner but off JSON and spreads.
function grant(access, refreshToken, session, user) {
  return Object.freeze(Object.defineProperties({ ...access, ...(user && { user }) }, {
    refreshToken: { value: refreshToken },
    refreshExpiresAt: { value: session.expiresAt.getTime() },
    // The existing Express writer reads a Date. Return a fresh private copy.
    expiresAt: { get() { return new Date(this.refreshExpiresAt); } },
  }));
}

function createAuthService(deps = {}) {
  const repositories = createRepositories(deps);
  const { passwordService, tokenService, refreshService } = deps;
  requireMethods(passwordService, ['hash', 'verify']);
  requireMethods(tokenService, ['sign', 'verify']);
  requireMethods(refreshService, ['generate', 'digest', 'deadline']);
  const verified = new WeakSet();
  if (deps.recordSecurityEvent !== undefined) requireMethods(deps, ['recordSecurityEvent']);

  // Revocation has committed. Never retry it or leak sink errors on audit failure.
  async function logoutReceipt(tenantId, actorId, revokedCount) {
    const bulk = revokedCount !== undefined;
    const receipt = { loggedOut: true };
    if (bulk) Object.defineProperty(receipt, 'revokedCount', { value: revokedCount });
    if (deps.recordSecurityEvent) {
      const createdAt = new Date();
      let recorded = false;
      try {
        recorded = await deps.recordSecurityEvent(Object.freeze({
          tenantId, actorId, type: bulk ? 'session.logout-all' : 'session.logout',
          revokedCount: bulk ? revokedCount : 1, createdAt, retentionUntil: auditDeadline(createdAt),
        })) === true;
      } catch { /* Only the internal acknowledgement exposes delivery uncertainty. */ }
      Object.defineProperty(receipt, 'auditRecorded', { value: recorded });
    }
    return Object.freeze(receipt);
  }

  async function current(tenantId, userId, identity) {
    if (!validId(tenantId) || !validId(userId)) throw failure('INVALID_CREDENTIALS');
    const account = identity ?? await repositories.identity({ userId });
    if (!account || account.id !== userId || normalizeEmail(account.email) !== account.email || !account.email) {
      throw failure('INVALID_CREDENTIALS');
    }
    if (account.status !== 'active') throw failure('USER_INACTIVE');
    const memberships = await repositories.memberships(tenantId);
    const member = await memberships.findByUserId({ userId });
    if (member?.userId !== userId || member.status !== 'active' || !validId(member.role)) {
      throw failure('INVALID_CREDENTIALS');
    }
    return { id: userId, email: account.email, role: member.role };
  }

  async function registerUser(input = {}) {
    const { tenantId, email, password } = credentials(input, true);
    // No implicit public signup or linking to an existing global identity.
    requireMethods(deps, ['registrationPolicy', 'withRegistration']);
    let approval;
    try {
      const name = Object.hasOwn(input, 'name') ? input.name.trim() : undefined;
      approval = await deps.registrationPolicy({ tenantId, email, name });
    } catch (cause) {
      throw failure('CONFIGURATION_ERROR', cause, 'Registration policy failed');
    }
    if (!hasFields(approval, ['allowed', 'name']) || approval.allowed !== true || !validName(approval.name)) {
      throw failure('INVALID_CREDENTIALS', undefined, 'Registration denied');
    }
    const name = approval.name.trim();
    const passwordHash = await passwordService.hash(password);
    let phase = 'Registration transaction';
    let writtenId;
    try {
      const created = await deps.withRegistration({ tenantId }, async ({ identityRepository, membershipRepository }) => {
        phase = 'Identity creation';
        const account = await identityRepository.create({ email, name, passwordHash });
        if (!hasFields(account, ['id', 'email', 'status']) || !validId(account.id) || account.email !== email || account.status !== 'active') {
          throw failure('REPOSITORY_FAILURE');
        }
        phase = 'Membership creation';
        const member = await membershipRepository.create({ tenantId, userId: account.id, role: 'member' });
        if (!hasFields(member, ['tenantId', 'userId', 'role', 'status']) || member.tenantId !== tenantId || member.userId !== account.id ||
            member.role !== 'member' || member.status !== 'active') throw failure('REPOSITORY_FAILURE');
        phase = 'Registration commit';
        writtenId = account.id;
        return writtenId;
      });
      if (!validId(created) || created !== writtenId) throw failure('REPOSITORY_FAILURE');
      return { user: { id: created, email, role: 'member' } };
    } catch (cause) {
      if (cause?.code === 'DUPLICATE') throw failure('USER_EXISTS', cause, phase + ' duplicate');
      if (cause?.code === 'AUTH_TENANT_MISMATCH' || cause?.code === 'AUTH_CONFIGURATION_ERROR') {
        throw failure(cause.code.slice(5), cause, phase + ' rejected');
      }
      throw failure('REPOSITORY_FAILURE', cause, phase + ' failed');
    }
  }

  async function login(input = {}) {
    const { tenantId, email, password } = credentials(input);
    const account = await repositories.identity({ email });
    const matches = await passwordService.verify(password, account?.passwordHash);
    if (matches !== true || account?.email !== email) throw failure('INVALID_CREDENTIALS');
    const user = await current(tenantId, account.id, account);
    const sessions = await repositories.sessions(tenantId);
    const { refreshToken, refreshTokenHash } = refreshService.generate();
    const expiresAt = refreshService.deadline();
    const session = activeSession(await sessions.create({
      userId: user.id, refreshTokenHash, expiresAt: new Date(expiresAt),
    }), { userId: user.id, expiresAt });
    try {
      return grant(tokenService.sign(session), refreshToken, session, user);
    } catch (error) {
      await sessions.revoke({ sessionId: session.sessionId });
      throw error;
    }
  }

  async function refreshSession(value) {
    const { tenantId, refreshToken } = input(value, ['tenantId', 'refreshToken'], [], 'SESSION_INVALID');
    const oldTokenHash = refreshService.digest(refreshToken);
    const sessions = await repositories.sessions(tenantId);
    const session = activeSession(await sessions.findByRefreshTokenHash({ refreshTokenHash: oldTokenHash }));
    await current(tenantId, session.userId);
    const next = refreshService.generate();
    const access = tokenService.sign(session);
    // The store must compare the old digest, active state and deadline in ONE write.
    const updated = await sessions.rotate({
      sessionId: session.sessionId, expiresAt: new Date(session.expiresAt),
      oldTokenHash, newTokenHash: next.refreshTokenHash,
    });
    activeSession(updated, session);
    return grant(access, next.refreshToken, updated, undefined);
  }

  async function logoutSession(value) {
    const { tenantId, userId, sessionId } = input(value, ['tenantId', 'userId', 'sessionId'], [], 'SESSION_INVALID');
    if (!validId(userId) || !validId(sessionId)) throw failure('SESSION_INVALID');
    const sessions = await repositories.sessions(tenantId);
    activeSession(await sessions.findById({ sessionId }), { sessionId, userId });
    const result = await sessions.revoke({ sessionId });
    if (result?.sessionId !== sessionId || result.userId !== userId ||
        !(result.revokedAt instanceof Date) || !Number.isFinite(result.revokedAt.getTime())) {
      throw failure('SESSION_INVALID');
    }
    return logoutReceipt(tenantId, userId);
  }

  // Internal call after verified Host and Bearer middleware. Never accept a target from HTTP input.
  async function logoutAllSessions(value) {
    const { tenantId, userId, sessionId } = input(value, ['tenantId', 'userId', 'sessionId'], [], 'SESSION_INVALID');
    if (!validId(userId) || !validId(sessionId)) throw failure('SESSION_INVALID');
    const sessions = await repositories.sessions(tenantId);
    requireMethods(sessions, ['revokeAllForUser']);
    activeSession(await sessions.findById({ sessionId }), { sessionId, userId });
    await current(tenantId, userId);
    const revokedCount = await sessions.revokeAllForUser({ userId });
    // A zero count can be legitimate after a competing logout. Never acknowledge
    // a bulk write if the caller's own session is still usable.
    const after = await sessions.findById({ sessionId });
    if (after?.sessionId !== sessionId || after.userId !== userId ||
        (after.revokedAt === null && after.expiresAt.getTime() > Date.now())) {
      throw failure('REPOSITORY_FAILURE');
    }
    return logoutReceipt(tenantId, userId, revokedCount);
  }

  async function verifyAccessToken(value) {
    const { token } = input(value, ['token'], [], 'TOKEN_INVALID');
    const claims = Object.freeze(tokenService.verify(token));
    verified.add(claims);
    return claims;
  }

  async function getPrincipal(value) {
    const { tokenContext, tenantId } = input(value, ['tokenContext', 'tenantId'], [], 'TOKEN_INVALID');
    // Public method: only immutable contexts verified by this instance qualify.
    const now = Date.now() / 1000;
    const isValidContext =
      tokenContext &&
      typeof tokenContext === 'object' &&
      !Array.isArray(tokenContext) &&
      typeof tokenContext.sub === 'string' && tokenContext.sub.length > 0 &&
      typeof tokenContext.tenantId === 'string' && tokenContext.tenantId.length > 0 &&
      typeof tokenContext.sid === 'string' && tokenContext.sid.length > 0 &&
      typeof tokenContext.jti === 'string' && tokenContext.jti.length > 0 &&
      typeof tokenContext.iss === 'string' && tokenContext.iss.length > 0 &&
      typeof tokenContext.aud === 'string' && tokenContext.aud.length > 0 &&
      Number.isSafeInteger(tokenContext.iat) && tokenContext.iat >= 0 &&
      Number.isSafeInteger(tokenContext.exp) && tokenContext.exp > now;
    if (!isValidContext) throw failure('TOKEN_INVALID');
    if (tenantId !== tokenContext.tenantId) throw failure('TENANT_MISMATCH');
    const { sub: userId, sid: sessionId, jti: tokenId } = tokenContext;
    const sessions = await repositories.sessions(tenantId);
    const session = activeSession(await sessions.findById({ sessionId }), { sessionId, userId });
    if (tokenContext.exp * 1000 > session.expiresAt.getTime()) throw failure('SESSION_INVALID');
    const { role } = await current(tenantId, userId);
    // Identity and membership reads may overlap revocation. Recheck before release.
    activeSession(await sessions.findById({ sessionId }), session);
    if (tokenContext.exp <= Date.now() / 1000) throw failure('TOKEN_INVALID');
    return { userId, sessionId, tenantId, role, tokenId };
  }

  async function authenticateAccessToken(value) {
    const { accessToken, tenantId } = input(value, ['accessToken', 'tenantId'], [], 'TOKEN_INVALID');
    const claims = await verifyAccessToken({ token: accessToken });
    return getPrincipal({ tokenContext: claims, tenantId });
  }

  return Object.freeze({
    registerUser, login, refreshSession, logoutSession, logoutAllSessions, verifyAccessToken, getPrincipal,
    async getCurrentUser(value) {
      const { tenantId, userId } = input(value, ['tenantId', 'userId']);
      return current(tenantId, userId);
    },
    authenticateAccessToken,
  });
}

module.exports = { createAuthService };

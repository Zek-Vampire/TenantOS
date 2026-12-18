'use strict';

const { validPassword } = require('./password');
const { createRepositories } = require('./repositories');
const { failure, requireMethods, validId } = require('./errors');

function credentials(input) {
  const { tenantId, email, password } = input;
  if (!validId(tenantId) || typeof email !== 'string' || email.trim().length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) || !validPassword(password)) {
    throw failure('INVALID_CREDENTIALS');
  }
  return { tenantId, email: email.trim().toLowerCase(), password };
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

function createAuthService(deps = {}) {
  const repositories = createRepositories(deps);
  const { passwordService, tokenService, refreshService } = deps;
  requireMethods(passwordService, ['hash', 'verify']);
  requireMethods(tokenService, ['sign', 'verify']);
  requireMethods(refreshService, ['generate', 'digest', 'deadline']);
  const verified = new WeakSet();

  async function current(tenantId, userId, identity) {
    if (!validId(tenantId) || !validId(userId)) throw failure('INVALID_CREDENTIALS');
    const account = identity ?? await repositories.identity({ userId });
    if (!account || account.id !== userId || !validId(account.email)) {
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
    const { tenantId, email, password } = credentials(input);
    if (Object.keys(input).some(key => !['tenantId', 'email', 'password', 'name'].includes(key))) {
      throw failure('INVALID_CREDENTIALS');
    }
    // No implicit public signup or linking to an existing global identity.
    requireMethods(deps, ['registrationPolicy', 'withRegistration']);
    let approval;
    try {
      approval = await deps.registrationPolicy({ tenantId, email, name: input.name });
    } catch (cause) {
      throw failure('CONFIGURATION_ERROR', cause);
    }
    if (approval?.allowed !== true || typeof approval.name !== 'string' || !approval.name.trim()) {
      throw failure('INVALID_CREDENTIALS');
    }
    const passwordHash = await passwordService.hash(password);
    try {
      const created = await deps.withRegistration({ tenantId }, async ({ identityRepository, membershipRepository }) => {
        const account = await identityRepository.create({ email, name: approval.name.trim(), passwordHash });
        if (!validId(account?.id) || account.email !== email || account.status !== 'active') {
          throw failure('REPOSITORY_FAILURE');
        }
        const member = await membershipRepository.create({ tenantId, userId: account.id, role: 'member' });
        if (member?.tenantId !== tenantId || member.userId !== account.id ||
            member.role !== 'member' || member.status !== 'active') throw failure('REPOSITORY_FAILURE');
        return account.id;
      });
      if (!validId(created)) throw failure('REPOSITORY_FAILURE');
      return { user: { id: created, email, role: 'member' } };
    } catch (cause) {
      if (cause?.code === 'DUPLICATE') throw failure('USER_EXISTS');
      throw failure('REPOSITORY_FAILURE', cause);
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
      userId: user.id, refreshTokenHash, expiresAt,
    }), { userId: user.id, expiresAt });
    try {
      return { ...tokenService.sign(session), refreshToken, user };
    } catch (error) {
      await sessions.revoke({ sessionId: session.sessionId });
      throw error;
    }
  }

  async function refreshSession({ tenantId, refreshToken } = {}) {
    const oldTokenHash = refreshService.digest(refreshToken);
    const sessions = await repositories.sessions(tenantId);
    const session = activeSession(await sessions.findByRefreshTokenHash({ refreshTokenHash: oldTokenHash }));
    await current(tenantId, session.userId);
    const next = refreshService.generate();
    const access = tokenService.sign(session);
    // The store must compare the old digest, active state and deadline in ONE write.
    const updated = await sessions.rotate({
      sessionId: session.sessionId, expiresAt: session.expiresAt,
      oldTokenHash, newTokenHash: next.refreshTokenHash,
    });
    activeSession(updated, session);
    return { ...access, refreshToken: next.refreshToken };
  }

  async function logoutSession({ tenantId, userId, sessionId } = {}) {
    if (!validId(userId) || !validId(sessionId)) throw failure('SESSION_INVALID');
    const sessions = await repositories.sessions(tenantId);
    activeSession(await sessions.findById({ sessionId }), { sessionId, userId });
    const result = await sessions.revoke({ sessionId });
    if (result?.sessionId !== sessionId || result.userId !== userId ||
        !(result.revokedAt instanceof Date) || !Number.isFinite(result.revokedAt.getTime())) {
      throw failure('SESSION_INVALID');
    }
    return { loggedOut: true };
  }

  function verifyAccessToken({ token } = {}) {
    const claims = Object.freeze(tokenService.verify(token));
    verified.add(claims);
    return claims;
  }

  async function getPrincipal({ tokenContext, tenantId } = {}) {
    // Public method, but only immutable contexts verified by this instance qualify.
    if (!verified.has(tokenContext) || tokenContext.exp <= Date.now() / 1000) {
      throw failure('TOKEN_INVALID');
    }
    if (tenantId !== tokenContext.tenantId) throw failure('TENANT_MISMATCH');
    const { sub: userId, sid: sessionId, jti: tokenId } = tokenContext;
    const sessions = await repositories.sessions(tenantId);
    const session = activeSession(await sessions.findById({ sessionId }), { sessionId, userId });
    if (tokenContext.exp * 1000 > session.expiresAt.getTime()) throw failure('SESSION_INVALID');
    const { role } = await current(tenantId, userId);
    return { userId, sessionId, tenantId, role, tokenId };
  }

  async function authenticateAccessToken({ accessToken, tenantId } = {}) {
    return getPrincipal({ tokenContext: verifyAccessToken({ token: accessToken }), tenantId });
  }

  return Object.freeze({
    registerUser, login, refreshSession, logoutSession, verifyAccessToken, getPrincipal,
    getCurrentUser: async ({ tenantId, userId } = {}) => current(tenantId, userId),
    authenticateAccessToken,
  });
}

module.exports = { createAuthService };

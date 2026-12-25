'use strict';

// Provisional ports only. Deliberately absent from HTTP and startup composition.
// Persistence owns atomic one-time consumption and the global credential change.
const { failure, requireMethods, validId } = require('./errors');
const { hasFields, input, normalizeEmail } = require('./validation');
const { createPasswordService, validPassword } = require('./password');
const { createRecoveryTokens, RESET, VERIFY, validPurpose } = require('./recovery-token');

const { recoveryDeadline } = require('./retention');

const accepted = Object.freeze({ accepted: true });
const invalid = () => failure('RECOVERY_INVALID');

async function call(operation, reason = 'REPOSITORY_FAILURE') {
  try {
    return await operation();
  } catch {
    // Drivers and delivery providers can include private payloads in errors.
    throw failure(reason);
  }
}

function requestScope(value) {
  const { tenantId, purpose, email } = input(value, ['tenantId', 'purpose', 'email'], [], 'RECOVERY_INVALID');
  const normalized = normalizeEmail(email);
  if (!validId(tenantId) || !validPurpose(purpose) || !normalized) throw invalid();
  return { tenantId, purpose, email: normalized };
}

function createRecoveryService({ config, repository, delivery, queue, limiter } = {}) {
  requireMethods(queue, ['enqueue']);
  requireMethods(limiter, ['allow']);
  requireMethods(delivery, ['send']);
  requireMethods(repository, ['resolveEligible', 'issueIfCurrent', 'findPending',
    'consumeAndResetGlobally', 'consumeAndVerifyEmail']);
  const tokens = createRecoveryTokens(config);
  const { resetLifetimeMs, verificationLifetimeMs } = config;
  const passwords = createPasswordService();

  // Queue before account lookup. No public request waits on eligibility or mail.
  async function request(value) {
    const scope = requestScope(value);
    const permitted = await call(() => limiter.allow({ ...scope, action: 'request' }));
    if (typeof permitted !== 'boolean') throw failure('REPOSITORY_FAILURE');
    if (permitted) {
      if (await call(() => queue.enqueue(scope)) !== true) throw failure('REPOSITORY_FAILURE');
    }
    return accepted;
  }

  // Trusted worker only. Resends must supersede prior credentials atomically.
  async function dispatch(value) {
    const scope = requestScope(value);
    const account = await call(() => repository.resolveEligible(scope));
    if (account === null) return;
    if (!hasFields(account, ['identityId', 'tenantId', 'email', 'version', 'verified'], [], true) ||
        account.tenantId !== scope.tenantId || account.email !== scope.email ||
        !validId(account.identityId) || !validId(account.version) || typeof account.verified !== 'boolean') {
      throw failure('REPOSITORY_FAILURE');
    }
    if (scope.purpose === VERIFY && account.verified) return;
    const credential = tokens.issue(scope);
    const retentionUntil = await call(() => recoveryDeadline({
      expiresAt: credential.expiresAt, consumedAt: null, invalidatedAt: null,
    }));
    const saved = await call(() => repository.issueIfCurrent({
      ...scope, identityId: account.identityId, version: account.version,
      digest: credential.digest, retentionUntil, expiresAt: new Date(credential.expiresAt),
    }));
    if (saved === false) return;
    if (saved !== true || credential.expiresAt.getTime() <= Date.now()) throw failure('REPOSITORY_FAILURE');
    const message = Object.defineProperty({ ...scope, expiresAt: credential.expiresAt }, 'token',
      { value: credential.token });
    if (await call(() => delivery.send(message), 'DELIVERY_FAILED') !== true) throw failure('DELIVERY_FAILED');
  }

  async function complete(value, purpose) {
    const reset = purpose === RESET;
    const { tenantId, token, password } = input(value,
      reset ? ['tenantId', 'token', 'password'] : ['tenantId', 'token'], [], 'RECOVERY_INVALID');
    if (!validId(tenantId) || (reset && !validPassword(password))) throw invalid();
    if (await call(() => limiter.allow({ tenantId, purpose, action: 'complete' })) !== true) throw invalid();
    const key = { tenantId, purpose, digest: tokens.digest({ tenantId, purpose, token }) };
    const row = await call(() => repository.findPending({ ...key }));
    if (!hasFields(row, ['tenantId', 'purpose', 'identityId', 'version', 'expiresAt', 'consumedAt', 'invalidatedAt', 'retentionUntil'], [], true) ||
        row.tenantId !== tenantId || row.purpose !== purpose || !validId(row.identityId) ||
        !validId(row.version) || row.consumedAt !== null || row.invalidatedAt !== null ||
        !(row.expiresAt instanceof Date) || !(row.expiresAt.getTime() > Date.now())) throw invalid();
    const expiryRetention = await call(() => recoveryDeadline(row));
    if (!(row.retentionUntil instanceof Date) || row.retentionUntil.getTime() !== expiryRetention.getTime()) {
      throw failure('REPOSITORY_FAILURE');
    }
    const expected = { ...key, identityId: row.identityId, version: row.version };
    const deadline = row.expiresAt.getTime();
    // Prepare the hash before the conditional commit. Never consume and then
    // attempt a separate password write or tenant-only logout.
    const passwordHash = reset ? await passwords.hash(password) : undefined;
    if (deadline <= Date.now()) throw invalid();
    const result = await call(() => reset
      ? repository.consumeAndResetGlobally({ ...expected, passwordHash })
      : repository.consumeAndVerifyEmail(expected));
    if (result === null) throw invalid();
    if (!hasFields(result, ['tenantId', 'identityId', 'purpose', 'consumed', 'consumedAt', 'retentionUntil',
      ...(reset ? ['globalSessionsInvalidated'] : ['emailVerified'])], [], true) ||
        result.tenantId !== tenantId || result.identityId !== expected.identityId ||
        result.purpose !== purpose || result.consumed !== true ||
        (reset ? result.globalSessionsInvalidated !== true : result.emailVerified !== true)) {
      throw failure('REPOSITORY_FAILURE');
    }
    const lifetime = reset ? resetLifetimeMs : verificationLifetimeMs;
    if (!(result.consumedAt instanceof Date) || +result.consumedAt < deadline - lifetime ||
        +result.consumedAt > Date.now()) throw failure('REPOSITORY_FAILURE');
    const consumedRetention = await call(() => recoveryDeadline({
      expiresAt: new Date(deadline), consumedAt: result.consumedAt, invalidatedAt: null,
    }));
    if (!(result.consumedAt instanceof Date) || !(result.retentionUntil instanceof Date) ||
        result.retentionUntil.getTime() !== consumedRetention.getTime()) throw failure('REPOSITORY_FAILURE');
    return reset ? { passwordReset: true } : { emailVerified: true };
  }

  return Object.freeze({
    request, dispatch,
    resetPassword: value => complete(value, RESET),
    verifyEmail: value => complete(value, VERIFY),
  });
}

module.exports = { createRecoveryService };

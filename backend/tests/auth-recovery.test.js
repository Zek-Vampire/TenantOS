'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { createRecoveryTokens, RESET, VERIFY } = require('../src/modules/auth/recovery-token');
const { createRecoveryService } = require('../src/modules/auth/recovery.service');
const { createPasswordService } = require('../src/modules/auth/password');

const config = () => ({ pepper: randomBytes(32), resetLifetimeMs: 60000, verificationLifetimeMs: 120000 });
const invalid = { code: 'AUTH_RECOVERY_INVALID' };
const unavailable = { code: 'AUTH_REPOSITORY_FAILURE' };
const tenantId = 'acme';
const email = 'member@example.org';
const password = randomBytes(24).toString('hex');

function fixture() {
  const jobs = [];
  const messages = [];
  const account = { identityId: 'u', tenantId, email, verified: false, version: 'v1' };
  const state = { account, allowed: true, writes: 0 };
  // Simulate a conditional commit. No MongoDB or actual email delivery.
  function consume(args) {
    const row = state.row;
    if (row.digest !== args.digest || row.consumedAt || row.version !== account.version ||
        row.purpose !== args.purpose || row.tenantId !== args.tenantId || row.expiresAt <= new Date()) return null;
    row.consumedAt = new Date();
    row.retentionUntil = new Date(+row.consumedAt + 90 * 86400000);
    state.writes++;
    const receipt = { identityId: row.identityId, tenantId, purpose: row.purpose, consumed: true,
      consumedAt: row.consumedAt, retentionUntil: row.retentionUntil };
    if (args.purpose === RESET) {
      state.hash = args.passwordHash;
      return { ...receipt, globalSessionsInvalidated: state.invalidated !== false };
    }
    account.verified = true;
    return { ...receipt, emailVerified: true };
  }
  const repository = {
    resolveEligible: scope => scope.email === email && scope.tenantId === tenantId ? state.account : null,
    issueIfCurrent(record) {
      assert.equal(Object.hasOwn(record, 'token'), false);
      state.row = { ...record, consumedAt: null, invalidatedAt: null };
      return true;
    },
    findPending(key) {
      if (key.digest !== state.row?.digest) return null;
      const { digest, email, ...pending } = state.row;
      return pending;
    },
    consumeAndResetGlobally: consume, consumeAndVerifyEmail: consume,
  };
  // Non-production capture adapter. Acknowledges only the local inbox write.
  const delivery = { send(message) { messages.push(message); return messages.at(-1) === message; } };
  const queue = { enqueue(job) { jobs.push(job); return true; } };
  const service = createRecoveryService({ config: config(), repository, delivery, queue,
    limiter: { allow: () => state.allowed } });
  async function issue(purpose = VERIFY) {
    await service.request({ tenantId, purpose, email });
    await service.dispatch(jobs.shift());
    return { tenantId, token: messages.at(-1).token };
  }
  return { service, repository, delivery, queue, state, issue, jobs, messages };
}

test('recovery requires explicit secrets, lifetimes and ports, binds tokens to purpose and tenant', () => {
  assert.throws(() => createRecoveryService(), { code: 'AUTH_CONFIGURATION_ERROR' });
  for (const patch of [{ pepper: null }, { verificationLifetimeMs: 0 }, { resetLifetimeMs: undefined }]) {
    assert.throws(() => createRecoveryTokens({ ...config(), ...patch }), { code: 'AUTH_CONFIGURATION_ERROR' });
  }
  const tokens = createRecoveryTokens(config());
  const scope = { purpose: RESET, tenantId };
  const first = tokens.issue(scope);
  const second = tokens.issue(scope);
  assert.ok(first.token !== second.token && first.digest !== second.digest);
  const input = { ...scope, token: first.token };
  assert.ok(tokens.digest(input) === first.digest);
  assert.ok(tokens.digest({ ...input, purpose: VERIFY }) !== first.digest);
  assert.ok(tokens.digest({ ...input, tenantId: 'globex' }) !== first.digest);
  assert.deepEqual(Object.keys(first), ['expiresAt']);
  assert.throws(() => tokens.digest({ ...scope, token: 'bad' }), invalid);
});

test('known, unknown, verified and throttled accounts get the same public acknowledgement', async () => {
  const { service, state, jobs, messages } = fixture();
  for (const address of [email, 'absent@example.org']) {
    assert.deepEqual(await service.request({ tenantId, email: address, purpose: VERIFY }), { accepted: true });
  }
  assert.equal(messages.length, 0);
  state.account.verified = true;
  for (const job of jobs) await service.dispatch(job);
  assert.equal(messages.length, 0);
  state.allowed = false;
  assert.deepEqual(await service.request({ tenantId, email, purpose: RESET }), { accepted: true });
  assert.equal(jobs.length, 2);
  await assert.rejects(service.request({ tenantId, email, purpose: RESET, role: 'admin' }), invalid);
});

test('resend replaces the previous credential, wrong scope and replay fail generically', async () => {
  const { service, issue, messages, state } = fixture();
  const first = await issue();
  const second = await issue();
  assert.ok(!JSON.stringify(messages).includes(second.token));
  assert.ok(!JSON.stringify(state.row).includes(second.token));
  for (const input of [first, { ...second, tenantId: 'globex' }, { tenantId, token: 'invalid' }]) {
    await assert.rejects(service.verifyEmail(input), invalid);
  }
  await assert.rejects(service.resetPassword({ ...second, password }), invalid);
  const results = await Promise.allSettled([service.verifyEmail(second), service.verifyEmail(second)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(state.writes, 1);
  assert.equal(state.account.verified, true);
  await assert.rejects(service.verifyEmail(second), invalid);
  await issue();
  assert.equal(messages.length, 2);
});

test('expiry, invalidation, account change and throttling deny completion', async () => {
  const { service, state, issue } = fixture();
  for (const patch of [{ expiresAt: new Date(0) }, { expiresAt: new Date(NaN) },
    { invalidatedAt: new Date() }, { consumedAt: new Date() }, { tenantId: 'other' }]) {
    const input = await issue();
    Object.assign(state.row, patch);
    await assert.rejects(service.verifyEmail(input), invalid);
  }
  const input = await issue();
  state.account.version = 'email-changed';
  await assert.rejects(service.verifyEmail(input), invalid);
  state.allowed = false;
  await assert.rejects(service.verifyEmail(input), invalid);
  assert.equal(state.writes, 0);
});

test('password reset uses Argon2id and only one competing completion commits', async () => {
  const { service, issue, state } = fixture();
  const input = await issue(RESET);
  await assert.rejects(service.resetPassword({ ...input, password: 'short' }), invalid);
  assert.equal(state.writes, 0);
  const reset = () => service.resetPassword({ ...input, password });
  const results = await Promise.allSettled([reset(), reset()]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.deepEqual(results.find(r => r.status === 'fulfilled').value, { passwordReset: true });
  assert.equal(state.writes, 1);
  assert.equal(await createPasswordService().verify(password, state.hash), true);
  await assert.rejects(reset(), invalid);
});

test('no success without a global invalidation receipt or committed persistence', async () => {
  const { service, state, issue, repository } = fixture();
  state.invalidated = false;
  await assert.rejects(service.resetPassword({ ...await issue(RESET), password }), unavailable);
  const input = await issue();
  repository.consumeAndVerifyEmail = () => { throw Error('private'); };
  await assert.rejects(service.verifyEmail(input), e => e.code === unavailable.code && !e.cause);
  assert.equal(state.account.verified, false);
});

test('queue, issuance and delivery failures fail safely without exposing credentials', async () => {
  const { service, queue, repository, delivery, messages } = fixture();
  const scope = { tenantId, purpose: VERIFY, email };
  queue.enqueue = () => false;
  await assert.rejects(service.request(scope), unavailable);
  delivery.send = message => { throw Error(message.token); };
  await assert.rejects(service.dispatch(scope), e => e.code === 'AUTH_DELIVERY_FAILED' && !e.cause);
  repository.issueIfCurrent = record => { throw Error(record.digest); };
  await assert.rejects(service.dispatch(scope), e => e.code === unavailable.code && !e.cause);
  assert.equal(messages.length, 0);
});

test('a stale issuance decision cannot send mail and a malformed limiter result cannot queue work', async () => {
  const { service, state, jobs, repository, messages } = fixture();
  const scope = { tenantId, purpose: VERIFY, email };
  state.allowed = undefined;
  await assert.rejects(service.request(scope), unavailable);
  assert.equal(jobs.length, 0);
  repository.issueIfCurrent = () => false;
  await service.dispatch(scope);
  assert.equal(messages.length, 0);
  state.account.tenantId = 'globex';
  await assert.rejects(service.dispatch(scope), unavailable);
  assert.equal(messages.length, 0);
});

test('wrong recovery retention fails closed before and after the conditional write', async () => {
  const { issue, service, state, repository } = fixture();
  const input = await issue();
  state.row.retentionUntil = state.row.expiresAt;
  await assert.rejects(service.verifyEmail(input), unavailable);
  assert.equal(state.writes, 0);
  const next = await issue();
  const consume = repository.consumeAndVerifyEmail;
  repository.consumeAndVerifyEmail = args => ({ ...consume(args), retentionUntil: new Date() });
  await assert.rejects(service.verifyEmail(next), unavailable);
  await assert.rejects(service.verifyEmail(next), invalid);
  assert.equal(state.writes, 1);
});

test('verification rejects stale, future and overbroad consumption receipts', async () => {
  for (const patch of [{ consumedAt: new Date(0) }, { consumedAt: new Date(Date.now() + 60000) },
    { invalidatedAt: new Date() }, { identityId: 'different' }]) {
    const { service, repository, issue } = fixture();
    const input = await issue();
    const consume = repository.consumeAndVerifyEmail;
    repository.consumeAndVerifyEmail = args => {
      const result = { ...consume(args), ...patch };
      result.retentionUntil = new Date(+result.consumedAt + 90 * 86400000);
      return result;
    };
    await assert.rejects(service.verifyEmail(input), unavailable);
    await assert.rejects(service.verifyEmail(input), invalid);
  }
});

test('loss of eligibility between queue and dispatch never persists or delivers a credential', async () => {
  for (const purpose of [RESET, VERIFY]) {
    const { service, repository, messages, jobs } = fixture();
    await service.request({ tenantId, purpose, email });
    // The repository returns null for missing identity or inactive membership.
    repository.resolveEligible = () => null;
    repository.issueIfCurrent = assert.fail;
    await service.dispatch(jobs.shift());
    assert.equal(messages.length, 0);
  }
});

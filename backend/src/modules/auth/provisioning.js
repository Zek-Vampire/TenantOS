'use strict';

const { provisioningDeadline } = require('./retention');
const { createHash } = require('node:crypto');
const { failure, requireMethods, validId } = require('./errors');
const { hasFields, normalizeEmail, validName } = require('./validation');
const { validPasswordHash } = require('./password');
const { validateSlug } = require('../tenant/tenant.service');
const { allowedFrontendOrigin } = require('../tenant/frontend-origin');

// Internal worker only. The resolver authenticates the operator and returns
// an immutable, still-authorized record, including a previously salted hash.
function createProvisioner({ registration, tenantRepository, resolveApproval, normalizeFrontendOrigin } = {}) {
  requireMethods(tenantRepository, ['findBySlug']);
  requireMethods(registration, ['registerNewTenant', 'registerExistingTenant']);
  requireMethods({ resolveApproval, normalizeFrontendOrigin }, ['resolveApproval', 'normalizeFrontendOrigin']);

  return async function provision(approvalId) {
    const denied = () => failure('INVALID_CREDENTIALS');
    if (!validId(approvalId)) throw denied();
    const grant = await resolveApproval(approvalId);
    const common = ['approvalId', 'approved', 'kind', 'email', 'name', 'passwordHash'];
    const creator = grant?.kind === 'verified-creator';
    const fields = creator ? ['slug', 'tenantName', 'frontendOrigin'] : ['tenantId'];
    if (!hasFields(grant, [...common, ...fields], [], true) || grant.approvalId !== approvalId ||
        grant.approved !== true || (!creator && grant.kind !== 'invited-member')) throw denied();

    const email = normalizeEmail(grant.email);
    if (!email || !validName(grant.name) || !validPasswordHash(grant.passwordHash)) throw denied();
    const request = {
      idempotencyKey: approvalId, email, name: grant.name.trim(),
      passwordHash: grant.passwordHash, role: creator ? 'owner' : 'member',
    };
    if (creator) {
      const origin = allowedFrontendOrigin(grant.frontendOrigin, normalizeFrontendOrigin);
      if (!origin || !validName(grant.tenantName)) throw denied();
      request.slug = validateSlug(grant.slug);
      request.tenantName = grant.tenantName.trim();
      request.frontendOrigin = origin;
    } else {
      if (!validId(grant.tenantId) || !/^[a-f0-9]{24}$/.test(grant.tenantId)) throw denied();
      request.tenantId = grant.tenantId;
    }
    request.requestFingerprint = createHash('sha256').update(JSON.stringify(request)).digest('hex');
    const result = creator ? await registration.registerNewTenant(request)
      : await registration.registerExistingTenant(request);
    if (result?.completed !== true || !validId(result.identity?.id) || !validId(result.tenant?.id) ||
        result.tenant.status !== 'active' || (!creator && result.tenant.id !== request.tenantId)) {
      throw failure('REPOSITORY_FAILURE');
    }
    const op = result.operation;
    if (op?.status !== 'completed' || op.idempotencyKey !== approvalId ||
        op.requestFingerprint !== request.requestFingerprint ||
        op.type !== (creator ? 'new_tenant' : 'existing_tenant') ||
        op.tenantId !== result.tenant.id || op.identityId !== result.identity.id ||
        op.failedAt != null || !(op.completedAt instanceof Date) || !(op.retentionUntil instanceof Date) ||
        !Number.isFinite(+op.completedAt) || +op.retentionUntil !== +provisioningDeadline({
          state: 'completed', completedAt: op.completedAt, failedAt: null,
        })) throw failure('REPOSITORY_FAILURE');
    if (creator) {
      // Activation projects only the ID, status, origin and database assignment.
      const tenant = await tenantRepository.findBySlug(request.slug);
      if (tenant?.id !== result.tenant.id || tenant.status !== 'active' ||
          tenant.frontendOrigin !== request.frontendOrigin) throw failure('REPOSITORY_FAILURE');
    }
    return { tenantId: result.tenant.id, userId: result.identity.id };
  };
}

module.exports = { createProvisioner };

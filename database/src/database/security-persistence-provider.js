'use strict';

const {
  createRecoveryCredentialModel,
} = require('../models/recovery-credential.model');

const {
  createSecurityAuditEventModel,
} = require('../models/security-audit-event.model');

const {
  createRecoveryCredentialRepository,
} = require('../repositories/recovery-credential.repository');

const {
  createSecurityAuditRepository,
} = require('../repositories/security-audit.repository');

const {
  createGenerationAuthRepository,
  findAuthenticationIdentity,
} = require('../repositories/generation-auth.repository');

function createSecurityPersistenceProvider({
  masterConnection,
  generationEnforcementConfirmed = false,
} = {}) {
  if (
    !masterConnection ||
    typeof masterConnection.getClient !== 'function'
  ) {
    throw new TypeError(
      'A valid master database connection is required'
    );
  }

  if (typeof generationEnforcementConfirmed !== 'boolean') {
    throw new TypeError(
      'Invalid generation enforcement configuration'
    );
  }

  const RecoveryCredential =
    createRecoveryCredentialModel(masterConnection);

  const SecurityAuditEvent =
    createSecurityAuditEventModel(masterConnection);

  const recoveryRepository =
    createRecoveryCredentialRepository({
      masterConnection,
      generationEnforcementConfirmed,
    });

  const auditRepository =
    createSecurityAuditRepository({
      SecurityAuditEvent,
    });

  async function initialize() {
    await recoveryRepository.initialize();
    await auditRepository.initialize();
  }

  return {
    RecoveryCredential,
    SecurityAuditEvent,
    recoveryRepository,
    auditRepository,
    initialize,

    recordSecurityEvent: auditRepository.recordSecurityEvent,

    findAuthenticationIdentity({ email } = {}) {
      return findAuthenticationIdentity({
        masterConnection,
        email,
      });
    },

    sessionRepositoryProvider({ tenantId } = {}) {
      return createGenerationAuthRepository({
        masterConnection,
        tenantId,
      });
    },
  };
}

module.exports = {
  createSecurityPersistenceProvider,
};

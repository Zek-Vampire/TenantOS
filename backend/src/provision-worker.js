'use strict';

const { open, lstat, realpath } = require('node:fs/promises');
const { constants } = require('node:fs');
const { isAbsolute, join, resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const { createProvisioner } = require('./modules/auth/provisioning');
const { createRojinRbacProvider } = require('./modules/rbac/rojin-storage-adapter');
const { isDatabaseName } = require('./config/runtime');

// The private spool is the trust boundary. Only the operator account may
// publish approvals. Never expose this resolver to HTTP or accept file paths.
//
// Ownership verification relies on process.getuid (POSIX). On platforms
// without it (for example Windows) the caller's identity cannot be trusted,
// so readApproval fails closed rather than bypassing the check.
async function readApproval(directory, approvalId, databaseName) {
  if (typeof process.getuid !== 'function') {
    throw Error('Approval ownership verification is not supported on this platform');
  }
  if (typeof approvalId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(approvalId) || !isAbsolute(directory) ||
      await realpath(directory) !== resolve(directory)) throw Error('Invalid approval location');
  const dir = await lstat(directory);
  const privateOwner = stat => stat.uid === process.getuid() && !(stat.mode & 0o077);
  if (!dir.isDirectory() || !privateOwner(dir)) throw Error('Unsafe approval directory');
  const file = await open(join(directory, approvalId + '.json'),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await file.stat();
    if (!stat.isFile() || !privateOwner(stat) || stat.nlink !== 1 || stat.size > 16384) {
      throw Error('Unsafe approval file');
    }
    const { expiresAt, database, ...approval } = JSON.parse(await file.readFile('utf8'));
    if (database !== databaseName || approval.approvalId !== approvalId ||
        !Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) throw Error('Invalid approval');
    return Object.freeze(approval);
  } finally {
    await file.close();
  }
}

async function runWorker(approvalId, env = process.env) {
  const { MONGO_URI: uri, MONGO_DB_NAME: dbName, TENANTOS_APPROVAL_DIR: directory } = env;
  if (!isDatabaseName(dbName) || !/^mongodb(?:\+srv)?:\/\//.test(uri)) throw Error('Invalid database');
  const resolveApproval = id => readApproval(directory, id, dbName);
  await resolveApproval(approvalId);
  const db = require('./database-bindings');
  const { createRegistrationService } = require('../../database/src/database/registration');
  const { normalizeFrontendOrigin } = require('../../database/src/models/tenant.model');
  let manager;
  try {
    await db.connectMasterDatabase({ uri, dbName });
    const master = db.createMasterDatabaseProvider({ masterConnection: db.getMasterConnection() });
    manager = db.createTenantConnectionManager({ uri });
    const provider = db.createTenantDatabaseProvider({
      connectionManager: manager, modelRegistry: db.createTenantAuthModelRegistry(),
    });
    const rbacProvider = createRojinRbacProvider({
      master, masterName: dbName, masterConnection: db.getMasterConnection(),
      provider, createRbacStorage: db.createRbacStorage,
    });
    const registration = createRegistrationService({
      ...master, getTenantModels: provider.getTenantModels,
      getProvisioningTenantModels: provider.getProvisioningTenantModels,
      createMembershipRepository: db.createMembershipRepository, workerId: randomUUID(),
      initializeRbac: scope => rbacProvider.initializeForProvisioning(scope),
    });
    return await createProvisioner({ registration, tenantRepository: master.tenantRepository,
      resolveApproval, normalizeFrontendOrigin })(approvalId);
  } finally {
    try {
      await manager?.closeAllTenantConnections();
    } finally {
      await db.closeMasterDatabase();
    }
    // RBAC initialization uses the manager above; the adapter owns no
    // connections and requires no separate shutdown.
  }
}

if (require.main === module) {
  runWorker(process.argv[2]).then(result => console.log(JSON.stringify(result)), () => {
    // JSON parsing and driver exceptions can contain sensitive input.
    console.error('Provisioning failed. Check the approval and reconcile before retrying.');
    process.exitCode = 1;
  });
}

module.exports = { readApproval, runWorker };

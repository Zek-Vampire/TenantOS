'use strict';

const {
  SESSION_RETENTION_MS,
  SESSION_REVOKED_RETENTION_MS,
} = require('../models/session.model');

const {
  RECOVERY_RETENTION_MS,
} = require('../models/recovery-credential.model');

const {
  AUDIT_RETENTION_MS,
} = require('../models/security-audit-event.model');

const {
  isDeepStrictEqual,
} = require('node:util');

function fail(message) {
  const error = new Error(message);
  error.code = 'RETENTION_ROLLOUT_BLOCKED';
  throw error;
}

function validDate(value) {
  return value instanceof Date &&
    Number.isFinite(value.getTime());
}

function addDuration(date, duration) {
  if (!validDate(date)) {
    fail('Invalid authoritative retention timestamp');
  }

  const result = new Date(date.getTime() + duration);

  if (!validDate(result)) {
    fail('Retention timestamp overflow');
  }

  return result;
}

function sessionDeadline(row) {
  const expiry = addDuration(
    row.expiresAt,
    SESSION_RETENTION_MS
  );

  if (row.revokedAt == null) {
    return expiry;
  }

  const revoked = addDuration(
    row.revokedAt,
    SESSION_REVOKED_RETENTION_MS
  );

  return new Date(
    Math.max(expiry.getTime(), revoked.getTime())
  );
}

function recoveryDeadline(row) {
  if (!validDate(row.expiresAt)) {
    fail('Invalid recovery expiry');
  }

  const consumed = row.consumedAt;
  const invalidated = row.invalidatedAt;

  if (row.state === 'pending') {
    if (
      consumed != null ||
      invalidated != null ||
      typeof row.digest !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(row.digest)
    ) {
      fail('Invalid pending recovery record');
    }

    return addDuration(
      row.expiresAt,
      RECOVERY_RETENTION_MS
    );
  }

  if (Object.hasOwn(row, 'digest')) {
    fail('Terminal recovery record still contains digest');
  }

  if (row.state === 'expired') {
    if (consumed != null || invalidated != null) {
      fail('Conflicting expired recovery timestamps');
    }

    return addDuration(
      row.expiresAt,
      RECOVERY_RETENTION_MS
    );
  }

  if (
    row.state === 'consumed' &&
    validDate(consumed) &&
    invalidated == null &&
    consumed.getTime() < row.expiresAt.getTime()
  ) {
    return addDuration(
      consumed,
      RECOVERY_RETENTION_MS
    );
  }

  if (
    row.state === 'invalidated' &&
    validDate(invalidated) &&
    consumed == null &&
    invalidated.getTime() < row.expiresAt.getTime()
  ) {
    return addDuration(
      invalidated,
      RECOVERY_RETENTION_MS
    );
  }

  fail('Invalid recovery state or terminal timestamps');
}

function auditDeadline(row) {
  return addDuration(
    row.createdAt,
    AUDIT_RETENTION_MS
  );
}

function requiredRetention(row, kind) {
  let deadline;

  if (kind === 'session') {
    deadline = sessionDeadline(row);
  } else if (kind === 'recovery') {
    deadline = recoveryDeadline(row);
  } else if (kind === 'audit') {
    deadline = auditDeadline(row);
  } else {
    fail('Unsupported retention record type');
  }

  if (row.retentionUntil == null) {
    return deadline;
  }

  if (!validDate(row.retentionUntil)) {
    fail('Malformed existing retention deadline');
  }

  if (
    row.retentionUntil.getTime() >
    deadline.getTime()
  ) {
    if (kind !== 'session') {
      fail('Conflicting historical retention deadline');
    }

    return row.retentionUntil;
  }

  return deadline;
}

function validateIndexes(indexes, expectedName) {
  let exists = false;

  for (const index of indexes) {
    if (
      index.name !== expectedName &&
      index.expireAfterSeconds === undefined &&
      index.key?.retentionUntil === undefined
    ) {
      continue;
    }

    if (
      index.name !== expectedName ||
      !isDeepStrictEqual(
        index.key,
        { retentionUntil: 1 }
      ) ||
      index.expireAfterSeconds !== 0 ||
      index.partialFilterExpression ||
      index.unique ||
      index.sparse ||
      index.hidden ||
      (
        index.collation &&
        index.collation.locale !== 'simple'
      )
    ) {
      fail('Unexpected retention index configuration');
    }

    exists = true;
  }

  return exists;
}

async function collectionExists(db, name) {
  const entries = await db.listCollections({
    name,
  }).toArray();

  if (entries.length === 0) {
    return false;
  }

  if (
    entries.length !== 1 ||
    entries[0].type !== 'collection' ||
    entries[0].options?.timeseries ||
    entries[0].options?.expireAfterSeconds !== undefined
  ) {
    fail('Unsupported retention collection configuration');
  }

  return true;
}

async function scanCollection(target, repair) {
  const collection = target.db.collection(target.name);

  const result = {
    records: 0,
    repairsRequired: 0,
    repaired: 0,
    blocked: 0,
  };

  if (
    !await collectionExists(target.db, target.name)
  ) {
    return result;
  }

  const projection = {
    retentionUntil: 1,
    expiresAt: 1,
    revokedAt: 1,
    consumedAt: 1,
    invalidatedAt: 1,
    state: 1,
    digest: 1,
    createdAt: 1,
  };

  const cursor = collection.find({}, {
    projection,
    batchSize: 250,
  });

  try {
    for await (const row of cursor) {
      result.records++;

      let deadline;

      try {
        deadline = requiredRetention(row, target.kind);
      } catch (error) {
        if (error.code !== 'RETENTION_ROLLOUT_BLOCKED') {
          throw error;
        }

        result.blocked++;
        continue;
      }

      if (
        row.retentionUntil instanceof Date &&
        row.retentionUntil.getTime() ===
          deadline.getTime()
      ) {
        continue;
      }

      result.repairsRequired++;

      if (!repair) {
        continue;
      }

      const filter = { _id: row._id };

      for (const field of [
        'retentionUntil',
        'expiresAt',
        'revokedAt',
        'consumedAt',
        'invalidatedAt',
        'state',
        'digest',
        'createdAt',
      ]) {
        if (!Object.hasOwn(row, field)) {
          filter[field] = { $exists: false };
        } else if (row[field] === null) {
          filter[field] = { $type: 'null' };
        } else {
          filter[field] = row[field];
        }
      }

      const write = await collection.updateOne(
        filter,
        {
          $set: {
            retentionUntil: deadline,
          },
        },
        {
          writeConcern: { w: 'majority' },
        }
      );

      if (
        write.acknowledged !== true ||
        write.matchedCount !== 1 ||
        write.modifiedCount !== 1
      ) {
        fail('Retention record changed during maintenance');
      }

      result.repaired++;
    }
  } finally {
    await cursor.close();
  }

  return result;
}

async function rolloutRetention({
  masterConnection,
  confirmWritersStopped = false,
  confirmBackup = false,
  confirmInventoryComplete = false,
  apply = false,
} = {}) {
  if (
    confirmWritersStopped !== true ||
    confirmBackup !== true ||
    confirmInventoryComplete !== true
  ) {
    fail('Confirmed offline maintenance and backup required');
  }

  if (typeof apply !== 'boolean') {
    throw new TypeError('Invalid rollout mode');
  }

  if (
    masterConnection?.readyState !== 1 ||
    typeof masterConnection.getClient !== 'function'
  ) {
    throw new TypeError('Connected master database required');
  }

  const client = masterConnection.getClient();
  const master = client.db(masterConnection.name);
  const admin = client.db('admin');

  async function assertPaused() {
    const hello = await admin.command({ hello: 1 });

    if (
      hello.msg === 'isdbgrid' ||
      hello.isWritablePrimary !== true
    ) {
      fail('Unsupported maintenance topology');
    }

    if (hello.setName) {
      const configuration = await admin.command({
        replSetGetConfig: 1,
      });

      if (configuration.config?.members?.length !== 1) {
        fail('Multi-member maintenance requires coordinated rollout');
      }
    }

    const settings = await admin.command({
      getParameter: 1,
      ttlMonitorEnabled: 1,
    });

    if (settings.ttlMonitorEnabled !== false) {
      fail('TTL monitor must already be paused');
    }
  }

  await assertPaused();

  if (
    !await collectionExists(master, 'tenants')
  ) {
    fail('Master tenant inventory does not exist');
  }

  const bindings = new Set();
  const normalizedBindings = new Set();

  const targets = [
    {
      db: master,
      name: 'recoverycredentials',
      kind: 'recovery',
      index: 'recovery_retention_ttl',
    },
    {
      db: master,
      name: 'securityauditevents',
      kind: 'audit',
      index: 'security_audit_retention_ttl',
    },
  ];

  const registry = master.collection('tenants').find(
    {},
    {
      projection: {
        status: 1,
        '_internal.database': 1,
      },
    }
  );

  for await (const tenant of registry) {
    const database = tenant._internal?.database;

    if (
      !['active', 'suspended', 'provisioning']
        .includes(tenant.status)
    ) {
      fail('Invalid tenant inventory status');
    }

    if (
      database == null &&
      tenant.status === 'provisioning'
    ) {
      continue;
    }

    if (
      typeof database !== 'string' ||
      !database.trim() ||
      database !== database.trim() ||
      /[\/\\."$*<>:|?\x00-\x1f\x7f]/u.test(database) ||
      [
        'admin',
        'local',
        'config',
        master.databaseName.toLowerCase(),
      ].includes(database.toLowerCase()) ||
      normalizedBindings.has(database.toLowerCase())
    ) {
      fail('Invalid or duplicate tenant database binding');
    }

    bindings.add(database);
    normalizedBindings.add(database.toLowerCase());

    targets.push({
      db: client.db(database),
      name: 'sessions',
      kind: 'session',
      index: 'session_retention_ttl',
    });
  }

  // Refuse to proceed if this deployment contains an
  // unregistered database with a session collection.
  const inventory = await admin.command({
    listDatabases: 1,
    nameOnly: true,
    authorizedDatabases: false,
  });

  for (const entry of inventory.databases) {
    if (
      ['admin', 'local', 'config'].includes(entry.name) ||
      bindings.has(entry.name)
    ) {
      continue;
    }

    if (
      await collectionExists(
        client.db(entry.name),
        'sessions'
      )
    ) {
      fail('Unregistered session database requires review');
    }
  }

  const reservations =
    'provisioningidempotencies';

  if (await collectionExists(master, reservations)) {
    const indexes = await master
      .collection(reservations)
      .listIndexes()
      .toArray();

    if (
      indexes.some(
        index => index.expireAfterSeconds !== undefined
      )
    ) {
      fail('Permanent reservations must not have TTL indexes');
    }
  }

  const report = [];

  // Inventory and validate every target before any repair.
  for (const target of targets) {
    const exists = await collectionExists(
      target.db,
      target.name
    );

    const indexes = exists
      ? await target.db.collection(target.name)
          .listIndexes().toArray()
      : [];

    const ttlExists = validateIndexes(
      indexes,
      target.index
    );

    const counts = await scanCollection(target, false);

    report.push({
      database: target.db.databaseName,
      collection: target.name,
      ttlExists,
      ...counts,
    });
  }

  if (report.some(item => item.blocked > 0)) {
    const error = new Error(
      'Ambiguous historical records require manual review'
    );

    error.code = 'RETENTION_ROLLOUT_BLOCKED';
    error.report = report;

    throw error;
  }

  if (!apply) {
    return {
      applied: false,
      report,
    };
  }

  await assertPaused();

  // Repair dates without changing credentials or
  // authoritative timestamps.
  for (let i = 0; i < targets.length; i++) {
    const result = await scanCollection(
      targets[i],
      true
    );

    if (result.blocked > 0) {
      fail('Historical records changed during maintenance');
    }

    report[i].repaired = result.repaired;
  }

  // Verify every record again before creating TTL indexes.
  for (const target of targets) {
    const verification =
      await scanCollection(target, false);

    if (
      verification.blocked > 0 ||
      verification.repairsRequired > 0
    ) {
      fail('Retention verification failed');
    }
  }

  await assertPaused();

  // Reuse the existing protected provisioning activation.
  const {
    createMasterDatabaseProvider,
  } = require('./master-database-provider');

  const provider = createMasterDatabaseProvider({
    masterConnection,
  });

  await provider.provisioningOperationRepository
    .activateRetentionTTL({
      confirmWritersStopped: true,
    });

  for (const target of targets) {
    await assertPaused();

    if (
      !await collectionExists(target.db, target.name)
    ) {
      await target.db.createCollection(target.name);
    }

    const collection = target.db.collection(target.name);

    const exists = validateIndexes(
      await collection.listIndexes().toArray(),
      target.index
    );

    if (!exists) {
      await collection.createIndex(
        { retentionUntil: 1 },
        {
          name: target.index,
          expireAfterSeconds: 0,
        }
      );
    }

    if (!validateIndexes(
      await collection.listIndexes().toArray(),
      target.index
    )) {
      fail('TTL index verification failed');
    }
  }

  await assertPaused();

  return {
    applied: true,
    report,
    ttlMonitorPaused: true,
  };
}

module.exports = {
  requiredRetention,
  validateIndexes,
  rolloutRetention,
};

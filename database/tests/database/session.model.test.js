
'use strict';

const mongoose = require('mongoose');
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  SESSION_RETENTION_DAYS,
  sessionSchema,
  createSessionModel,
} = require('../../src/models/session.model');

test('defines the required session fields', () => {
  const paths = sessionSchema.paths;

  for (const field of [
    'sessionId',
    'userId',
    'refreshTokenHash',
    'expiresAt',
    'revokedAt',
    'retentionUntil',
  ]) {
    assert.ok(paths[field], `Expected ${field} schema path`);
  }
});

test('requires user ID, refresh hash, expiry and retention deadline', async () => {
  const document = new mongoose.Document({}, sessionSchema);

  await assert.rejects(
    document.validate(),
    (error) => {
      assert.ok(error.errors.userId);
      assert.ok(error.errors.refreshTokenHash);
      assert.ok(error.errors.expiresAt);
      assert.ok(error.errors.retentionUntil);
      assert.equal(document.sessionId.length, 36);
      return true;
    }
  );
});

test('generates a unique UUID session ID by default', () => {
  const first = new mongoose.Document({
    userId: 'user-1',
    refreshTokenHash: 'a'.repeat(64),
    expiresAt: new Date(Date.now() + 60000),
    retentionUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  }, sessionSchema);

  const second = new mongoose.Document({
    userId: 'user-2',
    refreshTokenHash: 'b'.repeat(64),
    expiresAt: new Date(Date.now() + 60000),
    retentionUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  }, sessionSchema);

  assert.match(
    first.sessionId,
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
  );

  assert.notEqual(first.sessionId, second.sessionId);
});

test('requires a 64-character refresh token hash', () => {
  const path = sessionSchema.paths.refreshTokenHash;

  assert.equal(path.options.minlength, 64);
  assert.equal(path.options.maxlength, 64);
  assert.equal(path.options.unique, true);
});

test('requires unique session IDs', () => {
  assert.equal(
    sessionSchema.paths.sessionId.options.unique,
    true
  );
});

test('defaults revokedAt to null', () => {
  const document = new mongoose.Document({
    userId: 'user-1',
    refreshTokenHash: 'a'.repeat(64),
    expiresAt: new Date(Date.now() + 60000),
    retentionUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  }, sessionSchema);

  assert.equal(document.revokedAt, null);
});

test('requires a retention deadline', () => {
  const path = sessionSchema.paths.retentionUntil;

  assert.equal(path.options.required, true);
  assert.equal(path.instance, 'Date');
});

test('defines an expiry lookup index', () => {
  const indexes = sessionSchema.indexes();

  assert.ok(
    indexes.some(([fields]) =>
      fields.expiresAt === 1
    )
  );
});

test('defines a TTL index for session retention', () => {
  const indexes = sessionSchema.indexes();

  const retentionIndex = indexes.find(([fields]) =>
    fields.retentionUntil === 1
  );

  assert.ok(retentionIndex, 'Expected a retentionUntil index');

  assert.deepEqual(retentionIndex[0], {
    retentionUntil: 1,
  });

  assert.equal(retentionIndex[1].expireAfterSeconds, 0);
  assert.equal(retentionIndex[1].name, 'session_retention_ttl');
});

test('defines the 30-day retention period', () => {
  assert.equal(SESSION_RETENTION_DAYS, 30);
});

test('enables timestamps and strict schema mode', () => {
  assert.equal(sessionSchema.options.timestamps, true);
  assert.equal(sessionSchema.options.strict, true);
  assert.equal(sessionSchema.options.versionKey, false);
});

test('registers the model on the tenant connection', () => {
  const connection = {
    models: {},

    model(name, schema) {
      const model = {
        modelName: name,
        schema,
        connection: this,
      };

      this.models[name] = model;
      return model;
    },
  };

  const Session = createSessionModel(connection);

  assert.equal(Session.modelName, 'Session');
  assert.strictEqual(Session.schema, sessionSchema);
  assert.strictEqual(Session.connection, connection);
});

test('reuses an existing Session model', () => {
  const existingModel = {
    modelName: 'Session',
  };

  const connection = {
    models: {
      Session: existingModel,
    },

    model() {
      assert.fail('Should reuse the existing model');
    },
  };

  assert.strictEqual(
    createSessionModel(connection),
    existingModel
  );
});

test('rejects an invalid tenant connection', () => {
  assert.throws(
    () => createSessionModel(null),
    /valid tenant database connection/
  );
});

test('registers a real Mongoose model on a tenant connection', async (t) => {
  const connection = mongoose.createConnection();

  t.after(async () => {
    await connection.close();
  });

  const Session = createSessionModel(connection);

  assert.strictEqual(Session.db, connection);
  assert.strictEqual(Session.schema, sessionSchema);
  assert.strictEqual(Session.collection.name, 'sessions');
  assert.ok(Session.schema.path('userId'));
  assert.ok(Session.schema.path('revokedAt'));
});

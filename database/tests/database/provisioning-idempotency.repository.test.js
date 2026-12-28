'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createProvisioningIdempotencyRepository,
} = require('../../src/repositories/provisioning-idempotency.repository');

function createFixture() {
  const records = [];

  const model = {
    async createIndexes() {},

    findOne(filter) {
      return {
        async lean() {
          const record = records.find((item) =>
            Object.entries(filter).every(
              ([key, value]) => item[key] === value
            )
          );

          return record ? structuredClone(record) : null;
        },
      };
    },

    async create(data) {
      if (
        records.some(
          (item) =>
            item.idempotencyKey === data.idempotencyKey ||
            item.operationId === data.operationId
        )
      ) {
        const error = new Error('Duplicate reservation');
        error.code = 11000;
        throw error;
      }

      const record = {
        ...structuredClone(data),
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      records.push(record);

      return structuredClone(record);
    },

    findOneAndUpdate(filter, update) {
      return {
        async lean() {
          const record = records.find((item) =>
            Object.entries(filter).every(
              ([key, value]) => item[key] === value
            )
          );

          if (!record) {
            return null;
          }

          Object.assign(
            record,
            structuredClone(update.$set)
          );

          record.updatedAt = new Date();

          return structuredClone(record);
        },
      };
    },
  };

  const repository =
    createProvisioningIdempotencyRepository({
      ProvisioningIdempotency: model,
    });

  return { repository, model, records };
}

function validInput(overrides = {}) {
  return {
    idempotencyKey: 'registration-key-1',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    ...overrides,
  };
}

function transitionInput(reservation) {
  return {
    idempotencyKey: reservation.idempotencyKey,
    operationId: reservation.operationId,
  };
}

test('rejects a missing reservation model', () => {
  assert.throws(
    () => createProvisioningIdempotencyRepository(),
    /valid ProvisioningIdempotency model/
  );
});

test('rejects an incomplete reservation model', () => {
  assert.throws(
    () => createProvisioningIdempotencyRepository({
      ProvisioningIdempotency: {
        findOne() {},
        create() {},
      },
    }),
    /valid ProvisioningIdempotency model/
  );
});

test('creates a new persistent reservation', async () => {
  const { repository, records } = createFixture();

  const result = await repository.reserve(validInput());

  assert.equal(result.created, true);
  assert.equal(result.reservation.state, 'reserved');
  assert.ok(result.reservation.operationId);
  assert.equal(records.length, 1);
});

test('reuses an identical reservation', async () => {
  const { repository, records } = createFixture();

  const first = await repository.reserve(validInput());
  const second = await repository.reserve(validInput());

  assert.equal(second.created, false);

  assert.deepEqual(
    second.reservation,
    first.reservation
  );

  assert.equal(records.length, 1);
});

test('rejects a conflicting request fingerprint', async () => {
  const { repository, records } = createFixture();

  await repository.reserve(validInput());

  await assert.rejects(
    () => repository.reserve(validInput({
      requestFingerprint: 'b'.repeat(64),
    })),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );

  assert.equal(records.length, 1);
});

test('rejects a conflicting provisioning type', async () => {
  const { repository, records } = createFixture();

  await repository.reserve(validInput());

  await assert.rejects(
    () => repository.reserve(validInput({
      type: 'existing_tenant',
    })),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );

  assert.equal(records.length, 1);
});

test('concurrent identical requests reuse one reservation', async () => {
  const { repository, records } = createFixture();

  const results = await Promise.all(
    Array.from(
      { length: 10 },
      () => repository.reserve(validInput())
    )
  );

  assert.equal(
    results.filter((result) => result.created).length,
    1
  );

  assert.equal(
    new Set(
      results.map(
        (result) => result.reservation.operationId
      )
    ).size,
    1
  );

  assert.equal(records.length, 1);
});

test('concurrent conflicting requests reject one request', async () => {
  const { repository, records } = createFixture();

  const results = await Promise.allSettled([
    repository.reserve(validInput()),
    repository.reserve(validInput({
      requestFingerprint: 'b'.repeat(64),
    })),
  ]);

  const fulfilled = results.filter(
    (result) => result.status === 'fulfilled'
  );

  const rejected = results.filter(
    (result) => result.status === 'rejected'
  );

  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);

  assert.equal(
    rejected[0].reason.code,
    'IDEMPOTENCY_CONFLICT'
  );

  assert.equal(records.length, 1);
});

test('finds an existing reservation by key', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const found =
    await repository.findByIdempotencyKey({
      idempotencyKey: reservation.idempotencyKey,
    });

  assert.deepEqual(found, reservation);
});

test('returns null for an unknown reservation', async () => {
  const { repository } = createFixture();

  assert.equal(
    await repository.findByIdempotencyKey({
      idempotencyKey: 'unknown-key',
    }),
    null
  );
});

test('transitions a reserved record to active', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const active = await repository.markActive(
    transitionInput(reservation)
  );

  assert.equal(active.state, 'active');
  assert.equal(active.operationId, reservation.operationId);
});

test('transitions an active record to terminal', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const input = transitionInput(reservation);

  await repository.markActive(input);

  const terminal = await repository.markTerminal(input);

  assert.equal(terminal.state, 'terminal');
  assert.equal(terminal.operationId, reservation.operationId);
});

test('rejects a direct reserved to terminal transition', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  assert.equal(
    await repository.markTerminal(
      transitionInput(reservation)
    ),
    null
  );
});

test('does not reactivate a terminal reservation', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const input = transitionInput(reservation);

  await repository.markActive(input);
  await repository.markTerminal(input);

  assert.equal(
    await repository.markActive(input),
    null
  );

  const persisted =
    await repository.findByIdempotencyKey({
      idempotencyKey: reservation.idempotencyKey,
    });

  assert.equal(persisted.state, 'terminal');
});

test('rejects a transition using the wrong operation ID', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  assert.equal(
    await repository.markActive({
      idempotencyKey: reservation.idempotencyKey,
      operationId: 'wrong-operation',
    }),
    null
  );
});

test('rejects a transition using the wrong key', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  assert.equal(
    await repository.markActive({
      idempotencyKey: 'wrong-key',
      operationId: reservation.operationId,
    }),
    null
  );
});

test('only one concurrent activation succeeds', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const input = transitionInput(reservation);

  const results = await Promise.all([
    repository.markActive(input),
    repository.markActive(input),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
});

test('only one concurrent terminal transition succeeds', async () => {
  const { repository } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const input = transitionInput(reservation);

  await repository.markActive(input);

  const results = await Promise.all([
    repository.markTerminal(input),
    repository.markTerminal(input),
  ]);

  assert.equal(results.filter(Boolean).length, 1);
});

test('reuses the original terminal reservation without recreating it', async () => {
  const { repository, records } = createFixture();

  const { reservation } =
    await repository.reserve(validInput());

  const input = transitionInput(reservation);

  await repository.markActive(input);
  await repository.markTerminal(input);

  const replay = await repository.reserve(validInput());

  assert.equal(replay.created, false);
  assert.equal(replay.reservation.state, 'terminal');

  assert.equal(
    replay.reservation.operationId,
    reservation.operationId
  );

  assert.equal(records.length, 1);
});

test('rejects invalid reservation input without writing records', async () => {
  const { repository, records } = createFixture();

  for (const overrides of [
    { idempotencyKey: undefined },
    { idempotencyKey: 'invalid key' },
    { idempotencyKey: 'a'.repeat(257) },
    { requestFingerprint: 'invalid' },
    { type: 'invalid' },
  ]) {
    await assert.rejects(
      () => repository.reserve(validInput(overrides)),
      TypeError
    );
  }

  assert.equal(records.length, 0);
});

test('propagates unexpected database creation errors', async () => {
  const { repository, model } = createFixture();

  const failure = new Error('Database unavailable');

  model.create = async () => {
    throw failure;
  };

  await assert.rejects(
    () => repository.reserve(validInput()),
    (error) => error === failure
  );
});

test('does not hide duplicate errors without a matching reservation', async () => {
  const { repository, model } = createFixture();

  const failure = new Error('Duplicate operation ID');
  failure.code = 11000;

  model.create = async () => {
    throw failure;
  };

  await assert.rejects(
    () => repository.reserve(validInput()),
    (error) => error === failure
  );
});


test('initializes reservation indexes only once', async () => {
  const { repository, model } = createFixture();

  let calls = 0;

  model.createIndexes = async () => {
    calls += 1;
  };

  await Promise.all([
    repository.initialize(),
    repository.initialize(),
    repository.initialize(),
  ]);

  await repository.initialize();

  assert.equal(calls, 1);
});

test('preserves index initialization failure without retrying', async () => {
  const { repository, model } = createFixture();

  let calls = 0;

  const failure = new Error('Index creation failed');

  model.createIndexes = async () => {
    calls += 1;
    throw failure;
  };

  await assert.rejects(
    () => repository.initialize(),
    (error) => error === failure
  );

  await assert.rejects(
    () => repository.initialize(),
    (error) => error === failure
  );

  assert.equal(calls, 1);
});

test('rejects missing index initialization support', async () => {
  const { repository, model } = createFixture();

  delete model.createIndexes;

  await assert.rejects(
    () => repository.initialize(),
    /index initialization is unavailable/
  );
});

test('initializes indexes before creating a reservation', async () => {
  const { repository, model, records } = createFixture();

  const events = [];

  model.createIndexes = async () => {
    events.push('initialize');
  };

  const originalCreate = model.create;

  model.create = async (data) => {
    events.push('create');

    assert.deepEqual(events, [
      'initialize',
      'create',
    ]);

    return originalCreate(data);
  };

  await repository.reserve(validInput());

  assert.equal(records.length, 1);
});

test('does not create reservations when index initialization fails', async () => {
  const { repository, model, records } = createFixture();

  let creationAttempts = 0;

  const failure = new Error('Index initialization failed');

  model.createIndexes = async () => {
    throw failure;
  };

  model.create = async () => {
    creationAttempts += 1;
    throw new Error('Creation must not be attempted');
  };

  await assert.rejects(
    () => repository.reserve(validInput()),
    (error) => error === failure
  );

  assert.equal(creationAttempts, 0);
  assert.equal(records.length, 0);
});

test('concurrent reservations share one index initialization', async () => {
  const { repository, model, records } = createFixture();

  let initializationCalls = 0;

  model.createIndexes = async () => {
    initializationCalls += 1;
  };

  const results = await Promise.all(
    Array.from(
      { length: 10 },
      () => repository.reserve(validInput())
    )
  );

  assert.equal(initializationCalls, 1);
  assert.equal(records.length, 1);

  assert.equal(
    results.filter((result) => result.created).length,
    1
  );
});

test('does not initialize indexes for invalid reservation input', async () => {
  const { repository, model, records } = createFixture();

  let calls = 0;

  model.createIndexes = async () => {
    calls += 1;
  };

  await assert.rejects(
    () => repository.reserve(validInput({
      requestFingerprint: 'invalid',
    })),
    TypeError
  );

  assert.equal(calls, 0);
  assert.equal(records.length, 0);
});

test('does not attempt lifecycle transitions after initialization failure', async () => {
  const { repository, model } = createFixture();

  let updateAttempts = 0;

  const failure = new Error('Index initialization failed');

  model.createIndexes = async () => {
    throw failure;
  };

  model.findOneAndUpdate = () => {
    updateAttempts += 1;
    throw new Error('Update must not be attempted');
  };

  const input = {
    idempotencyKey: 'registration-key-1',
    operationId: 'operation-1',
  };

  await assert.rejects(
    () => repository.markActive(input),
    (error) => error === failure
  );

  await assert.rejects(
    () => repository.markTerminal(input),
    (error) => error === failure
  );

  assert.equal(updateAttempts, 0);
});

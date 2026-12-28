'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  createProvisioningOperationRepository,
} = require('../../src/repositories/provisioning-operation.repository');

const {
  createProvisioningIdempotencyRepository,
} = require('../../src/repositories/provisioning-idempotency.repository');

function createModel(records) {
  function matches(record, filter) {
    return Object.entries(filter).every(
      ([key, value]) => record[key] === value
    );
  }

  return {
    async createIndexes() {},

    findOne(filter) {
      return {
        async lean() {
          const record = records.find(
            (item) => matches(item, filter)
          );

          return record
            ? structuredClone(record)
            : null;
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
        const error = new Error('Duplicate record');
        error.code = 11000;
        throw error;
      }

      const record = {
        ...structuredClone(data),
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      if (Array.isArray(record.steps)) {
        record.steps = record.steps.map((step) => ({
          status: 'pending',
          attempts: 0,
          ...step,
        }));
      }

      records.push(record);

      return structuredClone(record);
    },

    findOneAndUpdate(filter, update) {
      return {
        async lean() {
          const record = records.find(
            (item) => matches(item, filter)
          );

          if (!record) {
            return null;
          }

          Object.assign(
            record,
            structuredClone(update.$set || {})
          );

          record.updatedAt = new Date();

          return structuredClone(record);
        },
      };
    },

    find() {
      throw new Error(
        'Recovery queries are outside this fixture'
      );
    },
  };
}

function createFixture() {
  const operations = [];
  const reservations = [];

  const operationModel = createModel(operations);
  const reservationModel = createModel(reservations);

  const reservationRepository =
    createProvisioningIdempotencyRepository({
      ProvisioningIdempotency: reservationModel,
    });

  const repository =
    createProvisioningOperationRepository({
      ProvisioningOperation: operationModel,
      provisioningIdempotencyRepository:
        reservationRepository,
    });

  return {
    repository,
    reservationRepository,
    operationModel,
    reservationModel,
    operations,
    reservations,
  };
}

function validInput(overrides = {}) {
  return {
    idempotencyKey: 'registration-key-1',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    steps: [
      { name: 'create_identity' },
      { name: 'create_tenant' },
    ],
    ...overrides,
  };
}

test('requires a reservation repository for reserved creation', async () => {
  const repository =
    createProvisioningOperationRepository({
      ProvisioningOperation: createModel([]),
    });

  await assert.rejects(
    () => repository.createOrGetReserved(validInput()),
    /Persistent provisioning idempotency is not configured/
  );
});

test('rejects an invalid reservation repository dependency', () => {
  assert.throws(
    () => createProvisioningOperationRepository({
      ProvisioningOperation: createModel([]),
      provisioningIdempotencyRepository: {},
    }),
    /valid provisioning idempotency repository/
  );
});

test('creates an operation using its reserved operation ID', async () => {
  const fixture = createFixture();

  const result =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  assert.equal(result.created, true);
  assert.equal(result.operation.status, 'pending');

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);

  assert.equal(
    result.operation.operationId,
    fixture.reservations[0].operationId
  );

  assert.equal(
    fixture.reservations[0].state,
    'active'
  );
});

test('reuses the original operation for an identical request', async () => {
  const fixture = createFixture();

  const first =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  const second =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  assert.equal(second.created, false);

  assert.equal(
    second.operation.operationId,
    first.operation.operationId
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('rejects a conflicting fingerprint without creating another operation', async () => {
  const fixture = createFixture();

  await fixture.repository.createOrGetReserved(
    validInput()
  );

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput({
        requestFingerprint: 'b'.repeat(64),
      })
    ),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('rejects a conflicting provisioning type', async () => {
  const fixture = createFixture();

  await fixture.repository.createOrGetReserved(
    validInput()
  );

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput({
        type: 'existing_tenant',
      })
    ),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('does not reserve an invalid provisioning request', async () => {
  const fixture = createFixture();

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput({ steps: [] })
    )
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 0);
});

test('does not create an operation when index initialization fails', async () => {
  const fixture = createFixture();

  const failure = new Error('Index creation failed');

  fixture.reservationModel.createIndexes = async () => {
    throw failure;
  };

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    (error) => error === failure
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 0);
});

test('rejects an existing operation that requires migration', async () => {
  const fixture = createFixture();

  fixture.operations.push({
    ...validInput(),
    operationId: 'legacy-operation-1',
    status: 'pending',
  });

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_MIGRATION_REQUIRED' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 0);
});

test('does not recreate an operation after interrupted initial creation', async () => {
  const fixture = createFixture();

  const originalCreate = fixture.operationModel.create;

  const failure = new Error(
    'Simulated operation creation failure'
  );

  fixture.operationModel.create = async () => {
    throw failure;
  };

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    (error) => error === failure
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'reserved');

  fixture.operationModel.create = originalCreate;

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_OPERATION_UNAVAILABLE' }
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 1);
});

test('does not recreate a deleted operation with an active reservation', async () => {
  const fixture = createFixture();

  await fixture.repository.createOrGetReserved(
    validInput()
  );

  fixture.operations.length = 0;

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_OPERATION_UNAVAILABLE' }
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 1);
});

test('does not recreate an expired terminal operation', async () => {
  const fixture = createFixture();

  const { operation } =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  fixture.operations[0].status = 'completed';

  await fixture.reservationRepository.markTerminal({
    idempotencyKey: operation.idempotencyKey,
    operationId: operation.operationId,
  });

  fixture.operations.length = 0;

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_OPERATION_EXPIRED' }
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'terminal');
});

test('rejects a reservation and operation ID mismatch', async () => {
  const fixture = createFixture();

  await fixture.repository.createOrGetReserved(
    validInput()
  );

  fixture.operations[0].operationId =
    'unexpected-operation-id';

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_RESERVATION_MISMATCH' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('concurrent requests create at most one provisioning operation', async () => {
  const fixture = createFixture();

  const results = await Promise.allSettled(
    Array.from(
      { length: 10 },
      () => fixture.repository.createOrGetReserved(
        validInput()
      )
    )
  );

  const fulfilled = results.filter(
    (result) => result.status === 'fulfilled'
  );

  const rejected = results.filter(
    (result) => result.status === 'rejected'
  );

  assert.equal(
    fulfilled.filter(
      (result) => result.value.created
    ).length,
    1
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);

  for (const result of fulfilled) {
    assert.equal(
      result.value.operation.operationId,
      fixture.reservations[0].operationId
    );
  }

  for (const result of rejected) {
    assert.equal(
      result.reason.code,
      'PROVISIONING_OPERATION_UNAVAILABLE'
    );
  }

  assert.equal(fixture.reservations[0].state, 'active');
});


test('recovers interrupted reservation activation', async () => {
  const fixture = createFixture();

  const originalMarkActive =
    fixture.reservationRepository.markActive;

  const failure = new Error(
    'Simulated activation interruption'
  );

  fixture.reservationRepository.markActive =
    async () => {
      throw failure;
    };

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    (error) => error === failure
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'reserved');

  const originalOperationId =
    fixture.operations[0].operationId;

  fixture.reservationRepository.markActive =
    originalMarkActive;

  const recovered =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  assert.equal(recovered.created, false);

  assert.equal(
    recovered.operation.operationId,
    originalOperationId
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'active');
});

test('accepts activation completed by another request', async () => {
  const fixture = createFixture();

  const originalMarkActive =
    fixture.reservationRepository.markActive;

  fixture.reservationRepository.markActive =
    async (input) => {
      const activated =
        await originalMarkActive(input);

      assert.ok(activated);

      return null;
    };

  const result =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  assert.equal(result.created, true);
  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'active');
});

test('rejects an activation that leaves the reservation unchanged', async () => {
  const fixture = createFixture();

  fixture.reservationRepository.markActive =
    async () => null;

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_RESERVATION_STATE_ERROR' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'reserved');

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_RESERVATION_STATE_ERROR' }
  );

  assert.equal(fixture.operations.length, 1);
});

test('rejects a mismatched reservation during activation recovery', async () => {
  const fixture = createFixture();

  fixture.reservationRepository.markActive =
    async () => {
      fixture.reservations[0].operationId =
        'unexpected-operation-id';

      fixture.reservations[0].state = 'active';

      return null;
    };

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    { code: 'PROVISIONING_RESERVATION_STATE_ERROR' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('concurrent retries recover one interrupted activation', async () => {
  const fixture = createFixture();

  const originalMarkActive =
    fixture.reservationRepository.markActive;

  fixture.reservationRepository.markActive =
    async () => {
      throw new Error('Activation interrupted');
    };

  await assert.rejects(
    () => fixture.repository.createOrGetReserved(
      validInput()
    ),
    /Activation interrupted/
  );

  const originalOperationId =
    fixture.operations[0].operationId;

  fixture.reservationRepository.markActive =
    originalMarkActive;

  const results = await Promise.all(
    Array.from(
      { length: 10 },
      () => fixture.repository.createOrGetReserved(
        validInput()
      )
    )
  );

  for (const result of results) {
    assert.equal(result.created, false);

    assert.equal(
      result.operation.operationId,
      originalOperationId
    );
  }

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
  assert.equal(fixture.reservations[0].state, 'active');
});

test('initializes operation indexes only once', async () => {
  const {
    repository,
    operationModel,
  } = createFixture();

  let initializationCalls = 0;

  operationModel.createIndexes = async () => {
    initializationCalls += 1;
  };

  await repository.initializeOperationIndexes();
  await repository.initializeOperationIndexes();
  await repository.initializeOperationIndexes();

  assert.equal(initializationCalls, 1);
});

test('concurrent operation initialization shares one index build', async () => {
  const {
    repository,
    operationModel,
  } = createFixture();

  let initializationCalls = 0;

  operationModel.createIndexes = async () => {
    initializationCalls += 1;

    await new Promise((resolve) =>
      setImmediate(resolve)
    );
  };

  await Promise.all(
    Array.from(
      { length: 10 },
      () => repository.initializeOperationIndexes()
    )
  );

  assert.equal(initializationCalls, 1);
});

test('preserves operation index initialization failure without retrying', async () => {
  const {
    repository,
    operationModel,
  } = createFixture();

  let initializationCalls = 0;

  const failure = new Error(
    'Operation index initialization failed'
  );

  operationModel.createIndexes = async () => {
    initializationCalls += 1;
    throw failure;
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await assert.rejects(
      repository.initializeOperationIndexes(),
      (error) => error === failure
    );
  }

  assert.equal(initializationCalls, 1);
});

test('rejects missing operation index initialization support', async () => {
  const {
    repository,
    operationModel,
  } = createFixture();

  operationModel.createIndexes = undefined;

  await assert.rejects(
    repository.initializeOperationIndexes(),
    {
      name: 'TypeError',
      message:
        'ProvisioningOperation index initialization is unavailable',
    }
  );
});

test('initializes both collections before reserved provisioning writes', async () => {
  const {
    repository,
    operationModel,
    reservationModel,
  } = createFixture();

  const events = [];

  const originalOperationCreate =
    operationModel.create.bind(operationModel);

  const originalReservationCreate =
    reservationModel.create.bind(reservationModel);

  operationModel.createIndexes = async () => {
    events.push('operation-indexes');
  };

  reservationModel.createIndexes = async () => {
    events.push('reservation-indexes');
  };

  reservationModel.create = async (input) => {
    events.push('reservation-create');

    return originalReservationCreate(input);
  };

  operationModel.create = async (input) => {
    events.push('operation-create');

    return originalOperationCreate(input);
  };

  const result =
    await repository.createOrGetReserved({
      idempotencyKey: 'index-order-test',
      requestFingerprint: 'a'.repeat(64),
      type: 'new_tenant',
      steps: [
        { name: 'create_identity' },
      ],
    });

  assert.equal(result.created, true);

  assert.deepEqual(events, [
    'operation-indexes',
    'reservation-indexes',
    'reservation-create',
    'operation-create',
  ]);
});

test('operation index failure prevents reservation and operation creation', async () => {
  const {
    repository,
    operationModel,
    operations,
    reservations,
  } = createFixture();

  let initializationCalls = 0;

  const failure = new Error(
    'Operation unique index build failed'
  );

  operationModel.createIndexes = async () => {
    initializationCalls += 1;
    throw failure;
  };

  const input = {
    idempotencyKey: 'operation-index-failure',
    requestFingerprint: 'a'.repeat(64),
    type: 'new_tenant',
    steps: [
      { name: 'create_identity' },
    ],
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await assert.rejects(
      repository.createOrGetReserved(input),
      (error) => error === failure
    );
  }

  assert.equal(initializationCalls, 1);
  assert.equal(operations.length, 0);
  assert.equal(reservations.length, 0);
});

test('invalid reserved input does not initialize operation indexes', async () => {
  const {
    repository,
    operationModel,
    operations,
    reservations,
  } = createFixture();

  let initializationCalls = 0;

  operationModel.createIndexes = async () => {
    initializationCalls += 1;
  };

  await assert.rejects(
    repository.createOrGetReserved({
      idempotencyKey: 'invalid-index-request',
      requestFingerprint: 'a'.repeat(64),
      type: 'new_tenant',
      steps: [],
    })
  );

  assert.equal(initializationCalls, 0);
  assert.equal(operations.length, 0);
  assert.equal(reservations.length, 0);
});

test('public creation uses permanent reservations', async () => {
  const fixture = createFixture();

  const result =
    await fixture.repository.createOrGet(
      validInput()
    );

  assert.equal(result.created, true);
  assert.equal(result.operation.status, 'pending');

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);

  assert.equal(
    fixture.reservations[0].operationId,
    result.operation.operationId
  );

  assert.equal(
    fixture.reservations[0].state,
    'active'
  );
});

test('public creation and reserved creation share the same operation', async () => {
  const fixture = createFixture();

  const first =
    await fixture.repository.createOrGet(
      validInput()
    );

  const second =
    await fixture.repository.createOrGetReserved(
      validInput()
    );

  const third =
    await fixture.repository.createOrGet(
      validInput()
    );

  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(third.created, false);

  assert.equal(
    second.operation.operationId,
    first.operation.operationId
  );

  assert.equal(
    third.operation.operationId,
    first.operation.operationId
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('public creation rejects conflicting request intent', async () => {
  const fixture = createFixture();

  await fixture.repository.createOrGet(
    validInput()
  );

  await assert.rejects(
    fixture.repository.createOrGet(
      validInput({
        requestFingerprint: 'b'.repeat(64),
      })
    ),
    { code: 'IDEMPOTENCY_CONFLICT' }
  );

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('public creation cannot recreate a missing active operation', async () => {
  const fixture = createFixture();

  await fixture.repository.createOrGet(
    validInput()
  );

  fixture.operations.splice(0);

  await assert.rejects(
    fixture.repository.createOrGet(
      validInput()
    ),
    {
      code: 'PROVISIONING_OPERATION_UNAVAILABLE',
    }
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 1);
});

test('public creation cannot recreate an expired terminal operation', async () => {
  const fixture = createFixture();

  const first =
    await fixture.repository.createOrGet(
      validInput()
    );

  await fixture.reservationRepository.markTerminal({
    idempotencyKey: validInput().idempotencyKey,
    operationId: first.operation.operationId,
  });

  assert.equal(
    fixture.reservations[0].state,
    'terminal'
  );

  fixture.operations.splice(0);

  await assert.rejects(
    fixture.repository.createOrGet(
      validInput()
    ),
    {
      code: 'PROVISIONING_OPERATION_EXPIRED',
    }
  );

  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 1);
});

test('public creation preserves operation index failure protection', async () => {
  const fixture = createFixture();

  let initializationCalls = 0;

  const failure = new Error(
    'Public creation index initialization failed'
  );

  fixture.operationModel.createIndexes =
    async () => {
      initializationCalls += 1;
      throw failure;
    };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await assert.rejects(
      fixture.repository.createOrGet(
        validInput()
      ),
      (error) => error === failure
    );
  }

  assert.equal(initializationCalls, 1);
  assert.equal(fixture.operations.length, 0);
  assert.equal(fixture.reservations.length, 0);
});

test('concurrent public and reserved creation cannot duplicate operations', async () => {
  const fixture = createFixture();

  const results = await Promise.allSettled(
    Array.from(
      { length: 10 },
      (_, index) =>
        index % 2 === 0
          ? fixture.repository.createOrGet(
              validInput()
            )
          : fixture.repository.createOrGetReserved(
              validInput()
            )
    )
  );

  const successful = results.filter(
    (result) => result.status === 'fulfilled'
  );

  assert.ok(successful.length >= 1);

  assert.equal(
    successful.filter(
      (result) => result.value.created
    ).length,
    1
  );

  for (const result of results) {
    if (result.status === 'rejected') {
      assert.equal(
        result.reason.code,
        'PROVISIONING_OPERATION_UNAVAILABLE'
      );
    } else {
      assert.equal(
        result.value.operation.operationId,
        fixture.reservations[0].operationId
      );
    }
  }

  assert.equal(fixture.operations.length, 1);
  assert.equal(fixture.reservations.length, 1);
});

test('rejects unprotected database creation', async () => {
  const records = [];
  const model = createModel(records);

  model.schema = {};

  const repository =
    createProvisioningOperationRepository({
      ProvisioningOperation: model,
    });

  await assert.rejects(
    repository.createOrGet(validInput()),
    /Persistent provisioning idempotency is not configured/
  );

  assert.equal(records.length, 0);
});

test('rejects unprotected collection-backed creation', async () => {
  const records = [];
  const model = createModel(records);

  model.collection = {};

  const repository =
    createProvisioningOperationRepository({
      ProvisioningOperation: model,
    });

  await assert.rejects(
    repository.createOrGet(validInput()),
    /Persistent provisioning idempotency is not configured/
  );

  assert.equal(records.length, 0);
});

test('rejects unprotected connection-backed creation', async () => {
  const records = [];
  const model = createModel(records);

  model.db = {};

  const repository =
    createProvisioningOperationRepository({
      ProvisioningOperation: model,
    });

  await assert.rejects(
    repository.createOrGet(validInput()),
    /Persistent provisioning idempotency is not configured/
  );

  assert.equal(records.length, 0);
});

test('public creation rejects a plain model without persistent reservations', async () => {
  const operations = [];
  const ProvisioningOperation = createModel(operations);

  const repository =
    createProvisioningOperationRepository({
      ProvisioningOperation,
    });

  await assert.rejects(
    repository.createOrGet(validInput()),
    /Persistent provisioning idempotency is not configured/
  );

  assert.equal(operations.length, 0);
});

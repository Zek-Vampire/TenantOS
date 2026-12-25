'use strict';

const { randomUUID } = require('node:crypto');

const {
  PROVISIONING_OPERATION_TYPES,
} = require('../models/provisioning-operation.model');

function createProvisioningIdempotencyRepository({
  ProvisioningIdempotency,
} = {}) {
  if (
    !ProvisioningIdempotency ||
    typeof ProvisioningIdempotency.findOne !== 'function' ||
    typeof ProvisioningIdempotency.findOneAndUpdate !== 'function' ||
    typeof ProvisioningIdempotency.create !== 'function'
  ) {
    throw new TypeError(
      'A valid ProvisioningIdempotency model is required'
    );
  }

  let initializationPromise = null;

  async function initialize() {
    if (!initializationPromise) {
      initializationPromise = Promise.resolve().then(async () => {
        if (
          typeof ProvisioningIdempotency.createIndexes !== 'function'
        ) {
          throw new TypeError(
            'ProvisioningIdempotency index initialization is unavailable'
          );
        }

        await ProvisioningIdempotency.createIndexes();
      });
    }

    return initializationPromise;
  }

  function validateIdentifier(value, label) {
    if (
      typeof value !== 'string' ||
      !/^\S{1,256}$/u.test(value)
    ) {
      throw new TypeError(`A valid ${label} is required`);
    }

    return value;
  }

  function validateFingerprint(value) {
    if (
      typeof value !== 'string' ||
      !/^[a-f0-9]{64}$/u.test(value)
    ) {
      throw new TypeError(
        'A valid request fingerprint is required'
      );
    }

    return value;
  }

  function validateType(value) {
    if (!PROVISIONING_OPERATION_TYPES.includes(value)) {
      throw new TypeError(
        'A valid provisioning operation type is required'
      );
    }

    return value;
  }

  function toRecord(document) {
    if (!document) {
      return null;
    }

    const source =
      typeof document.toObject === 'function'
        ? document.toObject()
        : document;

    return {
      idempotencyKey: source.idempotencyKey,
      requestFingerprint: source.requestFingerprint,
      operationId: source.operationId,
      type: source.type,
      state: source.state,
      ...(source.createdAt
        ? { createdAt: new Date(source.createdAt) }
        : {}),
      ...(source.updatedAt
        ? { updatedAt: new Date(source.updatedAt) }
        : {}),
    };
  }

  function assertCompatible(record, fingerprint, type) {
    if (
      record.requestFingerprint !== fingerprint ||
      record.type !== type
    ) {
      const error = new Error(
        'Idempotency key was already used for a different registration request'
      );

      error.code = 'IDEMPOTENCY_CONFLICT';

      throw error;
    }

    return record;
  }

  async function findByIdempotencyKey({
    idempotencyKey,
  } = {}) {
    const key = validateIdentifier(
      idempotencyKey,
      'idempotency key'
    );

    const document =
      await ProvisioningIdempotency.findOne({
        idempotencyKey: key,
      }).lean();

    return toRecord(document);
  }

  async function reserve({
    idempotencyKey,
    requestFingerprint,
    type,
  } = {}) {
    const key = validateIdentifier(
      idempotencyKey,
      'idempotency key'
    );

    const fingerprint =
      validateFingerprint(requestFingerprint);

    const operationType = validateType(type);

    await initialize();

    const existing = await findByIdempotencyKey({
      idempotencyKey: key,
    });

    if (existing) {
      return {
        reservation: assertCompatible(
          existing,
          fingerprint,
          operationType
        ),
        created: false,
      };
    }

    try {
      const document =
        await ProvisioningIdempotency.create({
          idempotencyKey: key,
          requestFingerprint: fingerprint,
          operationId: randomUUID(),
          type: operationType,
          state: 'reserved',
        });

      return {
        reservation: toRecord(document),
        created: true,
      };
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const concurrent =
        await findByIdempotencyKey({
          idempotencyKey: key,
        });

      if (!concurrent) {
        throw error;
      }

      return {
        reservation: assertCompatible(
          concurrent,
          fingerprint,
          operationType
        ),
        created: false,
      };
    }
  }

  async function adoptExistingOperation({
    idempotencyKey,
    requestFingerprint,
    operationId,
    type,
  } = {}) {
    const key =
      validateIdentifier(
        idempotencyKey,
        'idempotency key'
      );

    const id =
      validateIdentifier(
        operationId,
        'provisioning operation ID'
      );

    const fingerprint =
      validateFingerprint(requestFingerprint);

    const operationType =
      validateType(type);

    await initialize();

    function verifyExisting(record) {
      assertCompatible(
        record,
        fingerprint,
        operationType
      );

      if (record.operationId !== id) {
        const error = new Error(
          'Existing reservation belongs to a different operation'
        );

        error.code =
          'PROVISIONING_RESERVATION_MISMATCH';

        throw error;
      }

      return {
        reservation: record,
        created: false,
      };
    }

    const existing =
      await findByIdempotencyKey({
        idempotencyKey: key,
      });

    if (existing) {
      return verifyExisting(existing);
    }

    try {
      const document =
        await ProvisioningIdempotency.create({
          idempotencyKey: key,
          requestFingerprint: fingerprint,
          operationId: id,
          type: operationType,
          state: 'active',
        });

      return {
        reservation: toRecord(document),
        created: true,
      };
    } catch (error) {
      if (error?.code !== 11000) {
        throw error;
      }

      const concurrent =
        await findByIdempotencyKey({
          idempotencyKey: key,
        });

      if (concurrent) {
        return verifyExisting(concurrent);
      }

      const conflict = new Error(
        'Operation ID is already reserved'
      );

      conflict.code =
        'PROVISIONING_RESERVATION_MISMATCH';

      throw conflict;
    }
  }

  async function transition({
    idempotencyKey,
    operationId,
    from,
    to,
  }) {
    const key = validateIdentifier(
      idempotencyKey,
      'idempotency key'
    );

    const id = validateIdentifier(
      operationId,
      'provisioning operation ID'
    );

    await initialize();

    const document =
      await ProvisioningIdempotency.findOneAndUpdate(
        {
          idempotencyKey: key,
          operationId: id,
          state: from,
        },
        {
          $set: {
            state: to,
          },
        },
        {
          returnDocument: 'after',
          runValidators: true,
        }
      ).lean();

    return toRecord(document);
  }

  async function markActive({
    idempotencyKey,
    operationId,
  } = {}) {
    return transition({
      idempotencyKey,
      operationId,
      from: 'reserved',
      to: 'active',
    });
  }

  async function markTerminal({
    idempotencyKey,
    operationId,
  } = {}) {
    return transition({
      idempotencyKey,
      operationId,
      from: 'active',
      to: 'terminal',
    });
  }

  return {
    initialize,
    reserve,
    adoptExistingOperation,
    findByIdempotencyKey,
    markActive,
    markTerminal,
  };
}

module.exports = {
  createProvisioningIdempotencyRepository,
};

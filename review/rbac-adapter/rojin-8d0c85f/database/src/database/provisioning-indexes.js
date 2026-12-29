'use strict';

const { isDeepStrictEqual } = require('node:util');

function indexError() {
  const error = new Error(
    'Incompatible existing provisioning index configuration'
  );

  error.code = 'PROVISIONING_INDEX_CONFLICT';

  return error;
}

function sameKey(left, right) {
  return isDeepStrictEqual(
    Object.entries(left || {}),
    Object.entries(right || {})
  );
}

function compatible(index, keys, options) {
  return (
    sameKey(index.key, keys) &&
    Boolean(index.unique) === Boolean(options.unique) &&
    !index.sparse &&
    !index.partialFilterExpression &&
    index.expireAfterSeconds === undefined &&
    (!index.collation || index.collation.locale === 'simple') &&
    !index.hidden &&
    !index.prepareUnique
  );
}

async function listIndexes(collection) {
  try {
    return await collection.listIndexes().toArray();
  } catch (error) {
    if (error?.code === 26) {
      return [];
    }

    throw error;
  }
}

async function initializeProvisioningIndexes(Model) {
  // Preserve support for existing injected test models.
  if (typeof Model !== 'function' || !Model.modelName) {
    return Model.createIndexes();
  }

  const collection = Model.collection;

  if (
    typeof Model.schema?.indexes !== 'function' ||
    typeof collection?.listIndexes !== 'function' ||
    typeof collection?.createIndex !== 'function'
  ) {
    throw new TypeError(
      'Provisioning index inspection is unavailable'
    );
  }

  const expected = Model.schema.indexes();

  const existing = await listIndexes(collection);

  const missing = [];

  // Inspect every required index before creating anything.
  for (const [keys, options] of expected) {
    const named = existing.find(
      (index) => index.name === options.name
    );

    if (named && !compatible(named, keys, options)) {
      throw indexError();
    }

    const equivalent = existing.filter(
      (index) => sameKey(index.key, keys)
    );

    if (
      equivalent.some(
        (index) => !compatible(index, keys, options)
      )
    ) {
      throw indexError();
    }

    if (equivalent.length === 0) {
      missing.push([keys, options]);
    }
  }

  // Never drop or rename existing indexes.
  // Create only indexes whose key patterns are missing.
  for (const [keys, options] of missing) {
    await collection.createIndex(keys, {
      name: options.name,
      ...(options.unique ? { unique: true } : {}),
      collation: { locale: 'simple' },
    });
  }

  // Verify the actual database configuration after creation.
  const verified = await listIndexes(collection);

  for (const [keys, options] of expected) {
    if (
      !verified.some(
        (index) => compatible(index, keys, options)
      )
    ) {
      throw indexError();
    }
  }
}

module.exports = {
  initializeProvisioningIndexes,
};

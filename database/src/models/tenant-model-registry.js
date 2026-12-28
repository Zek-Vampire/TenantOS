
'use strict';

/**
 * Creates a registry that registers models separately
 * on each tenant's Mongoose connection.
 *
 * Model definitions are shared, but model instances
 * remain isolated per connection.
 */
function createTenantModelRegistry({ modelDefinitions } = {}) {
  if (!Array.isArray(modelDefinitions)) {
    throw new TypeError('Model definitions must be an array');
  }

  const registeredModels = new WeakMap();

  function getModels(connection) {
    if (
      !connection ||
      typeof connection.model !== 'function' ||
      !connection.models
    ) {
      throw new TypeError('A valid tenant database connection is required');
    }

    if (registeredModels.has(connection)) {
      return registeredModels.get(connection);
    }

    const models = {};

    for (const definition of modelDefinitions) {
      if (
        !definition ||
        typeof definition.name !== 'string' ||
        !definition.name.trim() ||
        !definition.schema
      ) {
        throw new TypeError('Each model definition requires a name and schema');
      }

      const { name, schema, collection } = definition;

      models[name] =
        connection.models[name] ||
        connection.model(name, schema, collection);
    }

    registeredModels.set(connection, models);

    return models;
  }

  return { getModels };
}

module.exports = {
  createTenantModelRegistry,
};

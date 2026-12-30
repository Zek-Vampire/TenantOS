'use strict';

function createCompositeTenantModelRegistry({
  registries,
} = {}) {
  if (
    !Array.isArray(registries) ||
    registries.length === 0 ||
    registries.some(
      registry =>
        typeof registry?.getModels !== 'function'
    )
  ) {
    throw new TypeError(
      'Valid tenant model registries are required'
    );
  }

  const sources = [...registries];
  const cache = new WeakMap();

  function getModels(connection) {
    if (
      !connection ||
      typeof connection.model !== 'function' ||
      !connection.models
    ) {
      throw new TypeError(
        'A valid tenant database connection is required'
      );
    }

    if (cache.has(connection)) {
      return cache.get(connection);
    }

    const combined = {};

    for (const registry of sources) {
      const models = registry.getModels(connection);

      if (!models || typeof models !== 'object') {
        throw new Error(
          'Invalid tenant registry result'
        );
      }

      for (const [name, model] of Object.entries(models)) {
        if (Object.hasOwn(combined, name)) {
          throw new Error(
            'Duplicate tenant model: ' + name
          );
        }

        if (!model || model.db !== connection) {
          throw new Error(
            'Tenant model connection mismatch: ' + name
          );
        }

        combined[name] = model;
      }
    }

    const result = Object.freeze(combined);

    cache.set(connection, result);

    return result;
  }

  return {
    getModels,
  };
}

module.exports = {
  createCompositeTenantModelRegistry,
};

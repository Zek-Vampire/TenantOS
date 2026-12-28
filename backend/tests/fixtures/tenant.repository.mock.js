'use strict';

/**
 * In-memory mock repository implementing the proposed asynchronous
 * findBySlug(slug) contract.
 *
 * Exists exclusively in the testing directory. Independent of MongoDB.
 * Uses fictional data and avoids real credentials. Each call to the
 * factory returns a fresh repository with cloned data, so tests do not
 * share mutable state. Production modules must never import this fixture.
 */

const deepClone = (value) => JSON.parse(JSON.stringify(value));

const DEFAULT_TENANTS = {
  'acme-corp': {
    id: 'tenant-acme-001',
    slug: 'acme-corp',
    name: 'Acme Corporation',
    status: 'active',
    _internal: { database: 'db_acme', credentials: 'do-not-expose' },
  },
  'globex': {
    id: 'tenant-globex-002',
    slug: 'globex',
    name: 'Globex Corporation',
    status: 'active',
  },
  'initech-suspended': {
    id: 'tenant-initech-003',
    slug: 'initech-suspended',
    name: 'Initech',
    status: 'suspended',
  },
  'hooli-provisioning': {
    id: 'tenant-hooli-004',
    slug: 'hooli-provisioning',
    name: 'Hooli',
    status: 'provisioning',
  },
  'unexpected-status': {
    id: 'tenant-unexpected-005',
    slug: 'unexpected-status',
    name: 'Unexpected Status Tenant',
    status: 'archived',
  },
  'missing-status': {
    id: 'tenant-missing-006',
    slug: 'missing-status',
    name: 'Missing Status Tenant',
  },
  'malformed-record': {
    id: 'tenant-malformed-007',
    slug: 'malformed-record',
  },
  'wrong-slug-record': {
    id: 'tenant-wrong-008',
    slug: 'different-slug',
    name: 'Wrong Slug Tenant',
    status: 'active',
  },
};

/**
 * Creates a mock tenant repository.
 *
 * @param {object} [options]
 * @param {object} [options.tenants] - map of slug to tenant record
 * @param {boolean|Function} [options.failOn] - when true (or a predicate
 *   returning true for a slug), findBySlug rejects to simulate failure
 * @returns {object} repository exposing findBySlug(slug)
 */
function createTenantRepositoryMock({ tenants = DEFAULT_TENANTS, failOn = null } = {}) {
  const store = new Map();
  for (const [slug, record] of Object.entries(tenants)) {
    store.set(slug, deepClone(record));
  }

  const shouldFail =
    typeof failOn === 'function'
      ? failOn
      : () => failOn === true;

  async function findBySlug(slug) {
    if (shouldFail(slug)) {
      throw new Error('simulated repository failure');
    }

    const record = store.get(slug);
    return record === undefined ? null : deepClone(record);
  }

  return {
    findBySlug,
  };
}

module.exports = {
  createTenantRepositoryMock,
  DEFAULT_TENANTS,
};

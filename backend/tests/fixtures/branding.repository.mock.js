'use strict';

/**
 * In-memory mock branding repository implementing the proposed
 * asynchronous findByTenantId(tenantId) contract.
 *
 * Exists exclusively in the testing directory. Independent of MongoDB.
 * Uses fictional data and avoids real credentials. Each call to the
 * factory returns a fresh repository with cloned data, so tests do not
 * share mutable state. Production modules must never import this fixture.
 */

const deepClone = (value) => JSON.parse(JSON.stringify(value));

const DEFAULT_BRANDING_BY_TENANT_ID = {
  'tenant-acme-001': {
    tenantId: 'tenant-acme-001',
    branding: {
      displayName: 'Acme',
      primaryColor: '#2563EB',
      secondaryColor: '#60A5FA',
      logoUrl: 'https://assets.example.com/acme-logo.svg',
      supportEmail: 'support@acme.example',
    },
  },
  'tenant-globex-002': {
    tenantId: 'tenant-globex-002',
    branding: {
      displayName: 'Globex',
      primaryColor: '#059669',
      secondaryColor: '#10B981',
      logoUrl: '',
      supportEmail: 'billing@globex.example',
    },
  },
  'tenant-hooli-004': null,
  'tenant-mismatch-009': {
    tenantId: 'tenant-acme-001', // deliberately does not match the queried id
    branding: {
      displayName: 'Stolen',
      primaryColor: '#DC2626',
      secondaryColor: '#F87171',
      logoUrl: '',
      supportEmail: '',
    },
  },
  'tenant-malformed-branding-010': {
    tenantId: 'tenant-malformed-branding-010',
    branding: {
      displayName: '', // invalid: empty display name
      primaryColor: 'not-a-colour',
      secondaryColor: '#60A5FA',
      logoUrl: '',
      supportEmail: '',
    },
  },
};

/**
 * Creates a mock branding repository.
 *
 * @param {object} [options]
 * @param {object} [options.brandingByTenantId] - map of tenantId to { tenantId, branding } or null
 * @param {boolean|Function} [options.failOn] - when true (or a predicate
 *   returning true for a tenantId), findByTenantId rejects to simulate failure
 * @param {number} [options.delayMs] - controlled asynchronous delay before resolving
 * @returns {object} repository exposing findByTenantId(tenantId)
 */
function createBrandingRepositoryMock({
  brandingByTenantId = DEFAULT_BRANDING_BY_TENANT_ID,
  failOn = null,
  delayMs = 0,
} = {}) {
  const store = new Map();
  for (const [tenantId, record] of Object.entries(brandingByTenantId)) {
    store.set(tenantId, deepClone(record));
  }

  const queriedTenantIds = [];

  const shouldFail =
    typeof failOn === 'function'
      ? failOn
      : () => failOn === true;

  async function findByTenantId(tenantId) {
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    if (shouldFail(tenantId)) {
      throw new Error('simulated branding repository failure');
    }

    queriedTenantIds.push(tenantId);

    const record = store.get(tenantId);
    return record === undefined ? null : deepClone(record);
  }

  return {
    findByTenantId,
    getQueriedTenantIds: () => [...queriedTenantIds],
    clearQueries: () => {
      queriedTenantIds.length = 0;
    },
  };
}

module.exports = {
  createBrandingRepositoryMock,
  DEFAULT_BRANDING_BY_TENANT_ID,
};

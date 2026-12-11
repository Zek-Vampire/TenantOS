/**
 * In-browser mock database for Week 2-4 endpoints that the backend does not
 * expose yet. Seeded per tenant slug and persisted to localStorage so edits
 * (invite a user, save branding) survive a page reload while VITE_USE_MOCKS is
 * true.
 */
const DB_KEY = 'tenantos.mockdb.v1';

export const PERMISSIONS = [
  { key: 'tenant.read', label: 'View tenant settings', group: 'Tenant' },
  { key: 'tenant.update', label: 'Update tenant settings', group: 'Tenant' },
  { key: 'branding.manage', label: 'Manage branding', group: 'Tenant' },
  { key: 'flags.manage', label: 'Manage feature flags', group: 'Tenant' },
  { key: 'users.read', label: 'View users', group: 'Users' },
  { key: 'users.invite', label: 'Invite users', group: 'Users' },
  { key: 'users.update', label: 'Update users', group: 'Users' },
  { key: 'users.remove', label: 'Remove users', group: 'Users' },
  { key: 'roles.read', label: 'View roles', group: 'Roles' },
  { key: 'roles.create', label: 'Create roles', group: 'Roles' },
  { key: 'roles.update', label: 'Update roles', group: 'Roles' },
  { key: 'roles.delete', label: 'Delete roles', group: 'Roles' },
  { key: 'billing.read', label: 'View billing and usage', group: 'Billing' },
  { key: 'billing.manage', label: 'Manage plan and payment', group: 'Billing' },
];

const ALL_KEYS = PERMISSIONS.map((p) => p.key);

function titleCase(value = '') {
  return value
    .split(/[-_.]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

export function seedTenant(slug) {
  const name = titleCase(slug) || 'Workspace';
  const roles = [
    { id: 'role-owner', name: 'Owner', description: 'Full access to every setting.', isSystem: true, permissions: ALL_KEYS },
    {
      id: 'role-admin',
      name: 'Admin',
      description: 'Manage people and settings, not payment.',
      isSystem: true,
      permissions: ALL_KEYS.filter((key) => key !== 'billing.manage'),
    },
    { id: 'role-billing', name: 'Billing Manager', description: 'Sees billing and usage only.', isSystem: false, permissions: ['tenant.read', 'billing.read', 'billing.manage'] },
    { id: 'role-member', name: 'Member', description: 'Read-only workspace access.', isSystem: false, permissions: ['tenant.read', 'users.read', 'roles.read'] },
  ];

  const users = [
    { id: 'usr-1', name: 'Ada Okafor', email: `admin@${slug}.tenantos.local`, roleId: 'role-owner', role: 'Owner', status: 'active', lastActiveAt: '2026-12-10T17:20:00.000Z' },
    { id: 'usr-2', name: 'Ben Silva', email: `ben@${slug}.tenantos.local`, roleId: 'role-admin', role: 'Admin', status: 'active', lastActiveAt: '2026-12-09T09:05:00.000Z' },
    { id: 'usr-3', name: 'Chidi Mensah', email: `chidi@${slug}.tenantos.local`, roleId: 'role-member', role: 'Member', status: 'active', lastActiveAt: '2026-12-04T12:00:00.000Z' },
    { id: 'usr-4', name: 'Dana Ruiz', email: `dana@${slug}.tenantos.local`, roleId: 'role-billing', role: 'Billing Manager', status: 'invited', lastActiveAt: null },
  ];

  return {
    tenant: {
      slug,
      name,
      plan: 'growth',
      status: 'active',
      createdAt: '2025-03-14T00:00:00.000Z',
      branding: {
        displayName: name,
        primaryColor: '#4f46e5',
        secondaryColor: '#0ea5e9',
        logoUrl: '',
        supportEmail: `support@${slug}.tenantos.local`,
      },
      featureFlags: {
        advancedRoles: true,
        ssoLogin: false,
        auditLog: true,
        apiAccess: true,
        customDomain: false,
      },
    },
    roles,
    users,
    invoices: [
      { id: 'inv-2026-11', number: 'INV-2026-11', amountCents: 14900, currency: 'USD', status: 'paid', period: '2026-11' },
      { id: 'inv-2026-10', number: 'INV-2026-10', amountCents: 14900, currency: 'USD', status: 'paid', period: '2026-10' },
      { id: 'inv-2026-09', number: 'INV-2026-09', amountCents: 12900, currency: 'USD', status: 'paid', period: '2026-09' },
    ],
  };
}

function readDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeDb(db) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    /* storage blocked: mocks stay in memory for this call only */
  }
}

export function getTenantDb(slug) {
  const db = readDb();
  if (!db[slug]) {
    db[slug] = seedTenant(slug);
    writeDb(db);
  }
  return db[slug];
}

export function saveTenantDb(slug, data) {
  const db = readDb();
  db[slug] = data;
  writeDb(db);
  return data;
}

export function resetTenantDb(slug) {
  const db = readDb();
  delete db[slug];
  writeDb(db);
}

export { ALL_KEYS };

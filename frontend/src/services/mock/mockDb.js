/**
 * In-browser mock database for the Week 2-4 endpoints. Seeded per tenant slug
 * and kept in localStorage, so edits (invite a user, save branding, assign a
 * role) survive a reload while VITE_USE_MOCKS is true.
 */
const DB_KEY = 'tenantos.mockdb.v2';

/** Permission catalogue. `resource` groups the keys in the role editor. */
export const PERMISSIONS = [
  { key: 'users.read', label: 'View team members', resource: 'users' },
  { key: 'users.invite', label: 'Invite team members', resource: 'users' },
  { key: 'users.update', label: 'Change member details', resource: 'users' },
  { key: 'users.remove', label: 'Remove team members', resource: 'users' },
  { key: 'roles.read', label: 'View roles', resource: 'roles' },
  { key: 'roles.assign', label: 'Assign roles to members', resource: 'roles' },
  { key: 'roles.manage', label: 'Create and edit roles', resource: 'roles' },
  { key: 'branding.update', label: 'Update branding and feature flags', resource: 'branding' },
  { key: 'billing.read', label: 'View billing and usage', resource: 'billing' },
];

export const RESOURCE_LABELS = {
  users: 'Users',
  roles: 'Roles',
  branding: 'Branding',
  billing: 'Billing',
};

/** Tenant feature flags. The value is the tenant default. */
export const FEATURE_FLAGS = [
  {
    key: 'advanced_analytics',
    label: 'Advanced analytics',
    description: 'Charts for usage, growth and retention.',
    defaultEnabled: true,
  },
  {
    key: 'custom_roles',
    label: 'Custom roles',
    description: 'Let admins build roles from single permissions.',
    defaultEnabled: true,
  },
  {
    key: 'api_webhooks',
    label: 'API webhooks',
    description: 'Send workspace events to your own HTTPS endpoint.',
    defaultEnabled: false,
  },
  {
    key: 'audit_logs',
    label: 'Audit logs',
    description: 'Keep a record of every admin action.',
    defaultEnabled: true,
  },
];

const ALL_KEYS = PERMISSIONS.map((permission) => permission.key);

function titleCase(value = '') {
  return value
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

function seedTenant(slug) {
  const name = titleCase(slug) || 'Workspace';
  // Demo tenants use different plans and palettes so tenant branding is visible.
  const isGlobex = slug === 'globex';
  return {
    tenant: {
      slug,
      name,
      plan: isGlobex ? 'starter' : 'growth',
      status: 'active',
      createdAt: '2025-03-14T00:00:00.000Z',
      branding: {
        displayName: name,
        primaryColor: isGlobex ? '#0f766e' : '#2563eb',
        secondaryColor: isGlobex ? '#14b8a6' : '#38bdf8',
        logoUrl: '',
        supportEmail: `support@${slug}.tenantos.local`,
      },
      featureFlags: Object.fromEntries(
        FEATURE_FLAGS.map((flag) => [flag.key, flag.defaultEnabled])
      ),
    },
    roles: [
      {
        id: 'role-admin',
        name: 'Admin',
        description: 'Full access to every setting and to billing.',
        isSystem: true,
        permissions: ALL_KEYS,
      },
      {
        id: 'role-manager',
        name: 'Manager',
        description: 'Runs the team and the workspace brand, not billing.',
        isSystem: true,
        permissions: [
          'users.read',
          'users.invite',
          'users.update',
          'users.remove',
          'roles.read',
          'roles.assign',
          'branding.update',
        ],
      },
      {
        id: 'role-viewer',
        name: 'Viewer',
        description: 'Read-only access to team members and roles.',
        isSystem: true,
        permissions: ['users.read', 'roles.read'],
      },
      {
        id: 'role-billing',
        name: 'Billing Manager',
        description: 'Custom role: sees billing and usage only.',
        isSystem: false,
        permissions: ['users.read', 'billing.read'],
      },
    ],
    users: [
      {
        id: 'usr-1',
        name: 'Ada Okafor',
        email: `admin@${slug}.tenantos.local`,
        roleId: 'role-admin',
        role: 'Admin',
        status: 'active',
        lastActiveAt: '2026-12-10T17:20:00.000Z',
      },
      {
        id: 'usr-2',
        name: 'Ben Silva',
        email: `manager@${slug}.tenantos.local`,
        roleId: 'role-manager',
        role: 'Manager',
        status: 'active',
        lastActiveAt: '2026-12-09T09:05:00.000Z',
      },
      {
        id: 'usr-3',
        name: 'Chidi Mensah',
        email: `viewer@${slug}.tenantos.local`,
        roleId: 'role-viewer',
        role: 'Viewer',
        status: 'active',
        lastActiveAt: '2026-12-04T12:00:00.000Z',
      },
      {
        id: 'usr-4',
        name: 'Dana Ruiz',
        email: `billing@${slug}.tenantos.local`,
        roleId: 'role-billing',
        role: 'Billing Manager',
        status: 'invited',
        lastActiveAt: null,
      },
    ],
  };
}

function readDb() {
  try {
    const raw = localStorage.getItem(DB_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeDb(db, required = false) {
  try {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch {
    if (required) throw new Error('Demo changes could not be saved. Check browser storage.');
  }
}

export function getTenantDb(slug) {
  const db = readDb();
  const saved = Object.hasOwn(db, slug) && db[slug];
  if (!saved || saved.tenant?.slug !== slug || !Array.isArray(saved.users) ||
      !Array.isArray(saved.roles)) {
    db[slug] = seedTenant(slug);
    writeDb(db);
  }
  // Upgrade old demo records in memory. The next explicit save persists them.
  const builtins = { 'role-admin': 'admin', 'role-manager': 'manager', 'role-viewer': 'viewer', 'role-billing': 'billing_manager' };
  for (const role of db[slug].roles) {
    role.key ??= builtins[role.id] ?? 'custom_' + role.id.replace(/[^a-z0-9_-]/g, '_').slice(0, 57);
    role.isActive ??= true;
    role.revision ??= 0;
  }
  return db[slug];
}

export function saveTenantDb(slug, data) {
  const db = readDb();
  db[slug] = data;
  writeDb(db, true);
  return data;
}

/**
 * Demo-only workspace configuration (branding, flags, plan). The live
 * GET /tenant identity response does not carry these fields.
 */
export function getDemoTenantConfig(slug) {
  const db = getTenantDb(slug);
  return {
    branding: { ...db.tenant.branding },
    featureFlags: { ...db.tenant.featureFlags },
    plan: db.tenant.plan,
    source: 'demo',
  };
}

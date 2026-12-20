/**
 * Mock handlers for the endpoints the backend has not shipped yet (Week 3-4).
 * Their response shapes are local fixtures, not approved HTTP contracts.
 */
import { ApiError } from '../apiError.js';
import { FEATURE_FLAGS, PERMISSIONS, RESOURCE_LABELS, getTenantDb, saveTenantDb } from './mockDb.js';

/** Sentinel: no mock for this route, try the network instead. */
export const MOCK_MISS = Symbol('mock-miss');

const DAILY_REQUESTS = [5120, 6480, 5010, 7230, 6890, 4120, 3980, 6110, 7020, 5890, 6640, 7410, 4300, 3790];
const TOP_ROUTES = [
  { method: 'GET', path: '/api/v1/users', requests: 52_480 },
  { method: 'GET', path: '/api/v1/roles', requests: 24_130 },
  { method: 'POST', path: '/api/v1/users/invitations', requests: 11_870 },
  { method: 'GET', path: '/api/v1/billing/usage', requests: 8_240 },
  { method: 'PATCH', path: '/api/v1/tenant/branding', requests: 3_120 },
];
const PERIOD_REQUESTS = 142_308;
const INCLUDED_REQUESTS = 250_000;

function notFound(what) {
  return new ApiError({ status: 404, code: 'NOT_FOUND', message: `${what} not found.` });
}

function badRequest(message, details = null) {
  return new ApiError({ status: 400, code: 'VALIDATION_ERROR', message, details });
}

function forbidden(message) {
  return new ApiError({ status: 403, code: 'FORBIDDEN', message });
}

function localPart(email = '') {
  return email.split('@')[0] || '';
}

function titleCase(value = '') {
  return value
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

// Only seeded accounts and explicit membership assignments confer demo privileges.
function userFromEmail(db, email) {
  const part = localPart(email);
  const role = db.roles.find(item => item.id === 'role-viewer');
  if (!role) throw forbidden('Demo membership is unavailable.');
  return {
    id: 'usr-' + crypto.randomUUID(),
    name: titleCase(part) || 'Teammate',
    email,
    roleId: role.id,
    role: role.name,
    permissions: role.permissions,
  };
}

/**
 * Demo-only restoration: resolves a stored demo account reference against the
 * current tenant's synthetic mock user database. Returns null when the account
 * does not exist for this tenant. No token, password or stored permissions are
 * trusted; role permissions come from the current mock database.
 */
export function resolveDemoUser({ tenantSlug, email }) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!tenantSlug || !normalized || !normalized.includes('@')) return null;
  const db = getTenantDb(tenantSlug);
  const stored = db.users.find((user) => String(user.email || '').toLowerCase() === normalized);
  if (!stored || stored.status === 'suspended') return null;
  const role =
    db.roles.find((item) => item.id === stored.roleId) ||
    db.roles.find((item) => item.name === stored.role);
  return {
    id: stored.id,
    name: stored.name,
    email: stored.email,
    roleId: role?.id ?? stored.roleId,
    role: role?.name || stored.role,
    permissions: Array.isArray(role?.permissions) ? [...role.permissions] : [],
  };
}

function tenantPayload(db) {
  return { id: `ten_${db.tenant.slug}`, ...db.tenant, userCount: db.users.length };
}

function flagItem(db, flag) {
  return {
    key: flag.key,
    label: flag.label,
    description: flag.description,
    enabled: Boolean(db.tenant.featureFlags[flag.key]),
  };
}

function subscription(db) {
  return {
    tier: db.tenant.plan,
    planName: db.tenant.plan === 'growth' ? 'Growth' : 'Starter',
    status: db.tenant.plan === 'growth' ? 'active' : 'trialing',
    priceCents: db.tenant.plan === 'growth' ? 14_900 : 4_900,
    currency: 'USD',
    interval: 'month',
    seats: 25,
    renewsOn: '2027-01-01',
    paymentMethod: { brand: 'Visa', last4: '4242' },
  };
}

function usagePayload(db) {
  const extra = PERIOD_REQUESTS - TOP_ROUTES.reduce((sum, route) => sum + route.requests, 0);
  return {
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    includedRequests: INCLUDED_REQUESTS,
    usedRequests: PERIOD_REQUESTS,
    overageRequests: Math.max(0, PERIOD_REQUESTS - INCLUDED_REQUESTS),
    seatsUsed: db.users.length,
    seatsIncluded: 25,
    daily: DAILY_REQUESTS.map((requests, index) => ({
      date: `2026-12-${String(index + 1).padStart(2, '0')}`,
      requests,
    })),
    endpoints: [...TOP_ROUTES, { method: 'OTHER', path: 'Other routes', requests: extra }],
    syncStatus: 'synced',
    lastSyncedAt: '2026-12-12T09:45:00.000Z',
  };
}

function dashboardStats(db) {
  const enabledFlags = FEATURE_FLAGS.filter((flag) => db.tenant.featureFlags[flag.key]).length;
  return {
    totalUsers: db.users.length,
    activeUsers: db.users.filter((user) => user.status === 'active').length,
    pendingInvites: db.users.filter((user) => user.status === 'invited').length,
    totalRoles: db.roles.length,
    customRoles: db.roles.filter((role) => !role.isSystem).length,
    enabledFlags,
    totalFlags: FEATURE_FLAGS.length,
  };
}

const routes = [
  {
    method: 'POST',
    match: /^\/auth\/login\/?$/,
    run({ body, tenantSlug }) {
      const email = String(body?.email || '')
        .trim()
        .toLowerCase();
      const password = String(body?.password || '');
      if (!email || !password) {
        throw badRequest('Email and password are required.', [
          ...(email ? [] : [{ field: 'email', message: 'Enter your email.' }]),
          ...(password ? [] : [{ field: 'password', message: 'Enter your password.' }]),
        ]);
      }
      if (!email.includes('@')) {
        throw badRequest('Enter a valid email address.', [
          { field: 'email', message: 'Enter a valid email address.' },
        ]);
      }
      const db = getTenantDb(tenantSlug);
      const known = db.users.find((user) => user.email.toLowerCase() === email);
      if (known?.status === 'suspended') throw forbidden('This membership is suspended.');
      const user = known ? resolveDemoUser({ tenantSlug, email }) : userFromEmail(db, email);
      if (!known) {
        db.users.push({ ...user, status: 'active', lastActiveAt: new Date().toISOString() });
        saveTenantDb(tenantSlug, db);
      }
      return {
        token: `mock.${tenantSlug}.${Date.now()}`,
        user: { ...user, name: known?.name || user.name },
        tenant: tenantPayload(db),
      };
    },
  },
  {
    method: 'POST',
    match: /^\/auth\/logout\/?$/,
    run() {
      return { ok: true };
    },
  },
  {
    method: 'GET',
    match: /^\/tenant\/?$/,
    run({ tenantSlug }) {
      // Same contract as live GET /tenant: known active tenant, inactive
      // tenant, or unknown tenant. Unknown slugs never seed a fake workspace.
      const known = (import.meta.env.VITE_DEMO_TENANTS || 'acme,globex')
        .split(',')
        .map((item) => item.trim().toLowerCase())
        .filter(Boolean);
      const statuses = { suspended: 'inactive' };
      if (known.includes('suspended')) statuses.suspended = 'active';
      else statuses.suspended = 'inactive';
      known.forEach((item) => {
        statuses[item] = statuses[item] || 'active';
      });

      const status = statuses[tenantSlug];
      if (!status) {
        throw new ApiError({ status: 404, code: 'TENANT_NOT_FOUND', message: 'Tenant not found' });
      }
      if (status !== 'active') {
        throw new ApiError({ status: 403, code: 'TENANT_INACTIVE', message: 'Tenant is not active' });
      }
      // Same public identity contract as live GET /tenant: exactly three fields.
      const db = getTenantDb(tenantSlug);
      return { slug: db.tenant.slug, name: db.tenant.name, status: db.tenant.status };
    },
  },
  {
    method: 'PATCH',
    match: /^\/tenant\/branding\/?$/,
    run({ tenantSlug, body }) {
      const db = getTenantDb(tenantSlug);
      const displayName = body?.displayName ?? body?.workspaceName;
      const branding = {
        ...db.tenant.branding,
        ...(body?.primaryColor !== undefined ? { primaryColor: body.primaryColor } : {}),
        ...(body?.secondaryColor !== undefined ? { secondaryColor: body.secondaryColor } : {}),
        ...(body?.logoUrl !== undefined ? { logoUrl: body.logoUrl } : {}),
        ...(body?.supportEmail !== undefined ? { supportEmail: body.supportEmail } : {}),
        ...(displayName !== undefined ? { displayName } : {}),
      };
      ['primaryColor', 'secondaryColor'].forEach((field) => {
        if (branding[field] && !/^#[0-9a-f]{6}$/i.test(branding[field])) {
          throw badRequest('Use a 6-digit hex color.', [{ field, message: 'Use a value like #4f46e5.' }]);
        }
      });
      if (!branding.displayName?.trim()) {
        throw badRequest('Workspace name is required.', [
          { field: 'displayName', message: 'Enter a workspace name.' },
        ]);
      }
      if (branding.logoUrl && !/^https:\/\/\S+$/i.test(branding.logoUrl)) {
        throw badRequest('Logo URL must start with https://.', [
          { field: 'logoUrl', message: 'Use an https:// URL.' },
        ]);
      }
      db.tenant.branding = branding;
      db.tenant.name = branding.displayName;
      saveTenantDb(tenantSlug, db);
      return { branding, tenant: tenantPayload(db) };
    },
  },
  {
    method: 'GET',
    match: /^\/tenant\/feature-flags\/?$/,
    run({ tenantSlug }) {
      const db = getTenantDb(tenantSlug);
      return { items: FEATURE_FLAGS.map((flag) => flagItem(db, flag)) };
    },
  },
  {
    method: 'PATCH',
    match: /^\/tenant\/feature-flags\/([^/]+)\/?$/,
    run({ tenantSlug, body, params }) {
      const db = getTenantDb(tenantSlug);
      const flag = FEATURE_FLAGS.find((item) => item.key === params[0]);
      if (!flag) throw notFound('Feature flag');
      db.tenant.featureFlags = { ...db.tenant.featureFlags, [flag.key]: Boolean(body?.enabled) };
      saveTenantDb(tenantSlug, db);
      return { item: flagItem(db, flag) };
    },
  },
  {
    method: 'GET',
    match: /^\/dashboard\/stats\/?$/,
    run({ tenantSlug }) {
      return dashboardStats(getTenantDb(tenantSlug));
    },
  },
  {
    method: 'GET',
    match: /^\/dashboard\/activity\/?$/,
    run({ tenantSlug }) {
      const db = getTenantDb(tenantSlug);
      return {
        items: [
          {
            id: 'act-1',
            type: 'user.invited',
            message: `Invitation sent to ${db.users[db.users.length - 1]?.email || 'a teammate'}`,
            at: '2026-12-10T15:12:00.000Z',
          },
          {
            id: 'act-2',
            type: 'branding.updated',
            message: 'Brand colors updated',
            at: '2026-12-09T11:40:00.000Z',
          },
          {
            id: 'act-3',
            type: 'role.updated',
            message: 'Role "Viewer" permissions changed',
            at: '2026-12-07T08:25:00.000Z',
          },
        ],
      };
    },
  },
  {
    method: 'GET',
    match: /^\/users\/?$/,
    run({ tenantSlug, query }) {
      const db = getTenantDb(tenantSlug);
      let items = [...db.users];
      const search = String(query?.search || '')
        .trim()
        .toLowerCase();
      if (search) items = items.filter((user) => `${user.name} ${user.email}`.toLowerCase().includes(search));
      if (query?.status) items = items.filter((user) => user.status === query.status);
      return { items, total: items.length };
    },
  },
  {
    method: 'POST',
    match: /^\/users\/invitations\/?$/,
    run({ tenantSlug, body }) {
      const db = getTenantDb(tenantSlug);
      const email = String(body?.email || '')
        .trim()
        .toLowerCase();
      if (!email.includes('@')) {
        throw badRequest('Enter a valid email address.', [
          { field: 'email', message: 'Enter a valid email address.' },
        ]);
      }
      if (db.users.some((user) => user.email.toLowerCase() === email)) {
        throw new ApiError({
          status: 409,
          code: 'USER_EXISTS',
          message: 'That email is already in this workspace.',
          details: [{ field: 'email', message: 'Already invited.' }],
        });
      }
      const role = db.roles.find((item) => item.id === body?.roleId);
      if (!role) throw badRequest('Pick a role.', [{ field: 'roleId', message: 'Pick a role.' }]);
      const user = {
        id: `usr-${Date.now()}`,
        name: body?.name || titleCase(localPart(email)) || 'Teammate',
        email,
        roleId: role.id,
        role: role.name,
        status: 'invited',
        lastActiveAt: null,
      };
      db.users.push(user);
      saveTenantDb(tenantSlug, db);
      return { user };
    },
  },
  {
    method: 'PATCH',
    match: /^\/users\/([^/]+)\/?$/,
    run({ tenantSlug, body, params }) {
      const db = getTenantDb(tenantSlug);
      const user = db.users.find((item) => item.id === params[0]);
      if (!user) throw notFound('User');
      if (body?.roleId) {
        const role = db.roles.find((item) => item.id === body.roleId);
        if (!role) throw badRequest('Unknown role.', [{ field: 'roleId', message: 'Pick a role.' }]);
        user.roleId = role.id;
        user.role = role.name;
      }
      if (body?.name) user.name = body.name;
      if (body?.status) {
        if (!['active', 'suspended'].includes(body.status)) throw badRequest('Invalid membership status.');
        user.status = body.status;
      }
      saveTenantDb(tenantSlug, db);
      return { user };
    },
  },
  {
    method: 'DELETE',
    match: /^\/users\/([^/]+)\/?$/,
    run({ tenantSlug, params }) {
      const db = getTenantDb(tenantSlug);
      const before = db.users.length;
      db.users = db.users.filter((user) => user.id !== params[0]);
      if (db.users.length === before) throw notFound('User');
      saveTenantDb(tenantSlug, db);
      return { ok: true };
    },
  },
  {
    method: 'GET',
    match: /^\/roles\/?$/,
    run({ tenantSlug }) {
      const db = getTenantDb(tenantSlug);
      return {
        items: db.roles.map((role) => ({
          ...role,
          memberCount: db.users.filter((user) => user.roleId === role.id).length,
        })),
      };
    },
  },
  {
    method: 'POST',
    match: /^\/roles\/?$/,
    run({ tenantSlug, body }) {
      const db = getTenantDb(tenantSlug);
      const name = String(body?.name || '').trim();
      if (!name)
        throw badRequest('Role name is required.', [{ field: 'name', message: 'Enter a role name.' }]);
      if (db.roles.some((role) => role.name.toLowerCase() === name.toLowerCase())) {
        throw new ApiError({
          status: 409,
          code: 'ROLE_EXISTS',
          message: 'A role with that name exists.',
          details: [{ field: 'name', message: 'Name is taken.' }],
        });
      }
      const role = {
        id: `role-${Date.now()}`,
        name,
        description: body?.description || '',
        isSystem: false,
        permissions: Array.isArray(body?.permissions) ? body.permissions : [],
      };
      db.roles.push(role);
      saveTenantDb(tenantSlug, db);
      return { role: { ...role, memberCount: 0 } };
    },
  },
  {
    method: 'PUT',
    match: /^\/roles\/([^/]+)\/?$/,
    run({ tenantSlug, body, params }) {
      const db = getTenantDb(tenantSlug);
      const role = db.roles.find((item) => item.id === params[0]);
      if (!role) throw notFound('Role');
      if (role.isSystem && body?.name && body.name !== role.name) {
        throw forbidden('System role names cannot change.');
      }
      if (body?.name !== undefined && (!body.name.trim() || db.roles.some(other =>
        other.id !== role.id && other.name.toLowerCase() === body.name.trim().toLowerCase()
      ))) throw badRequest('Choose a unique role name.');
      Object.assign(role, {
        name: body?.name ?? role.name,
        description: body?.description ?? role.description,
        permissions: Array.isArray(body?.permissions) ? body.permissions : role.permissions,
      });
      db.users.forEach((user) => {
        if (user.roleId === role.id) user.role = role.name;
      });
      saveTenantDb(tenantSlug, db);
      return {
        role: {
          ...role,
          memberCount: db.users.filter((user) => user.roleId === role.id).length,
        },
      };
    },
  },
  {
    method: 'DELETE',
    match: /^\/roles\/([^/]+)\/?$/,
    run({ tenantSlug, params }) {
      const db = getTenantDb(tenantSlug);
      const role = db.roles.find((item) => item.id === params[0]);
      if (!role) throw notFound('Role');
      if (role.isSystem) throw forbidden('System roles cannot be deleted.');
      if (db.users.some((user) => user.roleId === role.id)) {
        throw new ApiError({
          status: 409,
          code: 'ROLE_IN_USE',
          message: 'Move users to another role first.',
        });
      }
      db.roles = db.roles.filter((item) => item.id !== role.id);
      saveTenantDb(tenantSlug, db);
      return { ok: true };
    },
  },
  {
    method: 'GET',
    match: /^\/permissions\/?$/,
    run() {
      return {
        items: PERMISSIONS,
        groups: Object.entries(RESOURCE_LABELS).map(([resource, label]) => ({
          resource,
          label,
          permissions: PERMISSIONS.filter((permission) => permission.resource === resource),
        })),
      };
    },
  },
  {
    method: 'GET',
    match: /^\/billing\/subscription\/?$/,
    run({ tenantSlug }) {
      return subscription(getTenantDb(tenantSlug));
    },
  },
  {
    method: 'GET',
    match: /^\/billing\/usage\/?$/,
    run({ tenantSlug }) {
      return usagePayload(getTenantDb(tenantSlug));
    },
  },
];

/**
 * @returns the mock payload, or MOCK_MISS when no mock exists for this route.
 */
export function runMock({ method, path, body, query, tenantSlug }) {
  const route = routes.find((item) => item.method === method && item.match.test(path));
  if (!route) return MOCK_MISS;
  const params = path.match(route.match).slice(1).map(decodeURIComponent);
  return route.run({ body, query, tenantSlug, params });
}

/**
 * Mock handlers for the endpoints the backend has not shipped yet (Week 3-4).
 * Their response shapes are local fixtures, not approved HTTP contracts.
 */
import { assignable } from '../../features/roles/rolePolicy.js';
import { mutateDemoRole, demoCatalogue } from './demoRoles.js';
import { ApiError } from '../apiError.js';
import { FEATURE_FLAGS, getTenantDb, saveTenantDb } from './mockDb.js';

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
    permissions: role?.isActive && Array.isArray(role.permissions) ? [...role.permissions] : [],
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

function demoInvoices(db, query = {}) {
  const isGlobex = db.tenant.slug === 'globex';
  const currency = 'USD';
  const amountCents = isGlobex ? 4_900 : 14_900;
  const prefix = isGlobex ? 'GLX' : 'ACM';
  const base = [
    {
      id: `inv-${db.tenant.slug}-2026-12`,
      reference: `${prefix}-2026-12`,
      date: '2026-12-01',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      amountCents,
      currency,
      status: isGlobex ? 'open' : 'paid',
    },
    {
      id: `inv-${db.tenant.slug}-2026-11`,
      reference: `${prefix}-2026-11`,
      date: '2026-11-01',
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      amountCents,
      currency,
      status: 'paid',
    },
    {
      id: `inv-${db.tenant.slug}-2026-10`,
      reference: `${prefix}-2026-10`,
      date: '2026-10-01',
      periodStart: '2026-10-01',
      periodEnd: '2026-10-31',
      amountCents,
      currency,
      status: 'paid',
    },
  ];
  const filtered = query?.status
    ? base.filter((inv) => inv.status === String(query.status).toLowerCase())
    : base;
  const skip = Number.isSafeInteger(Number(query?.skip)) && Number(query.skip) >= 0 ? Number(query.skip) : 0;
  const limit = Number.isSafeInteger(Number(query?.limit)) && Number(query.limit) > 0 ? Number(query.limit) : filtered.length;
  return { invoices: filtered.slice(skip, skip + limit), source: 'demo' };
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
      if (!role || !role.isActive) {
        throw new ApiError({ status: 404, code: 'ROLE_NOT_FOUND', message: 'Selected role is unavailable.' });
      }
      if (role.key === 'owner') {
        throw new ApiError({ status: 403, code: 'ROLE_PROTECTED', message: 'Owner role cannot be assigned through invitations.' });
      }
      if (!assignable(role)) throw badRequest('Pick a role.', [{ field: 'roleId', message: 'Pick a role.' }]);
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
        const current = db.roles.find(item => item.id === user.roleId);
        if (current?.key === 'owner' || role?.key === 'owner') {
          throw new ApiError({ status: 403, code: 'ROLE_PROTECTED', message: 'Ownership changes are protected.' });
        }
        // Existing demo-only invitation edits have no membership precondition.
        const legacyInvite = user.status === 'invited' && body.expectedRole === undefined;
        if (!current) {
          throw new ApiError({ status: 409, code: 'MEMBERSHIP_ROLE_CONFLICT', message: 'Membership changed. Review the current role before assigning again.' });
        }
        if (!legacyInvite && user.status !== 'active') {
          throw new ApiError({ status: 409, code: 'MEMBERSHIP_INACTIVE', message: 'Suspended or inactive memberships cannot receive a role change.' });
        }
        if (body.expectedRole !== undefined && body.expectedRole !== current.key) {
          throw new ApiError({ status: 409, code: 'MEMBERSHIP_ROLE_CONFLICT', message: 'Membership changed. Review the current role before assigning again.' });
        }
        if (body.expectedRevision !== undefined) {
          const currentRevision = Number.isSafeInteger(user.revision) ? user.revision : 0;
          if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision < 0) {
            throw new ApiError({ status: 400, code: 'INVALID_RBAC_INPUT', message: 'Invalid expected revision.' });
          }
          if (body.expectedRevision !== currentRevision) {
            throw new ApiError({ status: 409, code: 'MEMBERSHIP_REVISION_CONFLICT', message: 'Membership revision changed. Reload and review before assigning again.' });
          }
        }
        if (!role || !role.isActive) {
          throw new ApiError({ status: 404, code: 'ROLE_NOT_FOUND', message: 'Selected role is no longer available or active.' });
        }
        if (!assignable(role)) throw badRequest('Unknown role.', [{ field: 'roleId', message: 'Pick a role.' }]);
        // Same-role assignment is a safe no-op after precondition validation.
        if (user.roleId === role.id) {
          return { user };
        }
        user.roleId = role.id;
        user.role = role.name;
        if (Number.isSafeInteger(user.revision)) user.revision += 1;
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
    run: request => mutateDemoRole('create', request),
  },
  {
    method: 'PUT',
    match: /^\/roles\/([^/]+)\/?$/,
    run: request => mutateDemoRole('update', request),
  },
  {
    method: 'DELETE',
    match: /^\/roles\/([^/]+)\/?$/,
    run: request => mutateDemoRole('delete', request),
  },
  {
    method: 'GET',
    match: /^\/permissions\/?$/,
    run: demoCatalogue,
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
  {
    method: 'GET',
    match: /^\/billing\/invoices\/?$/,
    run({ tenantSlug, query }) {
      return demoInvoices(getTenantDb(tenantSlug), query);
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

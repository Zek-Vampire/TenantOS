/**
 * Mock handlers for endpoints the backend has not shipped yet (Week 2-4).
 * Same response bodies as the real services are expected to return once they
 * are live. Return MOCK_MISS to let apiClient try the network instead.
 */
import { ApiError } from '../apiError.js';
import { PERMISSIONS, getTenantDb, resetTenantDb, saveTenantDb } from './mockDb.js';

export const MOCK_MISS = Symbol('mock-miss');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function notFound(what = 'Item') {
  return new ApiError({ status: 404, code: 'NOT_FOUND', message: `${what} not found.` });
}

function badRequest(message, details = null) {
  return new ApiError({ status: 400, code: 'VALIDATION_ERROR', message, details });
}

function localPart(email = '') {
  return email.split('@')[0] || '';
}

function roleForKey(db, roleId) {
  return db.roles.find((role) => role.id === roleId);
}

function buildUser(db, email) {
  const part = localPart(email).toLowerCase();
  const roleId = part.includes('admin') || part.includes('owner') ? 'role-owner' : part.includes('billing') ? 'role-billing' : 'role-member';
  const role = roleForKey(db, roleId);
  const name = part ? part[0].toUpperCase() + part.slice(1) : 'Teammate';
  return {
    id: `usr-${part || 'demo'}`,
    name,
    email,
    roleId,
    role: role?.name || 'Member',
    permissions: role?.permissions || [],
  };
}

function dashboardStats(db) {
  const activeUsers = db.users.filter((u) => u.status === 'active').length;
  const pendingInvites = db.users.filter((u) => u.status === 'invited').length;
  return {
    totalUsers: db.users.length,
    activeUsers,
    pendingInvites,
    roles: db.roles.length,
    storageUsedGb: Number((12.6 + db.users.length * 0.4).toFixed(1)),
    apiCalls30d: 142_308,
    monthlySpendCents: db.tenant.plan === 'growth' ? 14900 : 4900,
    currency: 'USD',
    usersChangePct: 8.4,
    apiCallsChangePct: -3.1,
  };
}

function usage(db) {
  const seatsUsed = db.users.length;
  return {
    plan: db.tenant.plan,
    planName: db.tenant.plan === 'growth' ? 'Growth' : 'Starter',
    renewsOn: '2027-01-01',
    seats: { used: seatsUsed, limit: 25 },
    storage: { usedGb: Number((12.6 + seatsUsed * 0.4).toFixed(1)), limitGb: 50 },
    apiCalls: { used: 142_308, limit: 250_000 },
    monthlySpendCents: db.tenant.plan === 'growth' ? 14900 : 4900,
    currency: 'USD',
  };
}

function tenantPayload(db) {
  return {
    id: `ten_${db.tenant.slug}`,
    ...db.tenant,
    userCount: db.users.length,
  };
}

const routes = [
  {
    method: 'POST',
    match: /^\/auth\/login\/?$/,
    async run({ body, tenantSlug }) {
      await sleep(320);
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!email || !password) {
        throw badRequest('Email and password are required.', [
          ...(email ? [] : [{ field: 'email', message: 'Enter your email.' }]),
          ...(password ? [] : [{ field: 'password', message: 'Enter your password.' }]),
        ]);
      }
      if (!email.includes('@')) {
        throw badRequest('Enter a valid email address.', [{ field: 'email', message: 'Enter a valid email address.' }]);
      }
      const db = getTenantDb(tenantSlug);
      const user = buildUser(db, email);
      const known = db.users.find((u) => u.email.toLowerCase() === email);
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
    method: 'GET',
    match: /^\/auth\/me\/?$/,
    run({ tenantSlug, session }) {
      if (!session?.email) throw new ApiError({ status: 401, code: 'UNAUTHORIZED', message: 'Not signed in.' });
      const db = getTenantDb(tenantSlug);
      const user = buildUser(db, session.email);
      const known = db.users.find((u) => u.email.toLowerCase() === session.email);
      return { user: { ...user, name: known?.name || user.name }, tenant: tenantPayload(db) };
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
      return tenantPayload(getTenantDb(tenantSlug));
    },
  },
  {
    method: 'PATCH',
    match: /^\/tenant\/branding\/?$/,
    async run({ tenantSlug, body }) {
      await sleep(260);
      const db = getTenantDb(tenantSlug);
      const next = { ...db.tenant.branding, ...body };
      if (next.primaryColor && !/^#[0-9a-f]{6}$/i.test(next.primaryColor)) {
        throw badRequest('Use a 6-digit hex color.', [{ field: 'primaryColor', message: 'Use a value like #4f46e5.' }]);
      }
      db.tenant.branding = next;
      db.tenant.name = next.displayName || db.tenant.name;
      saveTenantDb(tenantSlug, db);
      return { branding: next, tenant: tenantPayload(db) };
    },
  },
  {
    method: 'PATCH',
    match: /^\/tenant\/feature-flags\/?$/,
    async run({ tenantSlug, body }) {
      await sleep(200);
      const db = getTenantDb(tenantSlug);
      db.tenant.featureFlags = { ...db.tenant.featureFlags, ...body };
      saveTenantDb(tenantSlug, db);
      return { featureFlags: db.tenant.featureFlags };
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
          { id: 'act-1', type: 'user.invited', message: `Invitation sent to ${db.users[db.users.length - 1]?.email || 'a teammate'}`, at: '2026-12-10T15:12:00.000Z' },
          { id: 'act-2', type: 'branding.updated', message: 'Brand colors updated', at: '2026-12-09T11:40:00.000Z' },
          { id: 'act-3', type: 'role.updated', message: 'Role "Member" permissions changed', at: '2026-12-07T08:25:00.000Z' },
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
      const search = String(query?.search || '').trim().toLowerCase();
      if (search) {
        items = items.filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(search));
      }
      if (query?.status) items = items.filter((u) => u.status === query.status);
      return { items, total: items.length };
    },
  },
  {
    method: 'POST',
    match: /^\/users\/invitations\/?$/,
    async run({ tenantSlug, body }) {
      await sleep(300);
      const db = getTenantDb(tenantSlug);
      const email = String(body?.email || '').trim().toLowerCase();
      if (!email.includes('@')) {
        throw badRequest('Enter a valid email address.', [{ field: 'email', message: 'Enter a valid email address.' }]);
      }
      if (db.users.some((u) => u.email.toLowerCase() === email)) {
        throw new ApiError({
          status: 409,
          code: 'USER_EXISTS',
          message: 'That email is already in this workspace.',
          details: [{ field: 'email', message: 'Already invited.' }],
        });
      }
      const role = roleForKey(db, body?.roleId) || roleForKey(db, 'role-member');
      const user = {
        id: `usr-${Date.now()}`,
        name: body?.name || titleCaseFromEmail(email),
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
    async run({ tenantSlug, body, params }) {
      await sleep(200);
      const db = getTenantDb(tenantSlug);
      const user = db.users.find((u) => u.id === params[0]);
      if (!user) throw notFound('User');
      if (body?.roleId) {
        const role = roleForKey(db, body.roleId);
        if (!role) throw badRequest('Unknown role.', [{ field: 'roleId', message: 'Pick a role.' }]);
        user.roleId = role.id;
        user.role = role.name;
      }
      if (body?.name) user.name = body.name;
      if (body?.status) user.status = body.status;
      saveTenantDb(tenantSlug, db);
      return { user };
    },
  },
  {
    method: 'DELETE',
    match: /^\/users\/([^/]+)\/?$/,
    async run({ tenantSlug, params }) {
      await sleep(200);
      const db = getTenantDb(tenantSlug);
      const before = db.users.length;
      db.users = db.users.filter((u) => u.id !== params[0]);
      if (db.users.length === before) throw notFound('User');
      saveTenantDb(tenantSlug, db);
      return { ok: true };
    },
  },
  {
    method: 'GET',
    match: /^\/roles\/?$/,
    run({ tenantSlug }) {
      return { items: getTenantDb(tenantSlug).roles };
    },
  },
  {
    method: 'POST',
    match: /^\/roles\/?$/,
    async run({ tenantSlug, body }) {
      await sleep(240);
      const db = getTenantDb(tenantSlug);
      const name = String(body?.name || '').trim();
      if (!name) throw badRequest('Role name is required.', [{ field: 'name', message: 'Enter a role name.' }]);
      if (db.roles.some((r) => r.name.toLowerCase() === name.toLowerCase())) {
        throw new ApiError({ status: 409, code: 'ROLE_EXISTS', message: 'A role with that name exists.', details: [{ field: 'name', message: 'Name is taken.' }] });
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
      return { role };
    },
  },
  {
    method: 'PUT',
    match: /^\/roles\/([^/]+)\/?$/,
    async run({ tenantSlug, body, params }) {
      await sleep(240);
      const db = getTenantDb(tenantSlug);
      const role = db.roles.find((r) => r.id === params[0]);
      if (!role) throw notFound('Role');
      if (role.isSystem && body?.name && body.name !== role.name) {
        throw new ApiError({ status: 403, code: 'FORBIDDEN', message: 'System role names cannot change.' });
      }
      Object.assign(role, {
        name: body?.name ?? role.name,
        description: body?.description ?? role.description,
        permissions: Array.isArray(body?.permissions) ? body.permissions : role.permissions,
      });
      if (role.isSystem) {
        db.users.forEach((u) => {
          if (u.roleId === role.id) u.role = role.name;
        });
      }
      saveTenantDb(tenantSlug, db);
      return { role };
    },
  },
  {
    method: 'DELETE',
    match: /^\/roles\/([^/]+)\/?$/,
    async run({ tenantSlug, params }) {
      await sleep(200);
      const db = getTenantDb(tenantSlug);
      const role = db.roles.find((r) => r.id === params[0]);
      if (!role) throw notFound('Role');
      if (role.isSystem) throw new ApiError({ status: 403, code: 'FORBIDDEN', message: 'System roles cannot be deleted.' });
      if (db.users.some((u) => u.roleId === role.id)) {
        throw new ApiError({ status: 409, code: 'ROLE_IN_USE', message: 'Move users to another role first.' });
      }
      db.roles = db.roles.filter((r) => r.id !== role.id);
      saveTenantDb(tenantSlug, db);
      return { ok: true };
    },
  },
  {
    method: 'GET',
    match: /^\/permissions\/?$/,
    run() {
      const groups = {};
      PERMISSIONS.forEach((p) => {
        groups[p.group] = groups[p.group] || [];
        groups[p.group].push(p);
      });
      return { items: PERMISSIONS, groups };
    },
  },
  {
    method: 'GET',
    match: /^\/billing\/usage\/?$/,
    run({ tenantSlug }) {
      return usage(getTenantDb(tenantSlug));
    },
  },
  {
    method: 'GET',
    match: /^\/billing\/invoices\/?$/,
    run({ tenantSlug }) {
      return { items: getTenantDb(tenantSlug).invoices };
    },
  },
  {
    method: 'POST',
    match: /^\/_mock\/reset\/?$/,
    run({ tenantSlug }) {
      resetTenantDb(tenantSlug);
      return { ok: true };
    },
  },
];

function titleCaseFromEmail(email) {
  const part = localPart(email).replace(/[._-]+/g, ' ');
  return part.replace(/\b\w/g, (c) => c.toUpperCase()) || 'Teammate';
}

/**
 * @returns {Promise<any>|typeof MOCK_MISS} mock payload, or MOCK_MISS when no
 * mock exists for this route.
 */
export async function runMock({ method, path, body, query, tenantSlug, session }) {
  const route = routes.find((r) => r.method === method && r.match.test(path));
  if (!route) return MOCK_MISS;
  const params = path.match(route.match).slice(1).map(decodeURIComponent);
  const data = await route.run({ body, query, tenantSlug, session, params });
  return { ...data, __mock: true };
}

export function hasMock(method, path) {
  return routes.some((r) => r.method === method && r.match.test(path));
}

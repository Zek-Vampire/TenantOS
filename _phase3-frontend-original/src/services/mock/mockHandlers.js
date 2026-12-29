const mockHandlers = {
  '/auth/login': (body) => {
    const { email } = body || {};
    const user = demoUsers.find(u => u.email === email);
    if (!user) throw new Error('Invalid credentials');
    return { user };
  },
  '/auth/logout': () => ({ loggedOut: true }),
  '/auth/me': () => {
    const user = demoUsers[0];
    return { user };
  },
  '/auth/refresh': () => ({ accessToken: 'demo-token', expiresIn: 3600 }),
  '/tenant': () => ({ slug: 'acme', name: 'Acme Corp', status: 'active' }),
  '/tenant/branding': () => ({ logoUrl: null, primaryColor: '#2563eb' }),
  '/tenant/feature-flags': () => ({}),
  '/dashboard/stats': () => ({ totalUsers: 4, activeRoles: 4, pendingInvites: 0 }),
  '/dashboard/activity': () => ([]),
  '/users': () => ({ users: demoUsers }),
  '/users/invitations': () => ({}),
  '/users/:id': (id) => ({ id, email: `user${id}@acme.local`, role: 'member' }),
  '/roles': () => ({ roles: demoRoles }),
  '/roles/:id': (id) => ({ role: demoRoles.find(r => r.id === id) || null }),
  '/permissions': () => ({ permissions: demoPermissions }),
  '/billing/subscription': () => ({ tier: 'starter', status: 'active' }),
  '/billing/usage': () => ({ used: 120, limit: 1000 }),
};

export const mockHandlers = mockHandlers;
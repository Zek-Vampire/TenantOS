// Local presentation only. An approved live permission source is still pending.
export const routePermissions = Object.freeze({
  '/users': 'users.read',
  '/roles': 'roles.read',
  '/settings': 'branding.update',
  '/billing': 'billing.read',
});

export function hasPermission(user, permission, demo = false) {
  if (permission == null) return true;
  return Boolean(demo && permission && typeof permission === 'string' &&
    Array.isArray(user?.permissions) && user.permissions.includes(permission));
}

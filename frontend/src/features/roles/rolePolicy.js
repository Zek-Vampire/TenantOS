// Design reference only. No live authority comes from this table.
export const catalogue = Object.freeze([
  'users.read', 'users.invite', 'users.update', 'users.remove',
  'roles.read', 'roles.create', 'roles.update', 'roles.delete', 'roles.assign',
  'projects.read', 'projects.create', 'projects.update', 'projects.delete',
  'branding.read', 'branding.update', 'billing.read', 'billing.update',
  'audit_logs.read', 'tenant_settings.read', 'tenant_settings.update',
]);

export const seed = Object.freeze({
  owner: catalogue,
  admin: catalogue,
  manager: Object.freeze(['users.read', 'roles.read', 'projects.read', 'projects.create', 'projects.update', 'tenant_settings.read']),
  viewer: Object.freeze(['users.read', 'roles.read', 'projects.read', 'tenant_settings.read']),
  member: Object.freeze([]),
});

export const validRevision = n => Number.isSafeInteger(n) && n >= 0;
export const protectedRole = role => Boolean(role?.isSystem || Object.hasOwn(seed, role?.key));
export const assignable = role => Boolean(role && role.isActive === true && role.key && role.key !== 'owner');

export function keyError(key) {
  if (typeof key !== 'string' || !/^[a-z][a-z0-9_-]{0,63}$/.test(key))
    return 'Start with a lowercase letter. Use 1–64 lowercase letters, digits, underscores or hyphens.';
  if (Object.hasOwn(seed, key)) return 'This key belongs to a protected system role.';
}

export function nameError(name) {
  if (typeof name !== 'string' || !name.trim()) return 'Enter a role name.';
  if (/[\x00-\x1f\x7f]/.test(name)) return 'Remove control characters from the role name.';
  if (Object.hasOwn(seed, name.trim().normalize('NFKC').toLowerCase()))
    return 'Choose a unique role name outside the protected system names.';
}

export function roleActions(can, demo, enabled) {
  const read = demo && can('roles.read');
  const legacy = demo && can('roles.manage');
  const write = action => Boolean(read && enabled && (legacy || can(action)));
  return {
    read, create: write('roles.create'), update: write('roles.update'),
    delete: write('roles.delete'), assign: demo && can('roles.assign'),
    // Explicit demo delegation only. An update grant alone cannot delegate.
    grants: write('roles.update') && legacy,
  };
}

export const messages = {
  INVALID_RBAC_INPUT: 'Check the role fields and permission selection.',
  PERMISSION_DENIED: 'You no longer have access to this action.',
  ROLE_PROTECTED: 'Protected roles cannot be changed here.',
  ROLE_NOT_FOUND: 'This role is no longer available. Reload the role list.',
  ROLE_IN_USE: 'This role is still assigned. Move all members, including suspended members, before deleting it.',
  ROLE_REVISION_CONFLICT: 'This role changed. Your draft is preserved. Load the latest role and review before retrying.',
  DUPLICATE_RECORD: 'This key or name is taken. Deleted keys remain reserved.',
  DATABASE_OPERATION_FAILED: 'The role could not be saved. Check the current state before trying again.',
};

export function roleMessage(error) {
  return Object.hasOwn(messages, error?.code) ? messages[error.code] : messages.DATABASE_OPERATION_FAILED;
}

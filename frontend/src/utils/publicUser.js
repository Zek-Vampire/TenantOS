/**
 * Safe display helpers for the minimal public user:
 *   { id, email, role }
 *
 * name, permissions and avatar may be absent. These helpers never grant
 * permissions and never render undefined or null.
 */
function cleanString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

export function displayName(user) {
  const name = cleanString(user?.name);
  if (name) return name;
  const email = cleanString(user?.email);
  if (email) return email.split('@')[0] || email;
  return 'Signed-in user';
}

export function displayRole(user) {
  return cleanString(user?.role) || 'Member';
}

export function userInitials(user) {
  const name = cleanString(user?.name);
  const email = cleanString(user?.email).split('@')[0];
  const source = name || email;
  const parts = source
    .split(/[\s._-]+/)
    .filter(Boolean)
    .slice(0, 2);
  return parts.map((part) => part[0].toUpperCase()).join('') || 'U';
}

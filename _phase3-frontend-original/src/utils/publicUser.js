export function publicUser(value) {
  if (!value || typeof value !== 'object') return null;
  return {
    id: value.id || '',
    email: value.email || '',
    role: value.role || '',
    name: value.name || ''
  };
}
export function returnPath(pathname) {
  if (!pathname) return '/dashboard';
  const allowed = ['/dashboard', '/users', '/roles', '/settings', '/billing'];
  if (allowed.includes(pathname)) return pathname;
  return '/dashboard';
}
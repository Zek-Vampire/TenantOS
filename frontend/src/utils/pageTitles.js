export const TITLES = {
  '/login': 'Sign in',
  '/dashboard': 'Dashboard',
  '/users': 'Users',
  '/roles': 'Roles & permissions',
  '/settings': 'Branding & features',
  '/billing': 'Billing & usage',
};

export function pageTitle(path, workspace) {
  const label = TITLES[path];
  return [label, workspace, 'TenantOS'].filter(Boolean).join(' · ');
}

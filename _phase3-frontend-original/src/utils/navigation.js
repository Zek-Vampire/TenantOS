export function navigation(slug) {
  return [
    { to: '/dashboard', label: 'Dashboard', icon: 'grid' },
    { to: '/users', label: 'Users', icon: 'users' },
    { to: '/roles', label: 'Roles', icon: 'shield' },
    { to: '/settings', label: 'Branding', icon: 'palette' },
    { to: '/billing', label: 'Billing', icon: 'creditCard' },
  ];
}
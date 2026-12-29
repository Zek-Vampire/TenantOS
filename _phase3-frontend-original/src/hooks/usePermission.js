export function usePermission(permission) {
  const { can } = useAuthContext();
  return can(permission);
}

export function useTenant() {
  return useTenantContext();
}
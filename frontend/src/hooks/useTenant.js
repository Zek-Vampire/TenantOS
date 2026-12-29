import { useTenantContext } from '../contexts/TenantContext.jsx';

/** Current tenant slug, profile, branding and feature flags. */
export function useTenant() {
  return useTenantContext();
}

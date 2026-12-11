import { useAuthContext } from '../contexts/AuthContext.jsx';

/** Permission check against the signed-in user, e.g. usePermission('users.invite'). */
export function usePermission(permission) {
  const { can } = useAuthContext();
  return can(permission);
}

export function usePermissions() {
  const { can, permissions } = useAuthContext();
  return { can, permissions };
}

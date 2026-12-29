import { useState, useEffect } from 'react';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { useTenantAuth } from '../../../hooks/useTenantAuth.jsx';

export function PermissionsPage() {
  const { can, isLoading: permLoading } = useTenantAuth();
  const [permissions, setPermissions] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadPermissions();
  }, []);

  const loadPermissions = async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.rbac.permissions, { tenantSlug: TENANT_ID });
      setPermissions(result.data?.permissions || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (permLoading || isLoading) {
    return <div className="page">Loading...</div>;
  }

  if (!can('roles.manage')) {
    return (
      <div className="page">
        <h1>Not Authorized</h1>
        <p>You do not have permission to manage permissions.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Permissions</h1>
      {error && <div className="error" role="alert">{error}</div>}
      <p>
        The following {permissions.length} permissions are defined in the system.
        Assign them to roles through the Roles page.
      </p>
      <table className="permission-table">
        <thead>
          <tr>
            <th>Key</th>
            <th>Resource</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {permissions.map((p) => (
            <tr key={p.key}>
              <td>{p.key}</td>
              <td>{p.resource}</td>
              <td>{p.action}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
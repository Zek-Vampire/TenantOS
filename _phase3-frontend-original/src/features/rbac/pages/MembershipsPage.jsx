import { useState, useEffect } from 'react';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { useTenantAuth } from '../../../hooks/useTenantAuth.jsx';

export function MembershipsPage() {
  const { can, isLoading: permLoading } = useTenantAuth();
  const [members, setMembers] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadMembers();
  }, []);

  const loadMembers = async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.rbac.memberships, { tenantSlug: TENANT_ID });
      setMembers(result.data?.memberships || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRoleChange = async (userId, newRole) => {
    setError(null);
    try {
      await api.patch(endpoints.rbac.changeMemberRole(userId), { roleKey: newRole }, { tenantSlug: TENANT_ID });
      await loadMembers();
    } catch (err) {
      setError(err.message);
    }
  };

  if (permLoading || isLoading) {
    return <div className="page">Loading...</div>;
  }

  if (!can('users.update')) {
    return (
      <div className="page">
        <h1>Not Authorized</h1>
        <p>You do not have permission to manage members.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Members</h1>
      {error && <div className="error" role="alert">{error}</div>}
      <table className="member-table">
        <thead>
          <tr>
            <th>User ID</th>
            <th>Role</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.userId}>
              <td>{m.userId}</td>
              <td>{m.role}</td>
              <td>
                <select
                  value={m.role}
                  onChange={(e) => handleRoleChange(m.userId, e.target.value)}
                >
                  <option value="member">Member</option>
                  <option value="manager">Manager</option>
                  <option value="viewer">Viewer</option>
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
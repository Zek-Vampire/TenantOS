import { useState, useEffect } from 'react';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { useTenantAuth } from '../../../hooks/useTenantAuth.jsx';

export function DashboardPage() {
  const { can, isLoading: permLoading } = useTenantAuth();
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadStats();
  }, []);

  const loadStats = async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.billing.subscription, { tenantSlug: TENANT_ID });
      setStats(result.data);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  if (permLoading || isLoading) {
    return <div className="page">Loading...</div>;
  }

  if (!can('billing.read')) {
    return (
      <div className="page">
        <h1>Not Authorized</h1>
        <p>You do not have permission to view the dashboard.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Dashboard</h1>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="dashboard-grid">
        <div className="stat-card">
          <h3>Members</h3>
          <div className="stat-value">{stats?.members?.count || 0}</div>
        </div>
        <div className="stat-card">
          <h3>Roles</h3>
          <div className="stat-value">{stats?.roles?.count || 0}</div>
        </div>
        <div className="stat-card">
          <h3>Permissions</h3>
          <div className="stat-value">{stats?.permissions?.count || 0}</div>
        </div>
      </div>
    </div>
  );
}
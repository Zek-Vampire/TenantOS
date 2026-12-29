import { useState, useEffect } from 'react';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { useTenantAuth } from '../../../hooks/useTenantAuth.jsx';

export function RolesPage() {
  const { can, isLoading: permLoading } = useTenantAuth();
  const [roles, setRoles] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [formMode, setFormMode] = useState(null);
  const [formKey, setFormKey] = useState('');
  const [formName, setFormName] = useState('');
  const [formDesc, setFormDesc] = useState('');

  useEffect(() => {
    loadRoles();
  }, []);

  const loadRoles = async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.rbac.roles, { tenantSlug: TENANT_ID });
      setRoles(result.data?.roles || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreateSubmit = async (event) => {
    event.preventDefault();
    setError(null);
    try {
      await api.post(endpoints.rbac.roles, { key: formKey, name: formName, description: formDesc }, { tenantSlug: TENANT_ID });
      setFormMode(null);
      setFormKey('');
      setFormName('');
      setFormDesc('');
      await loadRoles();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleUpdateSubmit = async (event) => {
    event.preventDefault();
    setError(null);
    try {
      const roleId = formMode;
      await api.patch(endpoints.rbac.roleById(roleId), { name: formName, description: formDesc }, { tenantSlug: TENANT_ID });
      setFormMode(null);
      setFormKey('');
      setFormName('');
      setFormDesc('');
      await loadRoles();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async (roleId) => {
    if (!window.confirm('Are you sure you want to delete this role?')) return;
    setError(null);
    try {
      await api.delete(endpoints.rbac.roleById(roleId), { tenantSlug: TENANT_ID });
      await loadRoles();
    } catch (err) {
      setError(err.message);
    }
  };

  if (permLoading || isLoading) {
    return <div className="page">Loading...</div>;
  }

  if (!can('roles.manage')) {
    return (
      <div className="page">
        <h1>Not Authorized</h1>
        <p>You do not have permission to manage roles.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Roles</h1>
      {error && <div className="error" role="alert">{error}</div>}
      <h2>Existing Roles</h2>
      <ul className="role-list">
        {roles.map((role) => (
          <li key={role.id || role.key} className="role-list-item">
            <strong>{role.name}</strong> ({role.key}) - Revision: {role.revision}
            {role.isSystem ? ' [System]' : ''}
            <button
              type="button"
              onClick={() => {
                setFormMode(role.id || role.key);
                setFormName(role.name);
                setFormDesc(role.description);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => handleDelete(role.id || role.key)}
              className="btn--danger"
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
      <h2>{formMode ? 'Edit Role' : 'Create Role'}</h2>
      <form onSubmit={formMode ? handleUpdateSubmit : handleCreateSubmit}>
        <div className="form-field">
          <label htmlFor="key">Key</label>
          <input
            type="text"
            id="key"
            value={formKey}
            onChange={(e) => setFormKey(e.target.value)}
            disabled={!!formMode}
            required
          />
        </div>
        <div className="form-field">
          <label htmlFor="name">Name</label>
          <input
            type="text"
            id="name"
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            required
          />
        </div>
        <div className="form-field">
          <label htmlFor="description">Description</label>
          <input
            type="text"
            id="description"
            value={formDesc}
            onChange={(e) => setFormDesc(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn--primary">
          {formMode ? 'Update Role' : 'Create Role'}
        </button>
        <button type="button" onClick={() => {
          setFormMode(null);
          setFormKey('');
          setFormName('');
          setFormDesc('');
        }} className="btn btn--secondary">
          Cancel
        </button>
      </form>
    </div>
  );
}
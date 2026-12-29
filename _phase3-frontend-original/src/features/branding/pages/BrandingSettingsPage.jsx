import { useState, useEffect } from 'react';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { useTenantAuth } from '../../../hooks/useTenantAuth.jsx';

export function BrandingSettingsPage() {
  const { can, isLoading: permLoading } = useTenantAuth();
  const [branding, setBranding] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [formColor, setFormColor] = useState('');
  const [formName, setFormName] = useState('');

  useEffect(() => {
    loadBranding();
  }, []);

  const loadBranding = async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.tenant.branding, { tenantSlug: TENANT_ID });
      setBranding(result.data);
      setFormColor(result.data?.primaryColor || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError(null);
    try {
      await api.patch(endpoints.tenant.branding, { primaryColor: formColor }, { tenantSlug: TENANT_ID });
      await loadBranding();
    } catch (err) {
      setError(err.message);
    }
  };

  if (permLoading || isLoading) {
    return <div className="page">Loading...</div>;
  }

  if (!can('branding.update')) {
    return (
      <div className="page">
        <h1>Not Authorized</h1>
        <p>You do not have permission to manage branding.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Branding Settings</h1>
      {error && <div className="error" role="alert">{error}</div>}
      <form onSubmit={handleSubmit}>
        <div className="form-field">
          <label htmlFor="primaryColor">Primary Color</label>
          <input
            type="color"
            id="primaryColor"
            value={formColor}
            onChange={(e) => setFormColor(e.target.value)}
          />
        </div>
        <button type="submit" className="btn btn--primary">Save Branding</button>
      </form>
    </div>
  );
}
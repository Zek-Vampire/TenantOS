import { useState, useEffect } from 'react';
import { api } from '../../../services/apiClient.js';
import { endpoints } from '../../../services/endpoints.js';
import { useTenantAuth } from '../../../hooks/useTenantAuth.jsx';

export function BillingPage() {
  const { can, isLoading: permLoading } = useTenantAuth();
  const [subscription, setSubscription] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadSubscription();
  }, []);

  const loadSubscription = async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.billing.subscription, { tenantSlug: TENANT_ID });
      setSubscription(result.data);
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
        <p>You do not have permission to view billing.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Billing</h1>
      {error && <div className="error" role="alert">{error}</div>}
      <div className="billing-card">
        <h2>Subscription</h2>
        <p>Tier: {subscription?.tier || 'Unknown'}</p>
        <p>Status: {subscription?.status || 'Unknown'}</p>
        <p>Seats: {subscription?.seatsUsed || 0} / {subscription?.seatsIncluded || 0}</p>
      </div>
    </div>
  );
}
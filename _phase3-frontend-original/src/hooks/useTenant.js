import { createContext, useContext } from 'react';

const TenantContext = createContext(null);

export function TenantProvider({ children }) {
  const [tenant, setTenant] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadTenant = useCallback(async () => {
    try {
      setIsLoading(true);
      const result = await api.get(endpoints.tenant);
      setTenant(result.data.tenant);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTenant();
  }, [loadTenant]);

  const value = {
    tenant,
    isLoading,
    error,
    slug: tenant?.slug,
    name: tenant?.name,
    status: tenant?.status,
    isActive: tenant?.status === 'active',
  };

  return (
    <TenantContext.Provider value={value}>
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const context = useContext(TenantContext);
  if (!context) throw new Error('useTenant must be used within a TenantProvider');
  return context;
}
import { ThemeProvider } from '../contexts/ThemeContext.jsx';
import { TenantProvider } from '../contexts/TenantContext.jsx';
import { AuthProvider } from '../contexts/AuthContext.jsx';

/** Root providers. Theme is outer so the tenant palette can live in Theme. */
export default function RootProviders({ children }) {
  return (
    <ThemeProvider>
      <TenantProvider>
        <AuthProvider>{children}</AuthProvider>
      </TenantProvider>
    </ThemeProvider>
  );
}

import { TenantProvider } from '../contexts/TenantContext.jsx';
import { AuthProvider } from '../contexts/AuthContext.jsx';
import { ThemeProvider } from '../contexts/ThemeContext.jsx';

/** Root providers. Order matters: tenant -> theme -> auth. */
export default function RootProviders({ children }) {
  return (
    <TenantProvider>
      <ThemeProvider>
        <AuthProvider>{children}</AuthProvider>
      </ThemeProvider>
    </TenantProvider>
  );
}

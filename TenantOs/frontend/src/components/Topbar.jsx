import { useLocation } from 'react-router-dom';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import { useThemeContext } from '../contexts/ThemeContext.jsx';

const TITLES = {
  '/dashboard': 'Dashboard',
  '/users': 'Users',
  '/roles': 'Roles & permissions',
  '/branding': 'Branding & features',
  '/billing': 'Billing & usage',
};

export default function Topbar() {
  const { pathname } = useLocation();
  const { user, logout } = useAuthContext();
  const { resolvedTheme, toggleTheme } = useThemeContext();
  const title = TITLES[pathname] || 'TenantOS';

  return (
    <header className="app-topbar">
      <h1 className="app-topbar__title">{title}</h1>
      <div className="app-topbar__actions">
        <button
          type="button"
          className="btn"
          onClick={toggleTheme}
          aria-label={`Switch to ${resolvedTheme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {resolvedTheme === 'dark' ? 'Light' : 'Dark'}
        </button>
        {user ? (
          <>
            <span className="muted">
              {user.name} · {user.role}
            </span>
            <button type="button" className="btn" onClick={logout}>
              Sign out
            </button>
          </>
        ) : null}
      </div>
    </header>
  );
}

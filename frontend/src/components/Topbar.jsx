import { useLocation } from 'react-router-dom';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import { useThemeContext } from '../contexts/ThemeContext.jsx';

const TITLES = {
  '/dashboard': 'Dashboard',
  '/users': 'Users',
  '/roles': 'Roles & permissions',
  '/settings': 'Settings',
  '/billing': 'Billing & usage',
};

export default function Topbar() {
  const { pathname } = useLocation();
  const { user, logout, login, demoAccounts } = useAuthContext();
  const { theme, toggleTheme } = useThemeContext();
  const title = TITLES[pathname] || 'TenantOS';

  return (
    <header className="app-topbar">
      <h1 className="app-topbar__title">{title}</h1>
      <div className="app-topbar__actions">
        {user && demoAccounts.length ? (
          <label className="demo-switch">
            <span className="muted">View as</span>
            <select
              aria-label="View as demo user"
              value={user.email}
              onChange={(event) => login({ email: event.target.value, password: 'demo-password' })}
            >
              {demoAccounts.map((account) => (
                <option key={account.email} value={account.email}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          type="button"
          className="btn"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
          {theme === 'dark' ? 'Light' : 'Dark'}
        </button>
        {user ? (
          <>
            <span className="muted app-topbar__user">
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

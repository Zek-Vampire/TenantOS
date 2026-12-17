import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import { useThemeContext } from '../contexts/ThemeContext.jsx';
import { useTenant } from '../hooks/useTenant.js';

const TITLES = {
  '/dashboard': 'Dashboard',
  '/users': 'Users',
  '/roles': 'Roles & permissions',
  '/settings': 'Branding & features',
  '/billing': 'Billing & usage',
};

function initialsFor(user) {
  const source = user?.name || user?.email || 'User';
  const parts = source.trim().split(/\s+/).filter(Boolean).slice(0, 2);
  return parts.map((part) => part[0].toUpperCase()).join('') || 'U';
}

export default function Topbar({ onOpenMenu }) {
  const { pathname } = useLocation();
  const { user, logout, login, demoAccounts } = useAuthContext();
  const { theme, toggleTheme } = useThemeContext();
  const { tenant } = useTenant();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const title = TITLES[pathname] || 'TenantOS';
  const workspaceName = tenant?.branding?.displayName || tenant?.name || 'Workspace';

  useEffect(() => {
    if (!menuOpen) return undefined;
    function onPointerDown(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  return (
    <header className="app-topbar">
      <div className="app-topbar__left">
        <button
          type="button"
          className="icon-btn app-topbar__menu"
          onClick={onOpenMenu}
          aria-label="Open navigation"
          aria-controls="app-sidebar"
        >
          <Icon name="menu" size={19} />
        </button>
        <div className="app-topbar__titles">
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            <span className="breadcrumbs__item">{workspaceName}</span>
            <Icon name="chevronRight" size={12} className="breadcrumbs__sep" />
            <span className="breadcrumbs__item is-current" aria-current="page">
              {title}
            </span>
          </nav>
          <h1 className="app-topbar__title">{title}</h1>
        </div>
      </div>

      <div className="app-topbar__actions">
        {user && demoAccounts.length ? (
          <label className="demo-switch">
            <span className="demo-switch__label">View as</span>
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
          className="icon-btn app-topbar__icon"
          onClick={toggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
        </button>

        {user ? (
          <div className="user-menu" ref={menuRef}>
            <button
              type="button"
              className="user-menu__trigger"
              onClick={() => setMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Account menu for ${user.name}`}
            >
              <span className="user-avatar" aria-hidden="true">
                {initialsFor(user)}
              </span>
              <span className="user-menu__meta">
                <span className="user-menu__name">{user.name}</span>
                <span className="user-menu__role">{user.role}</span>
              </span>
              <Icon name="chevronDown" size={14} className="user-menu__chevron" />
            </button>

            {menuOpen ? (
              <div className="user-menu__panel" role="menu" aria-label="Account">
                <div className="user-menu__header">
                  <span className="user-avatar user-avatar--lg" aria-hidden="true">
                    {initialsFor(user)}
                  </span>
                  <div className="user-menu__identity">
                    <span className="user-menu__name">{user.name}</span>
                    <span className="user-menu__email">{user.email}</span>
                  </div>
                </div>
                <div className="user-menu__role-row">
                  <span className="badge badge--brand">{user.role}</span>
                </div>
                <div className="user-menu__divider" />
                <button
                  type="button"
                  role="menuitem"
                  className="user-menu__item user-menu__item--danger"
                  onClick={() => {
                    setMenuOpen(false);
                    logout();
                  }}
                >
                  <Icon name="logout" size={16} />
                  Sign out
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </header>
  );
}

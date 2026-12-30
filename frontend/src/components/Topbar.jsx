import { Link, useNavigate } from 'react-router-dom';
import QuickJump from './QuickJump.jsx';
import { NAV_ITEMS } from '../utils/navigation.js';
import { routePermissions } from '../utils/authorization.js';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import Icon from './Icon.jsx';
import ScrollProgress from './ScrollProgress.jsx';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import { useThemeContext } from '../contexts/ThemeContext.jsx';
import { useTenant } from '../hooks/useTenant.js';
import { useToast } from './ToastProvider.jsx';
import { displayName, displayRole, userInitials } from '../utils/publicUser.js';
const NotificationCentre = lazy(() => import('../features/notifications/NotificationCentre.jsx'));
import { useAssist } from '../features/assist/AssistContext.jsx';

import { TITLES } from '../utils/pageTitles.js';
import { buildLauncherUrl } from '../utils/hostname.js';

export default function Topbar({ mobileOpen, onOpenMenu }) {
  const { pathname } = useLocation();
  const toast = useToast();
  const navigate = useNavigate();
  const { user, logout, login, demoAccounts, authStatus, can } = useAuthContext();
  const { theme, toggleTheme } = useThemeContext();
  const { tenant, branding, tenantSearch, usingMocks, workspaceHost, baseDomain, slug } = useTenant();
  const { startTour, openHelp, openPreferences } = useAssist();
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  const triggerRef = useRef(null);
  const actionRef = useRef(null);

  const title = TITLES[pathname] || 'TenantOS';
  const workspaceName = branding?.displayName || tenant?.name || 'Workspace';
  const workspaceAddress = workspaceHost || (slug ? `${slug}.${baseDomain}` : baseDomain);

  const quickCommands = [
    ...NAV_ITEMS.filter(item => can(routePermissions[item.to])).map(item => ({
      id: item.to,
      label: TITLES[item.to],
      group: 'Pages',
      keywords: item.label,
      hint: 'Open workspace page',
      icon: item.icon,
      permission: routePermissions[item.to],
    })),
  ];

  if (can('users.read')) {
    ['active', 'invited', 'suspended'].forEach((status) => {
      quickCommands.push({
        id: `users:${status}`,
        label: `Open ${status} members`,
        group: 'Members',
        keywords: `users members ${status} filter`,
        hint: 'Open the member list with this status',
        icon: 'users',
        permission: 'users.read',
        run: () => {
          const params = new URLSearchParams(tenantSearch.replace(/^\?/, ''));
          params.set('status', status);
          navigate({ pathname: '/users', search: `?${params.toString()}` });
        },
      });
    });
  }

  quickCommands.push(
    {
      id: 'action:preferences',
      label: 'Open preferences',
      group: 'Appearance',
      keywords: 'preferences settings density motion appearance',
      hint: 'Display and browser preferences',
      icon: 'sliders',
      run: openPreferences,
    },
    {
      id: 'action:help',
      label: 'Open help centre',
      group: 'Help',
      keywords: 'help guide docs shortcuts topics',
      hint: 'Search local help topics',
      icon: 'helpCircle',
      run: openHelp,
    },
    {
      id: 'action:tour',
      label: 'Start guided tour',
      group: 'Help',
      keywords: 'tour onboarding walkthrough tutorial guide',
      hint: 'Walk through working features',
      icon: 'play',
      run: startTour,
    },
    {
      id: 'action:theme',
      label: `Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`,
      group: 'Appearance',
      keywords: 'theme colour color appearance dark light display',
      hint: 'Change the display theme',
      icon: theme === 'dark' ? 'sun' : 'moon',
      run: toggleTheme,
    },
    {
      id: 'action:workspace',
      permission: undefined,
      label: 'Switch workspace',
      group: 'Workspace',
      keywords: 'tenant launcher directory change workspace',
      hint: 'Workspace directory',
      icon: 'building',
      run: () => { window.location.assign(buildLauncherUrl()); },
    },
    {
      id: 'action:signout',
      permission: undefined,
      label: 'Sign out',
      group: 'Account',
      keywords: 'logout exit session account',
      hint: 'End this session',
      icon: 'logout',
      tone: 'danger',
      run: logout,
    },
  );

  useEffect(() => {
    if (!menuOpen) return undefined;
    actionRef.current?.focus();
    function onPointerDown(event) {
      if (menuRef.current && !menuRef.current.contains(event.target)) setMenuOpen(false);
    }
    function onKeyDown(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setMenuOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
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
          aria-expanded={mobileOpen}
        >
          <Icon name="menu" size={19} />
        </button>
        <div className="app-topbar__titles" key={pathname}>
          <nav className="breadcrumbs" aria-label="Breadcrumb">
            {pathname === '/dashboard' ? <span className="breadcrumbs__item">{workspaceName}</span> :
              <Link className="breadcrumbs__item" to={{ pathname: '/dashboard', search: tenantSearch }}>
                {workspaceName}
              </Link>}
            <Icon name="chevronRight" size={12} className="breadcrumbs__sep" />
            <span className="breadcrumbs__item is-current" aria-current="page">
              {title}
            </span>
          </nav>
          <h1 className="app-topbar__title">{title}</h1>
        </div>
      </div>

      <div className="app-topbar__actions">
        {user && <QuickJump
          key={pathname}
          disabled={mobileOpen}
          commands={quickCommands}
          recentKey={`tenantos.recentCommands.${slug}.${user?.email || 'anonymous'}`}
          onSelect={command => {
            if (command.permission && !can(command.permission)) return;
            if (typeof command.run === 'function') command.run();
            else navigate({ pathname: command.id, search: tenantSearch });
          }}
        />}
        {user && demoAccounts.length ? (
          <label className="demo-switch">
            <span className="demo-switch__label">View as</span>
            <select
              aria-label="View as demo user"
              value={user.email || ''}
              disabled={authStatus === 'authenticating'}
              onChange={(event) => login({ email: event.target.value, password: 'demo-password' })
                .catch(() => toast.notify('Demo account unavailable.', { tone: 'error' }))}
            >
              {demoAccounts.map((account) => (
                <option key={account.email} value={account.email}>
                  {account.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <Suspense fallback={null}>
          <NotificationCentre />
        </Suspense>

        <button
          type="button"
          className="icon-btn app-topbar__icon"
          onClick={(event) => toggleTheme(event)}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        >
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
        </button>

        {user ? (
          <div className="user-menu" ref={menuRef} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
          }}>
            <button
              type="button"
              className="user-menu__trigger"
              onClick={() => setMenuOpen((open) => !open)}
              ref={triggerRef}
              data-tour="account-menu"
              aria-controls={menuOpen ? 'account-actions' : undefined}
              onKeyDown={event => {
                if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
                  event.preventDefault();
                  setMenuOpen(true);
                  actionRef.current?.focus();
                }
              }}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={`Account menu for ${displayName(user)}`}
            >
              <span className="user-avatar" aria-hidden="true">
                {userInitials(user)}
              </span>
              <span className="user-menu__meta">
                <span className="user-menu__name">{displayName(user)}</span>
                <span className="user-menu__role">{displayRole(user)}</span>
              </span>
              <Icon name="chevronDown" size={14} className="user-menu__chevron" />
            </button>

            {menuOpen ? (
              <div className="user-menu__panel">
                <div className="user-menu__header">
                  <span className="user-avatar user-avatar--lg" aria-hidden="true">
                    {userInitials(user)}
                  </span>
                  <div className="user-menu__identity">
                    <span className="user-menu__name">{displayName(user)}</span>
                    {user.email ? <span className="user-menu__email">{user.email}</span> : null}
                  </div>
                </div>
                <div className="user-menu__role-row">
                  <span className="badge badge--brand">{displayRole(user)}</span>
                </div>
                <div className="user-menu__context" aria-label="Session details">
                  <div className="user-menu__context-row">
                    <span>Workspace name</span>
                    <strong>{workspaceName}</strong>
                  </div>
                  <div className="user-menu__context-row">
                    <span>Workspace</span>
                    <strong>{workspaceAddress}</strong>
                  </div>
                  <div className="user-menu__context-row">
                    <span>Session</span>
                    <strong>{usingMocks ? 'Demo · local data' : 'Protected · server verified'}</strong>
                  </div>
                </div>
                <div className="user-menu__divider" />
                <div
                  id="account-actions"
                  role="menu"
                  aria-label="Account"
                  onMouseDown={event => event.preventDefault()}
                  onKeyDown={event => {
                    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
                    const items = Array.from(event.currentTarget.querySelectorAll('[role="menuitem"]'));
                    if (!items.length) return;
                    event.preventDefault();
                    const current = items.indexOf(document.activeElement);
                    const next = event.key === 'Home' ? 0
                      : event.key === 'End' ? items.length - 1
                        : (current + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                    items[next]?.focus();
                  }}
                >
                  <button
                    ref={actionRef}
                    type="button"
                    role="menuitem"
                    className="user-menu__item"
                    onClick={() => {
                      setMenuOpen(false);
                      openPreferences();
                    }}
                  >
                    <Icon name="sliders" size={16} />
                    Preferences
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu__item"
                    onClick={() => {
                      setMenuOpen(false);
                      openHelp();
                    }}
                  >
                    <Icon name="helpCircle" size={16} />
                    Help centre
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="user-menu__item"
                    onClick={() => {
                      setMenuOpen(false);
                      startTour();
                    }}
                  >
                    <Icon name="play" size={16} />
                    Start guided tour
                  </button>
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
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
      <ScrollProgress routeKey={pathname} />
    </header>
  );
}

import { safeLogo } from '../utils/branding.js';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { routePermissions } from '../utils/authorization.js';
import BrandMark from './BrandMark.jsx';
import Icon from './Icon.jsx';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import { useTenant } from '../hooks/useTenant.js';
import { usePermission } from '../hooks/usePermission.js';
import { useApiSources } from '../hooks/useApiSources.js';
import { buildLauncherUrl } from '../utils/hostname.js';
import { displayName, displayRole, userInitials } from '../utils/publicUser.js';

import { NAV_ITEMS } from '../utils/navigation.js';

export default function Sidebar({ drawerRef, collapsed = false, onToggleCollapse, onCloseMobile }) {
  const { tenant, branding, plan, slug, baseDomain, workspaceHost, tenantSearch } = useTenant();
  const { user, logout, can } = useAuthContext();
  const sources = useApiSources(slug);
  const { pathname } = useLocation();
  const navRef = useRef(null);
  const visibleNavKey = NAV_ITEMS.filter((item) => can(routePermissions[item.to])).map((item) => item.to).join(',');

  // Move one indicator between active links instead of redrawing a marker per item.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return undefined;
    let live = true;
    function measure() {
      if (!live) return;
      const active = nav.querySelector('.app-sidebar__link.is-active');
      if (!active) {
        nav.removeAttribute('data-indicator');
        return;
      }
      const navBox = nav.getBoundingClientRect();
      const linkBox = active.getBoundingClientRect();
      const height = Math.min(24, Math.max(18, linkBox.height - 16));
      nav.style.setProperty('--nav-indicator-y', `${linkBox.top - navBox.top + linkBox.height / 2}px`);
      nav.style.setProperty('--nav-indicator-h', `${height}px`);
      nav.setAttribute('data-indicator', 'on');
    }
    measure();
    window.addEventListener('resize', measure);
    document.fonts?.ready?.then(measure, () => {});
    return () => {
      live = false;
      window.removeEventListener('resize', measure);
    };
  }, [pathname, collapsed, visibleNavKey]);

  const mocked = sources.filter((item) => item.source === 'mock');
  const mockTitle = mocked.map((item) => `${item.method} ${item.path}`).join('\n');

  const workspaceName = branding?.displayName || tenant?.name || 'Workspace';
  const host = workspaceHost || (slug ? `${slug}.${baseDomain}` : baseDomain);
  const planName = plan
    ? `${plan[0].toUpperCase()}${plan.slice(1)} plan`
    : 'TenantOS workspace';

  return (
    <aside ref={drawerRef} className="app-sidebar" id="app-sidebar" aria-label="Sidebar navigation">
      <div className="sidebar__top">
        <Link
          to={{ pathname: '/dashboard', search: tenantSearch }}
          className="sidebar__brand"
          aria-label="TenantOS dashboard"
        >
          <BrandMark className="sidebar__brand-mark" />
          <span className="sidebar__label sidebar__brand-text">
            <span className="sidebar__brand-name">TenantOS</span>
            <span className="sidebar__brand-tag">Admin console</span>
          </span>
        </Link>
        {onCloseMobile ? (
          <button
            type="button"
            className="icon-btn sidebar__mobile-close"
            onClick={onCloseMobile}
            aria-label="Close navigation"
          >
            <Icon name="x" size={18} />
          </button>
        ) : null}
      </div>

      <div className="sidebar__workspace">
        <a
          className="sidebar__workspace-card"
          href={buildLauncherUrl()}
          aria-label={`Switch workspace. Current workspace: ${workspaceName}`}
          title={collapsed ? 'All workspaces' : undefined}
        >
          <span className="sidebar__tenant-logo" aria-hidden="true">
            {safeLogo(branding?.logoUrl) ? (
              <img key={branding.logoUrl} referrerPolicy="no-referrer" src={safeLogo(branding.logoUrl)} alt="" className="sidebar__tenant-logo-img" />
            ) : (
              (workspaceName[0] || slug || 'T').toUpperCase()
            )}
          </span>
          <span className="sidebar__workspace-meta sidebar__label">
            <span className="sidebar__workspace-name">{workspaceName}</span>
            <span className="sidebar__workspace-host">{host}</span>
          </span>
          <Icon name="chevronDown" size={14} className="sidebar__workspace-chevron sidebar__label" />
        </a>
      </div>

      <nav ref={navRef} className="sidebar__nav" aria-label="Main">
        <span className="sidebar__nav-indicator" aria-hidden="true" />
        <div className="sidebar__section-label sidebar__label">Workspace</div>
        {NAV_ITEMS.map((item) => (
          <SidebarItem
            key={item.to}
            item={item}
            collapsed={collapsed}
            tenantSearch={tenantSearch}
          />
        ))}
      </nav>

      <div className="sidebar__footer">
        {mocked.length ? (
          <span className="sidebar__mock" title={mockTitle}>
            <span className="sidebar__mock-dot" aria-hidden="true" />
            <span className="sidebar__label">
              Demo data{mocked.length > 1 ? ` (${mocked.length})` : ''}
            </span>
          </span>
        ) : null}
        <div className="sidebar__plan sidebar__label">
          <span className="sidebar__plan-label">Current plan</span>
          <span className="sidebar__plan-name">{planName}</span>
        </div>
        {user ? (
          <div className="sidebar__user">
            <span className="user-avatar sidebar__user-avatar" aria-hidden="true">
              {userInitials(user)}
            </span>
            <span className="sidebar__user-meta sidebar__label">
              <span className="sidebar__user-name">{displayName(user)}</span>
              <span className="sidebar__user-role">{displayRole(user)}</span>
            </span>
            <button
              type="button"
              className="icon-btn sidebar__signout sidebar__label"
              onClick={logout}
              aria-label="Sign out"
              title="Sign out"
            >
              <Icon name="logout" size={16} />
            </button>
          </div>
        ) : null}
        <button
          type="button"
          className="sidebar__collapse"
          onClick={onToggleCollapse}
          aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          title={collapsed ? 'Expand navigation' : undefined}
        >
          <Icon name="panelLeft" size={17} />
          <span className="sidebar__label">Collapse</span>
        </button>
      </div>
    </aside>
  );
}

function SidebarItem({ item, collapsed, tenantSearch = '' }) {
  const allowed = usePermission(routePermissions[item.to]);
  if (!allowed) return null;
  return (
    <NavLink
      to={{ pathname: item.to, search: tenantSearch }}
      end={item.to === '/dashboard'}
      data-tour={`nav:${item.to}`}
      title={collapsed ? item.label : undefined}
      aria-label={item.label}
      className={({ isActive }) => `app-sidebar__link${isActive ? ' is-active' : ''}`}
    >
      <Icon name={item.icon} size={18} className="sidebar__nav-icon" />
      <span className="sidebar__label">{item.label}</span>
    </NavLink>
  );
}

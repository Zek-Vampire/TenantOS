import { useMediaQuery } from '../hooks/useMediaQuery';
import PageBoundary from './PageBoundary.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuthContext } from '../contexts/AuthContext.jsx';
import useDialogFocus from '../hooks/useDialogFocus.js';
import { useScrollRevealScope } from '../hooks/useScrollReveal.js';
import { useSectionSpotlightScope } from '../hooks/useSectionSpotlight.js';
import { ToastProvider } from './ToastProvider.jsx';
import { useTenant } from '../hooks/useTenant.js';
import PreferencesProvider from '../features/preferences/PreferencesProvider.jsx';
import { NotificationProvider } from '../features/notifications/NotificationContext.jsx';
import { AssistProvider } from '../features/assist/AssistContext.jsx';
import Sidebar from './Sidebar.jsx';
import Topbar from './Topbar.jsx';

const COLLAPSE_KEY = 'tenantos.sidebar.collapsed';

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSE_KEY) === 'true';
  } catch {
    return false;
  }
}

export default function AppShell({ notice }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const { user } = useAuthContext();
  const { slug, usingMocks } = useTenant();
  const scopeKey = `${usingMocks ? 'demo' : 'live'}:${slug || 'workspace'}:${user?.id || user?.email || 'anonymous'}`;

  // Close the mobile drawer on every route change.
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const desktop = useMediaQuery('(min-width: 961px)');
  const drawer = useRef(null);
  const contentRef = useRef(null);
  useDialogFocus({ open: mobileOpen, containerRef: drawer, onClose: () => setMobileOpen(false) });
  useScrollRevealScope(contentRef, { routeKey: location.pathname });
  useSectionSpotlightScope(contentRef, { routeKey: location.pathname });

  // Lock page scroll and close the drawer on Escape while it is open.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    if (desktop) {
      setMobileOpen(false);
      return;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileOpen, desktop]);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((current) => {
      const next = !current;
      try {
        localStorage.setItem(COLLAPSE_KEY, String(next));
      } catch {
        /* storage blocked */
      }
      return next;
    });
  }, []);

  return (
    <ToastProvider key={user?.email}>
      <PreferencesProvider key={scopeKey}>
        <NotificationProvider>
          <AssistProvider>
      <div
        className={`app-shell${collapsed ? ' is-collapsed' : ''}${mobileOpen ? ' is-nav-open' : ''}`}
      >
        <a className="skip-content" href="#workspace-content" hidden={mobileOpen}
          onClick={event => {
            event.preventDefault();
            document.getElementById('workspace-content')?.focus();
          }}>Skip to content</a>
        <Sidebar
          drawerRef={drawer}
          collapsed={collapsed}
          onToggleCollapse={toggleCollapsed}
          onCloseMobile={() => setMobileOpen(false)}
        />
        {mobileOpen ? (
          <button
            type="button"
            className="app-shell__scrim"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          />
        ) : null}
        <div className="app-main" inert={mobileOpen ? "" : undefined}>
          <Topbar mobileOpen={mobileOpen} onOpenMenu={() => setMobileOpen(true)} />
          <main ref={contentRef} className="app-content" id="workspace-content" tabIndex={-1}>
            {notice}
            <PageBoundary key={location.pathname}>
              <div className="route-stage" key={location.pathname}>
                <Outlet />
              </div>
            </PageBoundary>
          </main>
        </div>
      </div>
          </AssistProvider>
        </NotificationProvider>
      </PreferencesProvider>
    </ToastProvider>
  );
}

#!/usr/bin/env node
/**
 * Automated UI screenshot capture for TenantOS.
 *
 * Steps:
 *  1. Build the frontend with mock mode and the development-only ?tenant= tool on.
 *  2. Start a local Vite preview server.
 *  3. Seed deterministic mock sessions in Chromium localStorage for each theme.
 *  4. Capture every key route and state at desktop (1440x1000) and mobile (390x844).
 *  5. Check responsive overflow at seven common screen sizes.
 *  6. Write docs/ui-screenshots/manifest.json and docs/ui-screenshots/index.html.
 *
 * No backend or MongoDB is needed. API requests are aborted so the existing
 * mock API layer answers every call, and the app's auth flow still runs normally.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { galleryHtml } from './gallery-template.mjs';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const outputRoot = path.resolve(repoRoot, 'docs', 'ui-screenshots');
const desktopDir = path.join(outputRoot, 'desktop');
const tabletDir = path.join(outputRoot, 'tablet');
const mobileDir = path.join(outputRoot, 'mobile');

// Mock mode + dev override are enabled only for this screenshot build.
// process.env values win over .env files in Vite.
process.env.VITE_USE_MOCKS = 'true';
process.env.VITE_ENABLE_DEMO_TOOLS = 'true';
process.env.VITE_DEMO_TENANTS = process.env.VITE_DEMO_TENANTS || 'acme,globex';
process.env.VITE_APP_BASE_DOMAIN = process.env.VITE_APP_BASE_DOMAIN || 'tenantos.local';

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const CONFIGURED_TENANTS = [
  ...new Set(
    process.env.VITE_DEMO_TENANTS.split(',')
      .map((slug) => slug.trim().toLowerCase())
      .filter((slug) => SLUG_PATTERN.test(slug))
  ),
];
if (!CONFIGURED_TENANTS.length) {
  console.error('No valid tenant slugs in VITE_DEMO_TENANTS.');
  process.exit(1);
}

const THEMES = ['light', 'dark'];

const VIEWPORTS = [
  { id: 'desktop', label: 'Desktop', width: 1440, height: 1000, dir: desktopDir },
  { id: 'tablet', label: 'Tablet', width: 768, height: 1024, dir: tabletDir },
  { id: 'mobile', label: 'Mobile', width: 390, height: 844, dir: mobileDir },
];

// Responsive overflow checks (no images saved) for common screen sizes.
const RESPONSIVE_CHECKS = [
  { id: 'full-hd', width: 1920, height: 1080 },
  { id: 'desktop-1440', width: 1440, height: 900 },
  { id: 'laptop-1366', width: 1366, height: 768 },
  { id: 'laptop-1280', width: 1280, height: 800 },
  { id: 'tablet-768', width: 768, height: 1024 },
  { id: 'phone-390', width: 390, height: 844 },
  { id: 'phone-360', width: 360, height: 800 },
];
const RESPONSIVE_PAGE_IDS = [
  'workspace-launcher',
  'tenant-login',
  'dashboard',
  'users',
  'roles',
  'billing',
  'branding',
];

function pageForTenant(slug) {
  const prefix = slug === 'acme' ? '' : `${slug}-`;
  const name = slug[0].toUpperCase() + slug.slice(1);
  const host = `${slug}.localhost`;
  const routeLabel = (routePath) => `${host}${routePath}`;

  if (slug === 'acme') {
    return [
      {
        id: 'tenant-login',
        name: 'Tenant login',
        file: 'tenant-login.png',
        tenant: slug,
        host,
        route: routeLabel('/login'),
        path: '/login',
        authenticated: false,
        readyText: 'Welcome back',
        readySelector: 'button[type="submit"]',
        description: 'Acme workspace login shell with backend-style tenant branding.',
      },
      {
        id: 'dashboard',
        name: 'Dashboard',
        file: 'dashboard.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Workspace overview',
        readySelector: '.stat',
        description: 'KPIs, API usage trend, recent activity, workspace details and quick actions.',
      },
      {
        id: 'users',
        name: 'Users',
        file: 'users.png',
        tenant: slug,
        host,
        route: routeLabel('/users'),
        path: '/users',
        authenticated: true,
        readyText: 'Invite people and give each one a role.',
        readySelector: '.table',
        description: 'Searchable user table with role assignment and status badges.',
      },
      {
        id: 'usage-data',
        name: 'Daily usage data',
        file: 'usage-data.png',
        tenant: slug, host,
        route: routeLabel('/dashboard'), path: '/dashboard', authenticated: true,
        readyText: 'View usage data', readySelector: '.usage-data[open] td',
        action: async page => page.locator('.usage-data summary').click(),
        description: 'Daily request counts alongside the chart.',
      },
      {
        id: 'dashboard-week',
        name: 'Usage chart · last 7 dates',
        file: 'dashboard-week.png',
        tenant: slug, host,
        route: routeLabel('/dashboard'), path: '/dashboard', authenticated: true,
        readyText: 'API requests', readySelector: '.chart-compare',
        action: async page => {
          await page.getByLabel('Usage window').selectOption('week');
        },
        description: 'Interactive usage chart with a 7-date window and previous-period comparison.',
      },
      {
        id: 'dashboard-layout',
        name: 'Dashboard layout editor',
        file: 'dashboard-layout.png',
        tenant: slug, host,
        route: routeLabel('/dashboard'), path: '/dashboard', authenticated: true,
        readyText: 'Edit layout', readySelector: '.layout-editor',
        action: async page => {
          await page.getByRole('button', { name: 'Edit layout' }).click();
        },
        description: 'Browser-local widget visibility and keyboard reordering controls.',
      },
      {
        id: 'users-empty',
        name: 'Filtered members',
        file: 'users-empty.png',
        tenant: slug, host,
        route: routeLabel('/users'), path: '/users', authenticated: true,
        readyText: 'No users match these filters', readySelector: '.state__title',
        action: async page => page.getByLabel('Search users').fill('unmatched'),
        description: 'Recover from an empty member search.',
      },
      {
        id: 'invite-user',
        name: 'Invite user dialog',
        file: 'invite-user.png',
        tenant: slug,
        host,
        route: routeLabel('/users'),
        path: '/users',
        authenticated: true,
        readyText: 'Invite a teammate',
        readySelector: '.modal',
        fullPage: false,
        action: async (page) => {
          await page.getByRole('button', { name: 'Invite user' }).click();
        },
        description: 'Invite dialog with email validation and role selection.',
      },
      {
        id: 'roles',
        name: 'Roles & permissions',
        file: 'roles.png',
        tenant: slug,
        host,
        route: routeLabel('/roles'),
        path: '/roles',
        authenticated: true,
        readyText: 'A role is a named set of permissions. Each member gets one role.',
        readySelector: '.role-editor',
        description: 'Role list and grouped permission editor.',
      },
      {
        id: 'role-editor',
        name: 'Role editor',
        file: 'role-editor.png',
        tenant: slug,
        host,
        route: routeLabel('/roles'),
        path: '/roles',
        authenticated: true,
        readyText: 'Create the role first. It starts without permissions.',
        readySelector: '.role-editor',
        action: async (page) => {
          await page.getByRole('button', { name: 'Create custom role' }).click();
          await page.fill('#role-name', 'Custom reviewer');
          await page.fill('#role-key', 'custom_reviewer');
        },
        // Filling the key scrolls the phone viewport. Reset it before the full-page capture.
        afterReady: page => page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' })),
        description: 'Create a custom role with a permanent key and no initial grants.',
      },
      {
        id: 'permissions',
        name: 'Permissions',
        file: 'permissions.png',
        tenant: slug,
        host,
        route: routeLabel('/roles'),
        path: '/roles',
        authenticated: true,
        readyText: 'Choose what members with this role can see and change.',
        readySelector: '.permission-groups',
        fullPage: false,
        screenshotTarget: '.role-editor',
        action: async (page) => {
          await page
            .locator('.role-list__item')
            .filter({ has: page.locator('.role-list__label', { hasText: /^Billing Manager$/ }) })
            .click();
          await page.locator('.permission-group input').first().check();
          await page.locator('.role-changes summary').click();
        },
        description: 'Review proposed permission additions to the custom Billing Manager role.',
      },
      {
        id: 'billing',
        name: 'Billing & usage',
        file: 'billing.png',
        tenant: slug,
        host,
        route: routeLabel('/billing'),
        path: '/billing',
        authenticated: true,
        readyText: 'Metered usage',
        readySelector: '.usage-card',
        description: 'Subscription summary, quota meters and daily API usage charts.',
      },
      {
        id: 'branding',
        name: 'Branding & features',
        file: 'branding.png',
        tenant: slug,
        host,
        route: routeLabel('/settings'),
        path: '/settings',
        authenticated: true,
        readyText: 'Make the workspace look like your brand. Turn optional features on or off.',
        readySelector: '.flag-list',
        description: 'Brand form, live preview and feature flag switches.',
      },
      {
        id: 'feature-flags',
        name: 'Feature flags',
        file: 'feature-flags.png',
        tenant: slug,
        host,
        route: routeLabel('/settings'),
        path: '/settings',
        authenticated: true,
        readyText: 'Feature flags',
        readySelector: '.flag-list',
        screenshotTarget: 'section.card:has(.flag-list)',
        description: 'Feature flag panel with switches and live save state.',
      },
      {
        id: 'not-found',
        name: 'Not found page',
        file: 'additional-pages.png',
        tenant: slug,
        host,
        route: routeLabel('/this-page-does-not-exist'),
        path: '/this-page-does-not-exist',
        authenticated: true,
        readyText: 'Page not found',
        readySelector: '.state__actions',
        allowErrorState: true,
        description: 'In-app not-found page for unknown routes inside a workspace.',
      },
      {
        id: 'mobile-nav',
        name: 'Mobile navigation',
        file: 'mobile-nav.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        viewports: ['mobile'],
        readyText: 'Workspace overview',
        readySelector: '.app-shell.is-nav-open',
        fullPage: false,
        action: async (page) => {
          await page.locator('.app-topbar__menu').click();
        },
        description: 'Open mobile navigation drawer with workspace switcher and profile.',
      },
      {
        id: 'notification-centre',
        name: 'Notification centre',
        file: 'notification-centre.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Notifications',
        readySelector: '.notif-panel',
        fullPage: false,
        action: async (page) => {
          await page.locator('.notif-trigger').click();
        },
        description: 'Local notification centre with a derived demo notice, unread count and filters.',
      },
      {
        id: 'notification-unread',
        name: 'Notification centre · unread filter',
        file: 'notification-unread.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'One invitation is pending',
        readySelector: '.notif-panel',
        fullPage: false,
        viewports: ['desktop'],
        action: async (page) => {
          await page.locator('.notif-trigger').click();
          await page.getByRole('button', { name: /^Unread \(/ }).click();
        },
        description: 'Unread-only notification filter with a derived pending-invitation notice.',
      },
      {
        id: 'notification-empty',
        name: 'Notification centre · empty state',
        file: 'notification-empty.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'No notifications',
        readySelector: '.notif-empty',
        fullPage: false,
        viewports: ['desktop'],
        action: async (page) => {
          await page.locator('.notif-trigger').click();
          await page.getByRole('button', { name: 'Dismiss One invitation is pending' }).click();
        },
        description: 'Notification centre after dismissing the local notice.',
      },
      {
        id: 'guided-tour',
        name: 'Guided tour · first step',
        file: 'guided-tour.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Your workspace home',
        readySelector: '.tour-card',
        fullPage: false,
        action: async (page) => {
          const start = page.getByRole('button', { name: 'Start guided tour' });
          await start.scrollIntoViewIfNeeded();
          await start.click();
          await page.locator('.tour-card').waitFor({ state: 'visible' });
        },
        description: 'Permission-aware guided tour card over the dashboard without a blocking scrim.',
      },
      {
        id: 'guided-tour-complete',
        name: 'Guided tour · completion feedback',
        file: 'guided-tour-complete.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Tutorial viewed. This does not confirm server configuration.',
        readySelector: '.toast',
        fullPage: false,
        viewports: ['desktop'],
        action: async (page) => {
          const start = page.getByRole('button', { name: 'Start guided tour' });
          await start.scrollIntoViewIfNeeded();
          await start.click();
          await page.locator('.tour-card').waitFor({ state: 'visible' });
          for (let step = 0; step < 15; step += 1) {
            const finish = page.getByRole('button', { name: 'Finish', exact: true });
            if (await finish.count()) {
              await finish.click();
              break;
            }
            await page.getByRole('button', { name: 'Next', exact: true }).click();
          }
        },
        description: 'Completion toast shown after the user finishes the guided tour.',
      },
      {
        id: 'branding-preview-mobile',
        name: 'Brand Studio · mobile workspace preview',
        file: 'branding-preview-mobile.png',
        tenant: slug,
        host,
        route: routeLabel('/settings'),
        path: '/settings',
        authenticated: true,
        readyText: 'Make the workspace look like your brand. Turn optional features on or off.',
        readySelector: '.brand-preview--mobile',
        screenshotTarget: '.brand-preview-card',
        viewports: ['desktop'],
        action: async (page) => {
          await page.getByRole('button', { name: 'Mobile', exact: true }).click();
        },
        description: 'Brand Studio mobile-size workspace preview without saving changes.',
      },
      {
        id: 'branding-preview-signin-dark',
        name: 'Brand Studio · dark sign-in preview',
        file: 'branding-preview-signin-dark.png',
        tenant: slug,
        host,
        route: routeLabel('/settings'),
        path: '/settings',
        authenticated: true,
        readyText: 'Sign in to Acme',
        readySelector: '[data-preview-theme="dark"]',
        viewports: ['desktop'],
        action: async (page) => {
          await page.getByRole('button', { name: 'Sign-in', exact: true }).click();
          await page.getByRole('button', { name: 'Dark', exact: true }).click();
        },
        description: 'Sign-in preview using the dark preview theme and selected contrast pairs.',
      },
      {
        id: 'branding-validation',
        name: 'Brand Studio · validation and contrast feedback',
        file: 'branding-validation.png',
        tenant: slug,
        host,
        route: routeLabel('/settings'),
        path: '/settings',
        authenticated: true,
        readyText: 'Colors must be 6-digit hex values, like #4f46e5.',
        readySelector: '[role="alert"]',
        viewports: ['desktop'],
        action: async (page) => {
          await page.getByLabel('Primary color hex').fill('#12');
          await page.getByRole('button', { name: 'Save branding' }).click();
        },
        description: 'Invalid hex colour feedback alongside contrast checks for selected pairs.',
      },
      {
        id: 'branding-unsaved',
        name: 'Brand Studio · unsaved changes confirmation',
        file: 'branding-unsaved.png',
        tenant: slug,
        host,
        route: routeLabel('/settings'),
        path: '/settings',
        authenticated: true,
        readyText: 'Discard unsaved branding changes?',
        readySelector: 'dialog.confirm-dialog[open]',
        fullPage: false,
        viewports: ['desktop'],
        action: async (page) => {
          await page.getByLabel('Workspace name').fill('Acme — Draft');
          await page.getByRole('button', { name: 'Discard unsaved changes' }).click();
        },
        description: 'Discard confirmation protects unsaved branding draft changes.',
      },
      {
        id: 'preferences',
        name: 'Personal preferences',
        file: 'preferences.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Preferences',
        readySelector: '.preferences-dialog',
        fullPage: false,
        action: async (page) => {
          await page.locator('.user-menu__trigger').click();
          await page.getByRole('menuitem', { name: 'Preferences', exact: true }).click();
        },
        description: 'Preference centre for appearance, table density, motion, layout reset and tour restart.',
      },
      {
        id: 'help-centre',
        name: 'Contextual help centre',
        file: 'help-centre.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Help centre',
        readySelector: '.help-dialog',
        fullPage: false,
        action: async (page) => {
          await page.locator('.user-menu__trigger').click();
          await page.getByRole('menuitem', { name: 'Help centre', exact: true }).click();
        },
        description: 'Searchable local help topics with guidance for the current page.',
      },
      {
        id: 'help-shortcuts',
        name: 'Help centre · keyboard shortcuts',
        file: 'help-shortcuts.png',
        tenant: slug,
        host,
        route: routeLabel('/billing'),
        path: '/billing',
        authenticated: true,
        readyText: 'Keyboard shortcuts',
        readySelector: '.shortcut-list',
        fullPage: false,
        viewports: ['desktop'],
        action: async (page) => {
          await page.locator('.user-menu__trigger').click();
          await page.getByRole('menuitem', { name: 'Help centre', exact: true }).click();
          await page.locator('.shortcut-list').scrollIntoViewIfNeeded();
        },
        description: 'Keyboard shortcut reference inside the help centre.',
      },
      {
        id: 'account-menu',
        name: 'Account and session menu',
        file: 'account-menu.png',
        tenant: slug,
        host,
        route: routeLabel('/dashboard'),
        path: '/dashboard',
        authenticated: true,
        readyText: 'Workspace name',
        readySelector: '.user-menu__panel',
        fullPage: false,
        action: async (page) => {
          await page.locator('.user-menu__trigger').click();
        },
        description: 'Account menu with verified session details plus Preferences, Help and tour entries.',
      },
    ];
  }

  // Every other configured tenant gets login, dashboard and branding views,
  // so the gallery proves tenant switching and tenant-specific branding.
  return [
    {
      id: `${prefix}login`,
      name: `${name} login`,
      file: `${prefix}login.png`,
      tenant: slug,
      host,
      route: routeLabel('/login'),
      path: '/login',
      authenticated: false,
      readyText: 'Welcome back',
      readySelector: 'button[type="submit"]',
      description: `${name} workspace login shell on ${host} with its own palette.`,
    },
    {
      id: `${prefix}dashboard`,
      name: `${name} dashboard`,
      file: `${prefix}dashboard.png`,
      tenant: slug,
      host,
      route: routeLabel('/dashboard'),
      path: '/dashboard',
      authenticated: true,
      readyText: 'Workspace overview',
      readySelector: '.stat',
      description: `${name} workspace dashboard with its own data, plan and palette.`,
    },
    {
      id: `${prefix}branding`,
      name: `${name} branding`,
      file: `${prefix}branding.png`,
      tenant: slug,
      host,
      route: routeLabel('/settings'),
      path: '/settings',
      authenticated: true,
      readyText: 'Make the workspace look like your brand. Turn optional features on or off.',
      readySelector: '.flag-list',
      description: `${name} brand settings and live preview on ${host}.`,
    },
  ];
}

const ACHE_LIGHT = pageForTenant('acme');

function darkVariant(pageConfig) {
  return {
    ...pageConfig,
    id: `${pageConfig.id}-dark`,
    name: `${pageConfig.name} (dark)`,
    file: pageConfig.file.replace(/\.png$/, '-dark.png'),
    theme: 'dark',
    description: `${pageConfig.description} Shown in the dark theme.`,
  };
}

const DARK_BASE_IDS = [
  'workspace-launcher',
  'tenant-login',
  'dashboard',
  'users',
  'roles',
  'billing',
  'branding',
];

const LAUNCHER_PAGE = {
  id: 'workspace-launcher',
  name: 'Workspace launcher',
  file: 'workspace-launcher.png',
  tenant: null,
  host: 'localhost',
  route: 'localhost/',
  path: '/',
  authenticated: false,
  readyText: 'Choose a workspace',
  readySelector: '.launcher__item',
  description: 'Localhost directory that lists the configured workspaces.',
};

const PAGES = [
  LAUNCHER_PAGE,
  ...ACHE_LIGHT,
  ...['loading', 'recovery'].map(state => ({
    id: 'users-' + state,
    name: state === 'loading' ? 'Loading members' : 'Page recovery',
    file: 'users-' + state + '.png',
    tenant: 'acme',
    host: 'acme.localhost',
    path: '/users',
    route: 'acme.localhost/users',
    authenticated: true,
    chunkState: state,
    description: state === 'loading' ? 'Loading a delayed members page.' : 'Reload action after the members page fails to load.',
  })),
  {
    id: 'login-validation',
    name: 'Sign-in validation',
    file: 'login-validation.png',
    host: 'acme.localhost',
    tenant: 'acme',
    route: 'acme.localhost/login',
    path: '/login',
    authenticated: false,
    description: 'Required fields on an empty sign-in attempt.',
    action: async page => page.click('button[type=submit]'),
    readyText: 'Check the form fields.',
    readySelector: '#login-password-error',
  },
  {
    id: 'billing-denied',
    name: 'Billing access denied',
    file: 'billing-denied.png',
    host: 'acme.localhost',
    tenant: 'acme',
    route: 'acme.localhost/billing',
    path: '/billing',
    authenticated: false,
    description: 'A demo Viewer signs in from a protected billing link.',
    action: async page => {
      await page.fill('#login-email', 'viewer@acme.tenantos.local');
      await page.fill('#login-password', 'demo-password');
      await page.click('button[type=submit]');
    },
    readyText: 'You do not have access to this page',
    readySelector: '.state--denied',
  },
  ...[LAUNCHER_PAGE, ...ACHE_LIGHT]
    .filter((pageConfig) => DARK_BASE_IDS.includes(pageConfig.id))
    .map((pageConfig) => darkVariant(pageConfig)),
  ...CONFIGURED_TENANTS.filter((slug) => slug !== 'acme').flatMap((slug) =>
    pageForTenant(slug)
  ),
];

function demoAdminEmail(slug) {
  return `admin@${slug}.tenantos.local`;
}

async function cleanOldPngs(dir) {
  if (!existsSync(dir)) return;
  const entries = await readdir(dir);
  await Promise.all(
    entries
      .filter((name) => name.toLowerCase().endsWith('.png'))
      .map((name) => rm(path.join(dir, name)))
  );
}

async function seedContext(context, authenticated, slug, theme) {
  await context.addInitScript(
    ({ isAuthed, demoEmail, tenantSlug, selectedTheme }) => {
      try {
        localStorage.setItem('tenantos.theme', selectedTheme);
        localStorage.setItem('tenantos.sidebar.collapsed', 'false');
        // Fresh mock DB on each page load keeps every capture deterministic.
        localStorage.setItem('tenantos.mockdb.v2', '{}');
        // Keep each capture deterministic: clear browser-local Phase 4 and
        // Phase 5 preferences, notices and tutorial state.
        Object.keys(localStorage)
          .filter((key) =>
            [
              'tenantos.dashboard.',
              'tenantos.notices.',
              'tenantos.preferences.',
              'tenantos.tour.',
              'tenantos.onboarding.',
            ].some((prefix) => key.startsWith(prefix))
          )
          .forEach((key) => localStorage.removeItem(key));
        if (!tenantSlug) return;
        // Demo-only account reference. No token, password or permission profile
        // is persisted; the app resolves the email against the mock database.
        const demoKey = `tenantos.demo.account.${tenantSlug}`;
        const legacyKeys = [
          `tenantos.token.${tenantSlug}`,
          `tenantos.refresh.${tenantSlug}`,
          `tenantos.user.${tenantSlug}`,
        ];
        legacyKeys.forEach((key) => localStorage.removeItem(key));
        if (isAuthed) {
          localStorage.setItem(demoKey, demoEmail);
        } else {
          localStorage.removeItem(demoKey);
        }
      } catch {
        /* storage blocked: page still renders its default state */
      }
    },
    {
      isAuthed: authenticated,
      demoEmail: slug ? demoAdminEmail(slug) : null,
      tenantSlug: slug,
      selectedTheme: theme || 'light',
    }
  );
  // Abort real API calls so the existing mock layer provides deterministic data.
  await context.route(/\/api\/v1\//, (route) => route.abort('connectionrefused'));
}

async function waitForPageReady(page, pageConfig) {
  if (pageConfig.chunkState) {
    const target = pageConfig.chunkState === 'loading'
      ? page.locator('.skeleton').first()
      : page.getByRole('button', { name: 'Reload page' });
    await target.waitFor({ state: 'visible', timeout: 9000 });
    await page.evaluate(() => document.fonts.ready);
    return;
  }
  await page.getByText(pageConfig.readyText, { exact: true }).first().waitFor({
    state: 'visible',
    timeout: 20000,
  });
  if (pageConfig.readySelector) {
    await page.locator(pageConfig.readySelector).first().waitFor({
      state: 'visible',
      timeout: 20000,
    });
  }
  await page.waitForFunction(
    (allowError) =>
      !document.querySelector('.skeleton') &&
      !document.querySelector('.state__spinner') &&
      (allowError || !document.querySelector('.state--error')),
    Boolean(pageConfig.allowErrorState),
    { timeout: 15000 }
  );
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    );
  });
  await page.waitForTimeout(120);
}

async function makeContexts(browser, viewport, tenants, themes = ['light']) {
  const contexts = {};
  for (const theme of themes) {
    for (const slug of tenants) {
      for (const authenticated of [false, true]) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          locale: 'en-US',
          timezoneId: 'UTC',
          reducedMotion: 'reduce',
          colorScheme: theme,
        });
        await seedContext(context, authenticated, slug, theme);
        contexts[`${slug}:${authenticated ? 'auth' : 'anon'}:${theme}`] = context;
      }
    }
  }
  return contexts;
}

async function closeContexts(contexts) {
  for (const context of Object.values(contexts)) {
    await context.close();
  }
}

async function checkOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    viewportWidth: window.innerWidth,
    documentWidth: Math.max(
      document.documentElement.scrollWidth,
      document.body ? document.body.scrollWidth : 0
    ),
  }));
  if (metrics.documentWidth > metrics.viewportWidth + 1) {
    throw new Error(
      `Horizontal overflow on ${label}: document width ${metrics.documentWidth}px > viewport ${metrics.viewportWidth}px`
    );
  }
}

async function main() {
  const startedAt = Date.now();
  console.log('TenantOS UI screenshots: building frontend (mock mode)...');

  const { build, preview } = await import('vite');
  const { chromium } = await import('playwright');

  await build({
    root: frontendRoot,
    mode: 'production',
    logLevel: 'warn',
  });

  const server = await preview({
    root: frontendRoot,
    preview: {
      // Use localhost, not an IP: the app rejects IP hostnames as workspaces.
      host: 'localhost',
      port: 4173,
      strictPort: false,
      allowedHosts: ['.localhost', 'localhost', '127.0.0.1', '.tenantos.local'],
    },
    logLevel: 'warn',
  });

  const resolvedUrl = server.resolvedUrls?.local?.[0] || 'http://localhost:4173/';
  const previewPort = new URL(resolvedUrl).port || '4173';
  const baseUrl = `http://localhost:${previewPort}`;
  console.log(`Preview server: ${baseUrl}`);
  const pageUrl = (pageConfig) => `http://${pageConfig.host}:${previewPort}${pageConfig.path}`;
  const tenantSlugs = [
    ...new Set(['acme', ...PAGES.map((pageConfig) => pageConfig.tenant).filter(Boolean)]),
  ];

  await mkdir(desktopDir, { recursive: true });
  await mkdir(tabletDir, { recursive: true });
  await mkdir(mobileDir, { recursive: true });
  await cleanOldPngs(desktopDir);
  await cleanOldPngs(tabletDir);
  await cleanOldPngs(mobileDir);

  let browser;
  const failures = [];
  const captured = new Map();

  try {
    browser = await chromium.launch({ headless: true });

    for (const viewport of VIEWPORTS) {
      const contexts = await makeContexts(browser, viewport, tenantSlugs, THEMES);

      for (const pageConfig of PAGES) {
        if (pageConfig.viewports && !pageConfig.viewports.includes(viewport.id)) continue;
        const theme = pageConfig.theme || 'light';
        const contextKey = `${pageConfig.tenant || 'acme'}:${pageConfig.authenticated ? 'auth' : 'anon'}:${theme}`;
        const context = contexts[contextKey];
        if (!context) {
          failures.push({
            label: `${viewport.id}/${pageConfig.file}`,
            message: `Missing browser context ${contextKey}`,
          });
          continue;
        }
        const page = await context.newPage();
        const label = `${viewport.id}/${pageConfig.file}`;
        try {
          if (pageConfig.chunkState) {
            await page.route('**/UsersPage-*.js', route => {
              if (pageConfig.chunkState === 'recovery') return route.abort();
              // Keep this local chunk pending until the page closes.
              page.once('close', () => route.abort().catch(() => {}));
            });
          }
          await page.goto(pageUrl(pageConfig), {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          });
          if (pageConfig.action) await pageConfig.action(page);
          await page.addStyleTag({
            content:
              '*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important;caret-color:transparent!important}',
          });
          await waitForPageReady(page, pageConfig);
          if (pageConfig.afterReady) {
            await pageConfig.afterReady(page);
            await page.waitForTimeout(180);
          }
          if (pageConfig.fullPage !== false) {
            // Actions can scroll the page; sticky and fixed chrome repeats in full-page shots if it is not at the top.
            await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
            await page.waitForTimeout(60);
          }
          await checkOverflow(page, label);

          const destination = path.join(viewport.dir, pageConfig.file);
          if (pageConfig.screenshotTarget) {
            await page.locator(pageConfig.screenshotTarget).screenshot({
              path: destination,
              animations: 'disabled',
              caret: 'hide',
            });
          } else {
            await page.screenshot({
              path: destination,
              fullPage: pageConfig.fullPage !== false,
              animations: 'disabled',
              caret: 'hide',
            });
          }
          const info = await stat(destination);
          captured.set(`${viewport.id}:${pageConfig.id}`, {
            file: pageConfig.file,
            bytes: info.size,
          });
          console.log(`  ✓ ${label} (${Math.round(info.size / 1024)} KB)`);
        } catch (error) {
          failures.push({ label, message: error?.message || String(error) });
          console.error(`  ✗ ${label}: ${error?.message || error}`);
        } finally {
          await page.close();
        }
      }

      await closeContexts(contexts);
    }

    const responsivePages = PAGES.filter(
      (pageConfig) =>
        RESPONSIVE_PAGE_IDS.includes(pageConfig.id) && (pageConfig.theme || 'light') === 'light'
    );
    for (const check of RESPONSIVE_CHECKS) {
      const contexts = await makeContexts(browser, check, tenantSlugs, ['light']);
      for (const pageConfig of responsivePages) {
        const contextKey = `${pageConfig.tenant || 'acme'}:${pageConfig.authenticated ? 'auth' : 'anon'}:light`;
        const context = contexts[contextKey];
        const page = await context.newPage();
        const label = `${check.id} (${check.width}x${check.height})/${pageConfig.file}`;
        try {
          await page.goto(pageUrl(pageConfig), {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          });
          await waitForPageReady(page, pageConfig);
          await checkOverflow(page, label);
          console.log(`  ✓ ${label}`);
        } catch (error) {
          failures.push({ label, message: error?.message || String(error) });
          console.error(`  ✗ ${label}: ${error?.message || error}`);
        } finally {
          await page.close();
        }
      }
      await closeContexts(contexts);
    }
  } finally {
    if (browser) await browser.close();
    await new Promise((resolve) => {
      if (server.httpServer?.close) server.httpServer.close(resolve);
      else resolve();
    });
  }

  const manifest = {
    application: 'TenantOS',
    generatedAt: new Date().toISOString(),
    baseUrl,
    mockMode: true,
    tenants: tenantSlugs,
    themes: THEMES,
    viewports: Object.fromEntries(
      VIEWPORTS.map((viewport) => [
        viewport.id,
        { label: viewport.label, width: viewport.width, height: viewport.height },
      ])
    ),
    pages: PAGES.filter((pageConfig) =>
      VIEWPORTS.some((viewport) => captured.has(`${viewport.id}:${pageConfig.id}`))
    ).map((pageConfig) => {
      const desktop = captured.get(`desktop:${pageConfig.id}`);
      const tablet = captured.get('tablet:' + pageConfig.id);
      const mobile = captured.get(`mobile:${pageConfig.id}`);
      return {
        id: pageConfig.id,
        name: pageConfig.name,
        description: pageConfig.description,
        tenant: pageConfig.tenant,
        theme: pageConfig.theme || 'light',
        route: pageConfig.route,
        url: pageUrl(pageConfig),
        desktop: desktop ? `desktop/${desktop.file}` : null,
        tablet: tablet ? 'tablet/' + tablet.file : null,
        mobile: mobile ? `mobile/${mobile.file}` : null,
        capturedAt: new Date().toISOString(),
      };
    }),
    responsiveChecks: RESPONSIVE_CHECKS.map((check) => ({
      id: check.id,
      width: check.width,
      height: check.height,
    })),
    failures,
  };

  await writeFile(
    path.join(outputRoot, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`
  );
  if (manifest.pages.length) {
    await writeFile(path.join(outputRoot, 'index.html'), galleryHtml(manifest));
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
  if (failures.length) {
    console.error(
      `\nUI screenshot capture finished with ${failures.length} failure(s) in ${elapsed}s.`
    );
    process.exitCode = 1;
    return;
  }

  const imageCount = [...captured.values()].length;
  console.log(
    `\nDone: ${imageCount} images across ${manifest.pages.length} views in ${elapsed}s.`
  );
  console.log(`Gallery: ${path.join(outputRoot, 'index.html')}`);
  console.log(`Manifest: ${path.join(outputRoot, 'manifest.json')}`);
}

main().catch((error) => {
  console.error(`UI screenshot capture failed: ${error?.stack || error}`);
  process.exitCode = 1;
});

#!/usr/bin/env node
/**
 * Automated UI screenshot capture for TenantOS.
 *
 * Steps:
 *  1. Build the frontend with mock mode and the development-only ?tenant= tool on.
 *  2. Start a local Vite preview server.
 *  3. Seed deterministic mock sessions in Chromium localStorage.
 *  4. Capture every key route at desktop (1440x1000) and mobile (390x844).
 *  5. Write docs/ui-screenshots/manifest.json and docs/ui-screenshots/index.html.
 *
 * No backend or MongoDB is needed. API requests are aborted so the existing
 * mock API layer answers every call, and the app's auth flow still runs normally.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const outputRoot = path.resolve(repoRoot, 'docs', 'ui-screenshots');
const desktopDir = path.join(outputRoot, 'desktop');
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

const VIEWPORTS = [
  { id: 'desktop', label: 'Desktop', width: 1440, height: 1000, dir: desktopDir },
  { id: 'mobile', label: 'Mobile', width: 390, height: 844, dir: mobileDir },
];

// Extra responsive checks (no images saved) for the required laptop and tablet sizes.
const RESPONSIVE_CHECKS = [
  { id: 'laptop', width: 1280, height: 800 },
  { id: 'tablet', width: 768, height: 1024 },
];

function tenantPages(slug) {
  const prefix = slug === 'acme' ? '' : `${slug}-`;
  const name = slug[0].toUpperCase() + slug.slice(1);
  const host = `${slug}.localhost`;
  const routeLabel = (path) => `${host}${path}`;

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
        readyText: 'Welcome back',
        readySelector: '.stat',
        description:
          'KPIs, API usage trend, recent activity, workspace details and quick actions.',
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
        id: 'billing',
        name: 'Billing & usage',
        file: 'billing.png',
        tenant: slug,
        host,
        route: routeLabel('/billing'),
        path: '/billing',
        authenticated: true,
        readyText: 'Your Stripe subscription, renewal date and metered API usage.',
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
        readyText:
          'Make the workspace look like your brand. Turn optional features on or off.',
        readySelector: '.flag-list',
        description: 'Brand form, live preview and feature flag switches.',
      },
      {
        id: 'additional-pages',
        name: 'Additional pages',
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
      description: `${name} workspace login shell on ${host}.`,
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
      readyText: 'Welcome back',
      readySelector: '.stat',
      description: `${name} workspace dashboard with its own data and plan.`,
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

const PAGES = [
  {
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
  },
  ...CONFIGURED_TENANTS.flatMap((slug) => tenantPages(slug)),
];

function adminUser(slug) {
  return {
    id: 'usr-1',
    name: 'Ada Okafor',
    email: `admin@${slug}.tenantos.local`,
    roleId: 'role-admin',
    role: 'Admin',
    permissions: [
      'users.read',
      'users.invite',
      'users.update',
      'users.remove',
      'roles.read',
      'roles.assign',
      'roles.manage',
      'branding.update',
      'billing.read',
    ],
  };
}

function escapeHtml(value = '') {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function cleanOldPngs(dir) {
  if (!existsSync(dir)) return;
  const entries = await readdir(dir);
  await Promise.all(
    entries.filter((name) => name.toLowerCase().endsWith('.png')).map((name) => rm(path.join(dir, name)))
  );
}

async function seedContext(context, authenticated, slug) {
  await context.addInitScript(
    ({ isAuthed, admin, tenantSlug }) => {
      try {
        localStorage.setItem('tenantos.theme', 'light');
        localStorage.setItem('tenantos.sidebar.collapsed', 'false');
        // Fresh mock DB on each page load keeps every capture deterministic.
        localStorage.setItem('tenantos.mockdb.v2', '{}');
        if (!tenantSlug) return;
        if (isAuthed) {
          localStorage.setItem(`tenantos.token.${tenantSlug}`, 'mock-screenshot-session');
          localStorage.setItem(`tenantos.user.${tenantSlug}`, JSON.stringify(admin));
        } else {
          localStorage.removeItem(`tenantos.token.${tenantSlug}`);
          localStorage.removeItem(`tenantos.refresh.${tenantSlug}`);
          localStorage.removeItem(`tenantos.user.${tenantSlug}`);
        }
      } catch {
        /* storage blocked: page still renders its default state */
      }
    },
    {
      isAuthed: authenticated,
      admin: slug ? adminUser(slug) : null,
      tenantSlug: slug,
    }
  );
  // Abort real API calls so the existing mock layer provides deterministic data.
  await context.route(/\/api\/v1\//, (route) => route.abort('connectionrefused'));
}

async function waitForPageReady(page, pageConfig) {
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

async function makeContexts(browser, viewport, tenants) {
  const contexts = {};
  for (const slug of tenants) {
    for (const authenticated of [false, true]) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        locale: 'en-US',
        timezoneId: 'UTC',
        reducedMotion: 'reduce',
        colorScheme: 'light',
      });
      await seedContext(context, authenticated, slug);
      contexts[`${slug}:${authenticated ? 'auth' : 'anon'}`] = context;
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

function galleryHtml(manifest) {
  const generatedLabel = new Date(manifest.generatedAt).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const card = (page, viewport) => {
    const other = viewport.id === 'desktop' ? 'mobile' : 'desktop';
    const otherLabel = other === 'desktop' ? 'Desktop' : 'Mobile';
    const src = viewport.id === 'desktop' ? page.desktop : page.mobile;
    const caption = `${viewport.label} · ${page.route}`;
    return `
        <article class="shot${viewport.id === 'mobile' ? ' shot--mobile' : ''}" id="${viewport.id}-${escapeHtml(page.id)}">
          <button type="button" class="shot__preview" data-lightbox data-src="${escapeHtml(src)}" data-title="${escapeHtml(page.name)}" data-caption="${escapeHtml(caption)}" data-group="${viewport.id}" data-href="#${viewport.id}-${escapeHtml(page.id)}" aria-label="Enlarge ${escapeHtml(page.name)} ${escapeHtml(viewport.label)} screenshot">
            <img src="${escapeHtml(src)}" alt="${escapeHtml(page.name)} on ${escapeHtml(viewport.label.toLowerCase())}" loading="lazy" />
            <span class="shot__zoom">Click to enlarge</span>
          </button>
          <div class="shot__meta">
            <h3>${escapeHtml(page.name)}</h3>
            <code>${escapeHtml(page.route)}</code>
            <p>${escapeHtml(page.description)}</p>
            <a class="shot__switch" href="#${other}-${escapeHtml(page.id)}">View ${otherLabel} version</a>
          </div>
        </article>`;
  };

  const sections = VIEWPORTS.map((viewport) => {
    const cards = manifest.pages.map((page) => card(page, viewport)).join('');
    return `
      <section class="section" id="${viewport.id}" aria-labelledby="${viewport.id}-heading">
        <div class="section__head">
          <div>
            <span class="eyebrow">${escapeHtml(viewport.label)}</span>
            <h2 id="${viewport.id}-heading">${escapeHtml(viewport.label)} screenshots</h2>
          </div>
          <div class="section__meta">
            <span class="pill">${viewport.width} × ${viewport.height}</span>
            <span class="pill">${manifest.pages.length} pages</span>
          </div>
        </div>
        <div class="grid">${cards}
        </div>
      </section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>TenantOS · UI Screenshot Gallery</title>
    <style>
      :root {
        color-scheme: light;
        --bg: #f5f6f9;
        --surface: #ffffff;
        --border: #e3e6ed;
        --border-strong: #cfd5e0;
        --text: #141822;
        --secondary: #475063;
        --muted: #6a7385;
        --accent: #4f46e5;
        --accent-soft: #eef0ff;
        --overlay: rgba(10, 14, 22, 0.82);
        --shadow: 0 8px 24px -8px rgba(16, 24, 40, 0.16);
        --radius: 12px;
        font-family: 'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif;
      }
      * { box-sizing: border-box; }
      html { scroll-behavior: smooth; }
      body { margin: 0; color: var(--text); background: var(--bg); line-height: 1.5; }
      a { color: var(--accent); }
      button { font: inherit; cursor: pointer; }
      img { display: block; max-width: 100%; }
      .wrap { width: min(1480px, calc(100% - 48px)); margin: 0 auto; }
      .topbar {
        position: sticky; top: 0; z-index: 20;
        display: flex; align-items: center; justify-content: space-between; gap: 16px;
        padding: 12px 0; background: rgba(255, 255, 255, 0.94);
        border-bottom: 1px solid var(--border); backdrop-filter: blur(8px);
      }
      .topbar__inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; width: min(1480px, calc(100% - 48px)); margin: 0 auto; }
      .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: var(--text); }
      .brand__mark { display: grid; place-items: center; width: 32px; height: 32px; border-radius: 9px; background: #141822; color: #fff; font-weight: 750; font-size: 15px; }
      .brand__name { font-weight: 700; letter-spacing: -0.02em; }
      .brand__sub { display: block; margin-top: -2px; font-size: 11px; color: var(--muted); font-weight: 500; }
      .topnav { display: flex; align-items: center; gap: 6px; }
      .topnav a { padding: 7px 11px; border-radius: 8px; color: var(--secondary); text-decoration: none; font-size: 13px; font-weight: 600; }
      .topnav a:hover { background: var(--bg); color: var(--text); }
      .hero { padding: 40px 0 8px; }
      .hero h1 { margin: 0; font-size: clamp(28px, 4vw, 40px); line-height: 1.1; letter-spacing: -0.035em; }
      .hero p { max-width: 720px; margin: 12px 0 0; color: var(--muted); font-size: 14px; }
      .hero__meta { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 18px; }
      .pill { display: inline-flex; align-items: center; height: 26px; padding: 0 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); color: var(--secondary); font-size: 12px; font-weight: 600; }
      .pill--accent { border-color: #d4d8ff; background: var(--accent-soft); color: var(--accent); }
      .eyebrow { display: block; margin-bottom: 2px; color: var(--muted); font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; }
      .section { padding: 28px 0 8px; }
      .section + .section { margin-top: 16px; padding-top: 32px; border-top: 1px solid var(--border); }
      .section__head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
      .section__head h2 { margin: 0; font-size: 21px; letter-spacing: -0.02em; }
      .section__meta { display: flex; flex-wrap: wrap; gap: 6px; }
      .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(270px, 1fr)); gap: 18px; }
      .shot { display: flex; flex-direction: column; min-width: 0; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); overflow: hidden; }
      .shot__preview { position: relative; display: block; width: 100%; padding: 0; border: 0; background: #eef0f4; overflow: hidden; }
      .shot__preview img { width: 100%; aspect-ratio: 1440 / 1000; object-fit: cover; object-position: top center; transition: transform 0.25s ease; }
      .shot__preview:hover img { transform: scale(1.015); }
      .shot__zoom { position: absolute; right: 10px; bottom: 10px; padding: 5px 9px; border-radius: 7px; background: rgba(15, 19, 28, 0.82); color: #fff; font-size: 11px; font-weight: 600; opacity: 0; transition: opacity 0.18s ease; }
      .shot__preview:hover .shot__zoom, .shot__preview:focus-visible .shot__zoom { opacity: 1; }
      .shot__meta { display: flex; flex-direction: column; align-items: flex-start; gap: 4px; padding: 14px 15px 15px; }
      .shot__meta h3 { margin: 0; font-size: 14px; letter-spacing: -0.01em; }
      .shot__meta code { display: inline-block; max-width: 100%; padding: 1px 5px; border-radius: 5px; background: var(--bg); color: var(--secondary); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .shot__meta p { margin: 2px 0 4px; color: var(--muted); font-size: 12px; line-height: 1.45; }
      .shot__switch { font-size: 12px; font-weight: 600; text-decoration: none; }
      .shot__switch:hover { text-decoration: underline; }
      .shot--mobile .shot__preview { width: calc(100% - 36px); max-width: 236px; margin: 18px auto 0; border: 5px solid #1b2130; border-radius: 22px; background: #1b2130; }
      .shot--mobile .shot__preview img { aspect-ratio: 390 / 844; border-radius: 16px; }
      .shot--mobile .shot__zoom { right: 8px; bottom: 8px; }
      .footer { padding: 32px 0 48px; color: var(--muted); font-size: 12px; }
      .footer code { padding: 2px 6px; border-radius: 5px; background: var(--surface); border: 1px solid var(--border); color: var(--secondary); }
      /* Lightbox */
      .lightbox { position: fixed; inset: 0; z-index: 100; display: grid; place-items: center; padding: 18px; background: var(--overlay); }
      .lightbox[hidden] { display: none; }
      .lightbox__panel { display: flex; flex-direction: column; width: min(1320px, 100%); max-height: calc(100vh - 36px); background: var(--surface); border-radius: 16px; overflow: hidden; box-shadow: 0 32px 80px rgba(0, 0, 0, 0.45); }
      .lightbox__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; padding: 14px 16px; border-bottom: 1px solid var(--border); }
      .lightbox__title { margin: 0; font-size: 16px; letter-spacing: -0.015em; }
      .lightbox__caption { margin-top: 2px; color: var(--muted); font-size: 12px; }
      .lightbox__close { display: grid; place-items: center; width: 34px; height: 34px; border: 1px solid var(--border); border-radius: 9px; background: var(--surface); color: var(--secondary); font-size: 20px; line-height: 1; flex: none; }
      .lightbox__close:hover { background: var(--bg); color: var(--text); }
      .lightbox__body { flex: 1; min-height: 0; padding: 14px; overflow: auto; background: #eef0f4; text-align: center; }
      .lightbox__body img { display: inline-block; width: auto; max-width: 100%; height: auto; border-radius: 8px; box-shadow: 0 10px 30px rgba(16, 24, 40, 0.18); }
      .lightbox__foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 16px; border-top: 1px solid var(--border); }
      .lightbox__nav { display: flex; flex-wrap: wrap; gap: 8px; }
      .btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; padding: 0 12px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface); color: var(--text); font-size: 12.5px; font-weight: 600; text-decoration: none; }
      .btn:hover { background: var(--bg); }
      .btn--primary { border-color: var(--accent); background: var(--accent); color: #fff; }
      .btn--primary:hover { background: #4338ca; }
      .lightbox__counter { color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
      .lightbox__counterpart { font-size: 12.5px; font-weight: 600; text-decoration: none; }
      .lightbox__counterpart:hover { text-decoration: underline; }
      @media (max-width: 640px) {
        .wrap, .topbar__inner { width: calc(100% - 28px); }
        .brand__sub { display: none; }
        .topnav a { padding: 6px 8px; font-size: 12px; }
        .hero { padding-top: 26px; }
        .grid { grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
        .lightbox { padding: 8px; }
        .lightbox__panel { max-height: calc(100vh - 16px); border-radius: 12px; }
      }
      @media (prefers-reduced-motion: reduce) {
        html { scroll-behavior: auto; }
        *, *::before, *::after { transition: none !important; }
      }
    </style>
  </head>
  <body>
    <header class="topbar">
      <div class="topbar__inner">
        <a class="brand" href="#top">
          <span class="brand__mark" aria-hidden="true">T</span>
          <span>
            <span class="brand__name">TenantOS</span>
            <span class="brand__sub">UI Screenshot Gallery</span>
          </span>
        </a>
        <nav class="topnav" aria-label="Gallery sections">
          <a href="#desktop">Desktop</a>
          <a href="#mobile">Mobile</a>
        </nav>
      </div>
    </header>

    <main class="wrap" id="top">
      <section class="hero">
        <span class="eyebrow">Visual review</span>
        <h1>TenantOS UI Screenshots</h1>
        <p>Latest captured views of the TenantOS frontend, generated from deterministic mock data. Open any preview to enlarge it. This page uses relative image paths and works directly from disk.</p>
        <div class="hero__meta">
          <span class="pill pill--accent">Generated ${escapeHtml(generatedLabel)}</span>
          <span class="pill">${manifest.pages.length} pages</span>
          <span class="pill">Desktop 1440 × 1000</span>
          <span class="pill">Mobile 390 × 844</span>
        </div>
      </section>
${sections}
      <footer class="footer">
        Regenerate these screenshots with <code>cd frontend &amp;&amp; npm run ui:screenshots</code>. The command builds the app, serves a local preview, captures every route and rewrites this gallery plus <code>manifest.json</code>.
      </footer>
    </main>

    <div class="lightbox" id="lightbox" hidden role="dialog" aria-modal="true" aria-labelledby="lightbox-title">
      <div class="lightbox__panel">
        <div class="lightbox__head">
          <div>
            <h2 class="lightbox__title" id="lightbox-title"></h2>
            <div class="lightbox__caption" id="lightbox-caption"></div>
          </div>
          <button type="button" class="lightbox__close" id="lightbox-close" aria-label="Close preview">×</button>
        </div>
        <div class="lightbox__body">
          <img id="lightbox-img" alt="" />
        </div>
        <div class="lightbox__foot">
          <span class="lightbox__counter" id="lightbox-counter"></span>
          <a class="lightbox__counterpart" id="lightbox-counterpart" href="#"></a>
          <div class="lightbox__nav">
            <button type="button" class="btn" id="lightbox-prev">← Previous</button>
            <button type="button" class="btn" id="lightbox-next">Next →</button>
          </div>
        </div>
      </div>
    </div>

    <script>
      (function () {
        var lightbox = document.getElementById('lightbox');
        var img = document.getElementById('lightbox-img');
        var title = document.getElementById('lightbox-title');
        var caption = document.getElementById('lightbox-caption');
        var counter = document.getElementById('lightbox-counter');
        var counterpart = document.getElementById('lightbox-counterpart');
        var prev = document.getElementById('lightbox-prev');
        var next = document.getElementById('lightbox-next');
        var closeBtn = document.getElementById('lightbox-close');
        var triggers = Array.prototype.slice.call(document.querySelectorAll('[data-lightbox]'));
        var active = null;
        var lastFocus = null;

        function groupItems(group) {
          return triggers.filter(function (item) { return item.dataset.group === group; });
        }

        function show(trigger) {
          active = trigger;
          var group = trigger.dataset.group;
          var items = groupItems(group);
          var index = items.indexOf(trigger);
          img.src = trigger.dataset.src;
          img.alt = trigger.dataset.title + ' ' + group + ' screenshot';
          title.textContent = trigger.dataset.title;
          caption.textContent = trigger.dataset.caption;
          counter.textContent = (index + 1) + ' of ' + items.length + ' · ' + group;
          var other = group === 'desktop' ? 'mobile' : 'desktop';
          var otherPageId = trigger.dataset.href.replace(/^#desktop-|^#mobile-/, '');
          counterpart.href = '#' + other + '-' + otherPageId;
          counterpart.textContent = 'Open ' + (other === 'desktop' ? 'desktop' : 'mobile') + ' version';
          counterpart.onclick = function () { close(); };
          prev.disabled = items.length < 2;
          next.disabled = items.length < 2;
          prev.dataset.index = String((index - 1 + items.length) % items.length);
          next.dataset.index = String((index + 1) % items.length);
          lightbox.hidden = false;
          document.body.style.overflow = 'hidden';
          closeBtn.focus();
        }

        function step(direction) {
          if (!active) return;
          var items = groupItems(active.dataset.group);
          var index = items.indexOf(active);
          var target = items[(index + direction + items.length) % items.length];
          if (target) show(target);
        }

        function close() {
          lightbox.hidden = true;
          img.removeAttribute('src');
          active = null;
          document.body.style.overflow = '';
          if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
        }

        triggers.forEach(function (trigger) {
          trigger.addEventListener('click', function () {
            lastFocus = trigger;
            show(trigger);
          });
        });
        prev.addEventListener('click', function () { step(-1); });
        next.addEventListener('click', function () { step(1); });
        closeBtn.addEventListener('click', close);
        lightbox.addEventListener('mousedown', function (event) {
          if (event.target === lightbox) close();
        });
        document.addEventListener('keydown', function (event) {
          if (lightbox.hidden) return;
          if (event.key === 'Escape') close();
          if (event.key === 'ArrowLeft') step(-1);
          if (event.key === 'ArrowRight') step(1);
        });
      })();
    </script>
  </body>
</html>
`;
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
  const pageUrl = (pageConfig) =>
    `http://${pageConfig.host}:${previewPort}${pageConfig.path}`;
  const tenantSlugs = [...new Set(['acme', ...PAGES.map((pageConfig) => pageConfig.tenant).filter(Boolean)])];

  await mkdir(desktopDir, { recursive: true });
  await mkdir(mobileDir, { recursive: true });
  await cleanOldPngs(desktopDir);
  await cleanOldPngs(mobileDir);

  let browser;
  const failures = [];
  const captured = new Map();

  try {
    browser = await chromium.launch({ headless: true });

    for (const viewport of VIEWPORTS) {
      const contexts = await makeContexts(browser, viewport, tenantSlugs);

      for (const pageConfig of PAGES) {
        const contextKey = `${pageConfig.tenant || 'acme'}:${pageConfig.authenticated ? 'auth' : 'anon'}`;
        const context = contexts[contextKey];
        const page = await context.newPage();
        const label = `${viewport.id}/${pageConfig.file}`;
        try {
          await page.goto(pageUrl(pageConfig), {
            waitUntil: 'domcontentloaded',
            timeout: 30000,
          });
          await page.addStyleTag({
            content:
              '*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important;caret-color:transparent!important}',
          });
          await waitForPageReady(page, pageConfig);
          await checkOverflow(page, label);

          const destination = path.join(viewport.dir, pageConfig.file);
          await page.screenshot({
            path: destination,
            fullPage: true,
            animations: 'disabled',
            caret: 'hide',
          });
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

    for (const check of RESPONSIVE_CHECKS) {
      const contexts = await makeContexts(browser, check, tenantSlugs);
      for (const pageConfig of PAGES) {
        const contextKey = `${pageConfig.tenant || 'acme'}:${pageConfig.authenticated ? 'auth' : 'anon'}`;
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
    viewports: Object.fromEntries(
      VIEWPORTS.map((viewport) => [
        viewport.id,
        { label: viewport.label, width: viewport.width, height: viewport.height },
      ])
    ),
    pages: PAGES.filter((pageConfig) =>
      VIEWPORTS.every((viewport) => captured.has(`${viewport.id}:${pageConfig.id}`))
    ).map((pageConfig) => ({
      id: pageConfig.id,
      name: pageConfig.name,
      description: pageConfig.description,
      tenant: pageConfig.tenant,
      route: pageConfig.route,
      url: pageUrl(pageConfig),
      desktop: `desktop/${pageConfig.file}`,
      mobile: `mobile/${pageConfig.file}`,
      capturedAt: manifestTime(),
    })),
    failures,
  };

  await writeFile(path.join(outputRoot, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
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

  console.log(
    `\nDone: ${manifest.pages.length} pages × ${VIEWPORTS.length} viewports captured in ${elapsed}s.`
  );
  console.log(`Gallery: ${path.join(outputRoot, 'index.html')}`);
  console.log(`Manifest: ${path.join(outputRoot, 'manifest.json')}`);
}

function manifestTime() {
  return new Date().toISOString();
}

main().catch((error) => {
  console.error(`UI screenshot capture failed: ${error?.stack || error}`);
  process.exitCode = 1;
});

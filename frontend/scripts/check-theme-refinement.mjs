// Theme refinement browser verification. Runs against the mock build produced
// by `npm run ui:screenshots` (VITE_USE_MOCKS=true). No backend is used.
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const evidenceDir = path.join(repoRoot, 'docs', 'TenantOS-Kit', 'evidence', 'application');
const port = 3217;
const base = `http://localhost:${port}`;

const server = await preview({
  root: frontendRoot,
  preview: {
    host: 'localhost',
    port,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost', '.tenantos.local'],
  },
  logLevel: 'warn',
});

function parseRgb(value) {
  let match = value.match(/rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?)/);
  if (match) return match.slice(1, 4).map(Number);
  // color-mix() computes to CSS Color 4 syntax in Chromium/Firefox: color(srgb r g b / a).
  match = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/);
  if (match) return match.slice(1, 4).map((part) => Number(part) * 255);
  throw new Error(`Not an rgb colour: ${value}`);
}

function assertNeutral(value, label, { light = false, dark = false } = {}) {
  const [r, g, b] = parseRgb(value);
  assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 4, `${label}: not neutral (${value})`);
  if (light) assert.ok(r >= 230, `${label}: expected light background (${value})`);
  if (dark) assert.ok(r <= 40, `${label}: expected dark background (${value})`);
}

async function makeContext(browser, { width = 1440, height = 1000, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion,
    colorScheme: 'light',
  });
  await context.addInitScript(() => {
    try {
      if (!['dark', 'light'].includes(localStorage.getItem('tenantos.theme'))) {
        localStorage.setItem('tenantos.theme', 'light');
      }
      if (localStorage.getItem('tenantos.sidebar.collapsed') === null) {
        localStorage.setItem('tenantos.sidebar.collapsed', 'false');
      }
      localStorage.setItem('tenantos.mockdb.v2', '{}');
      Object.keys(localStorage)
        .filter((key) => /^tenantos\.(dashboard|notices|preferences|tour|onboarding)\./.test(key))
        .forEach((key) => localStorage.removeItem(key));
      for (const slug of ['acme', 'globex']) {
        localStorage.setItem(`tenantos.demo.account.${slug}`, `admin@${slug}.tenantos.local`);
      }
    } catch {
      /* storage blocked */
    }
  });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  return context;
}

async function ready(page, selector = '.stat') {
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.skeleton') && !document.querySelector('.state__spinner'),
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function go(page, route, slug = 'acme') {
  await page.goto(`${base}${route}?tenant=${slug}`, { waitUntil: 'domcontentloaded' });
}

async function themeState(page) {
  return page.evaluate(() => {
    const style = (selector) => getComputedStyle(document.querySelector(selector));
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      stored: localStorage.getItem('tenantos.theme'),
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      bodyBg: style('body').backgroundColor,
      sidebarBg: style('#app-sidebar').backgroundColor,
      topbarBg: style('.app-topbar').backgroundColor,
      linkColor: style('#app-sidebar .app-sidebar__link:not(.is-active)').color,
      activeLinkColor: style('#app-sidebar .app-sidebar__link.is-active').color,
    };
  });
}

async function checkNoOverflow(page, label) {
  const result = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0),
  }));
  assert.ok(result.document <= result.viewport + 1, `${label}: overflow ${result.document} > ${result.viewport}`);
}

async function toggleTheme(page) {
  await page.getByRole('button', { name: /Switch to .* theme/ }).click();
  // Wait for the 200ms colour transition to settle before reading computed colours.
  await page.waitForTimeout(300);
  await page.waitForFunction(() => {
    const sidebar = document.querySelector('#app-sidebar');
    if (!sidebar) return true;
    const bg = getComputedStyle(sidebar).backgroundColor;
    return bg === 'rgb(255, 255, 255)' || bg === 'rgb(17, 17, 17)';
  }, null, { timeout: 5000 });
}

async function runEngine(engine, report) {
  const browser = await engine.launch();
  const errors = [];
  try {
    const context = await makeContext(browser);
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 120)); });

    await go(page, '/dashboard');
    await ready(page);
    let state = await themeState(page);
    assert.equal(state.theme, 'light');
    assert.equal(state.meta, '#eef3fa');
    assertNeutral(state.sidebarBg, 'light sidebar', { light: true });
    assert.match(state.sidebarBg, /rgb\(255, 255, 255\)/);
    assertNeutral(state.topbarBg, 'light topbar', { light: true });
    assert.ok(parseRgb(state.linkColor)[0] < 90, 'light sidebar link is dark text');

    // Collapsed desktop sidebar in light theme.
    await page.locator('#app-sidebar .sidebar__collapse').click();
    await page.locator('.app-shell.is-collapsed').waitFor({ state: 'attached' });
    assert.equal(await page.locator('#app-sidebar .sidebar__label').first().isVisible(), false);
    state = await themeState(page);
    assert.match(state.sidebarBg, /rgb\(255, 255, 255\)/);
    await checkNoOverflow(page, `${engine.name()} collapsed light`);
    await page.locator('#app-sidebar .sidebar__collapse').click();
    await page.locator('.app-shell.is-collapsed').waitFor({ state: 'detached' });

    // Dark theme: neutral black sidebar, topbar and page.
    await toggleTheme(page);
    await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
    state = await themeState(page);
    assert.equal(state.stored, 'dark');
    assert.equal(state.meta, '#080808');
    assert.match(state.sidebarBg, /rgb\(17, 17, 17\)/);
    assertNeutral(state.topbarBg, 'dark topbar', { dark: true });
    assertNeutral(state.bodyBg, 'dark page', { dark: true });
    assert.deepEqual(parseRgb(state.bodyBg), [8, 8, 8]);
    assertNeutral(state.linkColor, 'dark sidebar link text');
    assert.ok(parseRgb(state.linkColor)[0] > 180, 'dark sidebar link is light text');
    const colors = await page.evaluate(() => {
      const active = document.querySelector('#app-sidebar .app-sidebar__link.is-active');
      const indicator = document.querySelector('.sidebar__nav-indicator');
      return {
        activeWeight: getComputedStyle(active).fontWeight,
        indicatorVisible: getComputedStyle(indicator).visibility,
        indicatorBg: getComputedStyle(indicator).backgroundColor,
      };
    });
    assert.ok(Number(colors.activeWeight) >= 600, 'active link keeps a weight cue');
    assert.equal(colors.indicatorVisible, 'visible');
    // The sliding indicator keeps the highlight accent (not a navy tint).
    const [ir, ig, ib] = parseRgb(colors.indicatorBg);
    assert.ok(ig >= ib && ig > 150, `navigation indicator accent: ${colors.indicatorBg}`);
    assert.ok(ir > 100, `navigation indicator is bright: ${colors.indicatorBg}`);

    // Collapsed sidebar stays dark.
    await page.locator('#app-sidebar .sidebar__collapse').click();
    await page.locator('.app-shell.is-collapsed').waitFor({ state: 'attached' });
    state = await themeState(page);
    assert.match(state.sidebarBg, /rgb\(17, 17, 17\)/);
    await page.locator('#app-sidebar .sidebar__collapse').click();
    await page.locator('.app-shell.is-collapsed').waitFor({ state: 'detached' });

    // Reload keeps the theme and the dark chrome.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await ready(page);
    state = await themeState(page);
    assert.equal(state.theme, 'dark');
    assert.equal(state.stored, 'dark');
    assert.match(state.sidebarBg, /rgb\(17, 17, 17\)/);

    // Workspace switch in the same origin keeps the persisted theme.
    await go(page, '/dashboard', 'globex');
    await ready(page);
    state = await themeState(page);
    assert.equal(state.theme, 'dark');
    assert.equal(state.stored, 'dark');
    await go(page, '/dashboard', 'acme');
    await ready(page);

    // Account menu and notification centre use neutral dark surfaces.
    await page.locator('.user-menu__trigger').click();
    await page.locator('.user-menu__panel').waitFor({ state: 'visible' });
    const menuBg = await page.locator('.user-menu__panel').evaluate((el) => getComputedStyle(el).backgroundColor);
    assertNeutral(menuBg, 'dark account menu', { dark: true });
    await page.keyboard.press('Escape');
    await page.locator('.user-menu__panel').waitFor({ state: 'hidden' });

    await page.locator('.notif-trigger').click();
    await page.locator('.notif-panel').waitFor({ state: 'visible' });
    const notif = await page.locator('.notif-panel').evaluate((el) => ({
      bg: getComputedStyle(el).backgroundColor,
      color: getComputedStyle(el).color,
    }));
    assertNeutral(notif.bg, 'dark notification panel', { dark: true });
    assert.ok(parseRgb(notif.color)[0] > 200, 'dark notification text is light');
    await page.keyboard.press('Escape');

    // Roles and Permissions: role selection, permission edit and revert still work.
    await go(page, '/roles');
    await ready(page, '.role-editor');
    await page.locator('.role-list__item').filter({ hasText: 'Billing Manager' }).click();
    await page.locator('.role-editor').waitFor({ state: 'visible' });
    const firstPermission = page.locator('.permission-group input').first();
    await firstPermission.check();
    await page.locator('.role-changes').waitFor({ state: 'visible' });
    await page.locator('.role-editor').getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.locator('.role-changes').waitFor({ state: 'hidden' });

    // Brand Studio: tenant branding and independent light/dark previews remain functional.
    await go(page, '/settings');
    await ready(page, '.brand-preview-card');
    await page.locator('.flag-list').waitFor({ state: 'visible' });
    const branding = await page.evaluate(() => ({
      primary: getComputedStyle(document.documentElement).getPropertyValue('--tenant-primary').trim(),
      markBg: getComputedStyle(document.querySelector('.brand-preview__mark')).backgroundColor,
    }));
    assert.ok(branding.primary.length > 0, 'tenant primary colour is applied');
    assert.notEqual(branding.markBg, 'rgba(0, 0, 0, 0)');
    const preview = page.locator('.brand-preview');
    assert.equal(await preview.getAttribute('data-preview-theme'), 'light');
    const previewLightBg = await preview.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.deepEqual(parseRgb(previewLightBg), [238, 243, 250]);
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.locator('.brand-preview[data-preview-theme="dark"]').waitFor({ state: 'visible' });
    const previewDarkBg = await preview.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.deepEqual(parseRgb(previewDarkBg), [8, 8, 8]);
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await page.locator('.brand-preview[data-preview-theme="light"]').waitFor({ state: 'visible' });

    // Both themes stay inside the viewport across pages and widths.
    for (const theme of ['dark', 'light']) {
      if ((await themeState(page)).theme !== theme) await toggleTheme(page);
      for (const route of ['dashboard', 'users', 'roles', 'settings', 'billing']) {
        await go(page, `/${route}`);
        await page.locator('main .page').first().waitFor({ state: 'visible' });
        await page.waitForFunction(() => !document.querySelector('.skeleton,.state__spinner'));
        for (const width of [320, 390, 768, 1024, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await checkNoOverflow(page, `${engine.name()} ${theme} /${route} ${width}`);
          const chrome = await themeState(page);
          if (theme === 'dark') {
            assert.match(chrome.sidebarBg, /rgb\(17, 17, 17\)/);
            assertNeutral(chrome.topbarBg, `${engine.name()} dark topbar ${width}`, { dark: true });
          } else {
            assert.match(chrome.sidebarBg, /rgb\(255, 255, 255\)/);
            assertNeutral(chrome.topbarBg, `${engine.name()} light topbar ${width}`, { light: true });
          }
        }
      }
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await context.close();

    // Mobile dashboard and drawer follow the selected theme.
    const mobile = await makeContext(browser, { width: 390, height: 844 });
    const phone = await mobile.newPage();
    phone.setDefaultTimeout(12000);
    phone.on('pageerror', (error) => errors.push(error.message));
    await go(phone, '/dashboard');
    await ready(phone);
    await checkNoOverflow(phone, `${engine.name()} mobile light`);
    let mobileState = await themeState(phone);
    assertNeutral(mobileState.topbarBg, `${engine.name()} mobile light topbar`, { light: true });
    assert.equal(await phone.locator('.app-topbar__menu').isVisible(), true);
    await phone.locator('.app-topbar__menu').click();
    await phone.locator('.app-shell.is-nav-open').waitFor({ state: 'attached' });
    mobileState = await themeState(phone);
    assert.match(mobileState.sidebarBg, /rgb\(255, 255, 255\)/);
    await checkNoOverflow(phone, `${engine.name()} mobile drawer light`);
    await phone.locator('#app-sidebar .sidebar__mobile-close').click();
    await phone.locator('.app-shell.is-nav-open').waitFor({ state: 'detached' });
    await toggleTheme(phone);
    await phone.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
    mobileState = await themeState(phone);
    assertNeutral(mobileState.topbarBg, `${engine.name()} mobile dark topbar`, { dark: true });
    assert.equal(await phone.locator('.app-topbar__menu').isVisible(), true);
    await phone.locator('.app-topbar__menu').click();
    await phone.locator('.app-shell.is-nav-open').waitFor({ state: 'attached' });
    mobileState = await themeState(phone);
    assert.match(mobileState.sidebarBg, /rgb\(17, 17, 17\)/);
    await checkNoOverflow(phone, `${engine.name()} mobile drawer dark`);
    await mobile.close();

    // Reduced motion disables colour transitions.
    const reduced = await makeContext(browser, { reducedMotion: 'reduce' });
    const quiet = await reduced.newPage();
    quiet.setDefaultTimeout(12000);
    await go(quiet, '/dashboard');
    await ready(quiet);
    const durations = await quiet.evaluate(() => ({
      sidebar: getComputedStyle(document.querySelector('#app-sidebar')).transitionDuration,
      topbar: getComputedStyle(document.querySelector('.app-topbar')).transitionDuration,
      indicator: getComputedStyle(document.querySelector('.sidebar__nav-indicator')).transitionDuration,
      body: getComputedStyle(document.body).transitionDuration,
    }));
    for (const [name, value] of Object.entries(durations)) {
      assert.ok(value.split(',').every((part) => part.trim() === '0s'), `reduced motion ${name}: ${value}`);
    }
    await toggleTheme(quiet);
    await quiet.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
    await reduced.close();

    assert.deepEqual(errors, []);
    report.engines.push({ engine: engine.name(), version: browser.version(), checks: 'passed' });
    console.log(`${engine.name()}: theme refinement PASS`);
  } finally {
    await browser.close();
  }
}

const report = { generatedAt: new Date().toISOString(), engines: [] };
try {
  for (const engine of [chromium, firefox, webkit]) {
    await runEngine(engine, report);
  }
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(path.join(evidenceDir, 'theme-refinement.json'), `${JSON.stringify(report, null, 2)}\n`);
  console.log('Theme refinement verification passed in Chromium, Firefox and WebKit.');
} finally {
  await new Promise((resolve) => {
    if (server.httpServer?.close) server.httpServer.close(resolve);
    else resolve();
  });
}

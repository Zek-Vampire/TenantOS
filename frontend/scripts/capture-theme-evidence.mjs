#!/usr/bin/env node
/**
 * Focused light/dark theme evidence capture.
 *
 * Usage: node scripts/capture-theme-evidence.mjs <label>   (default: after)
 *
 * Builds the frontend in mock mode, starts a local Vite preview server, and
 * captures the navigation, dashboard, roles, account menu, notification
 * centre, Brand Studio and mobile drawer in both themes.
 * Output: docs/ui-screenshots/theme-refinement/<label>/
 * This script leaves a mock build in dist; run `npm run build` afterwards.
 */
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const label = process.argv[2] || 'after';
const outputDir = path.join(repoRoot, 'docs', 'ui-screenshots', 'theme-refinement', label);
const port = 4179;

process.env.VITE_USE_MOCKS = 'true';
process.env.VITE_ENABLE_DEMO_TOOLS = 'true';
process.env.VITE_DEMO_TENANTS = process.env.VITE_DEMO_TENANTS || 'acme,globex';
process.env.VITE_APP_BASE_DOMAIN = process.env.VITE_APP_BASE_DOMAIN || 'tenantos.local';

const { build, preview } = await import('vite');
const { chromium } = await import('playwright');

console.log(`Theme evidence (${label}): building mock frontend...`);
await build({ root: frontendRoot, mode: 'production', logLevel: 'warn' });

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
await mkdir(outputDir, { recursive: true });

const base = `http://acme.localhost:${port}`;
const browser = await chromium.launch({ headless: true });
const failures = [];
const captured = [];

async function makeContext(theme, viewport) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion: 'reduce',
    colorScheme: theme,
  });
  await context.addInitScript(({ selectedTheme }) => {
    try {
      localStorage.setItem('tenantos.theme', selectedTheme);
      localStorage.setItem('tenantos.sidebar.collapsed', 'false');
      localStorage.setItem('tenantos.mockdb.v2', '{}');
      Object.keys(localStorage)
        .filter((key) => /^tenantos\.(dashboard|notices|preferences|tour|onboarding)\./.test(key))
        .forEach((key) => localStorage.removeItem(key));
      localStorage.setItem('tenantos.demo.account.acme', 'admin@acme.tenantos.local');
    } catch {
      /* storage blocked */
    }
  }, { selectedTheme: theme });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  return context;
}

async function ready(page, selector) {
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.skeleton') && !document.querySelector('.state__spinner'),
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(120);
}

async function shot(page, name, target) {
  const destination = path.join(outputDir, `${name}.png`);
  try {
    if (target) {
      await page.locator(target).first().screenshot({ path: destination, animations: 'disabled', caret: 'hide' });
    } else {
      await page.screenshot({ path: destination, fullPage: true, animations: 'disabled', caret: 'hide' });
    }
    captured.push(name);
    console.log(`  captured ${name}.png`);
  } catch (error) {
    failures.push(`${name}: ${error?.message || error}`);
    console.error(`  FAILED ${name}: ${error?.message || error}`);
  }
}

try {
  for (const theme of ['light', 'dark']) {
    const desktop = await makeContext(theme, { width: 1440, height: 1000 });
    const page = await desktop.newPage();
    page.setDefaultTimeout(12000);
    page.on('pageerror', (error) => failures.push(`${theme} desktop page error: ${error.message}`));

    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await ready(page, '.stat');
    await shot(page, `dashboard-${theme}`);
    await shot(page, `sidebar-${theme}`, '#app-sidebar');

    await page.locator('#app-sidebar .sidebar__collapse').click();
    await page.locator('.app-shell.is-collapsed').waitFor({ state: 'attached' });
    await page.waitForTimeout(320);
    await shot(page, `sidebar-collapsed-${theme}`, '#app-sidebar');
    await page.locator('#app-sidebar .sidebar__collapse').click();
    await page.locator('.app-shell.is-collapsed').waitFor({ state: 'detached' });

    await page.goto(`${base}/roles`, { waitUntil: 'domcontentloaded' });
    await ready(page, '.role-editor');
    await shot(page, `roles-${theme}`);

    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await ready(page, '.stat');
    await page.locator('.user-menu__trigger').click();
    await page.locator('.user-menu__panel').waitFor({ state: 'visible' });
    await page.waitForTimeout(160);
    await shot(page, `account-menu-${theme}`, null);
    await page.keyboard.press('Escape');
    await page.locator('.user-menu__panel').waitFor({ state: 'hidden' });

    await page.locator('.notif-trigger').click();
    await page.locator('.notif-panel').waitFor({ state: 'visible' });
    await page.waitForTimeout(160);
    await shot(page, `notification-centre-${theme}`, null);
    await page.keyboard.press('Escape');

    await page.goto(`${base}/settings`, { waitUntil: 'domcontentloaded' });
    await ready(page, '.brand-preview-card');
    await page.locator('.flag-list').waitFor({ state: 'visible' });
    await shot(page, `brand-studio-${theme}`, '.brand-preview-card');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.locator('.brand-preview[data-preview-theme="dark"]').waitFor({ state: 'visible' });
    await page.waitForTimeout(120);
    await shot(page, `brand-preview-dark-${theme}`, '.brand-preview-card');
    await desktop.close();

    const mobile = await makeContext(theme, { width: 390, height: 844 });
    const phone = await mobile.newPage();
    phone.setDefaultTimeout(12000);
    phone.on('pageerror', (error) => failures.push(`${theme} mobile page error: ${error.message}`));
    await phone.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await ready(phone, '.stat');
    await shot(phone, `mobile-dashboard-${theme}`);
    await phone.locator('.app-topbar__menu').click();
    await phone.locator('.app-shell.is-nav-open').waitFor({ state: 'attached' });
    await phone.waitForTimeout(320);
    await shot(phone, `mobile-drawer-${theme}`, null);
    await mobile.close();
  }
} finally {
  await browser.close();
  await new Promise((resolve) => {
    if (server.httpServer?.close) server.httpServer.close(resolve);
    else resolve();
  });
}

console.log(`Theme evidence (${label}): ${captured.length} images, ${failures.length} failures.`);
if (failures.length) {
  console.error(failures.join('\n'));
  process.exitCode = 1;
}

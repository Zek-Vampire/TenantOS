// Phase 4 focused visual evidence. Run after `npm run ui:screenshots` (mock
// build in dist/). Captures selected Phase 4 states into
// docs/TenantOS-Kit/evidence/upgrade/phase4/ and checks basic overflow.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const outputDir = path.join(repoRoot, 'docs', 'TenantOS-Kit', 'evidence', 'upgrade', 'phase4');
await mkdir(outputDir, { recursive: true });

const server = await preview({
  root: frontendRoot,
  preview: { host: 'localhost', port: 4174, strictPort: true, allowedHosts: ['.localhost', 'localhost'] },
  logLevel: 'warn',
});
const base = 'http://localhost:4174';
let browser;
const results = [];

async function makeContext(viewport, theme) {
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
        .filter((key) => key.startsWith('tenantos.dashboard.'))
        .forEach((key) => localStorage.removeItem(key));
      localStorage.setItem('tenantos.demo.account.acme', 'admin@acme.tenantos.local');
    } catch { /* storage blocked */ }
  }, { selectedTheme: theme });
  await context.route(/\/api\/v1\//, (route) => route.abort('connectionrefused'));
  return context;
}

async function ready(page, selector = '.stat') {
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForFunction(() => !document.querySelector('.skeleton') && !document.querySelector('.state__spinner'), null, { timeout: 15000 });
  await page.addStyleTag({ content: '*,*::before,*::after{animation-duration:0s!important;transition-duration:0s!important;caret-color:transparent!important}' });
  await page.evaluate(async () => { await document.fonts?.ready; });
  await page.waitForTimeout(150);
}

async function shot(page, name, target) {
  const destination = path.join(outputDir, name);
  if (target) await page.locator(target).first().screenshot({ path: destination, animations: 'disabled' });
  else await page.screenshot({ path: destination, fullPage: true, animations: 'disabled', caret: 'hide' });
  results.push(name);
  console.log('captured', name);
}

try {
  browser = await chromium.launch({ headless: true });
  const desktop = { width: 1440, height: 1000 };
  const mobile = { width: 390, height: 844 };

  // Light desktop: dashboard, chart window, layout editor, personalization, reset.
  {
    const context = await makeContext(desktop, 'light');
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`http://acme.localhost:4174/dashboard`);
    await ready(page);
    await shot(page, 'dashboard-light.png');
    await shot(page, 'workspace-health.png', '[data-widget="workspace-health"]');
    await shot(page, 'insights.png', '[data-widget="insights"]');

    await page.getByLabel('Usage window').selectOption('week');
    await page.getByText(/Compared with the previous 7 recorded days/).waitFor();
    await shot(page, 'usage-chart-week.png', '[data-widget="usage-trend"]');

    await page.getByRole('button', { name: 'Edit layout' }).click();
    await page.locator('.layout-editor').waitFor();
    await shot(page, 'dashboard-layout-editor.png');

    await page.getByRole('checkbox', { name: /Recent activity/ }).uncheck();
    await page.getByRole('button', { name: 'Done editing layout' }).click();
    await page.locator('[data-widget="activity"]').waitFor({ state: 'detached' });
    await shot(page, 'dashboard-personalized.png');

    await page.getByRole('button', { name: 'Edit layout' }).click();
    await page.getByRole('button', { name: 'Reset to default layout' }).first().click();
    await page.locator('[data-widget="activity"]').waitFor();
    await page.getByText('Layout reset to the default for this browser.').waitFor();
    await shot(page, 'dashboard-reset.png');

    await page.goto(`http://acme.localhost:4174/billing`);
    await ready(page, '.usage-card');
    await page.locator('.report-card').waitFor();
    await shot(page, 'billing-enhanced.png');
    await shot(page, 'report-table.png', '.report-card');

    // Empty range state on the usage report.
    await page.getByRole('textbox', { name: 'From' }).fill('2026-12-20');
    await page.getByRole('textbox', { name: 'To' }).fill('2026-12-25');
    await page.getByText('No usage records match this date range.').waitFor();
    await shot(page, 'report-empty.png', '.report-card');
    await context.close();
  }

  // Dark desktop: dashboard and member detail dialog.
  {
    const context = await makeContext(desktop, 'dark');
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`http://acme.localhost:4174/dashboard`);
    await ready(page);
    await shot(page, 'dashboard-dark.png');

    await page.goto(`http://acme.localhost:4174/users`);
    await ready(page, '.table');
    await page.getByRole('button', { name: 'Details' }).first().click();
    const dialog = page.locator('.member-detail');
    await dialog.waitFor({ state: 'visible' });
    await page.waitForTimeout(150);
    await shot(page, 'member-details-dark.png', '.member-detail');
    await page.screenshot({ path: path.join(outputDir, 'member-details-dark-backdrop.png') });
    results.push('member-details-dark-backdrop.png');
    const darkDialog = await dialog.evaluate((node) => {
      const style = getComputedStyle(node);
      return {
        color: style.color,
        background: style.backgroundColor,
        width: node.getBoundingClientRect().width,
        scrollWidth: node.scrollWidth,
        clientWidth: node.clientWidth,
      };
    });
    console.log('dark member dialog', JSON.stringify(darkDialog));
    await context.close();
  }

  // Mobile: dashboard, billing report and dark member dialog overflow.
  {
    const context = await makeContext(mobile, 'light');
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`http://acme.localhost:4174/dashboard`);
    await ready(page);
    await shot(page, 'dashboard-mobile.png');
    await page.goto(`http://acme.localhost:4174/billing`);
    await ready(page, '.usage-card');
    await page.locator('.report-card').waitFor();
    await shot(page, 'billing-mobile.png');
    const overflow = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth),
    }));
    if (overflow.document > overflow.viewport + 1) {
      throw new Error(`Mobile billing overflow: ${overflow.document} > ${overflow.viewport}`);
    }
    await context.close();
  }
  {
    const context = await makeContext(mobile, 'dark');
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto(`http://acme.localhost:4174/users`);
    await ready(page, '.table');
    await page.getByRole('button', { name: 'Details' }).first().click();
    await page.locator('.member-detail').waitFor({ state: 'visible' });
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(outputDir, 'member-details-mobile-dark.png') });
    results.push('member-details-mobile-dark.png');
    const dialog = await page.locator('.member-detail').evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { left: rect.left, right: rect.right, width: rect.width, viewport: window.innerWidth, scrollWidth: node.scrollWidth, clientWidth: node.clientWidth };
    });
    console.log('mobile dark member dialog', JSON.stringify(dialog));
    if (dialog.left < -1 || dialog.right > dialog.viewport + 1) {
      throw new Error('Mobile dark member dialog overflows the viewport');
    }
    await context.close();
  }

  console.log(`Done: ${results.length} Phase 4 evidence images in ${outputDir}`);
} finally {
  if (browser) await browser.close();
  await new Promise((resolve) => {
    if (server.httpServer?.close) server.httpServer.close(resolve);
    else resolve();
  });
}

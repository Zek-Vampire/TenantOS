#!/usr/bin/env node
/**
 * Captures focused Day 4 billing visual evidence outside frontend/src:
 * docs/TenantOS-Kit/evidence/day4-billing/
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const outDir = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'day4-billing');
await mkdir(outDir, { recursive: true });

const server = await preview({
  root: frontendRoot,
  preview: {
    host: 'localhost',
    port: 3297,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost'],
  },
  logLevel: 'warn',
});

const base = 'http://acme.localhost:3297';
const manifest = { capturedAt: new Date().toISOString(), shots: [] };
let browser;

async function signIn(page, { theme = 'light', pathName = '/billing' } = {}) {
  await page.addInitScript((t) => {
    try { localStorage.setItem('tenantos.theme', t); } catch { /* ignore */ }
  }, theme);
  await page.goto(`${base}${pathName}`);
  await page.locator('#login-email').waitFor({ state: 'visible' });
  await page.fill('#login-email', 'admin@acme.tenantos.local');
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type="submit"]');
  await page.locator('.subscription-card').waitFor({ state: 'visible' });
  await page.waitForTimeout(450);
}

try {
  browser = await chromium.launch({ headless: true });

  // Desktop light captures
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) && !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  await signIn(page, { theme: 'light' });

  // 1. Subscription overview
  await page.screenshot({ path: path.join(outDir, '01-subscription-overview.png') });
  manifest.shots.push('01-subscription-overview.png');

  // 9. Unavailable billing operations
  await page.locator('[aria-labelledby="billing-actions-title"]').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(outDir, '09-unavailable-billing-actions.png') });
  manifest.shots.push('09-unavailable-billing-actions.png');

  // 2. Usage metrics
  await page.locator('.usage-card').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, '02-usage-metrics.png') });
  manifest.shots.push('02-usage-metrics.png');

  // 3. Billing history
  const history = page.locator('[aria-labelledby="billing-history-title"]');
  await history.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(outDir, '03-billing-history.png') });
  manifest.shots.push('03-billing-history.png');

  // 4. Invoice status filter (Paid)
  await history.getByLabel('Filter invoices by status').selectOption('paid');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, '04-invoice-status-filter.png') });
  manifest.shots.push('04-invoice-status-filter.png');

  // 5. Empty billing history (filtered to draft)
  await history.getByLabel('Filter invoices by status').selectOption('draft');
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(outDir, '05-empty-billing-history.png') });
  manifest.shots.push('05-empty-billing-history.png');
  await history.getByRole('button', { name: 'Show all invoices' }).click();

  // 6. Permission denied (viewer)
  await page.selectOption('[aria-label="View as demo user"]', 'viewer@acme.tenantos.local');
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, '06-billing-permission-denied.png') });
  manifest.shots.push('06-billing-permission-denied.png');
  await ctx.close();

  // 8. Dark-theme billing page
  const darkCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await darkCtx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) && !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  const dPage = await darkCtx.newPage();
  await signIn(dPage, { theme: 'dark' });
  await dPage.locator('[aria-labelledby="billing-history-title"]').scrollIntoViewIfNeeded();
  await dPage.waitForTimeout(300);
  await dPage.screenshot({ path: path.join(outDir, '08-dark-billing-page.png') });
  manifest.shots.push('08-dark-billing-page.png');
  await darkCtx.close();

  // 7. Mobile billing history
  const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true });
  await mobCtx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) && !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  const mPage = await mobCtx.newPage();
  await signIn(mPage, { theme: 'light' });
  await mPage.locator('[aria-labelledby="billing-history-title"]').scrollIntoViewIfNeeded();
  await mPage.waitForTimeout(300);
  await mPage.screenshot({ path: path.join(outDir, '07-mobile-billing-history.png') });
  manifest.shots.push('07-mobile-billing-history.png');
  await mobCtx.close();

  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(JSON.stringify(manifest, null, 2));
} finally {
  await browser?.close().catch(() => {});
  server.httpServer.close();
}

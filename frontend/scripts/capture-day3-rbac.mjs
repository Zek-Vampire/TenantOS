#!/usr/bin/env node
/**
 * Captures focused Day 3 RBAC & security visual evidence outside frontend/src:
 * docs/TenantOS-Kit/evidence/day3-rbac/
 */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const outDir = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'day3-rbac');
await mkdir(outDir, { recursive: true });

const server = await preview({
  root: frontendRoot,
  preview: {
    host: 'localhost',
    port: 3296,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost'],
  },
  logLevel: 'warn',
});

const base = 'http://acme.localhost:3296';
const results = { capturedAt: new Date().toISOString(), shots: [] };
let browser;

try {
  browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) && !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);

  await page.goto(`${base}/users`);
  await page.locator('#login-email').waitFor({ state: 'visible' });
  await page.fill('#login-email', 'admin@acme.tenantos.local');
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type="submit"]');
  await page.locator('.users-card .table').waitFor({ state: 'visible' });
  await page.waitForTimeout(450);

  // 1. Role assignment confirmation dialog
  const roleSelect = page.getByLabel('Role for viewer@acme.tenantos.local');
  await roleSelect.selectOption('role-billing');
  await page.getByRole('heading', { name: 'Confirm role change?' }).waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(outDir, '01-role-assign-confirm.png') });
  results.shots.push('01-role-assign-confirm.png');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // 2. Member details dialog showing immutable role key & description
  await page.locator('tbody tr').filter({ hasText: 'viewer@acme.tenantos.local' }).getByRole('button', { name: 'Details' }).click();
  await page.getByRole('heading', { name: 'Member details' }).waitFor({ state: 'visible' });
  await page.screenshot({ path: path.join(outDir, '02-member-details.png') });
  results.shots.push('02-member-details.png');
  await page.getByRole('button', { name: 'Close' }).click();

  // 3. Invite user dialog with custom role key & demo-only disclaimer
  await page.getByRole('button', { name: 'Invite user' }).click();
  await page.getByRole('heading', { name: 'Invite a teammate' }).waitFor({ state: 'visible' });
  await page.locator('#invite-role').selectOption('role-billing');
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(outDir, '03-invite-custom-role.png') });
  results.shots.push('03-invite-custom-role.png');
  await page.getByRole('button', { name: 'Cancel' }).click();

  // 4. Feature flags panel with demo-only label
  await page.goto(`${base}/settings`);
  await page.locator('.flag-list').waitFor({ state: 'visible' });
  await page.locator('.flag-list').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(outDir, '04-feature-flags.png') });
  results.shots.push('04-feature-flags.png');

  // 5. Permission-denied view as viewer on /billing
  await page.selectOption('[aria-label="View as demo user"]', 'viewer@acme.tenantos.local');
  await page.waitForTimeout(350);
  await page.goto(`${base}/billing`);
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(outDir, '05-permission-denied.png') });
  results.shots.push('05-permission-denied.png');

  await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(results, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
} finally {
  await browser?.close().catch(() => {});
  server.httpServer.close();
}

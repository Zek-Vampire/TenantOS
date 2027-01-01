import assert from 'node:assert/strict';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const day6Dir = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'upgrade', 'day6');
const day7Root = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'upgrade', 'day7');
const demoDir = path.join(day7Root, 'demo');
const fixtureDir = path.join(day7Root, 'controlled-contract-fixture');
const integratedDir = path.join(day7Root, 'actual-integrated-backend');

await mkdir(demoDir, { recursive: true });
await mkdir(fixtureDir, { recursive: true });
await mkdir(integratedDir, { recursive: true });

// Run against the mock preview build produced with VITE_USE_MOCKS=true VITE_ENABLE_DEMO_TOOLS=true.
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

async function interceptLocal(context) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
}

async function settlePage(page) {
  await page.waitForFunction(() => !document.querySelector('.skeleton, .state__spinner'), { timeout: 15000 }).catch(() => {});
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (typeof document.getAnimations === 'function') {
      const running = document.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished');
      await Promise.all(running.map((a) => a.finished.catch(() => {})));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function revealAllAndSettle(page) {
  await page.evaluate(async () => {
    const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    for (let y = 0; y <= maxY; y += Math.max(300, Math.round(window.innerHeight * 0.6))) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 90));
    }
    window.scrollTo(0, maxY);
    await new Promise((r) => setTimeout(r, 180));
    window.scrollTo(0, 0);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
  await settlePage(page);
  const hiddenCount = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('[data-reveal]')).filter(
      (el) => Number(getComputedStyle(el).opacity) < 0.99
    ).length;
  });
  return hiddenCount;
}

async function signIn(page, email, readySelector = '#app-sidebar') {
  await page.fill('#login-email', email);
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type="submit"]');
  await page.locator(readySelector).first().waitFor({ state: 'visible', timeout: 15000 });
  await settlePage(page);
}

const summary = {
  capturedAt: new Date().toISOString(),
  mode: 'DEMO (mock preview build) + CONTROLLED CONTRACT FIXTURES (in-memory Vite harness)',
  actualIntegratedBackend: 'BLOCKED',
  demoCaptures: {},
  fixtureCopies: [],
};

let browser;
try {
  browser = await chromium.launch();
  const base = 'http://acme.localhost:3297';

  // 1. Sign-in screen (Acme light)
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await interceptLocal(ctx);
    const page = await ctx.newPage();
    await page.goto(`${base}/login`);
    await page.locator('#login-email').waitFor({ state: 'visible' });
    await settlePage(page);
    await page.screenshot({ path: path.join(demoDir, '01-signin-acme-light.png') });
    summary.demoCaptures['01-signin-acme-light.png'] = { overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };
    await ctx.close();
  }

  // 2. Admin full flow (dashboard, roles, members, branding, billing light/dark, usage report, invoices)
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await interceptLocal(ctx);
    const page = await ctx.newPage();
    await page.goto(`${base}/dashboard`);
    await signIn(page, 'admin@acme.tenantos.local');
    const dashHidden = await revealAllAndSettle(page);
    assert.equal(dashHidden, 0, `Admin dashboard had ${dashHidden} hidden reveal elements`);
    await page.screenshot({ path: path.join(demoDir, '02-dashboard-admin-light.png') });
    summary.demoCaptures['02-dashboard-admin-light.png'] = { hidden: dashHidden, overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };

    for (const [route, file] of [
      ['/users', '06-users-admin-light.png'],
      ['/roles', '07-roles-admin-light.png'],
      ['/settings', '08-branding-admin-light.png'],
    ]) {
      await page.goto(`${base}${route}`);
      await settlePage(page);
      const hidden = await revealAllAndSettle(page);
      await page.screenshot({ path: path.join(demoDir, file) });
      summary.demoCaptures[file] = { hidden, overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };
    }

    // Billing light (full page) + focused usage report + focused invoice history + dark mode
    await page.goto(`${base}/billing`);
    await settlePage(page);
    const billLightHidden = await revealAllAndSettle(page);
    assert.equal(billLightHidden, 0, `Billing light had ${billLightHidden} hidden reveal elements`);
    await page.screenshot({ path: path.join(demoDir, '09-billing-admin-light.png'), fullPage: true });
    summary.demoCaptures['09-billing-admin-light.png'] = { hidden: billLightHidden, overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };

    const usageSection = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Usage report' }) }).first();
    if (await usageSection.count()) {
      await usageSection.scrollIntoViewIfNeeded();
      await settlePage(page);
      await usageSection.screenshot({ path: path.join(demoDir, '10-usage-report-admin-light.png') });
      summary.demoCaptures['10-usage-report-admin-light.png'] = { captured: true };
    }

    const invoiceSection = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Billing history' }) }).first();
    if (await invoiceSection.count()) {
      await invoiceSection.scrollIntoViewIfNeeded();
      await settlePage(page);
      await invoiceSection.screenshot({ path: path.join(demoDir, '11-billing-history-admin-light.png') });
      summary.demoCaptures['11-billing-history-admin-light.png'] = { captured: true };
    }

    // Switch to dark theme deterministically and wait for view transition + animations
    await page.evaluate(() => window.scrollTo(0, 0));
    await settlePage(page);
    await page.getByRole('button', { name: /Switch to dark theme|Dark mode/i }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', { timeout: 5000 });
    await page.waitForTimeout(950);
    const billDarkHidden = await revealAllAndSettle(page);
    assert.equal(billDarkHidden, 0, `Billing dark had ${billDarkHidden} hidden reveal elements`);
    await page.screenshot({ path: path.join(demoDir, '12-billing-admin-dark.png'), fullPage: true });
    summary.demoCaptures['12-billing-admin-dark.png'] = { hidden: billDarkHidden, overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };
    await ctx.close();
  }

  // 3. Manager & Viewer dashboards + Viewer restricted /billing route
  for (const [role, file, checkRestricted] of [
    ['manager', '03-dashboard-manager-light.png', false],
    ['viewer', '04-dashboard-viewer-light.png', true],
  ]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await interceptLocal(ctx);
    const page = await ctx.newPage();
    await page.goto(`${base}/dashboard`);
    await signIn(page, `${role}@acme.tenantos.local`);
    const hidden = await revealAllAndSettle(page);
    await page.screenshot({ path: path.join(demoDir, file) });
    summary.demoCaptures[file] = { hidden, overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };

    if (checkRestricted) {
      await page.goto(`${base}/billing`);
      await page.getByRole('alert').waitFor({ state: 'visible' });
      await settlePage(page);
      await page.screenshot({ path: path.join(demoDir, '05-billing-restricted-viewer.png') });
      summary.demoCaptures['05-billing-restricted-viewer.png'] = { restrictedAlertVisible: true };
    }
    await ctx.close();
  }

  // 4. Mobile permission-filtered drawer (Viewer 375x812)
  {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
    await interceptLocal(ctx);
    const page = await ctx.newPage();
    await page.goto(`${base}/dashboard`);
    await signIn(page, 'viewer@acme.tenantos.local', '.app-topbar');
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.locator('#app-sidebar').waitFor({ state: 'visible' });
    await settlePage(page);
    await page.screenshot({ path: path.join(demoDir, '13-mobile-nav-viewer.png') });
    summary.demoCaptures['13-mobile-nav-viewer.png'] = { overflow: await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth) };
    await ctx.close();
  }

  // Copy freshly captured Day 6 controlled M2 contract-fixture PNGs into Day 7 fixture directory
  const fixtureFiles = [
    '05-fixture-sub-scheduled-cancel-metered.png',
    '06-fixture-sync-pending.png',
    '07-fixture-sync-retrying.png',
    '08-fixture-sync-failed.png',
    '09-fixture-sync-synced.png',
    '10-fixture-invoices-m2-hasmore.png',
  ];
  for (const name of fixtureFiles) {
    await copyFile(path.join(day6Dir, name), path.join(fixtureDir, name));
    summary.fixtureCopies.push(name);
  }

  await writeFile(
    path.join(demoDir, 'README.md'),
    '# Day 7 Demo Evidence\n\nAll screenshots in this directory are **DEMO** captures produced from the mock preview build (`VITE_USE_MOCKS=true VITE_ENABLE_DEMO_TOOLS=true`). They are NOT live backend evidence.\n'
  );
  await writeFile(
    path.join(fixtureDir, 'README.md'),
    '# Day 7 Controlled Contract-Fixture Evidence\n\nAll screenshots in this directory are **CONTROLLED CONTRACT FIXTURE** captures produced via `scripts/capture-day6-fixtures.mjs` against M2 published service projection shapes (`Subscription`, `Usage`, `InvoicePage`). They are NOT live backend evidence.\n'
  );
  await writeFile(
    path.join(integratedDir, 'README.md'),
    '# Day 7 Actual Integrated Backend Evidence — BLOCKED\n\nNo actual integrated backend screenshots were captured because combined assembly verification is **BLOCKED**:\n\n1. Docker daemon is stopped and no local `mongod` binary is installed in this environment.\n2. `origin/Godson` (`c180d9b98a8493529030f27569f5e044c731c463`) does not mount `GET /api/v1/billing/subscription` or `GET /api/v1/billing/usage` and its webhook handler does not invoke `processWebhookEvent`.\n3. Cross-branch RBAC HTTP/service contract mismatches remain unresolved (`role` vs `roleKey`, `expectedRevision` string vs number, no current-user granular permission endpoint, no permission-removal route).\n4. `LIVE_BILLING_ENABLED` remains `false` and live RBAC evaluation remains fail closed.\n\nDo not substitute demo or fixture screenshots here.\n'
  );
  await writeFile(path.join(day7Root, 'day7-evidence.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await browser?.close();
  await new Promise((resolve) => server.httpServer.close(resolve));
}

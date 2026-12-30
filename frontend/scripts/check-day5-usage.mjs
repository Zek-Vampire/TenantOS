import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

// Run against the mock preview build produced by VITE_USE_MOCKS=true VITE_ENABLE_DEMO_TOOLS=true.
const EVIDENCE_DIR = '../docs/TenantOS-Kit/evidence/upgrade/day5';
await mkdir(EVIDENCE_DIR, { recursive: true });

const server = await preview({
  preview: {
    host: 'localhost',
    port: 3209,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost'],
  },
});

async function signIn(page, slug) {
  await page.fill('#login-email', `admin@${slug}.tenantos.local`);
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type=submit]');
  await page.locator('#app-sidebar').first().waitFor({ state: 'visible' });
}

async function waitForMeterSettled(page) {
  const meter = page.locator('[role=progressbar]').first();
  await meter.waitFor({ state: 'visible' });
  await meter.evaluate(async (el) => {
    const fill = el.firstElementChild;
    if (!fill) return;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    if (typeof fill.getAnimations === 'function') {
      const anims = fill.getAnimations().filter((a) => a.playState !== 'finished');
      await Promise.all(anims.map((a) => a.finished.catch(() => {})));
    }
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  return meter.evaluate((el) => {
    const fill = el.firstElementChild;
    const style = getComputedStyle(fill);
    const trackWidth = el.getBoundingClientRect().width;
    const fillWidth = fill.getBoundingClientRect().width;
    return {
      value: Number(el.getAttribute('aria-valuenow')),
      width: Math.round((100 * fillWidth) / trackWidth),
      trackWidth: Math.round(trackWidth * 100) / 100,
      motion: style.transitionDuration,
      animationName: style.animationName,
      animationDuration: style.animationDuration,
      runningAnimations: typeof fill.getAnimations === 'function'
        ? fill.getAnimations().filter((a) => a.playState === 'running').length
        : 0,
    };
  });
}

const results = {
  capturedAt: new Date().toISOString(),
  engines: {},
  responsive: {},
  checks: {},
};

try {
  // Cross-engine verification for Acme and Globex.
  for (const [engineName, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    let browser;
    try {
      browser = await launcher.launch();
      const engineData = {};
      for (const slug of ['acme', 'globex']) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
        const page = await context.newPage();
        page.setDefaultTimeout(10000);
        const errors = [];
        const blockedUsagePosts = [];
        page.on('pageerror', (err) => errors.push(err.message));
        await page.route('**/*', (route) => {
          const req = route.request();
          const url = new URL(req.url());
          if (url.pathname.includes('/billing/usage') && req.method() !== 'GET') {
            blockedUsagePosts.push(`${req.method()} ${url.pathname}`);
            return route.abort();
          }
          return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
            !url.pathname.startsWith('/api/')
            ? route.continue()
            : route.abort();
        });

        const base = `http://${slug}.localhost:3209`;
        await page.goto(`${base}/dashboard`);
        await page.locator('#login-email').waitFor({ state: 'visible' });
        await signIn(page, slug);
        await page.locator('#app-sidebar').getByRole('link', { name: /Billing/i }).click();
        await page.locator('.usage-card').waitFor({ state: 'visible' });

        // Exact table selector check.
        const summary = page.locator('.usage-data summary');
        await summary.press('Enter');
        const table = page.getByRole('table', { name: 'Daily API requests', exact: true });
        await table.waitFor({ state: 'visible' });
        const tableValues = await table.locator('tbody tr').evaluateAll((rows) =>
          rows.map((row) => `${row.cells[0].textContent}: ${row.cells[1].textContent} requests`)
        );
        const barTitles = await page.locator('.usage-bars__col').evaluateAll((cols) =>
          cols.map((col) => col.title)
        );
        assert.ok(tableValues.length > 0, `${engineName}/${slug}: empty daily table`);
        assert.deepEqual(tableValues, barTitles, `${engineName}/${slug}: table/bar mismatch`);

        // Confirm Billing history + UsageReport are both present and distinct.
        await page.getByRole('heading', { name: 'Billing history' }).waitFor({ state: 'visible' });
        await page.getByRole('heading', { name: 'Usage report' }).waitFor({ state: 'visible' });

        // Verify refresh button works read-only.
        const refreshBtn = page.locator('.usage-card').getByRole('button', { name: 'Refresh' });
        await refreshBtn.click();
        await page.locator('.usage-card .badge', { hasText: 'Synced' }).waitFor({ state: 'visible' });

        const meter = await waitForMeterSettled(page);
        const tolerance = meter.trackWidth > 0 ? Math.ceil(100 / meter.trackWidth) : 0;
        assert.ok(
          Math.abs(meter.value - meter.width) <= tolerance,
          `${engineName}/${slug}: meter ${meter.width}% vs ${meter.value}%`
        );

        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.equal(overflow, 0, `${engineName}/${slug}: horizontal overflow ${overflow}`);
        assert.deepEqual(blockedUsagePosts, [], `${engineName}/${slug}: unexpected browser usage mutation`);
        assert.deepEqual(errors, [], `${engineName}/${slug}: page errors ${errors.join('; ')}`);

        // Verify pending Stripe buttons stay disabled.
        for (const label of ['Manage plan (unavailable)', 'Customer portal (unavailable)', 'Cancel subscription (unavailable)']) {
          assert.equal(await page.getByRole('button', { name: label }).isDisabled(), true);
        }

        engineData[slug] = { rows: tableValues.length, meter, overflow };
        await context.close();
      }

      results.engines[engineName] = { status: 'PASS', version: browser.version(), tenants: engineData };
    } finally {
      await browser?.close();
    }
  }

  // Chromium focused checks: responsive widths, reversed range, CSV export, dark theme, reduced motion, and Day 5 evidence screenshots.
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
        !url.pathname.startsWith('/api/')
        ? route.continue()
        : route.abort();
    });

    await page.goto('http://acme.localhost:3209/dashboard');
    await signIn(page, 'acme');
    await page.goto('http://acme.localhost:3209/billing');
    await page.locator('.usage-card').waitFor({ state: 'visible' });
    await waitForMeterSettled(page);

    // Light-mode Day 5 overview captures.
    await page.locator('.subscription-card').screenshot({ path: `${EVIDENCE_DIR}/01-subscription-overview.png` });
    await page.locator('.usage-card').screenshot({ path: `${EVIDENCE_DIR}/02-usage-overview.png` });
    await page.getByRole('heading', { name: 'Billing history' }).locator('..').locator('..').locator('..').screenshot({ path: `${EVIDENCE_DIR}/03-billing-history.png` });

    // Filtered UsageReport + CSV export check.
    const reportSection = page.locator('section[aria-labelledby="usage-report-title"]');
    const dateInputs = reportSection.locator('input[type="date"]');
    const minDate = await dateInputs.first().getAttribute('min');
    const maxDate = await dateInputs.last().getAttribute('max');
    if (minDate && maxDate) {
      await dateInputs.first().fill(maxDate);
      await dateInputs.last().fill(minDate);
      await reportSection.getByText(/start date is after the end date/i).waitFor({ state: 'visible' });
      assert.equal(await reportSection.getByRole('button', { name: /Export CSV/ }).isDisabled(), true);
      await reportSection.screenshot({ path: `${EVIDENCE_DIR}/04-usage-report-reversed-range.png` });
      await reportSection.getByRole('button', { name: 'Clear range' }).click();
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      reportSection.getByRole('button', { name: /Export CSV/ }).click(),
    ]);
    results.checks.csvFilename = download.suggestedFilename();
    await reportSection.getByRole('status').waitFor({ state: 'visible' });
    await reportSection.screenshot({ path: `${EVIDENCE_DIR}/05-usage-report-exported.png` });

    // Responsive overflow checks across 320, 375, 768, 1024, 1280, 1440.
    for (const width of [320, 375, 768, 1024, 1280, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      results.responsive[width] = overflow;
      assert.equal(overflow, 0, `Responsive overflow at ${width}px: ${overflow}`);
      if (width === 375) {
        await page.screenshot({ path: `${EVIDENCE_DIR}/06-billing-mobile-375.png`, fullPage: true });
      }
    }

    // Dark theme capture — scroll to top and wait deterministically for View Transition and animations to finish.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.getByRole('button', { name: /Switch to .* theme/ }).click();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      if (typeof document.getAnimations === 'function') {
        const active = document.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished');
        await Promise.all(active.map((a) => a.finished.catch(() => {})));
      }
      window.scrollTo(0, 0);
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await page.screenshot({ path: `${EVIDENCE_DIR}/07-billing-dark-desktop.png`, fullPage: true });

    // Reduced motion independent check.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.reload();
    await page.locator('.usage-card').waitFor({ state: 'visible' });
    const reducedMeter = await waitForMeterSettled(page);
    assert.equal(reducedMeter.motion, '0s');
    assert.equal(reducedMeter.animationName, 'none');
    assert.equal(reducedMeter.runningAnimations, 0);
    results.checks.reducedMotionMeter = reducedMeter;
  } finally {
    await browser?.close();
  }

  await writeFile(`${EVIDENCE_DIR}/day5-verification.json`, JSON.stringify(results, null, 2));
  console.log(JSON.stringify(results, null, 2));
} finally {
  await server.httpServer.close();
}

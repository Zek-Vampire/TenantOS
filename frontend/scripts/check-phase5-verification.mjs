// Phase 5 focused browser verification. Runs against the mock build produced by
// `npm run ui:screenshots` (VITE_USE_MOCKS=true). No backend is used.
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const evidenceDir = path.join(repoRoot, 'docs', 'TenantOS-Kit', 'evidence', 'application');
const port = 3211;
const base = (slug) => `http://${slug}.localhost:${port}`;
const phaseKeyPattern = /^tenantos\.(dashboard|notices|preferences|tour|onboarding)\./;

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

async function makeContext(browser, { slug = 'acme', width = 1440, height = 1000, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion,
    colorScheme: 'light',
  });
  await context.addInitScript(({ tenantSlug }) => {
    try {
      localStorage.setItem('tenantos.theme', 'light');
      localStorage.setItem('tenantos.sidebar.collapsed', 'false');
      localStorage.setItem('tenantos.mockdb.v2', '{}');
      if (!sessionStorage.getItem('tenantos.phase5.storageCleaned')) {
        Object.keys(localStorage)
          .filter((key) => /^tenantos\.(dashboard|notices|preferences|tour|onboarding)\./.test(key))
          .forEach((key) => localStorage.removeItem(key));
        sessionStorage.setItem('tenantos.phase5.storageCleaned', '1');
      }
      localStorage.setItem(`tenantos.demo.account.${tenantSlug}`, `admin@${tenantSlug}.tenantos.local`);
    } catch {
      /* storage blocked */
    }
  }, { tenantSlug: slug });
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  return context;
}

async function ready(page, selector = 'main .page') {
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.skeleton') && !document.querySelector('.state__spinner'),
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function timed(fn) {
  const start = performance.now();
  await fn();
  return Math.round(performance.now() - start);
}

async function openDashboard(page, slug = 'acme') {
  await page.goto(`${base(slug)}/dashboard`, { waitUntil: 'domcontentloaded' });
  await ready(page, '.stat');
}

async function readStorage(page) {
  return page.evaluate(() => {
    const output = {};
    for (const key of Object.keys(localStorage)) {
      if (/^tenantos\.(dashboard|notices|preferences|tour|onboarding)\./.test(key)) {
        output[key] = localStorage.getItem(key);
      }
    }
    return output;
  });
}

async function openAccountMenu(page) {
  await page.locator('.user-menu__trigger').click();
  await page.locator('.user-menu__panel').waitFor({ state: 'visible' });
}

async function openAccountItem(page, name) {
  await openAccountMenu(page);
  await page.getByRole('menuitem', { name, exact: true }).click();
  await page.locator('.user-menu__panel').waitFor({ state: 'hidden' });
}

async function closeDialogWithEscape(page, selector) {
  await page.keyboard.press('Escape');
  await page.locator(selector).first().waitFor({ state: 'hidden', timeout: 5000 });
}

async function checkNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth || 0),
  }));
  assert.ok(metrics.document <= metrics.viewport + 1, `${label}: horizontal overflow ${metrics.document} > ${metrics.viewport}`);
}

async function boxInsideViewport(locator, label) {
  const box = await locator.boundingBox();
  const viewport = await locator.page().evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }));
  assert.ok(box, `${label}: missing bounding box`);
  assert.ok(box.x >= -1 && box.x + box.width <= viewport.width + 1, `${label}: box ${JSON.stringify(box)} outside width ${viewport.width}`);
  assert.ok(box.y >= -1 && box.y + box.height <= viewport.height + 1, `${label}: box ${JSON.stringify(box)} outside height ${viewport.height}`);
}

const metrics = {
  generatedAt: new Date().toISOString(),
  environment: { mode: 'mock build', preview: `http://localhost:${port}`, browsers: [] },
  timingsMs: {},
  csv: {},
  preferenceIsolation: {},
  notifications: {},
  tour: {},
  preferences: {},
  branding: {},
  help: {},
  account: {},
  responsive: [],
  reducedMotion: {},
  engines: [],
  errors: [],
};

let browser;
try {
  browser = await chromium.launch({ headless: true });
  const context = await makeContext(browser, {});
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  // ---------- 5A. Real CSV download ----------
  await page.goto(`${base('acme')}/billing`, { waitUntil: 'domcontentloaded' });
  await ready(page, '.usage-card');
  await page.getByRole('region', { name: 'Usage report' }).waitFor();
  const fromInput = page.getByRole('textbox', { name: 'From', exact: true });
  const toInput = page.getByRole('textbox', { name: 'To', exact: true });
  const firstDate = await fromInput.getAttribute('min');
  const lastDate = await fromInput.getAttribute('max');
  assert.ok(firstDate && lastDate, 'Usage report exposes recorded date bounds');
  await fromInput.fill(firstDate);
  await toInput.fill(firstDate);
  await page.getByText(new RegExp(`Filtered view: 1 of .* recorded`)).waitFor();
  const filteredRows = await page.locator('.report-table tbody tr').evaluateAll((rows) =>
    rows.map((row) => [row.children[0].textContent.trim(), row.children[1].textContent.trim()])
  );
  assert.equal(filteredRows.length, 1);
  const [filteredDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Export CSV/ }).click(),
  ]);
  const filteredName = filteredDownload.suggestedFilename();
  assert.equal(filteredName, `tenantos-demo-usage-acme-${firstDate}-to-${firstDate}.csv`);
  assert.match(filteredName, /^[a-zA-Z0-9._-]+\.csv$/);
  const filteredCsv = await readFile(await filteredDownload.path(), 'utf8');
  const filteredLines = filteredCsv.trim().split('\r\n');
  assert.equal(filteredLines[0], 'Date,Requests');
  assert.equal(filteredLines.length, 2);
  assert.equal(filteredLines[1], `${firstDate},${Number(filteredRows[0][1].replace(/,/g, ''))}`);
  assert.ok(!/[@]|tenantos\.local|password|token/i.test(filteredCsv), 'No credentials or member records in CSV');
  await page.locator('.report-notice').filter({ hasText: 'Exported 1 filtered row' }).waitFor();

  await page.getByRole('button', { name: 'Clear range' }).click();
  await page.getByText(/Complete view: all/).waitFor();
  const totalReportRows = await page.locator('.report-table tbody tr').count();
  const [completeDownload] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Export CSV/ }).click(),
  ]);
  const completeName = completeDownload.suggestedFilename();
  assert.equal(completeName, `tenantos-demo-usage-acme-${firstDate}-to-${lastDate}.csv`);
  const completeCsv = await readFile(await completeDownload.path(), 'utf8');
  const completeLines = completeCsv.trim().split('\r\n');
  assert.equal(completeLines.length, totalReportRows + 1);
  assert.equal(completeLines[0], 'Date,Requests');
  assert.ok(completeLines.every((line) => line === 'Date,Requests' || /^\d{4}-\d{2}-\d{2},\d+$/.test(line)));
  assert.ok(!/@|tenantos\.local|password|token/i.test(completeCsv));
  metrics.csv = {
    filtered: { filename: filteredName, rows: filteredLines.length - 1, bytes: Buffer.byteLength(filteredCsv) },
    complete: { filename: completeName, rows: totalReportRows, bytes: Buffer.byteLength(completeCsv) },
    note: 'Cell escaping and formula neutralisation are unit-tested in tests/phase4Analytics.test.js; report rows contain only date and numeric request count.',
  };

  // ---------- 5A. Dashboard preference mode isolation and legacy migration ----------
  await openDashboard(page);
  await page.getByRole('button', { name: 'Edit layout' }).click();
  await page.getByRole('checkbox', { name: /Recent activity/ }).uncheck();
  await page.getByRole('button', { name: 'Done editing layout' }).click();
  await page.locator('[data-widget="activity"]').waitFor({ state: 'detached' });
  let storage = await readStorage(page);
  const dashboardKeys = Object.keys(storage).filter((key) => key.startsWith('tenantos.dashboard.'));
  assert.equal(dashboardKeys.length, 1, 'Only one scoped dashboard key is stored');
  const demoDashboardKey = dashboardKeys[0];
  assert.match(demoDashboardKey, /^tenantos\.dashboard\.v1\.demo\.acme\./);
  const accountKey = demoDashboardKey.slice('tenantos.dashboard.v1.demo.acme.'.length);
  assert.ok(accountKey.length > 0);
  const storedDemo = JSON.parse(storage[demoDashboardKey]);
  assert.deepEqual(storedDemo.hidden, ['activity']);
  assert.equal(storage[`tenantos.dashboard.v1.acme.${accountKey}`], undefined);

  // Seed a valid Phase 4 key without a mode segment, then reload in demo mode.
  const legacyKey = `tenantos.dashboard.v1.acme.${accountKey}`;
  await page.evaluate(({ legacyKey, demoKey }) => {
    localStorage.removeItem(demoKey);
    localStorage.setItem(
      legacyKey,
      JSON.stringify({
        version: 1,
        columns: {
          main: ['usage-trend', 'insights', 'activity'],
          side: ['workspace-health', 'setup', 'workspace-card', 'quick-actions'],
        },
        hidden: ['activity'],
      })
    );
  }, { legacyKey, demoKey: demoDashboardKey });
  await openDashboard(page);
  await page.waitForFunction(() => !document.querySelector('[data-widget="activity"]'));
  storage = await readStorage(page);
  assert.equal(storage[legacyKey], undefined, 'Legacy key is removed after safe demo migration');
  assert.ok(storage[demoDashboardKey], 'Migrated layout uses the mode-scoped key');
  assert.deepEqual(JSON.parse(storage[demoDashboardKey]).hidden, ['activity']);
  metrics.preferenceIsolation = {
    demoKey: demoDashboardKey,
    legacyKeyMigrated: legacyKey,
    legacyRemoved: true,
    liveKeyExpectedPrefix: 'tenantos.dashboard.v1.live.acme.',
  };

  // ---------- 5B. Notification centre ----------
  const notifTrigger = page.locator('.notif-trigger');
  await notifTrigger.waitFor();
  assert.match(await notifTrigger.getAttribute('aria-label'), /Notifications, 1 unread/);
  metrics.timingsMs.notificationOpen = await timed(async () => {
    await notifTrigger.click();
    await page.locator('.notif-panel').waitFor({ state: 'visible' });
  });
  assert.equal(await page.locator('.notif-panel__title').innerText(), 'Notifications');
  assert.equal(await page.locator('.notif-panel').getAttribute('role'), 'dialog');
  assert.equal(await page.locator('.notif-panel').getAttribute('aria-modal'), 'false');
  await page.locator('.notif-item__title').filter({ hasText: 'One invitation is pending' }).waitFor();
  assert.ok((await page.locator('.notif-panel__note').innerText()).includes('No server notification feed is connected'));

  // Offline/online notices are transient and never persisted.
  await context.setOffline(true);
  await page.locator('.notif-item__title').filter({ hasText: 'You are offline' }).waitFor();
  storage = await readStorage(page);
  for (const key of Object.keys(storage).filter((item) => item.startsWith('tenantos.notices.'))) {
    assert.ok(!storage[key].includes('connectivity'), 'Connectivity notices are not persisted');
    assert.ok(!storage[key].includes('offline'));
  }
  await context.setOffline(false);
  await page.locator('.notif-item__title').filter({ hasText: 'Connection restored' }).waitFor();
  await page.getByRole('button', { name: 'Dismiss Connection restored' }).click();
  await page.locator('.notif-item__title').filter({ hasText: 'Connection restored' }).waitFor({ state: 'detached' });

  // All/unread filter, mark all read, unread empty state, dismiss to empty.
  await page.getByRole('button', { name: /^Unread \(/ }).click();
  await page.locator('.notif-filter[aria-pressed="true"]').filter({ hasText: 'Unread' }).waitFor();
  await page.getByRole('button', { name: /^All \(/ }).click();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await page.locator('.notif-panel__summary').filter({ hasText: 'No unread notices' }).waitFor();
  await page.getByRole('button', { name: /^Unread \(0\)/ }).click();
  await page.getByText('No unread notifications', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Show all notifications' }).click();
  await page.locator('.notif-item__title').filter({ hasText: 'One invitation is pending' }).waitFor();
  await page.getByRole('button', { name: 'Dismiss One invitation is pending' }).click();
  await page.getByText('No notifications', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Close notifications' }).click();
  await notifTrigger.click();
  await page.locator('.notif-panel').waitFor({ state: 'visible' });
  await closeDialogWithEscape(page, '.notif-panel');
  assert.ok(await notifTrigger.evaluate((el) => document.activeElement === el), 'Focus returns to notification trigger after Escape');
  storage = await readStorage(page);
  const noticeKey = Object.keys(storage).find((key) => key.startsWith('tenantos.notices.v1.demo.acme.'));
  assert.ok(noticeKey, 'Scoped notification state is stored');
  const noticeStored = storage[noticeKey];
  assert.ok(!/invitation|acme@|tenantos\.local|connectivity|Body|billing/i.test(noticeStored), 'Only allowlisted notice ids are persisted');
  const noticeState = JSON.parse(noticeStored);
  assert.ok(Array.isArray(noticeState.read) && Array.isArray(noticeState.dismissed));
  assert.ok(noticeState.dismissed.includes('invites:pending'));
  await openDashboard(page);
  await page.locator('.notif-trigger').waitFor();
  assert.equal(await page.locator('.notif-trigger').getAttribute('aria-label'), 'Notifications');
  metrics.notifications = { key: noticeKey, dedupedDerivedId: 'invites:pending', connectivityPersisted: false, dismissedAfterReload: true };

  // ---------- 5C. Guided onboarding tour ----------
  const tourStartButton = page.getByRole('button', { name: 'Start guided tour' });
  await tourStartButton.scrollIntoViewIfNeeded();
  metrics.timingsMs.tourStart = await timed(async () => {
    await tourStartButton.click();
    await page.locator('.tour-card').waitFor({ state: 'visible' });
  });
  assert.ok((await page.locator('.tour-card__progress').textContent()).trim().startsWith('Step 1 of '));
  assert.equal(await page.locator('.tour-card').getAttribute('aria-modal'), 'false');
  assert.equal(await page.locator('.tour-card__title').innerText(), 'Your workspace home');
  await page.waitForFunction(() => document.activeElement?.classList.contains('tour-card__title'));
  assert.ok((await page.locator('.tour-target').count()) >= 1, 'Current tour target is marked');
  const firstTourStep = (await page.locator('.tour-card__progress').textContent()).trim();
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await page.locator('.tour-card__title').filter({ hasText: 'Arrange your dashboard' }).waitFor();
  await page.keyboard.press('ArrowLeft');
  await page.locator('.tour-card__title').filter({ hasText: 'Your workspace home' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.tour-card').waitFor({ state: 'detached' });
  storage = await readStorage(page);
  const dismissedTourKey = Object.keys(storage).find((key) => key.startsWith('tenantos.tour.v1.demo.acme.'));
  assert.ok(dismissedTourKey);
  assert.deepEqual(JSON.parse(storage[dismissedTourKey]), { version: 1, status: 'dismissed', step: 0 });

  await openAccountItem(page, 'Start guided tour');
  await page.locator('.tour-card').waitFor({ state: 'visible' });
  let tourClicks = 0;
  while (tourClicks < 15) {
    if (await page.getByRole('button', { name: 'Finish', exact: true }).count()) {
      await page.getByRole('button', { name: 'Finish', exact: true }).click();
      break;
    }
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    tourClicks += 1;
  }
  const completionText = 'Tutorial viewed. This does not confirm server configuration.';
  await page.getByText(completionText, { exact: true }).waitFor();
  await page.locator('.tour-card').waitFor({ state: 'detached' });
  storage = await readStorage(page);
  assert.deepEqual(JSON.parse(storage[dismissedTourKey]), { version: 1, status: 'completed', step: 0 });
  metrics.tour = {
    firstStepLabel: firstTourStep,
    skippedWithEscape: true,
    completedAfterNextClicks: tourClicks,
    completionToast: completionText,
    storageKey: dismissedTourKey,
    storedFields: ['version', 'status', 'step'],
  };

  // ---------- 5G. Account menu and QuickJump commands ----------
  await openAccountMenu(page);
  const menuText = await page.locator('.user-menu__panel').innerText();
  for (const expectedText of ['Workspace name', 'acme.tenantos.local', 'Demo · local data', 'Preferences', 'Help centre', 'Start guided tour', 'Sign out']) {
    assert.ok(menuText.includes(expectedText), `Account menu shows ${expectedText}`);
  }
  assert.ok(!/last login|device list|session count|security score|password status|logout all/i.test(menuText));
  const menuFocusStart = await page.evaluate(() => document.activeElement?.textContent?.trim());
  assert.equal(menuFocusStart, 'Preferences');
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Help centre');
  await page.keyboard.press('Escape');
  await page.locator('.user-menu__panel').waitFor({ state: 'hidden' });
  assert.ok(await page.locator('.user-menu__trigger').evaluate((el) => document.activeElement === el), 'Focus returns to account trigger');
  metrics.account = { verifiedRows: ['Workspace name', 'Workspace', 'Session'], inventedFields: false, menuKeyboard: 'ArrowDown/Escape passed' };

  // QuickJump commands open Preferences and Help.
  await page.keyboard.press('Control+K');
  const jumpInput = page.getByRole('combobox', { name: 'Search pages and actions' });
  await jumpInput.waitFor();
  await jumpInput.fill('preferences');
  await page.getByRole('option', { name: /Open preferences/ }).waitFor();
  metrics.timingsMs.quickJumpPreferenceOpen = await timed(async () => {
    await page.keyboard.press('Enter');
    await page.locator('.preferences-dialog').waitFor({ state: 'visible' });
  });
  assert.equal(await page.locator('.preferences-dialog .assist-dialog__title').innerText(), 'Preferences');
  await closeDialogWithEscape(page, '.preferences-dialog');

  // ---------- 5E. Personal preferences ----------
  await openAccountItem(page, 'Preferences');
  await page.locator('.preferences-dialog').waitFor({ state: 'visible' });
  await page.getByRole('radio', { name: 'Compact' }).check();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.density), 'compact');
  const motionSwitch = page.getByRole('switch', { name: 'Reduce motion' });
  await motionSwitch.check();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduce');
  storage = await readStorage(page);
  const prefKey = Object.keys(storage).find((key) => key.startsWith('tenantos.preferences.v1.demo.acme.'));
  assert.ok(prefKey);
  assert.deepEqual(JSON.parse(storage[prefKey]), { version: 1, density: 'compact', motion: 'reduce' });
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('.preferences-dialog').waitFor({ state: 'detached' });

  // User reduced-motion preference removes the notice animation.
  await page.locator('.notif-trigger').click();
  await page.locator('.notif-panel').waitFor({ state: 'visible' });
  const userReducedAnimation = await page.locator('.notif-panel').evaluate((el) => getComputedStyle(el).animationName);
  assert.equal(userReducedAnimation, 'none');
  await closeDialogWithEscape(page, '.notif-panel');

  // Reload proves persistence in the same browser scope.
  await openDashboard(page);
  assert.equal(await page.evaluate(() => document.documentElement.dataset.density), 'compact');
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduce');

  // System reduced motion wins after the user turns the switch off.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openAccountItem(page, 'Preferences');
  await page.locator('.preferences-dialog').waitFor({ state: 'visible' });
  await page.getByRole('switch', { name: 'Reduce motion' }).uncheck();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.motion), 'reduce');
  await page.getByText('Your system requests reduced motion, so motion stays reduced.').waitFor();
  storage = await readStorage(page);
  assert.equal(JSON.parse(storage[prefKey]).motion, 'system');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.waitForFunction(() => document.documentElement.dataset.motion === undefined);
  await page.getByRole('button', { name: 'Reset density' }).click();
  assert.equal(await page.evaluate(() => document.documentElement.dataset.density), 'comfortable');
  assert.deepEqual(JSON.parse((await readStorage(page))[prefKey]), { version: 1, density: 'comfortable', motion: 'system' });
  await page.getByRole('button', { name: 'Done' }).click();
  await page.locator('.preferences-dialog').waitFor({ state: 'detached' });
  metrics.preferences = {
    key: prefKey,
    controlsApplied: ['density=compact', 'motion=reduce'],
    persistedAfterReload: true,
    systemPrecedence: 'system reduce kept data-motion=reduce after switch off',
    resetIndividual: true,
    quickJumpOpenMs: metrics.timingsMs.quickJumpPreferenceOpen,
  };

  // ---------- 5F. Contextual help centre ----------
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox', { name: 'Search pages and actions' }).fill('help');
  await page.getByRole('option', { name: /Open help centre/ }).waitFor();
  metrics.timingsMs.helpOpen = await timed(async () => {
    await page.getByRole('option', { name: /Open help centre/ }).click();
    await page.locator('.help-dialog').waitFor({ state: 'visible' });
  });
  await page.locator('.help-dialog .assist-dialog__title').filter({ hasText: 'Help centre' }).waitFor();
  assert.equal(await page.locator('.shortcut-list .shortcut-row').count() >= 5, true);
  await page.getByLabel('Search help topics').fill('export');
  await page.getByText('Usage report and CSV export', { exact: true }).waitFor();
  await page.getByLabel('Search help topics').fill('zzzz-no-topic');
  await page.getByText(/No help topics match/).waitFor();
  await page.getByRole('button', { name: 'Clear search' }).click();
  await page.getByText('Demo and live mode', { exact: true }).waitFor();
  await closeDialogWithEscape(page, '.help-dialog');

  // Permission-filtered help and QuickJump commands for a demo Viewer.
  await page.getByLabel('View as demo user').selectOption('viewer@acme.tenantos.local');
  await page.waitForFunction(() => !document.querySelector('#app-sidebar a[href*="billing"]'));
  await page.waitForTimeout(500);
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox', { name: 'Search pages and actions' }).waitFor({ state: 'visible', timeout: 10000 });
  await page.getByRole('combobox', { name: 'Search pages and actions' }).fill('billing');
  await page.waitForFunction(() => {
    const options = [...document.querySelectorAll('.jump-option__label')];
    return options.length === 0 || options.every((node) => !/billing/i.test(node.textContent || ''));
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.keyboard.press('Control+K');
  await page.getByRole('combobox', { name: 'Search pages and actions' }).waitFor({ state: 'visible', timeout: 10000 });
  await page.getByRole('combobox', { name: 'Search pages and actions' }).fill('help');
  await page.getByRole('option', { name: /Open help centre/ }).dispatchEvent('click');
  await page.locator('.help-dialog').waitFor({ state: 'visible' });
  await page.getByLabel('Search help topics').fill('export');
  await page.waitForFunction(() => !document.body.textContent.includes('Usage report and CSV export'));
  await page.getByText(/No help topics match/).waitFor();
  await page.getByRole('button', { name: 'Close help centre' }).click();
  await page.locator('.help-dialog').waitFor({ state: 'hidden' });
  await page.getByLabel('View as demo user').selectOption('admin@acme.tenantos.local');
  await page.waitForFunction(() => Boolean(document.querySelector('#app-sidebar a[href*="billing"]')));
  metrics.help = { topics: true, shortcuts: true, contextualSearch: true, viewerFilteredExportTopic: true, viewerQuickJumpHidesBilling: true };

  // ---------- 5D. Brand Studio ----------
  await page.goto(`${base('acme')}/settings`, { waitUntil: 'domcontentloaded' });
  await ready(page, '.flag-list');
  await page.getByLabel('Workspace name').waitFor();
  assert.equal(await page.locator('.brand-contrast__row').count(), 6);
  await page.getByRole('button', { name: 'Sign-in', exact: true }).click();
  const signinPreview = page.getByLabel('Sign-in preview');
  await signinPreview.waitFor();
  metrics.timingsMs.brandPreviewSwitch = await timed(async () => {
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await page.locator('[data-preview-theme="dark"]').waitFor();
  });
  await page.getByRole('button', { name: 'Mobile', exact: true }).click();
  assert.ok((await signinPreview.getAttribute('class')).includes('brand-preview--mobile'));
  assert.equal(await signinPreview.getAttribute('data-preview-theme'), 'dark');
  assert.ok((await signinPreview.innerText()).includes('Sign in to Acme'));
  assert.ok((await page.locator('.brand-contrast__disclaimer').innerText()).includes('not a full accessibility test'));

  // Validation error, single alert, invalid field focus.
  await page.getByLabel('Primary color hex').fill('#12');
  await page.getByRole('button', { name: 'Save branding' }).click();
  await page.locator('[role="alert"]').filter({ hasText: 'Colors must be 6-digit hex values' }).waitFor();
  assert.equal(await page.locator('[role="alert"]').count(), 1);
  assert.equal(await page.getByLabel('Primary color hex').getAttribute('aria-invalid'), 'true');
  await page.getByLabel('Primary color hex').fill('#112233');
  await page.getByRole('button', { name: 'Reset primary color to default' }).click();
  assert.equal(await page.getByLabel('Primary color hex').inputValue(), '#2563eb');

  // Dirty state, long mixed-script content at 320px, beforeunload and discard confirmation.
  const longName = '工房 · مركز أبحاث · Forschungsarbeitsgemeinschaft';
  await page.getByLabel('Workspace name').fill(longName);
  await page.getByText('Unsaved changes', { exact: true }).waitFor();
  await signinPreview.waitFor();
  assert.ok((await signinPreview.innerText()).includes(longName));
  const beforeUnloadPrevented = await page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  assert.equal(beforeUnloadPrevented, true);
  await page.setViewportSize({ width: 320, height: 800 });
  await page.waitForTimeout(150);
  await checkNoHorizontalOverflow(page, 'Brand Studio long mixed-script name at 320px');
  const previewOverflow = await page.locator('.brand-preview').evaluate((el) => el.scrollWidth - el.clientWidth);
  assert.ok(previewOverflow <= 1, `Brand preview overflows at 320px by ${previewOverflow}px`);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.getByRole('button', { name: 'Discard unsaved changes' }).click();
  await page.getByRole('heading', { name: 'Discard unsaved branding changes?' }).waitFor();
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('heading', { name: 'Discard unsaved branding changes?' }).waitFor({ state: 'hidden' });
  assert.equal(await page.getByLabel('Workspace name').inputValue(), longName, 'Cancel keeps the draft');
  await page.getByRole('button', { name: 'Discard unsaved changes' }).click();
  await page.getByRole('button', { name: 'Discard changes' }).click();
  await page.waitForFunction(() => document.querySelector('#brand-name')?.value === 'Acme');
  assert.equal(await page.getByText('Unsaved changes', { exact: true }).count(), 0);

  // Logo load failure falls back to the workspace initial.
  await page.getByLabel('Logo URL').fill('https://example.test/logo.png');
  await page.locator('.brand-preview__img').waitFor();
  await page.locator('.brand-preview__fallback-note').waitFor();
  assert.equal(await page.locator('.brand-preview__img').count(), 0);
  assert.ok((await page.locator('.brand-preview__fallback-note').innerText()).includes('shows the workspace initial'));
  await page.getByRole('button', { name: 'Reset draft' }).click();
  assert.equal(await page.getByLabel('Workspace name').inputValue(), 'Acme');
  metrics.branding = {
    previewContexts: ['workspace', 'signin'],
    previewSizes: ['desktop', 'mobile'],
    previewThemes: ['light', 'dark'],
    contrastPairs: 6,
    singleAlertOnValidation: true,
    beforeUnloadPrevented: true,
    discardCancelKeepsDraft: true,
    discardRemovesDraft: true,
    longMixedScript320Overflow: 0,
    logoFailureFallback: true,
    previewSwitchMs: metrics.timingsMs.brandPreviewSwitch,
  };

  // ---------- 5I/5L. Responsive new experiences ----------
  await openDashboard(page);
  for (const width of [320, 375, 430, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(80);
    await checkNoHorizontalOverflow(page, `dashboard at ${width}px`);

    await page.locator('.notif-trigger').click();
    await page.locator('.notif-panel').waitFor({ state: 'visible' });
    await boxInsideViewport(page.locator('.notif-panel'), `notif panel at ${width}px`);
    assert.ok(await page.locator('.notif-panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `notif panel scroll at ${width}px`);
    await closeDialogWithEscape(page, '.notif-panel');

    await openAccountItem(page, 'Preferences');
    await page.locator('.preferences-dialog').waitFor({ state: 'visible' });
    await boxInsideViewport(page.locator('.preferences-dialog'), `preferences dialog at ${width}px`);
    assert.ok(await page.locator('.preferences-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `preferences dialog scroll at ${width}px`);
    await closeDialogWithEscape(page, '.preferences-dialog');

    await openAccountItem(page, 'Help centre');
    await page.locator('.help-dialog').waitFor({ state: 'visible' });
    await boxInsideViewport(page.locator('.help-dialog'), `help dialog at ${width}px`);
    assert.ok(await page.locator('.help-dialog').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `help dialog scroll at ${width}px`);
    await closeDialogWithEscape(page, '.help-dialog');

    const tourButton = page.getByRole('button', { name: 'Start guided tour' });
    await tourButton.scrollIntoViewIfNeeded();
    await tourButton.click();
    await page.locator('.tour-card').waitFor({ state: 'visible' });
    await boxInsideViewport(page.locator('.tour-card'), `tour card at ${width}px`);
    assert.ok(await page.locator('.tour-card').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `tour card scroll at ${width}px`);
    await closeDialogWithEscape(page, '.tour-card');
    await page.locator('.tour-card').waitFor({ state: 'detached' });

    metrics.responsive.push({ width, dashboardOverflow: 0, notificationPanel: true, preferencesDialog: true, helpDialog: true, tourCard: true });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${base('acme')}/settings`, { waitUntil: 'domcontentloaded' });
  await ready(page, '.flag-list');
  await page.getByRole('button', { name: 'Mobile', exact: true }).click();
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(80);
    await checkNoHorizontalOverflow(page, `branding mobile preview at ${width}px`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });

  // ---------- 5M. System reduced-motion behavior ----------
  const reducedContext = await makeContext(browser, { reducedMotion: 'reduce' });
  const reducedPage = await reducedContext.newPage();
  reducedPage.setDefaultTimeout(10000);
  await openDashboard(reducedPage);
  await reducedPage.locator('.notif-trigger').click();
  await reducedPage.locator('.notif-panel').waitFor({ state: 'visible' });
  assert.equal(await reducedPage.locator('.notif-panel').evaluate((el) => getComputedStyle(el).animationName), 'none');
  await closeDialogWithEscape(reducedPage, '.notif-panel');
  await reducedPage.goto(`${base('acme')}/settings`, { waitUntil: 'domcontentloaded' });
  await ready(reducedPage, '.flag-list');
  await reducedPage.getByLabel('Workspace name').fill('Long mixed-script 工房 مركز أبحاث Forschungsarbeitsgemeinschaft');
  await reducedPage.getByRole('button', { name: 'Mobile', exact: true }).click();
  await reducedPage.getByText('Unsaved changes', { exact: true }).waitFor();
  await reducedPage.setViewportSize({ width: 320, height: 800 });
  await reducedPage.waitForTimeout(120);
  await checkNoHorizontalOverflow(reducedPage, 'reduced-motion long content at 320px');
  assert.equal(await reducedPage.locator('.brand-preview').evaluate((el) => getComputedStyle(el).transitionDuration), '0s');
  await reducedContext.close();
  metrics.reducedMotion = { systemAnimationName: 'none', previewTransitionDuration: '0s', longContent320Overflow: 0 };

  assert.deepEqual(pageErrors, [], 'No uncaught page errors in the primary Chromium flow');
  metrics.environment.browsers.push({ name: 'chromium', version: browser.version(), fullFlow: 'acme' });
  await context.close();

  // ---------- Three-engine regression of Phase 5 interactions + CSV download ----------
  for (const engine of [chromium, firefox, webkit]) {
    const engineBrowser = await engine.launch({ headless: true });
    try {
      for (const slug of ['acme', 'globex']) {
        const engineContext = await makeContext(engineBrowser, { slug });
        const enginePage = await engineContext.newPage();
        enginePage.setDefaultTimeout(10000);
        const errors = [];
        enginePage.on('pageerror', (error) => errors.push(error.message));
        await openDashboard(enginePage, slug);

        // Notification open, keyboard close, focus restoration.
        const trigger = enginePage.locator('.notif-trigger');
        await trigger.focus();
        await trigger.click();
        await enginePage.locator('.notif-panel').waitFor({ state: 'visible' });
        assert.equal(await enginePage.locator('.notif-panel').getAttribute('role'), 'dialog');
        await enginePage.keyboard.press('Escape');
        await enginePage.locator('.notif-panel').waitFor({ state: 'detached' });
        assert.ok(await trigger.evaluate((el) => document.activeElement === el));

        // Guided tour next and skip — scroll into view and wait deterministically for
        // any scroll-reveal transition on the checklist host to settle before clicking.
        const tourButton = enginePage.getByRole('button', { name: 'Start guided tour' });
        await tourButton.scrollIntoViewIfNeeded();
        await tourButton.evaluate(async (btn) => {
          const revealHost = btn.closest('[data-scroll-reveal]');
          if (!revealHost) return;
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          if (typeof revealHost.getAnimations === 'function') {
            const anims = revealHost.getAnimations({ subtree: true }).filter((a) => a.playState !== 'finished');
            await Promise.all(anims.map((a) => a.finished.catch(() => {})));
          }
          await new Promise((resolve) => requestAnimationFrame(resolve));
        });
        await tourButton.click();
        await enginePage.locator('.tour-card').waitFor({ state: 'visible' });
        await enginePage.getByRole('button', { name: 'Next', exact: true }).click();
        await enginePage.locator('.tour-card__title').filter({ hasText: 'Arrange your dashboard' }).waitFor();
        await enginePage.getByRole('button', { name: 'Close guided tour' }).click();
        await enginePage.locator('.tour-card').waitFor({ state: 'detached' });

        // Preferences toggle.
        await openAccountItem(enginePage, 'Preferences');
        await enginePage.locator('.preferences-dialog').waitFor({ state: 'visible', timeout: 15000 });
        await enginePage.getByRole('radio', { name: 'Compact' }).check();
        assert.equal(await enginePage.evaluate(() => document.documentElement.dataset.density), 'compact');
        await closeDialogWithEscape(enginePage, '.preferences-dialog');

        // Help search.
        await openAccountItem(enginePage, 'Help centre');
        await enginePage.locator('.help-dialog').waitFor({ state: 'visible' });
        await enginePage.getByLabel('Search help topics').fill('demo');
        await enginePage.getByText('Demo and live mode', { exact: true }).waitFor();
        await enginePage.getByRole('button', { name: 'Close help centre' }).click();
        await enginePage.locator('.help-dialog').waitFor({ state: 'hidden' });

        // Brand preview controls.
        await enginePage.goto(`${base(slug)}/settings`, { waitUntil: 'domcontentloaded' });
        await ready(enginePage, '.flag-list');
        await enginePage.getByRole('button', { name: 'Sign-in', exact: true }).click();
        await enginePage.getByRole('button', { name: 'Mobile', exact: true }).click();
        await enginePage.getByRole('button', { name: 'Dark', exact: true }).click();
        const preview = enginePage.getByLabel('Sign-in preview');
        await preview.waitFor();
        assert.equal(await preview.getAttribute('data-preview-theme'), 'dark');
        assert.ok((await preview.getAttribute('class')).includes('brand-preview--mobile'));
        assert.equal(await enginePage.locator('.brand-contrast__row').count(), 6);

        // Real CSV download for the tenant.
        await enginePage.goto(`${base(slug)}/billing`, { waitUntil: 'domcontentloaded' });
        await ready(enginePage, '.usage-card');
        await enginePage.getByRole('region', { name: 'Usage report' }).waitFor();
        const engineFrom = enginePage.getByRole('textbox', { name: 'From', exact: true });
        const engineTo = enginePage.getByRole('textbox', { name: 'To', exact: true });
        const minDate = await engineFrom.getAttribute('min');
        await engineFrom.fill(minDate);
        await engineTo.fill(minDate);
        await enginePage.getByText(/Filtered view: 1 of/).waitFor();
        const [download] = await Promise.all([
          enginePage.waitForEvent('download'),
          enginePage.getByRole('button', { name: /Export CSV/ }).click(),
        ]);
        const filename = download.suggestedFilename();
        assert.equal(filename, `tenantos-demo-usage-${slug}-${minDate}-to-${minDate}.csv`);
        const csvText = await readFile(await download.path(), 'utf8');
        assert.equal(csvText.trim().split('\r\n').length, 2);
        assert.ok(csvText.startsWith('Date,Requests\r\n'));

        assert.deepEqual(errors, [], `${engine.name()} ${slug} has no page errors`);
        metrics.engines.push({
          engine: engine.name(),
          version: engineBrowser.version(),
          slug,
          notification: true,
          tour: true,
          preferences: true,
          help: true,
          brandingPreview: true,
          csv: { filename, bytes: Buffer.byteLength(csvText) },
        });
        console.log(`Phase 5 ${engine.name()} ${slug} passed`);
        await engineContext.close();
      }
    } finally {
      await engineBrowser.close();
    }
  }

  await mkdir(evidenceDir, { recursive: true });
  await writeFile(path.join(evidenceDir, 'phase5.json'), `${JSON.stringify(metrics, null, 2)}\n`);
  console.log('Phase 5 verification passed:', JSON.stringify({
    csv: metrics.csv,
    timingsMs: metrics.timingsMs,
    responsiveWidths: metrics.responsive.map((item) => item.width),
    engines: metrics.engines.map((item) => `${item.engine}:${item.slug}`),
  }, null, 2));
} finally {
  await browser?.close().catch(() => {});
  await new Promise((resolve) => {
    if (server.httpServer?.close) server.httpServer.close(resolve);
    else resolve();
  });
}

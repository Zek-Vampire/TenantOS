#!/usr/bin/env node
/**
 * Captures real browser evidence, telemetry, cross-browser verification, and a
 * playable WebM demo video for TenantOS Cinematic Interactive Motion (Phases B–F).
 * Outputs stay outside frontend/src under docs/TenantOS-Kit/evidence/cinematic-motion/.
 */
import assert from 'node:assert/strict';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const outRoot = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'cinematic-motion');
const shotDir = path.join(outRoot, 'screenshots');
const videoTmpDir = path.join(outRoot, '_video-tmp');

await mkdir(shotDir, { recursive: true });
await mkdir(videoTmpDir, { recursive: true });

const server = await preview({
  root: frontendRoot,
  preview: {
    host: 'localhost',
    port: 3294,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost'],
  },
  logLevel: 'warn',
});

const acmeBase = 'http://acme.localhost:3294';
const globexBase = 'http://globex.localhost:3294';

async function interceptLocalOnly(context) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const ok =
      (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/');
    return ok ? route.continue() : route.abort();
  });
}

async function seedAndSignIn(page, { base = acmeBase, email = 'admin@acme.tenantos.local', theme = 'light', pathName = '/dashboard' } = {}) {
  await page.addInitScript((selectedTheme) => {
    try {
      localStorage.setItem('tenantos.theme', selectedTheme);
    } catch {
      /* ignore */
    }
  }, theme);
  await page.goto(`${base}${pathName}`);
  await page.locator('#login-email').waitFor({ state: 'visible', timeout: 15000 });
  await page.fill('#login-email', email);
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type="submit"]');
  await page.locator('.app-topbar').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('.skeleton, .state__spinner'), { timeout: 15000 });
  await page.evaluate(async () => {
    await document.fonts?.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function smoothScrollTo(page, targetY, steps = 14, delayMs = 35) {
  const startY = await page.evaluate(() => window.scrollY || 0);
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const y = Math.round(startY + (targetY - startY) * eased);
    await page.evaluate((pos) => window.scrollTo(0, pos), y);
    await page.waitForTimeout(delayMs);
  }
}

async function readCometState(page) {
  return page.evaluate(() => {
    const group = document.querySelector('.chart-comet');
    const core = document.querySelector('.chart-comet__core');
    const guide = document.querySelector('.chart-comet__guide');
    return {
      present: Boolean(group),
      ariaHidden: group?.getAttribute('aria-hidden'),
      progress: Number(group?.dataset?.cometProgress || 0),
      cx: Number(core?.getAttribute('x') || 0) + 3,
      cy: Number(core?.getAttribute('y') || 0) + 3,
      guideX1: Number(guide?.getAttribute('x1') || 0),
    };
  });
}

async function readDeckState(page) {
  return page.evaluate(() => {
    const track = document.querySelector('.insight-story');
    const counter = document.querySelector('.insight-story__counter');
    const items = Array.from(document.querySelectorAll('.insight-deck__item')).map((el) => ({
      active: el.dataset.deckActive,
      ariaHidden: el.getAttribute('aria-hidden'),
      opacity: el.style.opacity,
      transform: el.style.transform,
    }));
    return {
      present: Boolean(track),
      activeIndex: Number(track?.dataset?.activeIndex || 0),
      counterText: counter?.textContent?.trim() || '',
      count: items.length,
      first: items[0] || null,
      second: items[1] || null,
    };
  });
}

const telemetry = {
  capturedAt: new Date().toISOString(),
  chromium: {},
  engines: {},
  video: null,
};

let browser;
try {
  browser = await chromium.launch({ headless: true });

  // --- 1. Focused desktop evidence (Acme, Light & Dark) ---
  const errors = [];
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
    colorScheme: 'light',
  });
  await interceptLocalOnly(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);

  await seedAndSignIn(page, { theme: 'light' });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(shotDir, '01-dashboard-default.png') });

  // Chart comet across 3 scroll positions
  const chartBox = await page.locator('[data-widget="usage-trend"]').evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { top: rect.top + window.scrollY, height: rect.height };
  });

  await smoothScrollTo(page, Math.max(0, Math.round(chartBox.top - 740)), 8, 25);
  await page.waitForTimeout(160);
  const cometStart = await readCometState(page);
  await page.screenshot({ path: path.join(shotDir, '06-chart-comet-start.png') });

  await smoothScrollTo(page, Math.max(0, Math.round(chartBox.top - 320)), 10, 25);
  await page.waitForTimeout(180);
  const cometMid = await readCometState(page);
  await page.screenshot({ path: path.join(shotDir, '07-chart-comet-mid.png') });

  await smoothScrollTo(page, Math.max(0, Math.round(chartBox.top + 80)), 10, 25);
  await page.waitForTimeout(180);
  const cometLate = await readCometState(page);
  await page.screenshot({ path: path.join(shotDir, '08-chart-comet-late.png') });

  assert.ok(cometStart.present && cometStart.ariaHidden === 'true', 'Comet must exist and be aria-hidden');
  assert.ok(cometLate.cx > cometStart.cx, `Comet should advance along x: ${cometStart.cx} -> ${cometLate.cx}`);

  // Activate Scroll Story on InsightsPanel
  const insightsLoc = page.locator('.insights-card');
  await insightsLoc.scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await insightsLoc.getByRole('button', { name: 'Scroll story' }).click();
  await page.locator('.insight-deck').waitFor({ state: 'visible' });
  const storyTop = await page.locator('.insight-story').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await page.evaluate((y) => window.scrollTo(0, y), Math.max(0, Math.round(storyTop - 160)));
  await page.waitForTimeout(350);
  const deckActivated = await readDeckState(page);
  assert.equal(deckActivated.count, 6, 'Expected 6 insights in deck');
  await page.screenshot({ path: path.join(shotDir, '02-story-activated.png') });

  // Scroll into mid-transition outgoing peeled card
  await smoothScrollTo(page, Math.round(storyTop - 84 + 275), 12, 30);
  await page.waitForTimeout(250);
  const deckMid = await readDeckState(page);
  await page.screenshot({ path: path.join(shotDir, '03-story-layered-mid.png') });

  // Scroll further then reverse back
  await smoothScrollTo(page, Math.round(storyTop - 84 + 620), 12, 25);
  await page.waitForTimeout(200);
  const deckDeep = await readDeckState(page);
  await smoothScrollTo(page, Math.round(storyTop - 84 + 80), 12, 25);
  await page.waitForTimeout(250);
  const deckReverse = await readDeckState(page);
  await page.screenshot({ path: path.join(shotDir, '04-story-reverse.png') });

  assert.ok(deckDeep.activeIndex > deckActivated.activeIndex, 'Story should advance forward');
  assert.ok(deckReverse.activeIndex < deckDeep.activeIndex, 'Story should reverse on upward scroll');

  // Restore regular list
  await page.locator('.insight-story').getByRole('button', { name: 'Restore list' }).click();
  await page.locator('.insight-list').waitFor({ state: 'visible' });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(shotDir, '05-story-restored-list.png') });

  // Circular theme transition mid-frame (light -> dark)
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  const toggleBtnLight = page.getByRole('button', { name: /Switch to dark theme/i });
  await toggleBtnLight.click();
  await page.waitForTimeout(260); // mid-frame of 780ms circular reveal
  await page.screenshot({ path: path.join(shotDir, '10-theme-light-to-dark-mid.png') });
  await page.waitForTimeout(680);
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'dark');

  // Circular theme transition mid-frame (dark -> light)
  const toggleBtnDark = page.getByRole('button', { name: /Switch to light theme/i });
  await toggleBtnDark.click();
  await page.waitForTimeout(260);
  await page.screenshot({ path: path.join(shotDir, '09-theme-dark-to-light-mid.png') });
  await page.waitForTimeout(680);
  assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'light');

  // Command palette open & search
  await page.getByRole('button', { name: 'Find a page' }).click();
  await page.locator('dialog.jump-panel[open]').waitFor({ state: 'visible' });
  await page.waitForTimeout(380);
  await page.screenshot({ path: path.join(shotDir, '11-command-palette-open.png') });

  await page.getByRole('combobox', { name: 'Search pages and actions' }).fill('bill');
  await page.waitForTimeout(180);
  const filteredCount = await page.locator('.jump-option').count();
  await page.screenshot({ path: path.join(shotDir, '12-command-palette-search.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(260);

  const spotlightActive = await page.evaluate(() => document.querySelectorAll('[data-spotlight="active"]').length);
  const overflowDesktop = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(overflowDesktop <= 0, `Desktop overflow: ${overflowDesktop}`);
  assert.deepEqual(errors, [], `Page errors: ${errors.join('; ')}`);

  telemetry.chromium = {
    cometStart,
    cometMid,
    cometLate,
    deckActivated,
    deckMid,
    deckDeep,
    deckReverse,
    filteredCommandCount: filteredCount,
    spotlightActiveCount: spotlightActive,
    overflowDesktop,
    errors,
  };
  await ctx.close();

  // --- 2. Globex tenant dark spotlight ---
  const globexCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
  });
  await interceptLocalOnly(globexCtx);
  const gPage = await globexCtx.newPage();
  await seedAndSignIn(gPage, { base: globexBase, email: 'admin@globex.tenantos.local', theme: 'dark' });
  await gPage.locator('[data-widget="usage-trend"]').scrollIntoViewIfNeeded();
  await gPage.waitForTimeout(450);
  await gPage.screenshot({ path: path.join(shotDir, '16-globex-spotlight-dark.png') });
  await globexCtx.close();

  // --- 3. Reduced motion fallback ---
  const rmCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
  });
  await interceptLocalOnly(rmCtx);
  const rmPage = await rmCtx.newPage();
  await seedAndSignIn(rmPage, { theme: 'light' });
  await rmPage.waitForTimeout(300);
  const rmStoryBtnCount = await rmPage.getByRole('button', { name: 'Scroll story' }).count();
  assert.equal(rmStoryBtnCount, 0, 'Scroll story button must be hidden under reduced motion');
  await rmPage.screenshot({ path: path.join(shotDir, '13-reduced-motion.png') });
  telemetry.reducedMotion = { storyButtonCount: rmStoryBtnCount };
  await rmCtx.close();

  // --- 4. Tablet & Mobile responsive layouts ---
  const tabletCtx = await browser.newContext({
    viewport: { width: 768, height: 1024 },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  await interceptLocalOnly(tabletCtx);
  const tPage = await tabletCtx.newPage();
  await seedAndSignIn(tPage, { theme: 'light' });
  await tPage.waitForTimeout(400);
  const tabletOverflow = await tPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(tabletOverflow <= 0, `Tablet overflow: ${tabletOverflow}`);
  await tPage.screenshot({ path: path.join(shotDir, '14-tablet-dashboard.png') });
  await tabletCtx.close();

  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
  });
  await interceptLocalOnly(mobileCtx);
  const mPage = await mobileCtx.newPage();
  await seedAndSignIn(mPage, { theme: 'light' });
  await mPage.waitForTimeout(400);
  const mobileOverflow = await mPage.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert.ok(mobileOverflow <= 0, `Mobile overflow: ${mobileOverflow}`);
  await mPage.screenshot({ path: path.join(shotDir, '15-mobile-dashboard.png') });
  telemetry.responsive = { tabletOverflow, mobileOverflow };
  await mobileCtx.close();

  // --- 5. Real Playwright browser video recording ---
  const videoCtx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
    colorScheme: 'dark',
    recordVideo: { dir: videoTmpDir, size: { width: 1280, height: 720 } },
  });
  await interceptLocalOnly(videoCtx);
  const vPage = await videoCtx.newPage();
  await seedAndSignIn(vPage, { theme: 'dark' });
  await vPage.waitForTimeout(700);

  // Comet + spotlight scroll
  const vChartTop = await vPage.locator('[data-widget="usage-trend"]').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await smoothScrollTo(vPage, Math.max(0, Math.round(vChartTop - 160)), 18, 55);
  await vPage.waitForTimeout(600);

  // Activate Scroll Story & peel forward + reverse + restore
  await vPage.locator('.insights-card').scrollIntoViewIfNeeded();
  await vPage.waitForTimeout(400);
  await vPage.locator('.insights-card').getByRole('button', { name: 'Scroll story' }).click();
  await vPage.locator('.insight-deck').waitFor({ state: 'visible' });
  await vPage.waitForTimeout(550);
  const vStoryTop = await vPage.locator('.insight-story').evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  await smoothScrollTo(vPage, Math.round(vStoryTop - 84 + 1050), 26, 55);
  await vPage.waitForTimeout(500);
  await smoothScrollTo(vPage, Math.round(vStoryTop - 84), 20, 50);
  await vPage.waitForTimeout(500);
  await vPage.locator('.insight-story').getByRole('button', { name: 'Restore list' }).click();
  await vPage.waitForTimeout(550);

  // Topbar circular theme transitions
  await smoothScrollTo(vPage, 0, 14, 40);
  await vPage.waitForTimeout(400);
  await vPage.getByRole('button', { name: /Switch to light theme/i }).click();
  await vPage.waitForTimeout(1050);
  await vPage.getByRole('button', { name: /Switch to dark theme/i }).click();
  await vPage.waitForTimeout(1050);

  // Command palette portal open + search + close
  await vPage.getByRole('button', { name: 'Find a page' }).click();
  await vPage.locator('dialog.jump-panel[open]').waitFor({ state: 'visible' });
  await vPage.waitForTimeout(600);
  await vPage.getByRole('combobox', { name: 'Search pages and actions' }).type('billing', { delay: 75 });
  await vPage.waitForTimeout(550);
  await vPage.keyboard.press('Escape');
  await vPage.waitForTimeout(550);

  const rawVideoPath = await vPage.video().path();
  await videoCtx.close();

  const finalVideoPath = path.join(outRoot, 'cinematic-motion-demo.webm');
  await rm(finalVideoPath, { force: true });
  await rename(rawVideoPath, finalVideoPath);
  const vStat = await stat(finalVideoPath);
  telemetry.video = { file: 'cinematic-motion-demo.webm', bytes: vStat.size };

  await browser.close();
  browser = null;

  // --- 6. Cross-browser engine checks (Chromium, Firefox, WebKit) ---
  for (const [name, engine] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    let eb;
    try {
      eb = await engine.launch({ headless: true });
      const ec = await eb.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
      await interceptLocalOnly(ec);
      const ep = await ec.newPage();
      await seedAndSignIn(ep, { theme: 'light' });
      await ep.locator('.insights-card').scrollIntoViewIfNeeded();
      await ep.getByRole('button', { name: 'Scroll story' }).click();
      await ep.locator('.insight-deck').waitFor({ state: 'visible' });
      const deckOk = (await ep.locator('.insight-deck__item').count()) >= 2;
      await ep.getByRole('button', { name: 'Restore list' }).first().click();
      await ep.locator('.insight-list').waitFor({ state: 'visible' });
      await ep.getByRole('button', { name: /Switch to dark theme/i }).click();
      await ep.waitForTimeout(250);
      const darkApplied = await ep.evaluate(() => document.documentElement.getAttribute('data-theme') === 'dark');
      const overflow = await ep.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(deckOk && darkApplied && overflow <= 0, `${name} check failed`);
      telemetry.engines[name] = {
        status: 'PASS',
        version: eb.version(),
        deckOk,
        darkApplied,
        overflow,
      };
      await ec.close();
      await eb.close();
    } catch (err) {
      telemetry.engines[name] = {
        status: 'ERROR',
        error: String(err.message || err).split('\n')[0],
      };
      await eb?.close().catch(() => {});
    }
  }

  await writeFile(path.join(outRoot, 'telemetry.json'), JSON.stringify(telemetry, null, 2) + '\n');
  console.log(JSON.stringify(telemetry, null, 2));
} finally {
  await browser?.close().catch(() => {});
  await rm(videoTmpDir, { recursive: true, force: true }).catch(() => {});
  server.httpServer.close();
}

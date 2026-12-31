#!/usr/bin/env node
/**
 * Captures live browser screenshots, telemetry, and a playable WebM demo video
 * verifying TenantOS scroll-driven motion against the mock build.
 * Outputs stay outside frontend/src under docs/TenantOS-Kit/evidence/scroll-motion/.
 */
import assert from 'node:assert/strict';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const outRoot = path.resolve(frontendRoot, '..', 'docs', 'TenantOS-Kit', 'evidence', 'scroll-motion');
const afterDir = path.join(outRoot, 'after');
const videoTmpDir = path.join(outRoot, '_video-tmp');

await mkdir(afterDir, { recursive: true });
await mkdir(videoTmpDir, { recursive: true });

const server = await preview({
  root: frontendRoot,
  preview: {
    host: 'localhost',
    port: 3291,
    strictPort: true,
    allowedHosts: ['.localhost', 'localhost'],
  },
  logLevel: 'warn',
});

const base = 'http://acme.localhost:3291';

async function interceptLocalOnly(context) {
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    const ok = (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) &&
      !url.pathname.startsWith('/api/');
    return ok ? route.continue() : route.abort();
  });
}

async function seedAndSignIn(page, { theme = 'light', pathName = '/dashboard' } = {}) {
  await page.addInitScript((selectedTheme) => {
    try {
      localStorage.setItem('tenantos.theme', selectedTheme);
    } catch {
      /* ignore */
    }
  }, theme);
  await page.goto(`${base}${pathName}`);
  await page.locator('#login-email').waitFor({ state: 'visible', timeout: 15000 });
  await page.fill('#login-email', 'admin@acme.tenantos.local');
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type="submit"]');
  await page.locator('.app-topbar').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => !document.querySelector('.skeleton, .state__spinner'), { timeout: 15000 });
  await page.evaluate(async () => {
    await document.fonts?.ready;
  });
}

async function smoothScrollTo(page, targetY, steps = 16, stepDelayMs = 45) {
  const startY = await page.evaluate(() => window.scrollY || document.documentElement.scrollTop || 0);
  const frameDeltas = [];
  let lastTs = await page.evaluate(() => performance.now());
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const y = Math.round(startY + (targetY - startY) * eased);
    await page.evaluate((pos) => window.scrollTo(0, pos), y);
    await page.waitForTimeout(stepDelayMs);
    const nowTs = await page.evaluate(() => performance.now());
    frameDeltas.push(Math.round(nowTs - lastTs));
    lastTs = nowTs;
  }
  return frameDeltas;
}

async function getProgressState(page) {
  return page.evaluate(() => {
    const track = document.querySelector('.scroll-progress');
    const bar = document.querySelector('.scroll-progress__bar');
    const topbar = document.querySelector('.app-topbar');
    const sidebar = document.querySelector('.app-sidebar');
    const scrollable = track?.dataset?.scrollable || 'missing';
    const rawTransform = bar?.style?.transform || '';
    const match = rawTransform.match(/scaleX\(([0-9.]+)\)/);
    const scaleX = match ? Number(match[1]) : null;
    return {
      scrollable,
      scaleX,
      trackDisplay: track ? getComputedStyle(track).display : 'none',
      topbarTop: topbar ? Math.round(topbar.getBoundingClientRect().top) : null,
      sidebarTop: sidebar ? Math.round(sidebar.getBoundingClientRect().top) : null,
      scrollY: Math.round(window.scrollY || 0),
      maxScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
}

async function getRevealSummary(page) {
  return page.evaluate(() => {
    const nodes = Array.from(document.querySelectorAll('[data-scroll-reveal]'));
    const counts = { total: nodes.length, pending: 0, visible: 0, opacityZero: 0 };
    for (const node of nodes) {
      const state = node.dataset.revealState;
      if (state === 'pending') counts.pending += 1;
      if (state === 'visible') counts.visible += 1;
      if (Number(getComputedStyle(node).opacity) < 0.05) counts.opacityZero += 1;
    }
    return counts;
  });
}

async function getUsersRowRevealCheck(page) {
  return page.evaluate(() => ({
    rowRevealAttrs: document.querySelectorAll('.table tbody tr[data-scroll-reveal]').length,
    rowAnimationName: (() => {
      const row = document.querySelector('.table tbody tr');
      return row ? getComputedStyle(row).animationName : 'none';
    })(),
  }));
}

const telemetry = {
  capturedAt: new Date().toISOString(),
  chromium: {},
  engines: {},
};

let browser;
try {
  browser = await chromium.launch({ headless: true });

  // 1) Desktop live-motion telemetry + screenshots (light & dark)
  const errors = [];
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'UTC',
  });
  await interceptLocalOnly(ctx);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);

  await seedAndSignIn(page, { theme: 'light', pathName: '/dashboard' });
  await page.waitForTimeout(700);

  const dashTopState = await getProgressState(page);
  const dashInitialReveal = await getRevealSummary(page);
  assert.ok(dashTopState.overflowX <= 0, `Desktop overflow at top: ${dashTopState.overflowX}`);
  await page.screenshot({ path: path.join(afterDir, 'dashboard-top.png') });

  // Scroll gradually to mid-page (light mode)
  const midTarget = Math.round(dashTopState.maxScroll * 0.55);
  const scrollDeltas = await smoothScrollTo(page, midTarget, 14, 40);
  await page.waitForTimeout(700);
  const dashMidState = await getProgressState(page);
  assert.ok(dashMidState.topbarTop === 0, `Topbar drifted: ${dashMidState.topbarTop}`);
  assert.ok(dashMidState.sidebarTop === 0, `Sidebar drifted: ${dashMidState.sidebarTop}`);
  assert.ok(dashMidState.overflowX <= 0, `Desktop overflow mid-scroll: ${dashMidState.overflowX}`);
  if (dashTopState.maxScroll > 2) {
    assert.ok(dashMidState.scaleX > 0.3 && dashMidState.scaleX < 0.85, `Unexpected mid scaleX: ${dashMidState.scaleX}`);
  }
  await page.screenshot({ path: path.join(afterDir, 'dashboard-light.png') });

  // Scroll to bottom -> 100% progress
  await smoothScrollTo(page, dashTopState.maxScroll + 50, 14, 35);
  await page.waitForTimeout(750);
  const dashBottomState = await getProgressState(page);
  const dashBottomReveal = await getRevealSummary(page);
  if (dashTopState.maxScroll > 2) {
    assert.ok(dashBottomState.scaleX >= 0.99, `Progress did not reach 100%: ${dashBottomState.scaleX}`);
  }
  assert.equal(dashBottomReveal.pending, 0, 'Some reveal elements stayed pending at bottom');
  assert.equal(dashBottomReveal.opacityZero, 0, 'Some reveal elements remained opacity 0 at bottom');
  await page.screenshot({ path: path.join(afterDir, 'dashboard-bottom.png') });

  // Scroll back up -> must remain visible, progress reverses to 0
  await smoothScrollTo(page, 0, 12, 30);
  await page.waitForTimeout(450);
  const dashReverseState = await getProgressState(page);
  const dashReverseReveal = await getRevealSummary(page);
  if (dashTopState.maxScroll > 2) {
    assert.ok(dashReverseState.scaleX <= 0.02, `Progress did not reverse to 0: ${dashReverseState.scaleX}`);
  }
  assert.equal(dashReverseReveal.pending, 0, 'Elements reset to pending when scrolling upward');
  assert.equal(dashReverseReveal.opacityZero, 0, 'Elements hid when scrolling upward');

  // Switch to dark mode & capture scrolled view
  await page.getByRole('button', { name: /Switch to dark theme/i }).click();
  await page.waitForTimeout(250);
  const darkMax = (await getProgressState(page)).maxScroll;
  await smoothScrollTo(page, Math.round(darkMax * 0.45), 10, 35);
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(afterDir, 'dashboard-dark.png') });

  // Roles & Permissions
  await page.locator('#app-sidebar .app-sidebar__link[href^="/roles"]').click();
  await page.locator('.role-list').waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  await page.locator('.role-list__item').filter({ hasText: 'Billing Manager' }).click().catch(() => {});
  await page.waitForTimeout(400);
  const rolesMax = (await getProgressState(page)).maxScroll;
  await smoothScrollTo(page, Math.round(rolesMax * 0.45), 10, 35);
  await page.waitForTimeout(700);
  const rolesReveal = await getRevealSummary(page);
  const rolesState = await getProgressState(page);
  assert.ok(rolesState.overflowX <= 0, `Roles overflow: ${rolesState.overflowX}`);
  await page.screenshot({ path: path.join(afterDir, 'roles.png') });

  // Billing (switch back to light for clean comparison with before screenshot)
  await page.getByRole('button', { name: /Switch to light theme/i }).click();
  await page.locator('#app-sidebar .app-sidebar__link[href^="/billing"]').click();
  await page.locator('.subscription-card').waitFor({ state: 'visible' });
  await page.waitForTimeout(600);
  const billingMax = (await getProgressState(page)).maxScroll;
  await smoothScrollTo(page, Math.round(billingMax * 0.4), 10, 35);
  await page.waitForTimeout(700);
  const billingReveal = await getRevealSummary(page);
  const billingState = await getProgressState(page);
  assert.ok(billingState.overflowX <= 0, `Billing overflow: ${billingState.overflowX}`);
  await page.screenshot({ path: path.join(afterDir, 'billing.png') });

  // Branding
  await page.locator('#app-sidebar .app-sidebar__link[href^="/settings"]').click();
  await page.locator('.brand-form').waitFor({ state: 'visible' });
  await page.waitForTimeout(650);
  const brandingState = await getProgressState(page);
  const brandingReveal = await getRevealSummary(page);
  assert.ok(brandingState.overflowX <= 0, `Branding overflow: ${brandingState.overflowX}`);
  await page.screenshot({ path: path.join(afterDir, 'branding.png') });

  // Users (verify rows are NOT individually animated on scroll)
  await page.locator('#app-sidebar .app-sidebar__link[href^="/users"]').click();
  await page.locator('.users-card .table').waitFor({ state: 'visible' });
  await page.waitForTimeout(550);
  const usersCheck = await getUsersRowRevealCheck(page);
  const usersState = await getProgressState(page);
  assert.equal(usersCheck.rowRevealAttrs, 0, 'Users table rows must not have data-scroll-reveal');
  assert.equal(usersCheck.rowAnimationName, 'none', 'Users table rows must not animate on scroll');
  assert.ok(usersState.overflowX <= 0, `Users overflow: ${usersState.overflowX}`);

  assert.deepEqual(errors, [], `Page errors: ${errors.join('; ')}`);

  telemetry.chromium = {
    dashboardTop: dashTopState,
    dashboardInitialReveal: dashInitialReveal,
    dashboardMid: dashMidState,
    dashboardBottom: dashBottomState,
    dashboardBottomReveal: dashBottomReveal,
    dashboardReverse: dashReverseState,
    dashboardReverseReveal: dashReverseReveal,
    roles: { state: rolesState, reveal: rolesReveal },
    billing: { state: billingState, reveal: billingReveal },
    branding: { state: brandingState, reveal: brandingReveal },
    users: usersCheck,
    scrollStepDeltasMs: scrollDeltas,
    errors,
  };
  await ctx.close();

  // 2) Mobile dashboard (390x844, live motion)
  const mobileCtx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    hasTouch: true,
    reducedMotion: 'no-preference',
    colorScheme: 'light',
  });
  await interceptLocalOnly(mobileCtx);
  const mPage = await mobileCtx.newPage();
  await seedAndSignIn(mPage, { theme: 'light', pathName: '/dashboard' });
  await mPage.waitForTimeout(600);
  const mMax = (await getProgressState(mPage)).maxScroll;
  await smoothScrollTo(mPage, Math.round(mMax * 0.4), 10, 35);
  await mPage.waitForTimeout(650);
  const mobileState = await getProgressState(mPage);
  assert.ok(mobileState.overflowX <= 0, `Mobile dashboard overflow: ${mobileState.overflowX}`);
  await mPage.screenshot({ path: path.join(afterDir, 'mobile-dashboard.png') });
  telemetry.mobile = mobileState;
  await mobileCtx.close();

  // 3) Reduced-motion state (system + personal)
  const rmCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    reducedMotion: 'reduce',
    colorScheme: 'light',
  });
  await interceptLocalOnly(rmCtx);
  const rmPage = await rmCtx.newPage();
  await seedAndSignIn(rmPage, { theme: 'light', pathName: '/dashboard' });
  await rmPage.waitForTimeout(300);
  const rmState = await getProgressState(rmPage);
  const rmReveal = await getRevealSummary(rmPage);
  assert.equal(rmState.trackDisplay, 'none', 'Scroll progress must be hidden under reduced motion');
  assert.equal(rmReveal.pending, 0, 'No elements may be pending under reduced motion');
  assert.equal(rmReveal.opacityZero, 0, 'No elements may be invisible under reduced motion');
  await rmPage.screenshot({ path: path.join(afterDir, 'reduced-motion.png') });
  telemetry.reducedMotion = { state: rmState, reveal: rmReveal };
  await rmCtx.close();

  // 4) Record actual playable WebM demonstration video covering all 10 scenes
  const videoCtx = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    reducedMotion: 'no-preference',
    colorScheme: 'dark',
    recordVideo: {
      dir: videoTmpDir,
      size: { width: 1280, height: 720 },
    },
  });
  await interceptLocalOnly(videoCtx);
  const vPage = await videoCtx.newPage();
  await seedAndSignIn(vPage, { theme: 'dark', pathName: '/dashboard' });
  await vPage.waitForTimeout(900); // Scene 1: Dashboard at top (dark)
  const vMax = (await getProgressState(vPage)).maxScroll;
  await smoothScrollTo(vPage, Math.round(vMax * 0.35), 18, 65); // Scene 2-3: Gradual downward + sequential cards
  await vPage.waitForTimeout(650);
  await smoothScrollTo(vPage, Math.round(vMax * 0.72), 18, 65); // Scene 4-5: Insights, checklist, recent activity
  await vPage.waitForTimeout(700);
  await smoothScrollTo(vPage, vMax + 40, 14, 65); // Scene 6: Progress reaching 100%
  await vPage.waitForTimeout(750);
  await smoothScrollTo(vPage, 0, 20, 55); // Scene 7: Scroll upward without replaying
  await vPage.waitForTimeout(700);
  // Scene 8: Roles and permissions scroll motion
  await vPage.locator('#app-sidebar .app-sidebar__link[href^="/roles"]').click();
  await vPage.locator('.role-list').waitFor({ state: 'visible' });
  await vPage.waitForTimeout(650);
  const vRolesMax = (await getProgressState(vPage)).maxScroll;
  await smoothScrollTo(vPage, vRolesMax + 20, 16, 65);
  await vPage.waitForTimeout(650);
  // Scene 9: Light-theme scrolling
  await vPage.getByRole('button', { name: /Switch to light theme/i }).click();
  await vPage.locator('#app-sidebar .app-sidebar__link[href^="/dashboard"]').click();
  await vPage.locator('.grid--stats').waitFor({ state: 'visible' });
  await vPage.waitForTimeout(650);
  const vLightMax = (await getProgressState(vPage)).maxScroll;
  await smoothScrollTo(vPage, Math.round(vLightMax * 0.85), 20, 60);
  await vPage.waitForTimeout(650);
  // Scene 10: Reduced-motion toggle (personal preference via document data-motion)
  await vPage.evaluate(() => {
    document.documentElement.dataset.motion = 'reduce';
    window.scrollTo(0, 0);
  });
  await vPage.waitForTimeout(900);
  const videoPath = await vPage.video().path();
  await videoCtx.close();

  const finalVideoPath = path.join(outRoot, 'scroll-motion-demo.webm');
  await rm(finalVideoPath, { force: true });
  await rename(videoPath, finalVideoPath);
  const videoStat = await stat(finalVideoPath);
  telemetry.video = { file: 'scroll-motion-demo.webm', bytes: videoStat.size };

  await browser.close();
  browser = null;

  // 5) Cross-browser scroll-motion probe (Chromium, Firefox, WebKit)
  let engineFailed = false;
  for (const [name, engine] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]]) {
    let eb;
    try {
      eb = await engine.launch({ headless: true });
      const ec = await eb.newContext({
        viewport: { width: 1280, height: 800 },
        reducedMotion: 'no-preference',
      });
      await interceptLocalOnly(ec);
      const ep = await ec.newPage();
      await seedAndSignIn(ep, { theme: 'light', pathName: '/dashboard' });
      await ep.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const start = await getProgressState(ep);
      await ep.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      // Wait deterministically for all scroll-reveal transitions (including stagger delays) to finish.
      await ep.evaluate(async () => {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const nodes = Array.from(document.querySelectorAll('[data-scroll-reveal]'));
        const anims = nodes
          .flatMap((node) => (typeof node.getAnimations === 'function' ? node.getAnimations() : []))
          .filter((anim) => anim.playState !== 'finished');
        await Promise.all(anims.map((anim) => anim.finished.catch(() => {})));
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const end = await getProgressState(ep);
      const revealEnd = await getRevealSummary(ep);
      assert.ok(end.overflowX <= 0, `${name} overflow: ${end.overflowX}`);
      assert.equal(revealEnd.pending, 0, `${name} pending elements at bottom`);
      assert.equal(revealEnd.opacityZero, 0, `${name} hidden elements at bottom`);
      telemetry.engines[name] = {
        status: 'PASS',
        version: eb.version(),
        startScaleX: start.scaleX,
        endScaleX: end.scaleX,
        topbarTop: end.topbarTop,
        sidebarTop: end.sidebarTop,
        overflowX: end.overflowX,
        revealEnd,
      };
      await ec.close();
      await eb.close();
    } catch (err) {
      engineFailed = true;
      telemetry.engines[name] = {
        status: 'ERROR',
        error: String(err.message || err).split('\n')[0],
      };
      await eb?.close().catch(() => {});
    }
  }

  await writeFile(path.join(outRoot, 'telemetry.json'), JSON.stringify(telemetry, null, 2) + '\n');
  console.log(JSON.stringify(telemetry, null, 2));
  if (engineFailed) {
    process.exitCode = 1;
  }
} finally {
  await browser?.close().catch(() => {});
  await rm(videoTmpDir, { recursive: true, force: true }).catch(() => {});
  server.httpServer.close();
}

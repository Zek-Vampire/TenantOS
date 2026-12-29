#!/usr/bin/env node
/**
 * Theme transition evidence capture.
 *
 * Usage: node scripts/capture-theme-transitions.mjs [--no-build]
 *
 * Builds the frontend in mock mode (unless --no-build is given), starts a
 * local Vite preview server and captures light-to-dark and dark-to-light
 * switches at 0, 50, 100, 200 and 300 ms. CSS transitions are paused and
 * seeked with the Web Animations API so each frame is deterministic.
 * Also captures slow-network reload frames, reduced-motion behaviour and
 * labelled comparison sheets.
 *
 * Output: docs/TenantOS-Kit/evidence/upgrade/theme-refinement/
 * The script leaves a mock build in dist; run `npm run build` afterwards.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const evidenceDir = path.join(repoRoot, 'docs', 'TenantOS-Kit', 'evidence', 'upgrade', 'theme-refinement');
const framesDir = path.join(evidenceDir, 'frames');
const sheetsDir = path.join(evidenceDir, 'sheets');
const port = 4178;
const targetTimes = [0, 50, 100, 200, 300];

process.env.VITE_USE_MOCKS = 'true';
process.env.VITE_ENABLE_DEMO_TOOLS = 'true';
process.env.VITE_DEMO_TENANTS = process.env.VITE_DEMO_TENANTS || 'acme,globex';
process.env.VITE_APP_BASE_DOMAIN = process.env.VITE_APP_BASE_DOMAIN || 'tenantos.local';

const { build, preview } = await import('vite');
const { chromium } = await import('playwright');

if (!process.argv.includes('--no-build')) {
  console.log('Theme transitions: building mock frontend...');
  await build({ root: frontendRoot, mode: 'production', logLevel: 'warn' });
}

await mkdir(framesDir, { recursive: true });
await mkdir(sheetsDir, { recursive: true });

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
const base = `http://acme.localhost:${port}`;
const browser = await chromium.launch({ headless: true });
const summary = {
  generatedAt: new Date().toISOString(),
  viewport: { width: 1440, height: 900 },
  transitions: {},
  reload: {},
  reducedMotion: {},
  notes: [],
};

function parseRgb(value) {
  let match = value.match(/rgba?\((\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?),\s*(\d+(?:\.\d+)?(?:)?)(?:,\s*([\d.]+))?\)/);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
  match = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);
  if (match) return [Number(match[1]) * 255, Number(match[2]) * 255, Number(match[3]) * 255, match[4] === undefined ? 1 : Number(match[4])];
  throw new Error(`Not an rgb colour: ${value}`);
}

function luminance(rgb) {
  const channels = rgb.slice(0, 3).map((value) => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(first, second) {
  const a = luminance(first);
  const b = luminance(second);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function makeContext({ theme = 'light', reducedMotion = 'no-preference', delayAssets = {} } = {}) {
  const context = await browser.newContext({
    viewport: summary.viewport,
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    reducedMotion,
    colorScheme: 'light',
  });
  await context.addInitScript((selectedTheme) => {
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
  }, theme);
  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (!((url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) && !url.pathname.startsWith('/api/'))) {
      return route.abort();
    }
    let delay = 0;
    if (delayAssets.js && /\/assets\/index-.*\.js$/.test(url.pathname)) delay = delayAssets.js;
    if (delayAssets.css && /\/assets\/index-.*\.css$/.test(url.pathname)) delay = delayAssets.css;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    return route.continue();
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
  await page.waitForTimeout(150);
}

async function sampleState(page) {
  return page.evaluate(() => {
    const parse = (value) => {
      let match = value.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
      if (match) return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
      match = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);
      if (match) return [Number(match[1]) * 255, Number(match[2]) * 255, Number(match[3]) * 255, match[4] === undefined ? 1 : Number(match[4])];
      match = value.match(/oklab\(\s*([\d.]+%?)\s+(-?[\d.]+)\s+(-?[\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)/);
      if (match) {
        const alpha = match[4] === undefined ? 1 : match[4].endsWith('%') ? Number(match[4].slice(0, -1)) / 100 : Number(match[4]);
        const L = match[1].endsWith('%') ? Number(match[1].slice(0, -1)) / 100 : Number(match[1]);
        const a = Number(match[2]);
        const b = Number(match[3]);
        const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
        const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
        const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
        const linear = [
          4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
          -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
          -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
        ];
        const srgb = linear.map((channel) => {
          const clamped = Math.min(1, Math.max(0, channel));
          const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
          return encoded * 255;
        });
        return [...srgb, alpha];
      }
      throw new Error('colour parse: ' + value);
    };
    const lum = (rgb) => {
      const channels = rgb.slice(0, 3).map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    };
    const ratio = (a, b) => {
      const x = lum(a);
      const y = lum(b);
      return Math.round(((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)) * 100) / 100;
    };
    const blend = (top, bottom) => {
      const alpha = top[3] === undefined ? 1 : top[3];
      return [
        top[0] * alpha + bottom[0] * (1 - alpha),
        top[1] * alpha + bottom[1] * (1 - alpha),
        top[2] * alpha + bottom[2] * (1 - alpha),
        1,
      ];
    };
    const gradientColours = (image) => {
      const found = [...image.matchAll(/rgba?\([^)]+\)|color\(srgb[^)]+\)|oklab\([^)]+\)/g)].map((m) => parse(m[0]));
      if (!found.length) return null;
      let totalAlpha = 0;
      const weighted = [0, 0, 0];
      for (const colour of found) {
        const alpha = colour[3] === undefined ? 1 : colour[3];
        totalAlpha += alpha;
        weighted[0] += colour[0] * alpha;
        weighted[1] += colour[1] * alpha;
        weighted[2] += colour[2] * alpha;
      }
      if (!totalAlpha) return [0, 0, 0, 0];
      return [weighted[0] / totalAlpha, weighted[1] / totalAlpha, weighted[2] / totalAlpha, totalAlpha / found.length];
    };
    const effectiveBg = (el) => {
      const chain = [];
      for (let node = el; node; node = node.parentElement) chain.unshift(node);
      let bg = [255, 255, 255, 1];
      for (const node of chain) {
        const style = getComputedStyle(node);
        const colour = parse(style.backgroundColor);
        if (colour[3] > 0) bg = blend(colour, bg);
        if (style.backgroundImage && style.backgroundImage !== 'none') {
          const gradient = gradientColours(style.backgroundImage);
          if (gradient && gradient[3] > 0) bg = blend(gradient, bg);
        }
      }
      return bg.map((v) => Math.round(v));
    };
    const probe = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const style = getComputedStyle(el);
      const fg = parse(style.color);
      const bg = effectiveBg(el);
      const rect = el.getBoundingClientRect();
      return {
        selector,
        color: style.color,
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage.slice(0, 160),
        effectiveBg: `rgb(${bg[0]}, ${bg[1]}, ${bg[2]})`,
        contrast: ratio(fg, bg),
        rect: { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) },
      };
    };
    const geometry = {};
    for (const selector of ['#app-sidebar', '.app-topbar', '.app-content', '.page__header', '.stat']) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      geometry[selector] = [Math.round(rect.x), Math.round(rect.y), Math.round(rect.width), Math.round(rect.height)];
    }
    const style = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const computed = getComputedStyle(el);
      return { backgroundColor: computed.backgroundColor, backgroundImage: computed.backgroundImage.slice(0, 160), color: computed.color };
    };
    return {
      theme: document.documentElement.getAttribute('data-theme'),
      stored: localStorage.getItem('tenantos.theme'),
      meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
      body: style('body'),
      sidebar: style('#app-sidebar'),
      topbar: style('.app-topbar'),
      activeIndicator: style('.sidebar__nav-indicator'),
      probes: {
        body: probe('main .page__title'),
        sidebarInactive: probe('#app-sidebar .app-sidebar__link:not(.is-active)'),
        sidebarActive: probe('#app-sidebar .app-sidebar__link.is-active'),
        topbarTitle: probe('.app-topbar__title'),
        breadcrumb: probe('.breadcrumbs__item:not(.is-current)'),
        card: probe('.card__title'),
        statLabel: probe('.stat__label'),
      },
      geometry,
      viewport: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      transitionDuration: {
        body: getComputedStyle(document.body).transitionDuration,
        sidebar: getComputedStyle(document.querySelector('#app-sidebar')).transitionDuration,
        topbar: getComputedStyle(document.querySelector('.app-topbar')).transitionDuration,
      },
    };
  });
}

async function makeSheet(title, frames, outputPath, columns = 2) {
  const page = await browser.newPage({ viewport: { width: 1560, height: 700 } });
  const cards = [];
  for (const frame of frames) {
    const data = (await readFile(frame.path)).toString('base64');
    cards.push(
      `<figure><img src="data:image/png;base64,${data}" alt="${frame.label}"><figcaption><strong>${frame.label}</strong>${frame.note ? ` · ${frame.note}` : ''}</figcaption></figure>`
    );
  }
  await page.setContent(
    `<!doctype html><html><head><style>
      *{box-sizing:border-box} body{margin:0;padding:24px;background:#eef0f3;color:#111;font:14px/1.4 system-ui,sans-serif}
      h1{margin:0 0 16px;font-size:20px} .grid{display:grid;grid-template-columns:repeat(${columns},minmax(0,1fr));gap:16px}
      figure{margin:0;background:#fff;border:1px solid #c9ced6;border-radius:8px;overflow:hidden}
      img{display:block;width:100%;height:auto} figcaption{padding:8px 10px;font-size:13px;background:#fff}
    </style></head><body><h1>${title}</h1><div class="grid">${cards.join('')}</div></body></html>`,
    { waitUntil: 'load' }
  );
  await page.screenshot({ path: outputPath, fullPage: true });
  await page.close();
}

async function captureTransition(fromTheme, toTheme) {
  const name = `${fromTheme}-to-${toTheme}`;
  const context = await makeContext({ theme: fromTheme });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await ready(page);
  // Let count-up numbers and chart draw animations finish before switching.
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
  const before = await sampleState(page);
  assert.equal(before.theme, fromTheme);
  const initialFile = path.join(framesDir, `${name}`, 'before.png');
  await mkdir(path.dirname(initialFile), { recursive: true });
  await page.screenshot({ path: initialFile });

  // Click, then pause every CSS transition and seek it to the requested time.
  await page.evaluate(() => {
    document.querySelector('[aria-label^="Switch to"]').click();
  });
  await page.waitForFunction((theme) => document.documentElement.getAttribute('data-theme') === theme, toTheme);
  const paused = await page.evaluate(() => {
    const transitions = document.getAnimations().filter((animation) => {
      if (animation.constructor.name !== 'CSSTransition') return false;
      const target = animation.effect?.target;
      return target === document.body || target?.classList?.contains('app-sidebar') || target?.classList?.contains('app-topbar');
    });
    transitions.forEach((animation) => animation.pause());
    return transitions.map((animation) => ({
      property: animation.transitionProperty,
      target: animation.effect.target.id || animation.effect.target.className || animation.effect.target.tagName,
      duration: animation.effect.getTiming().duration,
    }));
  });

  const frames = [];
  let firstGeometry = null;
  for (const time of targetTimes) {
    const seeked = await page.evaluate((currentTime) => {
      const animations = document.getAnimations().filter((animation) => animation.constructor.name === 'CSSTransition');
      animations.forEach((animation) => {
        animation.pause();
        animation.currentTime = currentTime;
      });
      return animations.length;
    }, time);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const state = await sampleState(page);
    if (!firstGeometry) firstGeometry = state.geometry;
    const layoutShift = Object.entries(state.geometry).some(([key, rect]) =>
      !firstGeometry[key] || rect.some((value, index) => Math.abs(value - firstGeometry[key][index]) > 1)
    );
    const file = path.join(framesDir, `${name}`, `${String(time).padStart(3, '0')}ms.png`);
    await mkdir(path.dirname(file), { recursive: true });
    await page.screenshot({ path: file, animations: 'allow', caret: 'hide' });
    const buffer = await readFile(file);
    frames.push({
      time,
      label: `${time} ms`,
      note: `theme=${state.theme}`,
      path: file,
      sha256: sha256(buffer),
      state,
      layoutShift,
      overflow: state.scrollWidth - state.viewport,
      pausedAnimations: seeked,
    });
  }
  // Let the theme transition finish and confirm the settled state.
  await page.evaluate(() => {
    document.getAnimations().forEach((animation) => {
      if (animation.constructor.name === 'CSSTransition') animation.finish();
    });
  });
  await page.waitForTimeout(350);
  const after = await sampleState(page);
  await context.close();

  const uniqueFrames = new Set(frames.map((frame) => frame.sha256)).size;
  const result = {
    from: fromTheme,
    to: toTheme,
    pausedTransitions: paused,
    before,
    after,
    initial: {
      file: path.relative(evidenceDir, initialFile).replaceAll('\\', '/'),
      theme: before.theme,
      sidebarBgColor: before.sidebar?.backgroundColor,
      topbarBgColor: before.topbar?.backgroundColor,
      bodyBgColor: before.body?.backgroundColor,
      probes: before.probes,
    },
    frames: frames.map((frame) => ({
      time: frame.time,
      label: frame.label,
      file: path.relative(evidenceDir, frame.path).replaceAll('\\', '/'),
      sha256: frame.sha256,
      layoutShift: frame.layoutShift,
      overflow: frame.overflow,
      probes: frame.state.probes,
      sidebar: frame.state.sidebar,
      topbar: frame.state.topbar,
      body: frame.state.body,
      sidebarBgColor: frame.state.sidebar?.backgroundColor,
      topbarBgColor: frame.state.topbar?.backgroundColor,
      bodyBgColor: frame.state.body?.backgroundColor,
      geometry: frame.state.geometry,
    })),
    uniqueFrameImages: uniqueFrames,
    framesIdentical: uniqueFrames === 1,
    layoutStable: frames.every((frame) => !frame.layoutShift),
    errors,
  };
  summary.transitions[name] = result;
  const sheetPath = path.join(sheetsDir, `${name}.png`);
  const note = `contrast: active ${frames[0].state.probes.sidebarActive?.contrast}, body ${frames[0].state.probes.body?.contrast}`;
  await makeSheet(`Theme switch ${fromTheme} → ${toTheme} (1440×900) · ${note}`, [
    { label: `Before (${fromTheme})`, note: 'state at click', path: initialFile },
    ...frames,
  ], sheetPath, 2);
  return result;
}

async function captureReload() {
  const results = {};
  // Slow JavaScript, CSS available: the inline script should keep the dark page dark until React mounts.
  {
    const context = await makeContext({ theme: 'dark', delayAssets: { js: 1500 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const navigation = page.goto(`${base}/dashboard`, { waitUntil: 'commit' });
    await navigation;
    await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark', null, { timeout: 5000 });
    const frames = [];
    for (const time of [0, 150, 500]) {
      await page.waitForTimeout(time === 0 ? 0 : (time === 150 ? 150 : 350));
      const state = await page.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
        htmlBackground: getComputedStyle(document.documentElement).backgroundColor,
        bodyBackground: getComputedStyle(document.body).backgroundColor,
        inlineBackground: document.documentElement.style.backgroundColor,
        rootChildren: document.getElementById('root')?.children.length ?? 0,
        sidebar: Boolean(document.querySelector('#app-sidebar')),
      }));
      const file = path.join(framesDir, 'reload-dark-js-delayed', `${String(time).padStart(3, '0')}ms.png`);
      await mkdir(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file });
      frames.push({ time, label: `${time} ms after inline script`, path: file, state });
    }
    await ready(page);
    const loaded = await sampleState(page);
    const loadedFile = path.join(framesDir, 'reload-dark-js-delayed', 'loaded.png');
    await page.screenshot({ path: loadedFile });
    await context.close();
    results.darkJsDelayed = { frames: frames.map((frame) => ({ ...frame, file: path.relative(evidenceDir, frame.path).replaceAll('\\', '/') })), loadedTheme: loaded.theme, loadedSidebarBg: loaded.sidebar?.backgroundColor, errors };
    await makeSheet('Reload · dark theme, JavaScript delayed 1.5 s, CSS available', [
      ...frames.map((frame) => ({ label: frame.label, note: `html ${frame.state.htmlBackground}`, path: frame.path })),
      { label: 'Loaded', note: `theme=${loaded.theme}`, path: loadedFile },
    ], path.join(sheetsDir, 'reload-dark-js-delayed.png'), 2);
  }
  // Slow CSS and JS: the inline script must paint the theme background before stylesheets arrive.
  for (const theme of ['dark', 'light']) {
    const context = await makeContext({ theme, delayAssets: { css: 1200, js: 1800 } });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`${base}/dashboard`, { waitUntil: 'commit' });
    await page.waitForFunction((selected) => document.documentElement.getAttribute('data-theme') === selected, theme, { timeout: 5000 });
    const frames = [];
    for (const time of [0, 150, 500]) {
      await page.waitForTimeout(time === 0 ? 0 : (time === 150 ? 150 : 350));
      const state = await page.evaluate(() => ({
        theme: document.documentElement.getAttribute('data-theme'),
        meta: document.querySelector('meta[name="theme-color"]')?.getAttribute('content'),
        htmlBackground: getComputedStyle(document.documentElement).backgroundColor,
        inlineBackground: document.documentElement.style.backgroundColor,
        inlineColorScheme: document.documentElement.style.colorScheme,
        stylesheets: document.styleSheets.length,
        rootChildren: document.getElementById('root')?.children.length ?? 0,
      }));
      const file = path.join(framesDir, `reload-${theme}-css-delayed`, `${String(time).padStart(3, '0')}ms.png`);
      await mkdir(path.dirname(file), { recursive: true });
      await page.screenshot({ path: file });
      frames.push({ time, label: `${time} ms after inline script`, path: file, state });
    }
    await ready(page);
    const loaded = await sampleState(page);
    const loadedFile = path.join(framesDir, `reload-${theme}-css-delayed`, 'loaded.png');
    await page.screenshot({ path: loadedFile });
    await context.close();
    results[`${theme}CssDelayed`] = { frames: frames.map((frame) => ({ ...frame, file: path.relative(evidenceDir, frame.path).replaceAll('\\', '/') })), loadedTheme: loaded.theme, errors };
    await makeSheet(`Reload · ${theme} theme, CSS delayed 1.2 s and JavaScript delayed 1.8 s`, [
      ...frames.map((frame) => ({ label: frame.label, note: `html ${frame.state.htmlBackground}`, path: frame.path })),
      { label: 'Loaded', note: `theme=${loaded.theme}`, path: loadedFile },
    ], path.join(sheetsDir, `reload-${theme}-css-delayed.png`), 2);
  }
  summary.reload = results;
}

async function captureReducedMotion() {
  const context = await makeContext({ theme: 'light', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
  await ready(page);
  const before = await sampleState(page);
  await page.evaluate(() => document.querySelector('[aria-label^="Switch to"]').click());
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
  const transitionCount = await page.evaluate(() => document.getAnimations().filter((animation) => animation.constructor.name === 'CSSTransition').length);
  const afterImmediate = await sampleState(page);
  await page.waitForTimeout(300);
  const afterSettled = await sampleState(page);
  const file = path.join(framesDir, 'reduced-motion', 'after-300ms.png');
  await mkdir(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file });
  await context.close();
  summary.reducedMotion = {
    transitionCount,
    beforeTheme: before.theme,
    afterTheme: afterImmediate.theme,
    immediateSidebarBg: afterImmediate.sidebar?.backgroundColor,
    settledSidebarBg: afterSettled.sidebar?.backgroundColor,
    immediateActiveContrast: afterImmediate.probes.sidebarActive?.contrast,
    settledActiveContrast: afterSettled.probes.sidebarActive?.contrast,
    transitionDuration: afterImmediate.transitionDuration,
    screenshot: path.relative(evidenceDir, file).replaceAll('\\', '/'),
  };
}

try {
  for (const [from, to] of [['light', 'dark'], ['dark', 'light']]) {
    const result = await captureTransition(from, to);
    console.log(`${from} -> ${to}: frames identical=${result.framesIdentical} (${result.uniqueFrameImages} unique), layout stable=${result.layoutStable}, paused=${result.pausedTransitions.length}`);
    for (const frame of result.frames) {
      console.log(`  ${String(frame.time).padStart(3)} ms: sidebar bg ${frame.sidebarBgColor}, topbar bg ${frame.topbarBgColor}, body bg ${frame.bodyBgColor}, active-link contrast ${frame.probes.sidebarActive?.contrast}, body-text contrast ${frame.probes.body?.contrast}`);
    }
  }
  await captureReload();
  console.log('reload frames captured:', JSON.stringify({
    darkJs: summary.reload.darkJsDelayed.frames.map((f) => f.state.htmlBackground),
    darkCss: summary.reload.darkCssDelayed.frames.map((f) => f.state.htmlBackground),
    lightCss: summary.reload.lightCssDelayed.frames.map((f) => f.state.htmlBackground),
  }));
  await captureReducedMotion();
  console.log('reduced motion:', JSON.stringify(summary.reducedMotion));

  // Regression assertions for the final evidence run.
  for (const [name, result] of Object.entries(summary.transitions)) {
    assert.equal(result.errors.length, 0, `${name}: page errors`);
    assert.equal(result.framesIdentical, true, `${name}: frames differ`);
    assert.equal(result.layoutStable, true, `${name}: layout shifted`);
    assert.equal(result.pausedTransitions.length, 0, `${name}: theme colour transitions are still running`);
    assert.equal(result.frames.length, targetTimes.length, `${name}: frame count`);
    for (const frame of result.frames) {
      assert.ok(frame.overflow <= 1, `${name} ${frame.time}ms: overflow ${frame.overflow}`);
      for (const [probeName, value] of Object.entries(frame.probes)) {
        if (!value) continue;
        assert.ok(value.contrast >= 4.5, `${name} ${frame.time}ms ${probeName}: contrast ${value.contrast}`);
      }
    }
  }
  for (const [key, expected] of [['darkJsDelayed', 'rgb(8, 8, 8)'], ['darkCssDelayed', 'rgb(8, 8, 8)'], ['lightCssDelayed', 'rgb(238, 243, 250)']]) {
    const reload = summary.reload[key];
    assert.equal(reload.errors.length, 0, `${key}: page errors`);
    for (const frame of reload.frames) {
      assert.equal(frame.state.htmlBackground, expected, `${key} ${frame.time}ms: reload background`);
    }
    assert.equal(reload.loadedTheme, key.startsWith('dark') ? 'dark' : 'light', `${key}: loaded theme`);
  }
  assert.equal(summary.reducedMotion.transitionCount, 0, 'reduced motion: transitions still run');
  assert.equal(summary.reducedMotion.afterTheme, 'dark', 'reduced motion: theme did not switch');
  assert.ok(summary.reducedMotion.immediateActiveContrast >= 4.5, 'reduced motion: contrast');
  summary.assertions = { transitionFramesIdentical: true, layoutStable: true, noThemeTransitions: true, reloadBackgroundsCorrect: true, reducedMotionInstant: true, contrastThreshold: 4.5 };
  await writeFile(path.join(evidenceDir, 'transitions.json'), `${JSON.stringify(summary, null, 2)}\n`);
  console.log('Theme transition assertions passed.');
  console.log('Theme transition evidence saved to', path.relative(frontendRoot, evidenceDir));
} finally {
  await browser.close();
  await new Promise((resolve) => {
    if (server.httpServer?.close) server.httpServer.close(resolve);
    else resolve();
  });
}

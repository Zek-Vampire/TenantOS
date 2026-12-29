#!/usr/bin/env node
/**
 * Independent theme contrast audit (Chromium, mock build).
 *
 * Usage: node scripts/audit-theme-contrast.mjs [--no-build]
 *
 * Evaluates WCAG relative-luminance contrast from rendered computed colours in
 * light and dark themes for Acme and Globex. It composites transparent surfaces
 * and glass layers over their ancestors, approximates gradient surfaces by their
 * averaged stops, scans visible text on every page and open overlay, measures
 * hover/focus/selected/disabled states and functional UI boundaries, and runs a
 * forced-colours / increased-contrast pass.
 *
 * Output: docs/TenantOS-Kit/evidence/upgrade/theme-refinement/contrast-audit.json
 *         docs/TenantOS-Kit/evidence/upgrade/theme-refinement/forced-colors/*.png
 * The script expects a mock build in dist (`npm run ui:screenshots` or the build
 * command in capture-theme-evidence.mjs). It does not modify the build.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(scriptDir, '..');
const repoRoot = path.resolve(frontendRoot, '..');
const evidenceDir = path.join(repoRoot, 'docs', 'TenantOS-Kit', 'evidence', 'upgrade', 'theme-refinement');
const forcedDir = path.join(evidenceDir, 'forced-colors');
const port = 3219;

const { preview } = await import('vite');
const { chromium } = await import('playwright');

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
const browser = await chromium.launch({ headless: true });
await mkdir(forcedDir, { recursive: true });

const audit = {
  generatedAt: new Date().toISOString(),
  engine: { name: 'chromium', version: browser.version() },
  method: {
    contrast: 'WCAG 2.x relative luminance from rendered computed colours',
    translucent: 'alpha compositing of element and ancestor backgrounds (including glass topbar and menus)',
    gradients: 'averaged gradient colour stops, composited over ancestor backgrounds',
    textTarget: '4.5:1 normal text, 3:1 large text (>=24px, or >=18.66px bold >=700)',
    componentTarget: '3:1 for functional state indicators and focus outlines where applicable',
    exclusions: 'decorative aria-hidden text, visually hidden text, disabled controls (WCAG inactive-control exemption; reported separately)',
  },
  tokens: {},
  pages: {},
  overlays: {},
  states: {},
  tenantBranding: {},
  forcedColors: {},
  contrastPreference: {},
  failures: [],
};

// ---------- independent colour maths (Node side) ----------
function parseColour(value) {
  if (Array.isArray(value)) return value;
  const text = String(value);
  let match = text.match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/);
  if (match) return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
  match = text.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\)/);
  if (match) return [Number(match[1]) * 255, Number(match[2]) * 255, Number(match[3]) * 255, match[4] === undefined ? 1 : Number(match[4])];
  throw new Error(`Unsupported colour: ${text}`);
}

function channel(value) {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(colour) {
  const [r, g, b] = colour.slice(0, 3);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(fg, bg) {
  const a = luminance(fg);
  const b = luminance(bg);
  return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
}

function blend(top, bottom) {
  const alpha = top[3] === undefined ? 1 : top[3];
  return [
    top[0] * alpha + bottom[0] * (1 - alpha),
    top[1] * alpha + bottom[1] * (1 - alpha),
    top[2] * alpha + bottom[2] * (1 - alpha),
    1,
  ];
}

function rgbText(colour) {
  return `rgb(${colour.slice(0, 3).map((value) => Math.round(value)).join(', ')})`;
}

// ---------- browser context ----------
async function makeContext({ theme = 'light', slug = 'acme', forcedColors = 'none' } = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    colorScheme: 'light',
    forcedColors,
  });
  await context.addInitScript((selectedTheme) => {
    try {
      localStorage.setItem('tenantos.theme', selectedTheme);
      localStorage.setItem('tenantos.sidebar.collapsed', 'false');
      localStorage.setItem('tenantos.mockdb.v2', '{}');
      Object.keys(localStorage)
        .filter((key) => /^tenantos\.(dashboard|notices|preferences|tour|onboarding)\./.test(key))
        .forEach((key) => localStorage.removeItem(key));
    } catch {
      /* storage blocked */
    }
  }, theme);
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url());
    return (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) && !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  return context;
}

const baseUrl = (slug) => `http://${slug}.localhost:${port}`;

async function ready(page, selector = 'main .page') {
  await page.locator(selector).first().waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(
    () => !document.querySelector('.skeleton') && !document.querySelector('.state__spinner'),
    null,
    { timeout: 15000 }
  );
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.waitForTimeout(180);
}

async function signIn(page, slug) {
  await page.goto(`${baseUrl(slug)}/dashboard`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email').waitFor({ state: 'visible', timeout: 15000 });
  await page.fill('#login-email', `admin@${slug}.tenantos.local`);
  await page.fill('#login-password', 'demo-password');
  await page.click('button[type=submit]');
  await page.locator('#app-sidebar').waitFor({ state: 'visible', timeout: 15000 });
  await ready(page, '.stat');
}

async function gotoRoute(page, slug, route) {
  await page.goto(`${baseUrl(slug)}/${route}`, { waitUntil: 'domcontentloaded' });
  await ready(page);
}

// ---------- in-page helpers (serialised into the page) ----------
const PAGE_HELPERS = `
  const parse = (value) => {
    if (Array.isArray(value)) return value;
    let match = value.match(/rgba?\\(([\\d.]+),\\s*([\\d.]+),\\s*([\\d.]+)(?:,\\s*([\\d.]+))?\\)/);
    if (match) return [Number(match[1]), Number(match[2]), Number(match[3]), match[4] === undefined ? 1 : Number(match[4])];
    match = value.match(/color\\(srgb\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)(?:\\s*\\/\\s*([\\d.]+))?\\)/);
    if (match) return [Number(match[1]) * 255, Number(match[2]) * 255, Number(match[3]) * 255, match[4] === undefined ? 1 : Number(match[4])];
    match = value.match(/oklab\\(\\s*([\\d.]+%?)\\s+(-?[\\d.]+)\\s+(-?[\\d.]+)(?:\\s*\\/\\s*([\\d.]+%?))?\\s*\\)/);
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
      const srgb = linear.map((value) => {
        const clamped = Math.min(1, Math.max(0, value));
        const encoded = clamped <= 0.0031308 ? clamped * 12.92 : 1.055 * clamped ** (1 / 2.4) - 0.055;
        return encoded * 255;
      });
      return [...srgb, alpha];
    }
    throw new Error('colour parse: ' + value);
  };
  const lum = (colour) => {
    const channels = colour.slice(0, 3).map((value) => {
      const c = value / 255;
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
    const found = [...image.matchAll(/rgba?\\([^)]+\\)|color\\(srgb[^)]+\\)|oklab\\([^)]+\\)/g)].map((m) => parse(m[0]));
    if (!found.length) return null;
    // Premultiplied average so transparent stops do not darken the gradient estimate.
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
    return bg;
  };
  const rgb = (colour) => 'rgb(' + colour.slice(0, 3).map((value) => Math.round(value)).join(', ') + ')';
  const probeElement = (selector, pseudo) => {
    const el = document.querySelector(selector);
    if (!el) return null;
    const style = getComputedStyle(el, pseudo || null);
    const fg = parse(style.color);
    const ownBg = effectiveBg(el);
    const bg = fg[3] < 1 ? blend(fg, ownBg) : ownBg;
    const visible = !!(el.getClientRects().length) && style.visibility !== 'hidden' && style.display !== 'none';
    return {
      selector,
      visible,
      color: style.color,
      effectiveBg: rgb(bg),
      ratio: ratio(fg, bg),
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      opacity: style.opacity,
      outline: { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, offset: style.outlineOffset },
      border: { style: style.borderTopStyle, width: style.borderTopWidth, color: style.borderTopColor },
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage === 'none' ? 'none' : style.backgroundImage.slice(0, 140),
    };
  };
  const isDisabled = (el) => Boolean(el.closest('button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled="true"], fieldset:disabled'));
  const scanText = () => {
    const results = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set();
    let node;
    while ((node = walker.nextNode())) {
      const text = node.textContent.replace(/\\s+/g, ' ').trim();
      if (!text) continue;
      const el = node.parentElement;
      if (!el || seen.has(el)) continue;
      if (el.closest('script, style, noscript, svg, option, [hidden], .sr-only, [aria-hidden="true"]')) continue;
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) < 0.99) continue;
      if (isDisabled(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 || rect.height <= 1) continue;
      if (style.color === 'rgba(0, 0, 0, 0)' || parse(style.color)[3] === 0) continue;
      seen.add(el);
      const fg = parse(style.color);
      const bg = effectiveBg(el);
      const compositedFg = fg[3] < 1 ? blend(fg, bg) : fg;
      const size = parseFloat(style.fontSize);
      const weight = Number(style.fontWeight) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      const required = large ? 3 : 4.5;
      const value = ratio(compositedFg, bg);
      results.push({
        tag: el.tagName.toLowerCase(),
        cls: String(el.className || '').slice(0, 70),
        text: text.slice(0, 70),
        color: style.color,
        effectiveBg: rgb(bg),
        ratio: value,
        required,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        passes: value >= required,
        backgroundImage: style.backgroundImage === 'none' ? 'none' : style.backgroundImage.slice(0, 90),
      });
    }
    // Also inspect placeholder text of visible inputs and textareas.
    for (const el of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
      if (el.closest('[hidden], .sr-only') || el.getClientRects().length === 0) continue;
      const style = getComputedStyle(el, '::placeholder');
      const fg = parse(style.color);
      const bg = effectiveBg(el);
      if (fg[3] === 0) continue;
      const value = ratio(blend(fg, bg), bg);
      results.push({
        tag: el.tagName.toLowerCase() + '::placeholder',
        cls: String(el.className || '').slice(0, 70),
        text: el.getAttribute('placeholder') || '',
        color: style.color,
        effectiveBg: rgb(bg),
        ratio: value,
        required: 4.5,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        passes: value >= 4.5,
        backgroundImage: 'none',
      });
    }
    return results;
  };
`;

async function scanPage(page) {
  return page.evaluate(`(() => { ${PAGE_HELPERS}; return scanText(); })()`);
}

async function probe(page, selector, pseudo) {
  return page.evaluate(`((args) => { ${PAGE_HELPERS}; return probeElement(args.selector, args.pseudo); })(${JSON.stringify({ selector, pseudo: pseudo || null })})`);
}

async function probeEffectiveBg(page, selector) {
  return page.evaluate(`((selector) => { ${PAGE_HELPERS}; const el = document.querySelector(selector); return el ? rgb(effectiveBg(el)) : null; })(${JSON.stringify(selector)})`);
}

async function resolveTokens(page) {
  return page.evaluate(`(() => {
    ${PAGE_HELPERS};
    const names = [
      '--color-bg','--color-bg-subtle','--color-surface','--color-surface-raised','--color-surface-hover',
      '--color-border','--color-border-strong','--color-text','--color-text-secondary','--color-muted','--color-faint',
      '--color-success','--color-success-bg','--color-warning','--color-warning-bg','--color-danger','--color-danger-bg',
      '--color-info','--color-info-bg','--color-highlight','--color-highlight-ink','--color-on-accent',
      '--chrome-bg','--chrome-bg-top','--chrome-bg-subtle','--chrome-hover','--chrome-border','--chrome-border-strong',
      '--chrome-text','--chrome-text-secondary','--chrome-muted','--chrome-faint',
      '--accent-ink','--focus-color','--tenant-primary','--tenant-secondary','--tenant-action-text'
    ];
    const resolver = document.createElement('span');
    resolver.style.cssText = 'position:absolute;width:1px;height:1px;visibility:hidden;pointer-events:none';
    document.body.appendChild(resolver);
    const out = {};
    for (const name of names) {
      resolver.style.color = 'var(' + name + ')';
      const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
      const computed = getComputedStyle(resolver).color;
      let colour = null;
      try { colour = parse(computed); } catch { colour = null; }
      out[name] = { raw, computed, colour };
    }
    resolver.remove();
    return out;
  })()`);
}

function addFailure(scope, item) {
  audit.failures.push({ scope, ...item });
  console.log(`FAIL [${scope}] ${JSON.stringify(item)}`);
}

function recordScan(scope, scan) {
  const failures = scan.filter((item) => !item.passes);
  const sorted = [...scan].sort((a, b) => a.ratio - b.ratio);
  for (const failure of failures) {
    addFailure(scope, {
      kind: 'text-contrast',
      text: failure.text,
      element: `${failure.tag}.${failure.cls}`,
      color: failure.color,
      effectiveBg: failure.effectiveBg,
      ratio: failure.ratio,
      required: failure.required,
      fontSize: failure.fontSize,
      fontWeight: failure.fontWeight,
      backgroundImage: failure.backgroundImage,
    });
  }
  return {
    textsChecked: scan.length,
    failures: failures.length,
    minimum: sorted[0] ? { ratio: sorted[0].ratio, required: sorted[0].required, text: sorted[0].text, element: `${sorted[0].tag}.${sorted[0].cls}`, color: sorted[0].color, effectiveBg: sorted[0].effectiveBg } : null,
    lowestFive: sorted.slice(0, 5).map((item) => ({ ratio: item.ratio, required: item.required, text: item.text, element: `${item.tag}.${item.cls}`, color: item.color, effectiveBg: item.effectiveBg, fontSize: item.fontSize, fontWeight: item.fontWeight })),
  };
}

async function probePair(page, scope, name, selector, { pseudo, required = 4.5, hover = false, focus = false, check = true } = {}) {
  if ((await page.locator(selector).first().count()) === 0) {
    addFailure(scope, { kind: 'missing-probe', selector, name });
    return null;
  }
  if (focus) {
    await page.keyboard.press('Tab');
    await page.evaluate((target) => {
      const el = document.querySelector(target);
      if (el) el.focus();
    }, selector);
  }
  if (hover) await page.locator(selector).first().hover();
  const value = await probe(page, selector, pseudo);
  if (hover) await page.mouse.move(2, 2);
  if (!value) {
    addFailure(scope, { kind: 'missing-probe', selector, name });
    return null;
  }
  const result = { ...value, name, required, passes: value.ratio >= required };
  if (!value.visible) addFailure(scope, { kind: 'not-visible', selector, name });
  if (check && value.ratio < required) {
    addFailure(scope, { kind: 'targeted-probe', name, selector, ratio: value.ratio, required, color: value.color, effectiveBg: value.effectiveBg, pseudo: pseudo || null });
  }
  if (focus) {
    const adjacent = await probeEffectiveBg(page, selector);
    const outlineColour = parseColour(value.outline.color);
    const outlineRatio = contrast(outlineColour, parseColour(adjacent));
    result.outlineContrast = outlineRatio;
    result.outlinePasses = value.outline.style !== 'none' && parseFloat(value.outline.width) >= 2 && outlineRatio >= 3;
    if (check && !result.outlinePasses) {
      addFailure(scope, { kind: 'focus-indicator', name, selector, outline: value.outline, adjacentBackground: adjacent, outlineRatio });
    }
  }
  return result;
}

async function runTenantTheme(slug, theme) {
  const scope = `${slug}-${theme}`;
  const context = await makeContext({ theme, slug });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text().slice(0, 120)); });
  await signIn(page, slug);
  const root = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    stored: localStorage.getItem('tenantos.theme'),
    primary: getComputedStyle(document.documentElement).getPropertyValue('--tenant-primary').trim(),
    secondary: getComputedStyle(document.documentElement).getPropertyValue('--tenant-secondary').trim(),
    accentInk: getComputedStyle(document.documentElement).getPropertyValue('--accent-ink').trim(),
    host: location.host,
  }));
  assert.equal(root.theme, theme, `${scope}: theme`);
  assert.equal(root.stored, theme, `${scope}: stored theme`);
  audit.tenantBranding[scope] = root;

  // Token evaluation for this tenant and theme.
  const tokens = await resolveTokens(page);
  const colour = (name) => tokens[name].colour;
  const pairs = [];
  const addPair = (label, fgToken, bgToken, required = 4.5) => {
    const fg = typeof fgToken === 'string' ? colour(fgToken) : fgToken;
    const rawBg = typeof bgToken === 'string' ? colour(bgToken) : bgToken;
    if (!fg || !rawBg) {
      pairs.push({ label, required, error: 'unresolved' });
      return;
    }
    // Translucent semantic backgrounds render over the card surface.
    const bg = rawBg[3] < 1 ? blend(rawBg, colour('--color-surface')) : rawBg;
    const composited = fg[3] < 1 ? blend(fg, bg) : fg;
    const ratio = contrast(composited, bg);
    const pass = ratio >= required;
    pairs.push({ label, fg: rgbText(composited), bg: rgbText(bg), ratio, required, passes: pass });
    if (!pass) addFailure(scope, { kind: 'token-pair', label, ratio, required, fg: rgbText(composited), bg: rgbText(bg) });
  };
  addPair('text on bg', '--color-text', '--color-bg');
  addPair('text on surface', '--color-text', '--color-surface');
  addPair('text on raised surface', '--color-text', '--color-surface-raised');
  addPair('text on hover surface', '--color-text', '--color-surface-hover');
  addPair('secondary text on bg', '--color-text-secondary', '--color-bg');
  addPair('secondary text on surface', '--color-text-secondary', '--color-surface');
  addPair('secondary text on raised surface', '--color-text-secondary', '--color-surface-raised');
  addPair('muted text on bg', '--color-muted', '--color-bg');
  addPair('muted text on surface', '--color-muted', '--color-surface');
  addPair('muted text on raised surface', '--color-muted', '--color-surface-raised');
  addPair('muted text on hover surface', '--color-muted', '--color-surface-hover');
  addPair('faint text on surface (placeholder)', '--color-faint', '--color-surface');
  addPair('faint text on bg', '--color-faint', '--color-bg');
  addPair('chrome text on chrome bg', '--chrome-text', '--chrome-bg');
  addPair('chrome text on chrome top', '--chrome-text', '--chrome-bg-top');
  addPair('chrome text on chrome subtle', '--chrome-text', '--chrome-bg-subtle');
  addPair('chrome text on chrome hover', '--chrome-text', '--chrome-hover');
  addPair('chrome secondary on chrome bg', '--chrome-text-secondary', '--chrome-bg');
  addPair('chrome secondary on chrome hover', '--chrome-text-secondary', '--chrome-hover');
  addPair('chrome muted on chrome bg', '--chrome-muted', '--chrome-bg');
  addPair('chrome muted on chrome subtle', '--chrome-muted', '--chrome-bg-subtle');
  addPair('chrome muted on chrome hover', '--chrome-muted', '--chrome-hover');
  addPair('chrome faint on chrome bg', '--chrome-faint', '--chrome-bg');
  addPair('chrome faint on chrome top', '--chrome-faint', '--chrome-bg-top');
  addPair('accent ink on surface', '--accent-ink', '--color-surface');
  addPair('accent ink on bg', '--accent-ink', '--color-bg');
  addPair('accent ink on hover surface', '--accent-ink', '--color-surface-hover');
  addPair('accent ink on chrome bg', '--accent-ink', '--chrome-bg');
  addPair('accent ink on chrome hover', '--accent-ink', '--chrome-hover');
  addPair('action text on tenant primary', '--tenant-action-text', '--tenant-primary');
  addPair('success text on success bg', '--color-success', '--color-success-bg');
  addPair('warning text on warning bg', '--color-warning', '--color-warning-bg');
  addPair('danger text on danger bg', '--color-danger', '--color-danger-bg');
  addPair('info text on info bg', '--color-info', '--color-info-bg');
  addPair('highlight ink on highlight', '--color-highlight-ink', '--color-highlight');
  // Active nav: 14% tenant primary over chrome-hover, text uses accent-ink.
  const tenantPrimary = colour('--tenant-primary');
  const chromeHover = colour('--chrome-hover');
  const activeBg = [
    tenantPrimary[0] * 0.14 + chromeHover[0] * 0.86,
    tenantPrimary[1] * 0.14 + chromeHover[1] * 0.86,
    tenantPrimary[2] * 0.14 + chromeHover[2] * 0.86,
    1,
  ];
  addPair('accent ink on active navigation tint', '--accent-ink', activeBg);
  // Functional UI boundaries (3:1 where applicable).
  addPair('focus ring on surface', '--focus-color', '--color-surface', 3);
  addPair('focus ring on bg', '--focus-color', '--color-bg', 3);
  addPair('focus ring on chrome bg', '--focus-color', '--chrome-bg', 3);
  addPair('control border-strong on surface', '--color-border-strong', '--color-surface', 3);
  addPair('control border-strong on bg', '--color-border-strong', '--color-bg', 3);
  addPair('control border-strong on raised surface', '--color-border-strong', '--color-surface-raised', 3);
  addPair('control border-strong on hover surface', '--color-border-strong', '--color-surface-hover', 3);
  audit.tokens[scope] = {
    values: Object.fromEntries(Object.entries(tokens).map(([name, value]) => [name, { raw: value.raw, computed: value.computed }])),
    pairs,
  };

  const pageResults = {};
  const routes = ['dashboard', 'users', 'roles', 'settings', 'billing'];
  for (const route of routes) {
    if (route !== 'dashboard') await gotoRoute(page, slug, route);
    const scan = await scanPage(page);
    pageResults[route] = recordScan(`${scope}/page/${route}`, scan);
  }

  const states = {};

  // ---------- Dashboard: navigation, topbar, buttons, tooltip, menus ----------
  await gotoRoute(page, slug, 'dashboard');
  const nav = {};
  nav.sidebar = await probePair(page, scope, 'sidebar inactive link', '#app-sidebar .app-sidebar__link:not(.is-active)', { required: 4.5 });
  nav.sidebarHover = await probePair(page, scope, 'sidebar inactive link hover', '#app-sidebar .app-sidebar__link:not(.is-active)', { required: 4.5, hover: true });
  nav.sidebarActive = await probePair(page, scope, 'sidebar active link', '#app-sidebar .app-sidebar__link.is-active', { required: 4.5 });
  nav.sidebarFocus = await probePair(page, scope, 'sidebar link focus', '#app-sidebar .app-sidebar__link:not(.is-active)', { required: 4.5, focus: true });
  nav.activeCues = await page.evaluate(() => {
    const active = document.querySelector('#app-sidebar .app-sidebar__link.is-active');
    const indicator = document.querySelector('.sidebar__nav-indicator');
    const style = getComputedStyle(active);
    const ind = getComputedStyle(indicator);
    return {
      ariaCurrent: active.getAttribute('aria-current'),
      fontWeight: style.fontWeight,
      borderColor: style.borderTopColor,
      borderWidth: style.borderTopWidth,
      backgroundColor: style.backgroundColor,
      indicatorVisibility: ind.visibility,
      indicatorBackground: ind.backgroundColor,
      indicatorWidth: ind.width,
    };
  });
  const sidebarBg = await probeEffectiveBg(page, '#app-sidebar');
  const indicatorRatio = (() => {
    try {
      return contrast(parseColour(nav.activeCues.indicatorBackground), parseColour(sidebarBg));
    } catch {
      return null;
    }
  })();
  nav.activeIndicatorContrast = indicatorRatio;
  if (nav.activeCues.ariaCurrent !== 'page' || Number(nav.activeCues.fontWeight) < 600 || nav.activeCues.indicatorVisibility !== 'visible') {
    addFailure(scope, { kind: 'active-state-cues', ...nav.activeCues });
  }
  states.navigation = nav;

  const topbar = {};
  topbar.title = await probePair(page, scope, 'topbar title', '.app-topbar__title');
  topbar.breadcrumbCurrent = await probePair(page, scope, 'breadcrumb current', '.breadcrumbs__item.is-current');
  topbar.themeButtonFocus = await probePair(page, scope, 'topbar theme button focus', '.app-topbar__icon', { required: 4.5, focus: true });
  states.topbar = topbar;

  const buttons = {};
  buttons.primary = await probePair(page, scope, 'primary button', '.btn--primary');
  buttons.primaryHover = await probePair(page, scope, 'primary button hover', '.btn--primary', { hover: true });
  buttons.secondary = await probePair(page, scope, 'secondary button', 'main .btn:not(.btn--primary):not(.btn--ghost)');
  buttons.secondaryHover = await probePair(page, scope, 'secondary button hover', 'main .btn:not(.btn--primary):not(.btn--ghost)', { hover: true });
  buttons.focus = await probePair(page, scope, 'secondary button focus', 'main .btn:not(.btn--primary):not(.btn--ghost)', { focus: true });
  states.buttons = buttons;

  // Chart tooltip (keyboard interaction on the usage chart).
  let tooltip = null;
  try {
    await page.locator('.chart-wrap').first().focus();
    await page.keyboard.press('ArrowRight');
    await page.locator('.chart-tooltip').first().waitFor({ state: 'visible', timeout: 3000 });
    tooltip = {
      container: await probePair(page, scope, 'chart tooltip', '.chart-tooltip'),
      date: await probePair(page, scope, 'chart tooltip date', '.chart-tooltip__date'),
      value: await probePair(page, scope, 'chart tooltip value', '.chart-tooltip__value'),
      scan: recordScan(`${scope}/overlay/chart-tooltip`, await scanPage(page)),
    };
  } catch (error) {
    tooltip = { error: String(error?.message || error) };
    addFailure(scope, { kind: 'tooltip-not-shown', error: String(error?.message || error) });
  }
  states.tooltip = tooltip;

  // Account menu.
  await page.locator('.user-menu__trigger').click();
  await page.locator('.user-menu__panel').waitFor({ state: 'visible' });
  await page.waitForTimeout(120);
  audit.overlays[`${scope}/account-menu`] = recordScan(`${scope}/overlay/account-menu`, await scanPage(page));
  const account = {
    panel: await probePair(page, scope, 'account menu panel', '.user-menu__panel'),
    name: await probePair(page, scope, 'account menu name', '.user-menu__panel .user-menu__name'),
    email: await probePair(page, scope, 'account menu email', '.user-menu__email'),
    contextLabel: await probePair(page, scope, 'account context label', '.user-menu__context-row > span'),
    contextValue: await probePair(page, scope, 'account context value', '.user-menu__context-row > strong'),
    dangerItem: await probePair(page, scope, 'account sign out item', '.user-menu__item--danger'),
  };
  await page.keyboard.press('Escape');
  await page.locator('.user-menu__panel').waitFor({ state: 'hidden' });
  states.accountMenu = account;

  // Notification centre.
  await page.locator('.notif-trigger').click();
  await page.locator('.notif-panel').waitFor({ state: 'visible' });
  await page.waitForTimeout(120);
  audit.overlays[`${scope}/notification-centre`] = recordScan(`${scope}/overlay/notification-centre`, await scanPage(page));
  const notifications = {
    panel: await probePair(page, scope, 'notification panel', '.notif-panel'),
    title: await probePair(page, scope, 'notification title', '.notif-panel__title'),
    summary: await probePair(page, scope, 'notification summary', '.notif-panel__summary'),
    countBadge: await probePair(page, scope, 'notification count badge', '.notif-trigger__count'),
  };
  await page.keyboard.press('Escape');
  await page.locator('.notif-panel').waitFor({ state: 'hidden' });
  states.notifications = notifications;

  // Command palette.
  await page.locator('.jump-trigger').click();
  await page.locator('.jump-panel').waitFor({ state: 'visible' });
  await page.waitForTimeout(160);
  audit.overlays[`${scope}/command-centre`] = recordScan(`${scope}/overlay/command-centre`, await scanPage(page));
  states.commandCentre = {
    panel: await probePair(page, scope, 'command palette', '.jump-panel'),
    input: await probePair(page, scope, 'command palette input', '.jump-panel input', { pseudo: '::placeholder' }),
  };
  await page.keyboard.press('Escape');
  await page.locator('.jump-panel').waitFor({ state: 'hidden' });

  // ---------- Users: inputs, select, table, invite dialog ----------
  await gotoRoute(page, slug, 'users');
  const users = {};
  users.searchPlaceholder = await probePair(page, scope, 'users search placeholder', '[aria-label="Search users"]', { pseudo: '::placeholder' });
  users.searchInputFocus = await probePair(page, scope, 'users search focus', '[aria-label="Search users"]', { focus: true });
  users.tableHeader = await probePair(page, scope, 'table header', '.table th');
  users.tableCell = await probePair(page, scope, 'table cell', '.table td');
  users.select = await probePair(page, scope, 'status filter select', '[aria-label="Filter by status"]');
  users.breadcrumbLink = await probePair(page, scope, 'breadcrumb link', '.breadcrumbs a');
  states.users = users;
  // Invite dialog.
  const inviteButton = page.getByRole('button', { name: 'Invite user' });
  await inviteButton.click();
  await page.locator('.modal').waitFor({ state: 'visible' });
  await page.waitForTimeout(160);
  audit.overlays[`${scope}/invite-dialog`] = recordScan(`${scope}/overlay/invite-dialog`, await scanPage(page));
  states.inviteDialog = {
    dialog: await probePair(page, scope, 'invite dialog', '.modal'),
    inputPlaceholder: await probePair(page, scope, 'invite email placeholder', '#invite-email', { pseudo: '::placeholder' }),
    cancel: await probePair(page, scope, 'invite cancel button', '.modal .btn:not(.btn--primary)'),
    submit: await probePair(page, scope, 'invite submit button', '.modal .btn--primary'),
    focus: await probePair(page, scope, 'invite email focus', '#invite-email', { focus: true }),
  };
  await page.keyboard.press('Escape');
  await page.locator('.modal').waitFor({ state: 'hidden' });

  // ---------- Roles: list, selection, disabled state ----------
  await gotoRoute(page, slug, 'roles');
  const roles = {};
  roles.listItem = await probePair(page, scope, 'role list item', '.role-list__item:not(.is-active)');
  roles.listItemHover = await probePair(page, scope, 'role list item hover', '.role-list__item:not(.is-active)', { hover: true });
  roles.activeItem = await probePair(page, scope, 'active role item', '.role-list__item.is-active');
  roles.permissionLabel = await probePair(page, scope, 'permission label', '.permission-option');
  roles.readOnlyDisabled = await page.evaluate(() => {
    const el = document.querySelector('.role-list__item');
    return el ? { exists: true } : { exists: false };
  });
  states.roles = roles;

  // ---------- Settings: inputs, hints, errors, previews, switches, disabled ----------
  await gotoRoute(page, slug, 'settings');
  const settings = {};
  settings.label = await probePair(page, scope, 'field label', '.field__label');
  settings.hint = await probePair(page, scope, 'field hint', '.field__hint');
  settings.input = await probePair(page, scope, 'brand name input', '#brand-name');
  settings.inputFocus = await probePair(page, scope, 'brand name focus', '#brand-name', { focus: true });
  settings.disabledButton = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button:disabled')];
    return buttons.map((el) => {
      const style = getComputedStyle(el);
      return { text: el.textContent.trim().slice(0, 40), opacity: style.opacity, filter: style.filter, disabled: el.disabled };
    });
  });
  if (!settings.disabledButton.length) addFailure(scope, { kind: 'disabled-state-missing', route: 'settings' });
  // Error state: enter an invalid primary colour and submit.
  await page.fill('[aria-label="Primary color hex"]', 'not-a-colour');
  await page.getByRole('button', { name: 'Save branding' }).click();
  await page.locator('.field__error').first().waitFor({ state: 'visible' });
  settings.errorText = await probePair(page, scope, 'validation error text', '.field__error');
  settings.invalidInput = await probePair(page, scope, 'invalid input', '[aria-label="Primary color hex"]');
  await page.locator('.brand-form').getByRole('button', { name: 'Reset draft' }).click();
  await page.waitForTimeout(160);
  // Brand Studio previews (light and dark, independent of the app theme).
  const preview = {};
  for (const previewTheme of ['light', 'dark']) {
    await page.getByRole('button', { name: previewTheme === 'light' ? 'Light' : 'Dark', exact: true }).click();
    await page.locator(`.brand-preview[data-preview-theme="${previewTheme}"]`).waitFor({ state: 'visible' });
    await page.waitForTimeout(120);
    preview[previewTheme] = recordScan(`${scope}/overlay/brand-preview-${previewTheme}`, await scanPage(page));
  }
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await page.waitForTimeout(120);
  settings.preview = preview;
  settings.switchChecked = await page.evaluate(() => {
    const el = document.querySelector('.switch input:checked + .switch__track');
    if (!el) return null;
    const style = getComputedStyle(el);
    const knob = getComputedStyle(el, '::after');
    return { track: style.backgroundColor, knob: knob.backgroundColor };
  });
  states.settings = settings;
  // Settings page itself also contains the light/dark previews; scan with both previews already covered above.

  // ---------- Billing: charts and usage tables ----------
  await gotoRoute(page, slug, 'billing');
  const billing = {};
  billing.planTitle = await probePair(page, scope, 'subscription plan name', '.subscription-hero .plan__name');
  billing.renewalLabel = await probePair(page, scope, 'subscription renewal label', '.subscription-renewal__label');
  billing.meterLabel = await probePair(page, scope, 'meter label', '.meter__label');
  billing.meterValue = await probePair(page, scope, 'meter value', '.meter__value');
  states.billing = billing;

  audit.pages[scope] = { routes: pageResults };
  audit.states[scope] = states;
  if (errors.length) addFailure(scope, { kind: 'console-page-errors', errors });
  await context.close();
}

async function runForcedColors() {
  for (const theme of ['light', 'dark']) {
    const context = await makeContext({ theme, forcedColors: 'active' });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await signIn(page, 'acme');
    const state = await page.evaluate(() => {
      const active = document.querySelector('#app-sidebar .app-sidebar__link.is-active');
      const indicator = document.querySelector('.sidebar__nav-indicator');
      const style = getComputedStyle(active);
      const ind = getComputedStyle(indicator);
      return {
        forcedColorAdjust: getComputedStyle(document.documentElement).forcedColorAdjust,
        bodyBg: getComputedStyle(document.body).backgroundColor,
        bodyColor: getComputedStyle(document.body).color,
        activeAriaCurrent: active.getAttribute('aria-current'),
        activeFontWeight: style.fontWeight,
        activeBorderStyle: style.borderTopStyle,
        activeBorderWidth: style.borderTopWidth,
        activeBorderColor: style.borderTopColor,
        activeColor: style.color,
        activeBackground: style.backgroundColor,
        indicatorVisibility: ind.visibility,
        indicatorBackground: ind.backgroundColor,
        themeToggle: getComputedStyle(document.querySelector('.app-topbar__icon')).borderTopColor,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    await page.screenshot({ path: path.join(forcedDir, `dashboard-${theme}.png`) });
    // Keyboard focus ring in forced-colours mode.
    await page.keyboard.press('Tab');
    await page.evaluate(() => document.querySelector('#app-sidebar .app-sidebar__link:not(.is-active)').focus());
    const focus = await page.evaluate(() => {
      const el = document.querySelector('#app-sidebar .app-sidebar__link:not(.is-active)');
      const style = getComputedStyle(el);
      return {
        focused: document.activeElement === el,
        focusVisible: el.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
        outlineColor: style.outlineColor,
        outlineOffset: style.outlineOffset,
      };
    });
    await page.screenshot({ path: path.join(forcedDir, `focus-${theme}.png`) });
    audit.forcedColors[theme] = { state, focus, errors };
    if (state.activeAriaCurrent !== 'page' || Number(state.activeFontWeight) < 600) {
      addFailure(`forced-colors-${theme}`, { kind: 'active-state-cues', ...state });
    }
    if (focus.outlineStyle === 'none' || parseFloat(focus.outlineWidth) < 2) {
      addFailure(`forced-colors-${theme}`, { kind: 'focus-ring', ...focus });
    }
    if (state.overflow > 1) addFailure(`forced-colors-${theme}`, { kind: 'overflow', overflow: state.overflow });
    await context.close();
  }
}

async function runContrastPreference() {
  const context = await makeContext({ theme: 'dark' });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  try {
    await page.emulateMedia({ contrast: 'more' });
    const matches = await page.evaluate(() => window.matchMedia('(prefers-contrast: more)').matches);
    if (!matches) {
      audit.contrastPreference = { supported: false, note: 'Chromium emulation did not activate prefers-contrast: more in this Playwright build.' };
      await context.close();
      return;
    }
    await signIn(page, 'acme');
    const state = await page.evaluate(() => ({
      matches: window.matchMedia('(prefers-contrast: more)').matches,
      bodyBg: getComputedStyle(document.body).backgroundColor,
      bodyColor: getComputedStyle(document.body).color,
      text: getComputedStyle(document.querySelector('.page__title')).color,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    await page.screenshot({ path: path.join(forcedDir, 'prefers-contrast-more-dark.png') });
    audit.contrastPreference = { supported: true, state, note: 'No dedicated prefers-contrast rules exist; user-agent and OS handling apply.' };
  } catch (error) {
    audit.contrastPreference = { supported: false, note: String(error?.message || error) };
  }
  await context.close();
}

try {
  for (const slug of ['acme', 'globex']) {
    for (const theme of ['light', 'dark']) {
      console.log(`Auditing ${slug} / ${theme}...`);
      await runTenantTheme(slug, theme);
    }
  }
  console.log('Auditing forced-colours and contrast preferences...');
  await runForcedColors();
  await runContrastPreference();
  audit.summary = {
    tokenPairs: Object.values(audit.tokens).reduce((sum, item) => sum + item.pairs.length, 0),
    tokenFailures: audit.failures.filter((item) => item.kind === 'token-pair').length,
    pageScans: Object.values(audit.pages).reduce((sum, item) => sum + Object.keys(item.routes).length, 0),
    overlayScans: Object.keys(audit.overlays).length,
    textFailures: audit.failures.filter((item) => item.kind === 'text-contrast').length,
    otherFailures: audit.failures.filter((item) => !['token-pair', 'text-contrast'].includes(item.kind)).length,
    totalFailures: audit.failures.length,
  };
  await writeFile(path.join(evidenceDir, 'contrast-audit.json'), `${JSON.stringify(audit, null, 2)}\n`);
  console.log('Contrast audit summary:', JSON.stringify(audit.summary));
  if (audit.failures.length) {
    console.log(`Contrast audit found ${audit.failures.length} failing checks.`);
    process.exitCode = 1;
  } else {
    console.log('Contrast audit passed all checks.');
  }
} finally {
  await browser.close();
  await new Promise((resolve) => {
    if (server.httpServer?.close) server.httpServer.close(resolve);
    else resolve();
  });
}

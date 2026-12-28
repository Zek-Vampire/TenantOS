import { readFileSync } from 'node:fs';
import path from 'node:path';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ThemeProvider, useThemeContext } from '../src/contexts/ThemeContext.jsx';
import { brandContrastReport } from '../src/utils/branding.js';

const stylesDir = path.resolve(process.cwd(), 'src', 'styles');
const variablesCss = readFileSync(path.join(stylesDir, 'variables.css'), 'utf8');
const premiumCss = readFileSync(path.join(stylesDir, 'premium.css'), 'utf8').replace(/\r\n/g, '\n');
const globalCss = readFileSync(path.join(stylesDir, 'global.css'), 'utf8').replace(/\r\n/g, '\n');
const indexHtml = readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

function darkBlock(css) {
  const start = css.indexOf(":root[data-theme='dark'] {");
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf('\n}', start));
}

function TokenProbe() {
  const { theme, toggleTheme, setTheme } = useThemeContext();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <button type="button" onClick={toggleTheme}>Toggle</button>
      <button type="button" onClick={() => setTheme('light')}>Light</button>
    </div>
  );
}

describe('theme refinement and adaptive navigation', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', '#eef3fa');
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('switches theme, updates the browser theme colour and persists the tenantos.theme key', () => {
    const view = render(<ThemeProvider><TokenProbe /></ThemeProvider>);
    const meta = document.querySelector('meta[name="theme-color"]');
    expect(screen.getByTestId('theme').textContent).toBe('light');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(meta.getAttribute('content')).toBe('#eef3fa');
    expect(document.documentElement.style.backgroundColor).toMatch(/rgb\(238,\s*243,\s*250\)|#eef3fa/i);
    expect(document.documentElement.style.colorScheme).toBe('light');

    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Toggle' })); });
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('tenantos.theme')).toBe('dark');
    expect(meta.getAttribute('content')).toBe('#080808');
    expect(document.documentElement.style.backgroundColor).toMatch(/rgb\(8,\s*8,\s*8\)|#080808/i);
    expect(document.documentElement.style.colorScheme).toBe('dark');
    // The theme-switching guard is removed after the colour snapshot is flushed.
    expect(document.documentElement.classList.contains('theme-switching')).toBe(false);

    view.unmount();
    render(<ThemeProvider><TokenProbe /></ThemeProvider>);
    expect(screen.getByTestId('theme').textContent).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Light' })); });
    expect(localStorage.getItem('tenantos.theme')).toBe('light');
    expect(meta.getAttribute('content')).toBe('#eef3fa');
  });

  it('uses a neutral black dark palette and theme-adaptive navigation chrome tokens', () => {
    const dark = darkBlock(variablesCss);
    for (const token of [
      '--color-bg: #080808;',
      '--color-bg-subtle: #111111;',
      '--color-surface: #141414;',
      '--color-surface-raised: #1c1c1c;',
      '--color-surface-hover: #262626;',
      '--color-border: #303030;',
      '--color-text: #fafafa;',
      '--color-text-secondary: #d4d4d4;',
      '--color-muted: #a3a3a3;',
      '--chrome-bg: #111111;',
      '--chrome-border: #2c2c2c;',
    ]) {
      expect(dark).toContain(token);
    }
    // Light chrome is the default; dark chrome overrides it in the dark block only.
    const root = variablesCss.slice(0, variablesCss.indexOf(":root[data-theme='dark']"));
    expect(root).toContain('--chrome-bg: #ffffff;');
    expect(root).not.toContain('--chrome-bg: #081326;');
    expect(dark).not.toContain('#070d19');
    expect(dark).not.toContain('#0d1729');

    // Light surfaces use neutral overlays, auth panel and mark tokens (no navy leftovers).
    expect(root).toContain('--color-overlay: rgba(0, 0, 0, 0.52);');
    expect(root).toContain('--color-auth-panel: #111111;');
    expect(root).toContain('--color-auth-panel-text: #fafafa;');
    expect(root).toContain('--color-mark-bg: #111111;');
    expect(variablesCss).not.toMatch(/#071120|#0b1a33|rgba\(7, 13, 25|rgba\(147, 188, 255/);

    // The sidebar resolves its colours from chrome tokens, not hardcoded navy values.
    const sidebarStart = premiumCss.indexOf('\n.app-sidebar {\n');
    const sidebarEnd = premiumCss.indexOf('\n.app-topbar {\n', sidebarStart);
    expect(sidebarStart).toBeGreaterThan(-1);
    expect(sidebarEnd).toBeGreaterThan(sidebarStart);
    const sidebar = premiumCss.slice(sidebarStart, sidebarEnd);
    expect(sidebar).toContain('--color-surface: var(--chrome-bg);');
    expect(sidebar).toContain('background-color: var(--chrome-bg);');
    expect(sidebar).not.toMatch(/#060f1e|#12213a|#172a49|#081326|139, 181, 255|96, 165, 250/);

    // The topbar uses one chrome glass rule in both themes instead of a navy tint.
    const topbar = premiumCss.slice(premiumCss.indexOf('\n.app-topbar {\n', sidebarEnd), premiumCss.indexOf('.breadcrumbs {'));
    expect(topbar).toContain('background: color-mix(in srgb, var(--chrome-bg) 82%, transparent);');
    expect(premiumCss.match(/\n\.app-topbar \{/g)).toHaveLength(1);

    // Auth and launcher backgrounds are neutral; tenant accent glows stay on the auth panel only.
    const authPage = premiumCss.slice(premiumCss.indexOf('\n.auth-page {\n'), premiumCss.indexOf('\n.auth-shell {\n'));
    expect(authPage).not.toMatch(/--color-electric|--tenant-secondary/);
    expect(authPage).toContain('#080808;');
    const launcher = premiumCss.slice(premiumCss.indexOf('\n.launcher {\n'), premiumCss.indexOf('\n.launcher__panel {\n'));
    expect(launcher).not.toMatch(/--color-electric/);

    // Theme switches snap instead of animating through low-contrast midpoints.
    expect(premiumCss).not.toContain('transition: background-color 200ms ease, border-color 200ms ease, color 200ms ease;');
    expect(premiumCss).toContain(':root.theme-switching *,');
    expect(indexHtml).toContain("var theme = stored === 'dark' || stored === 'light' ? stored : 'light';");
    expect(indexHtml).toContain('root.style.backgroundColor = background;');
    expect(indexHtml).toContain("root.style.colorScheme = theme;");
    expect(indexHtml).toContain('%23111111');

    // Brand Studio dark preview uses the same neutral black palette.
    const previewDark = premiumCss.slice(
      premiumCss.indexOf(".brand-preview[data-preview-theme='dark'] {"),
      premiumCss.indexOf(".brand-preview__mark,")
    );
    expect(previewDark).toContain('--color-bg: #080808;');
    expect(previewDark).toContain('--color-surface: #141414;');
    expect(previewDark).not.toContain('#070d19');
    // Preview text inherits the preview palette, not the app theme, and preview
    // surfaces depend on data-preview-theme instead of the app data-theme.
    expect(globalCss).toContain('/* Live preview mockup */\n.brand-preview {\n  display: grid;\n  grid-template-columns: 124px minmax(0, 1fr);\n  min-height: 240px;\n  overflow: hidden;\n  color: var(--color-text);');
    expect(globalCss).not.toContain(":root[data-theme='dark'] .brand-preview__topbar");
    expect(premiumCss).toContain(".brand-preview[data-preview-theme='dark'] .brand-preview__sidebar {");
    expect(globalCss).toContain('color: var(--preview-accent-ink, var(--preview-primary));');

    // Contrast hardening: light faint text and control borders meet AA on their surfaces.
    expect(root).toContain('--color-faint: #586980;');
    expect(root).toContain('--color-border-strong: #77859a;');
    expect(dark).toContain('--color-border-strong: #737373;');
    // Primary buttons use a solid tenant fill, not a lightened gradient under the label.
    expect(premiumCss).not.toMatch(/\.btn--primary[^{}]*\{[^}]*linear-gradient/);
    expect(premiumCss).toContain(':root[data-theme=\'dark\'] .notif-trigger__count {');
  });

  it('reports Brand Studio contrast against the neutral dark surfaces, not the old navy values', () => {
    const pairs = brandContrastReport({ primary: '#2563eb', secondary: '#38bdf8' });
    const byId = Object.fromEntries(pairs.map((pair) => [pair.id, pair]));
    expect(byId['primary-dark'].background).toBe('#141414');
    expect(byId['primary-page-dark'].background).toBe('#080808');
    expect(byId['secondary-dark'].background).toBe('#080808');
    expect(pairs.every((pair) => pair.ratio > 0)).toBe(true);
  });
});

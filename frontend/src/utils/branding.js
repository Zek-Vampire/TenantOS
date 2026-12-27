export const HEX_PATTERN = /^#[0-9a-f]{6}$/i;

export function safeLogo(value) {
  if (typeof value !== 'string' || !/^https:\/\/[^\s\\]+$/i.test(value)) return '';
  try {
    const url = new URL(value);
    return url.username || url.password ? '' : url.href;
  } catch {
    return '';
  }
}

// Choose the higher contrast of black and white using relative luminance.
function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function onAccent(hex) {
  return luminance(hex) > 0.179 ? '#000000' : '#ffffff';
}

/** WCAG relative-luminance contrast ratio for two valid hex colours. */
export function contrastRatio(foreground, background) {
  if (!HEX_PATTERN.test(foreground || '') || !HEX_PATTERN.test(background || '')) return null;
  const first = luminance(foreground);
  const second = luminance(background);
  const lighter = Math.max(first, second);
  const darker = Math.min(first, second);
  return Math.round(((lighter + 0.05) / (darker + 0.05)) * 100) / 100;
}

const LIGHT_SURFACE = '#ffffff';
const LIGHT_PAGE = '#eef3fa';
const DARK_SURFACE = '#0d1729';
const DARK_PAGE = '#070d19';

/**
 * Contrast feedback for intended UI colour pairings. Covers selected pairs only
 * and never claims complete accessibility for the workspace.
 */
export function brandContrastReport({ primary, secondary }) {
  const pairs = [];
  if (HEX_PATTERN.test(primary || '')) {
    pairs.push(
      {
        id: 'action',
        label: 'Button text on primary',
        foreground: onAccent(primary),
        background: primary,
        required: 4.5,
      },
      {
        id: 'primary-light',
        label: 'Primary accent ink on light surface',
        foreground: accentInk(primary, false),
        background: LIGHT_SURFACE,
        required: 4.5,
      },
      {
        id: 'primary-dark',
        label: 'Primary accent ink on dark surface',
        foreground: accentInk(primary, true),
        background: DARK_SURFACE,
        required: 4.5,
      },
      {
        id: 'primary-page-light',
        label: 'Primary accent ink on light page',
        foreground: accentInk(primary, false),
        background: LIGHT_PAGE,
        required: 4.5,
      },
      {
        id: 'primary-page-dark',
        label: 'Primary accent ink on dark page',
        foreground: accentInk(primary, true),
        background: DARK_PAGE,
        required: 4.5,
      }
    );
  }
  if (HEX_PATTERN.test(secondary || '')) {
    pairs.push({
      id: 'secondary-dark',
      label: 'Secondary colour on dark panel',
      foreground: accentInk(secondary, true),
      background: DARK_PAGE,
      required: 4.5,
    });
  }
  return pairs.map((pair) => {
    const ratio = contrastRatio(pair.foreground, pair.background);
    return {
      ...pair,
      ratio,
      passes: ratio !== null && ratio >= pair.required,
    };
  });
}

// Foreground ink needs contrast against neutral and lightly tinted surfaces.
// Preserve the original brand on solid action backgrounds.
export function accentInk(hex, dark) {
  const channels = hex.slice(1).match(/../g).map(pair => parseInt(pair, 16));
  const target = dark ? 255 : 0;
  for (let step = 0; step <= 20; step++) {
    const ink = '#' + channels.map(value =>
      Math.round(value + (target - value) * step / 20).toString(16).padStart(2, '0')
    ).join('');
    if (dark ? luminance(ink) >= 0.43 : luminance(ink) <= 0.115) return ink;
  }
  return dark ? '#ffffff' : '#000000';
}

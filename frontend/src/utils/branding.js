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

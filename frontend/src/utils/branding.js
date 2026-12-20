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
export function onAccent(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.179 ? '#000000' : '#ffffff';
}

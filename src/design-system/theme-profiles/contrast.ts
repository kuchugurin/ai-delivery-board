// Deterministic colour parsing + WCAG contrast for theme-profile validation.
// Accepts #rgb and #rrggbb hex. No dependencies.

export function isValidHex(value: string): boolean {
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function parseHex(value: string): Rgb | null {
  if (!isValidHex(value)) return null;
  let hex = value.slice(1);
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

/**
 * Canonicalise a hex colour to lowercase `#rrggbb`. Accepts `#rgb` (expanded) and
 * `#rrggbb`; trims surrounding whitespace. Returns null for anything that is not a
 * valid hex colour - callers MUST reject (never apply) a null result. This is the
 * single normalisation used by the theme-profile editor so the runtime only ever
 * stores/compares the long-form value.
 */
export function normalizeHex(value: string): string | null {
  const trimmed = value.trim();
  if (!isValidHex(trimmed)) return null;
  let hex = trimmed.slice(1).toLowerCase();
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  return `#${hex}`;
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance of a hex colour (0..1). */
export function relativeLuminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

/** WCAG contrast ratio between two hex colours (1..21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const hi = Math.max(la, lb) + 0.05;
  const lo = Math.min(la, lb) + 0.05;
  return Math.round((hi / lo) * 100) / 100;
}

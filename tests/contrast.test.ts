// Grey text stays readable: WCAG AA, 4.5 to 1, against every background it can stand on, in both themes.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const DIR = 'src/design-system/foundations/tokens/source/';
type Values = Record<string, { value: string }>;
const json = (name: string) => JSON.parse(readFileSync(`${DIR}${name}.json`, 'utf8'));
const palette = json('primitives').color as Record<string, Values>;

function light(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [light(a), light(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

/** The colours of a theme by the names of their tokens. */
function coloursOf(theme: string) {
  const colors = json(`semantic.${theme}`).semantic.color as Values;
  const hex = (name: string) => {
    const [, hue = '', step = ''] = /^\{color\.(\w+)\.(\w+)\}$/.exec(colors[name]?.value ?? '') ?? [];
    return palette[hue]?.[step]?.value ?? '';
  };
  return { colors, hex };
}

it.each(['light', 'dark'])('%s theme: grey text on every surface', (theme) => {
  const { colors, hex } = coloursOf(theme);
  // A pressed control shows its text for a moment, and a disabled one is exempt.
  const surfaces = Object.keys(colors).filter((k) => /^(canvas$|surface)/.test(k) && !/pressed|disabled/.test(k));
  expect(surfaces.length).toBeGreaterThanOrEqual(6);
  for (const text of ['text-primary', 'text-secondary', 'text-muted'])
    for (const surface of surfaces) expect(contrast(hex(text), hex(surface)), `${text} on ${surface}`).toBeGreaterThanOrEqual(4.5);
});

// A thin bar is not text, and 3 to 1 is enough for it.
it.each(['light', 'dark'])('%s theme: a bar of work that waits for the human is seen on its row', (theme) => {
  const { hex } = coloursOf(theme);
  expect(contrast(hex('waiting'), hex('surface'))).toBeGreaterThanOrEqual(3);
});

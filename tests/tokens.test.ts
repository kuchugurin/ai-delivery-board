// A name of a token that does not exist breaks nothing loudly: the browser drops the line, and the colour or the corner is simply not there.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const files = (ending: RegExp) => readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => ending.test(f)).map((f) => ({ name: f.replaceAll('\\', '/'), text: readFileSync(join('src', f), 'utf8') }));

it('every token that a style uses exists', () => {
  const [styles, code] = [files(/\.css$/), files(/\.tsx?$/)];
  // Set by a style, by our code for one element, or by React Aria for a list under its field.
  const known = new Set([...styles.flatMap((f) => [...f.text.matchAll(/(--[\w-]+)\s*:/g)]), ...code.flatMap((f) => [...f.text.matchAll(/['"`](--[\w-]+)['"`]/g)])].map((m) => m[1]).concat('--trigger-width'));
  expect(styles.length).toBeGreaterThan(20);
  const unknown = styles.flatMap((f) => [...f.text.matchAll(/var\(\s*(--[\w-]+)/g)].filter((m) => !known.has(m[1])).map((m) => `${f.name}: ${m[1]}`));
  expect(unknown).toEqual([]);
});

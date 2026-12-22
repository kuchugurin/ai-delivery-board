// Texts, docs and comments use the characters of the keyboard: a hyphen and straight quotes. The characters themselves are
// named by number here, or this file would not pass its own check.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

/** Short and long dashes, angle and curly quotes. */
const BANNED = /[\u2013\u2014\u00ab\u00bb\u201c-\u201f]/;
/** The wording of the licence is not ours to edit. */
const AS_IS = new Set(['LICENSE']);
const TEXT = /\.(ts|tsx|mjs|css|md|json|html|ya?ml)$|(^|\/)[^.]+$/;

it('no long dashes and no typographic quotes', () => {
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' }).split('\0');
  const found = files
    .filter((f) => f !== '' && TEXT.test(f) && !AS_IS.has(f))
    .flatMap((f) => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => (BANNED.test(line) ? [`${f}:${i + 1}`] : [])));
  expect(files.length).toBeGreaterThan(100);
  expect(found).toEqual([]);
});

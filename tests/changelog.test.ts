// People update by the changelog, so the version they run is always in it, in both languages.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const text = (file: string) => readFileSync(resolve(__dirname, '..', file), 'utf8');
const versions = (file: string) => [...text(file).matchAll(/^## (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);

it('the latest version in both changelogs is the one in package.json and in the lock file', () => {
  const { version } = JSON.parse(text('package.json')) as { version: string };
  expect(versions('CHANGELOG.md')[0]).toBe(version);
  expect(versions('docs/ru/CHANGELOG.md')).toEqual(versions('CHANGELOG.md'));
  expect((JSON.parse(text('package-lock.json')) as { version: string }).version).toBe(version);
});

// The one-page guide is read on GitHub and on the board: one line of sense, then a table per question. The window shows nothing
// but these tables, so the file must hold nothing else.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guidePlugin } from '../server/guide';
import { guideOf } from '../src/shell/guideText';

const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8').replace(/\r\n/g, '\n');
const page = (lang: string) => read(`docs/wiki/${lang}/short.md`);
const ICONS = read('src/design-system/primitives/CtbIcon/CtbIcon.tsx');

describe.each(['en', 'ru'])('the short guide, %s', (lang) => {
  const guide = guideOf(page(lang));
  it('has a title, one line of sense and a full table in every section', () => {
    expect([guide.title, guide.lead].every((x) => x !== '')).toBe(true);
    expect(guide.sections).toHaveLength(4);
    for (const s of guide.sections) {
      expect(s.rows.length, s.title).toBeGreaterThan(3);
      for (const row of s.rows) {
        expect(row, `${s.title}: ${row[0].text}`).toHaveLength(s.head.length);
        expect(row[0].text, s.title).not.toBe('');
      }
      expect(new Set(s.rows.map((r) => r[0].text)).size, s.title).toBe(s.rows.length);
    }
  });
  it('has nothing the window would leave out or show wrong', () => {
    const [, ...body] = page(lang).trim().split('\n').filter((l) => l !== '');
    expect(body.filter((l) => !/^(\||## )/.test(l))).toEqual([guide.lead]);
    for (const [what, pattern] of [['a link', /\]\(/], ['a card number', /K-\d/]] as const) expect(page(lang), what).not.toMatch(pattern);
    for (const cell of guide.sections.flatMap((s) => s.rows.flat())) {
      expect(cell.text).not.toContain('<!--');
      if (cell.icon) expect(ICONS, cell.icon).toMatch(new RegExp(`^  '?${cell.icon}'?: [A-Z]`, 'm'));
    }
  });
  it('is short: every table fits the window without scrolling', () => {
    for (const s of guide.sections) expect(s.rows.length, s.title).toBeLessThanOrEqual(11);
  });
  it('is the first thing the wiki names', () => {
    expect(read(`docs/wiki/${lang}/README.md`)).toContain('](short.md)');
  });
});

it('says the same in both languages', () => {
  const shape = (lang: string) => guideOf(page(lang)).sections.map((s) => s.rows.map((r) => r.map((c) => [c.icon, c.text === '', c.text.startsWith('**')])));
  expect(shape('ru')).toEqual(shape('en'));
  expect(readdirSync(resolve(__dirname, '../docs/wiki/ru'))).toEqual(readdirSync(resolve(__dirname, '../docs/wiki/en')));
});

it('gives the page both texts, follows their changes, and answers for nothing else', () => {
  const plugin = guidePlugin() as unknown as { resolveId: (id: string) => string | undefined; load: (this: unknown, id: string) => string | undefined };
  const watched: string[] = [];
  const context = { addWatchFile: (f: string) => watched.push(f.replace(/\\/g, '/')) };
  const code = plugin.load.call(context, plugin.resolveId('virtual:guide') ?? '');
  expect(JSON.parse((code ?? '').replace('export default ', ''))).toEqual({ en: page('en'), ru: page('ru') });
  expect(watched.map((f) => f.slice(-20))).toEqual(['docs/wiki/en/short.md', 'docs/wiki/ru/short.md'].map((f) => f.slice(-20)));
  expect(plugin.resolveId('./guide')).toBeUndefined();
  expect(plugin.load.call(context, 'virtual:other')).toBeUndefined();
});

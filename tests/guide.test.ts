// The one-page guide is read on GitHub and on the board. The board shows only part of Markdown, so the page keeps to it.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { guidePlugin } from '../server/guide';

const page = (lang: string) => readFileSync(resolve(__dirname, `../docs/wiki/${lang}/short.md`), 'utf8').replace(/\r\n/g, '\n');
const shape = (text: string) => ({ headings: text.match(/^\*\*/gm)?.length, steps: text.match(/^\d+\. /gm)?.length, items: text.match(/^- /gm)?.length });

describe.each(['en', 'ru'])('the short guide, %s', (lang) => {
  const [title, ...body] = page(lang).split('\n');
  it('has a title and nothing the board cannot show', () => {
    expect(title).toMatch(/^# \S/);
    const text = body.join('\n');
    for (const [what, pattern] of [['a heading', /^#/m], ['a table', /^\|/m], ['a link', /\]\(/], ['a card number', /K-\d/]] as const) expect(text, what).not.toMatch(pattern);
  });
  it('is the first thing the wiki names', () => {
    expect(readFileSync(resolve(__dirname, `../docs/wiki/${lang}/README.md`), 'utf8')).toContain('](short.md)');
  });
});

it('says the same in both languages', () => {
  expect(shape(page('ru'))).toEqual(shape(page('en')));
  expect(readdirSync(resolve(__dirname, '../docs/wiki/ru'))).toEqual(readdirSync(resolve(__dirname, '../docs/wiki/en')));
});

it('gives the page both texts, and answers for nothing else', () => {
  const plugin = guidePlugin() as unknown as { resolveId: (id: string) => string | undefined; load: (id: string) => string | undefined };
  const id = plugin.resolveId('virtual:guide');
  const code = plugin.load(id ?? '');
  expect(JSON.parse((code ?? '').replace('export default ', ''))).toEqual({ en: page('en'), ru: page('ru') });
  expect(plugin.resolveId('./guide')).toBeUndefined();
  expect(plugin.load('virtual:other')).toBeUndefined();
});

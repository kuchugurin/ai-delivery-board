// The Russian page calls the spend "Расходы" and the sizes Мелкая, Средняя, Крупная, and so do its help and its tables. What is stored, and what agents
// write, keeps its first names.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { blankTables, cardsOf, cardsTable } from '../src/cards-file/cards';
import { readBook } from '../src/cards-file/read';
import { TRACKS, createCard, emptyBoard } from '../src/domain/board';
import { xlsxOfTables } from '../src/export/xlsx';
import { setLangResolver } from '../src/i18n';
import type { Lang } from '../src/i18n';
import { order } from '../src/kanban/CostsTable';
import { trackTitle, trackWords } from '../src/kanban/KanbanCard';
import { valueTitle } from '../src/kanban/view';
import { HUMAN } from './helpers';
// @ts-expect-error a script without types
import { xlsxLines } from '../scripts/xlsx-text.mjs';

const NOW = '2027-01-02T12:00:00+05:00';
const ROOT = join(__dirname, '..');
const SIZES: Readonly<Record<Lang, readonly string[]>> = { en: ['Trivial', 'Small', 'Large'], ru: ['Мелкая', 'Средняя', 'Крупная'] };
const speak = (lang: Lang) => setLangResolver(() => lang);
afterEach(() => speak('en'));

describe('the sizes of tasks', () => {
  it.each(['en', 'ru'] as const)('%s: one word everywhere, and the stored value is what it was', (lang) => {
    speak(lang);
    expect(TRACKS.map((x) => x.id)).toEqual(['trivial', 'small', 'full']);
    expect(TRACKS.map((x) => x.title)).toEqual(SIZES[lang]);
    expect(TRACKS.map((x) => trackTitle(x.id))).toEqual(SIZES[lang]);
    expect(TRACKS.map((x) => valueTitle('track', x.id))).toEqual(SIZES[lang]);
    // The page takes them from the answer of the server too: a getter that does not get there would be a size without a name.
    expect((JSON.parse(JSON.stringify(TRACKS)) as { title: string }[]).map((x) => x.title)).toEqual(SIZES[lang]);
  });
  it.each(['en', 'ru'] as const)('%s: the empty table offers them in the language of the page', (lang) => {
    speak(lang);
    expect(blankTables()[0]?.columns.find((c) => c.id === 'track')?.choices).toEqual(SIZES[lang]);
  });
  it.each([['en', 'ru'], ['ru', 'en'], ['ru', 'ru']] as const)('a table taken away in %s is read on a page in %s', async (from, to) => {
    const was = emptyBoard();
    for (const { id } of TRACKS) createCard(was, { title: `A task, ${id}`, track: id }, NOW, HUMAN);
    speak(from);
    const file = await xlsxOfTables([cardsTable(was.cards)]);
    speak(to);
    const { cards } = cardsOf(await readBook(file), 'x');
    expect(cards.map((c) => c.fields.track)).toEqual(['trivial', 'small', 'full']);
    // A word that is not understood would land there.
    expect(cards.map((c) => c.fields.record ?? '').join('')).not.toMatch(/Size|Размер/);
  });
  it('a Russian table made before, with the English words, is read as it was', async () => {
    speak('ru');
    const [blank] = blankTables();
    if (!blank) throw new Error('no sheet');
    const rows = SIZES.en.map((size) => blank.columns.map((c) => (c.id === 'title' ? `Задача ${size}` : c.id === 'track' ? size : null)));
    const { cards } = cardsOf(await readBook(await xlsxOfTables([{ ...blank, rows }])), 'x');
    expect(cards.map((c) => c.fields.track)).toEqual(['trivial', 'small', 'full']);
  });
});

describe('a table sorted by the size', () => {
  const line = (size: string | null) => ({ id: size ?? 'none', title: 'A task', values: { size }, size: 1, paint: '' });
  const sorted = (up: boolean) => [line(trackTitle('small')), line(null), line(trackTitle('full')), line(trackTitle('trivial'))].sort(order('size', up, trackWords())).map((x) => x.values.size);
  it.each(['en', 'ru'] as const)('%s: goes from the largest to the smallest and back, not by the alphabet', (lang) => {
    speak(lang);
    expect(sorted(false)).toEqual([...SIZES[lang]].reverse().concat([null as never]));
    expect(sorted(true)).toEqual([...SIZES[lang], null]);
  });
  it('the average has another name than the middle size: they stand in one table', () => {
    const named = ['src/kanban/CostsCards.tsx', 'src/kanban/CostsReturns.tsx'].map((f) => readFileSync(join(ROOT, f), 'utf8'));
    for (const text of named) expect(text).toMatch(/t\('Average', 'В среднем'\)/);
    expect(named.join('\n')).not.toMatch(/title: t\('[^']+', 'Средняя'\)/);
  });
});

describe('no old word is left', () => {
  const under = (dir: string, kind: RegExp): string[] => (readdirSync(join(ROOT, dir), { recursive: true }) as string[]).filter((f) => kind.test(f)).map((f) => join(dir, f));
  const lines = (files: readonly string[], old: RegExp) => files.flatMap((f) => readFileSync(join(ROOT, f), 'utf8').split('\n').flatMap((l, i) => (old.test(l) ? [`${f}:${i + 1}`] : [])));
  // The changelog tells what was: its old entries keep the words of their day.
  const docs = [...under('docs/ru', /\.md$/), ...under('docs/wiki/ru', /\.md$/)].filter((f) => !f.endsWith('CHANGELOG.md'));

  it('the spend is "Расходы" on the page, in the answers and in the help', () => {
    expect(docs.length).toBeGreaterThan(5);
    expect(lines([...docs, ...under('src', /\.tsx?$/), ...under('server', /\.ts$/)], /экономик/i)).toEqual([]);
  });
  it('the sizes have no English names in the Russian help and workbook', () => {
    const old = /\b(Trivial|Small|Large)\b/;
    expect(lines(docs, old)).toEqual([]);
    const book = xlsxLines('docs/excel/ai-delivery-board-ru.xlsx') as string[];
    expect(book.filter((l) => old.test(l))).toEqual([]);
  });
});

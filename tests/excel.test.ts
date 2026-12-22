// The Excel template, in both languages: the same workbook, whole, with the links and without a trace of whoever made it.
import { expect, it } from 'vitest';
import { STAGES } from '../src/domain/board';
// @ts-expect-error a script without types
import { xlsxLines, xlsxParts } from '../scripts/xlsx-text.mjs';

const file = (lang: string) => `docs/excel/ai-delivery-board-${lang}.xlsx`;
const parts = (lang: string) => xlsxParts(file(lang)) as Map<string, string>;
const lines = (lang: string) => xlsxLines(file(lang)) as string[];
const sheets = (lang: string) => [...parts(lang)].filter(([name]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).map(([, xml]) => xml);

it.each(['en', 'ru'])('%s: the stages of the board, the links, plain characters, nobody by name', (lang) => {
  const all = lines(lang);
  for (const { title } of STAGES) expect(all).toContain(title);
  expect(all.filter((l) => /^https:\/\/github\.com\/[\w-]+\/ai-delivery-board$/.test(l)).length).toBeGreaterThanOrEqual(6);
  expect(all.filter((l) => /[\u2013\u2014\u00ab\u00bb\u201c-\u201f]/.test(l))).toEqual([]);
  const about = parts(lang).get('docProps/core.xml') ?? '';
  expect(/<dc:creator[^>]*>([^<]*)/.exec(about)?.[1]).toBe('AI Delivery Board');
  expect(about).not.toContain('lastModifiedBy');
  expect([...parts(lang).keys()].filter((name) => /vbaProject|externalLink|connections/.test(name))).toEqual([]);
});

it.each(['en', 'ru'])('%s: every formula has its counted value, and none is an error', (lang) => {
  const cells = sheets(lang).flatMap((xml) => xml.match(/<c [^>]*><f>.*?<\/c>/g) ?? []);
  expect(cells.length).toBeGreaterThan(1000);
  expect(cells.filter((c) => !/<\/f><v>[^<]*<\/v>/.test(c) || /<v>#/.test(c))).toEqual([]);
});

it.each(['en', 'ru'])('%s: the price of an accepted task is the same on every sheet', (lang) => {
  const [, , , analytics, changes] = sheets(lang);
  const value = (xml: string, cell: string) => Number(new RegExp(`<c r="${cell}"[^>]*><f>[^<]*</f><v>([^<]*)</v>`).exec(xml)?.[1]);
  // The latest month: all its spend, the number of accepted tasks and the price, then the same three among the changes.
  expect([value(analytics, 'E11'), value(analytics, 'D11'), value(analytics, 'I11')]).toEqual([value(changes, 'C5'), value(changes, 'C8'), value(changes, 'C10')]);
  expect(value(changes, 'C10')).toBeCloseTo(value(changes, 'C5') / value(changes, 'C8'), 9);
  expect(value(analytics, 'I4')).toBeCloseTo(value(analytics, 'E4') / value(analytics, 'D4'), 9);
});

it('both languages hold the same formulas', () => {
  const shape = (lang: string) => sheets(lang).map((xml) => (xml.match(/<c r="[A-Z]+\d+"[^>]*><f>/g) ?? []).map((c) => /r="([^"]+)"/.exec(c)?.[1]));
  expect(shape('ru')).toEqual(shape('en'));
});

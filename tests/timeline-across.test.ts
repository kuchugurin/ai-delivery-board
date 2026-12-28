// All the projects on one scale: who comes first, what is folded, and that a row does not keep silent about a later date.
import { beforeAll, describe, expect, it } from 'vitest';
import type { DateAhead, ProjectDates } from '../src/domain/dates';
import type { Forecast } from '../src/domain/outlook';
import { dayPlus } from '../src/domain/timeline';
import { setLangResolver } from '../src/i18n';
import { acrossOf } from '../src/kanban/timeline/across';

const TODAY = '2026-12-28';
const inDays = (n: number) => dayPlus(TODAY, n);
const said = (likely: number, safe: number, late = false): Forecast => ({ likely: inDays(likely), safe: inDays(safe), why: null, late });
const YOUNG: Forecast = { likely: null, safe: null, why: 'young', late: false };
const date = (due: number, forecast: Forecast | null, more: Partial<DateAhead> = {}): DateAhead => ({ id: `M-${due}`, title: `By day ${due}`, due: inDays(due), standing: 'going', open: 3, forecast, ...more });
const project = (name: string, dates: DateAhead[], waits = 0): ProjectDates => ({ project: name, dates, waits, lead: true });
const names = (lines: ReadonlyArray<{ readonly project: string }>) => lines.map((x) => x.project);
const good = (name: string, due: number) => project(name, [date(due, said(3, 5))]);

beforeAll(() => setLangResolver(() => 'en'));

describe('all the projects on one scale', () => {
  it('begins with what is late, then what waits for the person, then goes by the nearest date', () => {
    const all = [good('far', 40), good('near', 10), project('waiting', [date(50, said(3, 5))], 2), project('late', [date(20, said(60, 70, true))]), project('later', [date(5, said(30, 40, true))], 1)];
    const { shown, going, silent } = acrossOf(all, TODAY, '');
    expect(names(shown)).toEqual(['later', 'late', 'waiting', 'near', 'far']);
    expect([going, silent]).toEqual([[], []]);
    expect(shown.map((x) => x.verdict?.text)).toEqual(['25 days short', '40 days short', '45 days to spare', '5 days to spare', '35 days to spare']);
  });

  it('says of a project whose nearest date holds that a later one does not', () => {
    const [line] = acrossOf([project('shop', [date(10, said(3, 5)), date(20, said(70, 80, true), { title: 'Opening' })])], TODAY, '').shown;
    expect(line).toMatchObject({ isLate: true, near: { due: inDays(10) }, verdict: { text: 'a later date is late', tone: 'late' } });
    expect(line?.verdict?.hint).toMatch(/^Opening, .*17.*: 50 days short$/);
    // Its own trouble is told first.
    expect(acrossOf([project('shop', [date(1, said(30, 40, true)), date(20, said(70, 80, true))])], TODAY, '').shown[0]?.verdict?.text).toBe('29 days short');
  });

  it('folds what goes by itself only when there are more than ten, and never what needs a look', () => {
    const calm = Array.from({ length: 8 }, (_, i) => good(`calm-${i}`, 10 + i));
    const quiet = [project('young', [date(30, YOUNG)]), project('paused', [date(31, { ...YOUNG, why: 'paused' })])];
    expect(acrossOf([...calm, ...quiet], TODAY, '')).toMatchObject({ going: [], silent: [], shown: { length: 10 } });
    const all = acrossOf([...calm, ...quiet, project('tight', [date(4, said(3, 6))]), project('fast', [date(3, said(4, 8))]), project('waiting', [date(50, said(3, 5))], 1)], TODAY, '');
    expect(names(all.shown)).toEqual(['waiting', 'fast', 'tight']);
    expect(names(all.going)).toEqual(names(calm));
    // Where nothing can be said, it is not told that all goes well.
    expect(names(all.silent)).toEqual(['young', 'paused']);
  });

  it('does not put one row in the place of one row', () => {
    const calm = Array.from({ length: 10 }, (_, i) => good(`calm-${i}`, 10 + i));
    const all = acrossOf([...calm, project('young', [date(30, YOUNG)])], TODAY, '');
    expect([names(all.shown), all.going.length, all.silent.length]).toEqual([['young'], 10, 0]);
  });

  it('finds a project by its name and by any of its dates, and folds nothing then', () => {
    const calm = Array.from({ length: 12 }, (_, i) => good(`calm-${i}`, 10 + i));
    const all = [...calm, project('shop', [date(10, said(3, 5)), date(20, said(5, 9), { title: 'Grand Opening' })])];
    expect(names(acrossOf(all, TODAY, ' opening ').shown)).toEqual(['shop']);
    expect(acrossOf(all, TODAY, 'CALM')).toMatchObject({ shown: { length: 12 }, going: [] });
    expect(acrossOf(all, TODAY, 'nothing like it').shown).toEqual([]);
  });

  it('asks for a word where all is accepted', () => {
    const [line] = acrossOf([project('shop', [date(10, null, { standing: 'accepted', open: 0 })], 1)], TODAY, '').shown;
    expect(line?.verdict).toMatchObject({ text: 'all accepted', tone: 'waits' });
  });
});

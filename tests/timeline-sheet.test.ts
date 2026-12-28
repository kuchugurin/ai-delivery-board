// The sheet for the customer: what is on it, and what must never be.
import { globSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { emptyBoard } from '../src/domain/board';
import type { Board, Card, Milestone, Timeline } from '../src/domain/board';
import { setLangResolver } from '../src/i18n';
import { choicesOf, sheetOf } from '../src/kanban/timeline/sheet';

const today = '2026-12-28';
const speak = (l: 'en' | 'ru') => setLangResolver(() => l);
afterEach(() => speak('en'));

const AT = '2026-11-01T10:00:00+05:00';
const stop = (id: string, title: string, due: string, more: Partial<Milestone> = {}): Milestone => ({ id, title, due, created_at: AT, shifts: [], ...more });
function board(milestones: Milestone[], cards: Array<[string, Card['stage']]> = [], more: Partial<Timeline> = {}): Board {
  const b = emptyBoard();
  b.timeline = { next_milestone: 99, milestones, pauses: [], ...more };
  b.cards = cards.map(([milestone, stage], i) => ({ id: `K-00${i + 1}`, title: 'Секретная карточка', stage, milestone, history: [], questions: [] }) as unknown as Card);
  return b;
}
const everything = (b: Board) => sheetOf(b, today, new Set(b.timeline?.milestones.map((m) => m.id)));
const lines = (b: Board) => everything(b).lines.map((x) => [x.kind, x.title, x.day, x.note]);

const SHOP = [
  stop('M-1', 'Каталог', '2026-11-13', { reached: { at: AT, on: '2026-11-13' } }),
  stop('M-2', 'Оплата', '2027-01-02', { pinned: { at: AT, first: '2026-12-25', cards: 1 }, shifts: [{ at: AT, from: '2026-12-25', to: '2027-01-02', cause: 'others', reason: 'банк тянет', by: 'Кто-то' }] }),
  stop('M-3', 'Доставка', '2027-02-18', { shifts: [{ at: AT, from: '2027-02-04', to: '2027-02-18', cause: 'harder' }] }),
  stop('M-4', 'Приложение', '2027-03-01', { cancelled: { at: AT, reason: 'не нужно' } }),
];

describe('what the customer reads', () => {
  it('says what is ready, what will be and by what day, and what has moved and why', () => {
    speak('ru');
    expect(lines(board(SHOP))).toEqual([
      ['done', 'Каталог', 'готово 13 ноября', ''],
      ['ahead', 'Оплата', '2 января', 'Было 25 декабря. Причина: ждали других'],
      // Nobody was told of this date, so nobody is told that it was another one.
      ['ahead', 'Доставка', '18 февраля', ''],
      ['off', 'Приложение', 'делать не будем', ''],
    ]);
    expect(everything(board(SHOP))).toMatchObject({ on: '28 декабря 2026', stopped: '', next: { title: 'Оплата', day: '2 января' } });
  });

  it('nothing that was written for our own people, no card, no name of a person', () => {
    const own = stop('M-5', 'Склад', '2027-04-01', { pinned: { at: AT, first: '2027-03-20', cards: 1 }, shifts: [{ at: AT, from: '2027-03-20', to: '2027-04-01', cause: 'other', reason: 'уволился кладовщик', day: '2026-12-20', by: 'Кто-то' }] });
    for (const lang of ['ru', 'en'] as const) {
      speak(lang);
      const said = JSON.stringify(everything(board([...SHOP, own], [['M-5', 'build']])));
      expect(said).not.toMatch(/банк тянет|уволился|Кто-то|Секретная|K-00|не нужно|Другое|Something else/i);
      expect(said).toContain(lang === 'ru' ? 'Было 20 марта' : 'Was 20 March');
    }
  });

  it('a date that has passed is said as it is, and is not called the next one', () => {
    speak('ru');
    const b = board([stop('M-1', 'Черновик', '2026-12-20'), stop('M-2', 'Проверка', '2026-12-24'), stop('M-3', 'Запуск', '2027-01-20')], [['M-1', 'build'], ['M-2', 'release']]);
    expect(everything(b).lines.map((x) => x.note)).toEqual(['Ещё не готово', 'Работа сделана, осталась последняя проверка', '']);
    expect(everything(b).next?.title).toBe('Запуск');
  });

  it('a project that stands still says so, and one that is cancelled promises nothing', () => {
    speak('ru');
    const paused = everything(board(SHOP, [], { pauses: [{ from: '2026-12-26', reason: 'нет денег', at: AT }] as unknown as Timeline['pauses'] }));
    expect(paused.stopped).toBe('Проект на паузе с 26 декабря, даты могут сдвинуться.');
    expect(JSON.stringify(paused)).not.toContain('нет денег');
    const off = everything(board(SHOP, [], { cancelled: { at: AT, reason: 'всё' } as unknown as Timeline['cancelled'] }));
    expect([off.stopped, off.next, off.lines.map((x) => x.kind)]).toEqual(['Проект отменён.', null, ['done', 'off', 'off', 'off']]);
  });

  it('in English too', () => {
    expect(lines(board(SHOP)).slice(0, 2)).toEqual([
      ['done', 'Каталог', 'done on 13 November', ''],
      ['ahead', 'Оплата', '2 January', 'Was 25 December. Reason: waited for others'],
    ]);
  });
});

describe('what is on it is chosen', () => {
  it('only what is ticked, and the next date is one of them', () => {
    const seen = sheetOf(board(SHOP), today, new Set(['M-1', 'M-3']));
    expect([seen.lines.map((x) => x.id), seen.next?.id]).toEqual([['M-1', 'M-3'], 'M-3']);
    expect(sheetOf(board(SHOP), today, new Set())).toMatchObject({ lines: [], next: null });
  });

  it('what is cancelled is off at first, and of a long plan only the last of what is ready is on', () => {
    expect(choicesOf(board(SHOP), today).map((x) => x.isOn)).toEqual([true, true, true, false]);
    const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}`;
    const long = [...Array.from({ length: 10 }, (_, i) => stop(`M-${i + 1}`, `Готово ${i + 1}`, day(i + 1), { reached: { at: AT, on: day(i + 1) } })), ...[1, 2, 3].map((n) => stop(`M-2${n}`, `Впереди ${n}`, `2027-0${n}-20`))];
    expect(choicesOf(board(long), today).filter((x) => x.isOn).map((x) => x.title)).toEqual(['Готово 8', 'Готово 9', 'Готово 10', 'Впереди 1', 'Впереди 2', 'Впереди 3']);
  });

  it('the one who sends it is told of a date that is late, and the sheet is silent about it', () => {
    speak('ru');
    const b = board([stop('M-1', 'Черновик', '2026-12-20')], [['M-1', 'build']]);
    expect(choicesOf(b, today)[0]?.late).not.toBe('');
    expect(choicesOf(board(SHOP), today).every((x) => x.late === '')).toBe(true);
  });
});

describe('on paper', () => {
  it('no sheet of styles is taken without a name from it: the build leaves such a one out, and then the whole page is printed', () => {
    const files = globSync('src/**/*.{ts,tsx}');
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((file) => /^import '[^']+\.module\.css'/m.test(readFileSync(file, 'utf8')))).toEqual([]);
  });
});

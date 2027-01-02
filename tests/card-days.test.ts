// Where every open card stands on the timeline before anybody has planned it: the order, the days, what a person has planned, a pause, a board without a pace.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCard, emptyBoard, localIso, moveCard } from '../src/domain/board';
import type { Board, Milestone } from '../src/domain/board';
import { FURTHEST, forecastsOf, layoutOf } from '../src/domain/outlook';
import type { Laid } from '../src/domain/outlook';
import { changeTimeline, dayPlus, partsOf } from '../src/domain/timeline';
import { setLangResolver } from '../src/i18n';
import { withAll } from '../src/kanban/timeline/dialogs';
import { backNow, backOf } from '../src/kanban/timeline/past';
import type { Command } from '../src/kanban/timeline/past';
import { isPlanLate, wholeOf } from '../src/kanban/timeline/plan';
import { isAllFolded, unfoldedAgain } from '../src/kanban/timeline/useTimeScale';
import { laidHint, laidWords } from '../src/kanban/timeline/words';
import { HUMAN } from './helpers';

const now = new Date();
const today = localIso(now).slice(0, 10);
const day = (n: number) => dayPlus(today, n);
const ago = (days: number) => localIso(new Date(now.getTime() - days * 86_400_000));
const NOW = localIso(now);
afterEach(() => setLangResolver(() => 'en'));

let b: Board;
beforeEach(() => (b = emptyBoard()));
const add = (title: string, due: string, cards: string[] = [], at = NOW) => (changeTimeline(b, { do: 'add', title, due, cards }, at, HUMAN) as Milestone).id;
/** Taken into work `took` days before it was accepted, or before today. */
function card(title: string, stage: 'inbox' | 'build' | 'verify' | 'release' = 'inbox', days = 0, took = 0): string {
  const { id } = createCard(b, { title, criteria: [{ text: 'works', done: true }] }, ago(80), HUMAN);
  const way = { inbox: [], build: ['build'], verify: ['build', 'verify'], release: ['build', 'verify', 'release'] } as const;
  for (const to of way[stage]) moveCard(b, id, to, null, ago(to === 'build' ? days + took : days), HUMAN);
  return id;
}
/** One card accepted on every day of the last three weeks: there is no chance in it, and the n-th open card is accepted in n days. */
const daily = (took = 1) => add('Before', day(-1), Array.from({ length: 23 }, (_, i) => card(`done ${i}`, 'release', 1 + i, took)), ago(40));
const cards = (n: number, stage: 'inbox' | 'build' | 'verify' = 'inbox') => Array.from({ length: n }, (_, i) => card(`${stage} ${i}`, stage, 1));
const plan = (id: string, from: string, to: string) => changeTimeline(b, { do: 'plan', cards: [{ id, from, to }] }, NOW, HUMAN);
const laid = () => layoutOf(b, today);
const daysOf = (x: Laid | undefined) => (x === undefined ? 'none' : x.kind === 'far' ? 'far' : [x.from, x.to].map((d) => (Date.parse(d) - Date.parse(today)) / 86_400_000).join('-') + (x.late ? ' late' : ''));
const said = (ids: readonly string[]) => ids.map((id) => daysOf(laid().get(id)));

describe('the days of the cards by the pace', () => {
  it('the nearest date goes first, inside of it the queue of the board, and the cards of no milestone after all', () => {
    daily();
    const [later, sooner, loose] = [cards(2), cards(2), cards(1)];
    add('later', day(20), later);
    add('sooner', day(10), sooner);
    expect(said([...sooner, ...later, ...loose])).toEqual(['1-1', '2-2', '3-3', '4-4', '5-5']);
    // Another turn on the board is another day at once.
    moveCard(b, sooner[1] as string, 'inbox', sooner[0] as string, NOW, HUMAN);
    expect(said(sooner)).toEqual(['2-2', '1-1']);
  });

  it('the last card of a milestone ends on the day of its forecast, by any pace', () => {
    add('Before', day(-1), [1, 1, 2, 5, 5, 5, 9, 13, 16, 16, 20, 30].map((d, i) => card(`done ${i}`, 'release', d, 2)), ago(40));
    const all = [3, 1, 4].map((n, i) => ((ids) => ({ ids, id: add(`m${i}`, day(10 + i * 10), ids) }))(cards(n)));
    const forecasts = forecastsOf(b, today);
    for (const { ids, id } of all) {
      const last = laid().get(ids.at(-1) as string);
      expect(last).toMatchObject({ kind: 'pace', to: forecasts.get(id)?.likely, safe: forecasts.get(id)?.safe });
    }
  });

  it('a bar is as long as cards usually take; what has begun stands from today, and what waits for the human only takes its turn', () => {
    daily(4);
    const [waits, busy, idle] = [cards(1, 'verify'), cards(1, 'build'), cards(6)];
    add('first', day(30), [...idle, ...busy, ...waits]);
    expect(said([...waits, ...busy, ...idle])).toEqual(['none', '0-2', '0-3', '1-4', '2-5', '3-6', '4-7', '5-8']);
  });

  it('an accepted card, a new one and another date move all the others', () => {
    daily();
    const ids = cards(3);
    const first = add('first', day(10), ids);
    const other = add('other', day(20), cards(1));
    expect(said(ids)).toEqual(['1-1', '2-2', '3-3']);
    for (const to of ['build', 'verify', 'release'] as const) moveCard(b, ids[0] as string, to, null, NOW, HUMAN);
    expect(said(ids)).toEqual(['none', '1-1', '2-2']);
    changeTimeline(b, { do: 'shift', moves: [{ id: first, from: day(10), to: day(30) }] }, NOW, HUMAN);
    expect(said(ids)).toEqual(['none', '2-2', '3-3']);
    changeTimeline(b, { do: 'cancel', id: other, reason: 'no need' }, NOW, HUMAN);
    expect(said(ids)).toEqual(['none', '1-1', '2-2']);
  });

  it('what a person has planned stays and takes the nearest step, the others stand around it', () => {
    daily();
    const ids = cards(4);
    add('first', day(10), ids);
    plan(ids[0] as string, day(2), day(3));
    expect(said(ids)).toEqual(['none', '1-1', '2-2', '4-4']);
    // Planned for after all the others: it takes the last step.
    plan(ids[0] as string, day(8), day(9));
    expect(said(ids)).toEqual(['none', '1-1', '2-2', '3-3']);
    changeTimeline(b, { do: 'plan', cards: [{ id: ids[0] as string }] }, NOW, HUMAN);
    expect(said(ids)).toEqual(['1-1', '2-2', '3-3', '4-4']);
  });

  it('a card that ends after the date of its milestone says so, and the one on the day itself does not', () => {
    daily();
    const [ids, loose] = [cards(3), cards(1)];
    add('first', day(2), ids);
    expect(said([...ids, ...loose])).toEqual(['1-1', '2-2', '3-3 late', '4-4']);
  });

  it('further than the count goes there is no day, and it is late only where the date is nearer', () => {
    daily();
    const [near, far] = [cards(FURTHEST + 1), cards(1)];
    add('near', day(FURTHEST), near);
    add('far', day(FURTHEST + 1), far);
    expect([laid().get(near.at(-2) as string), laid().get(near.at(-1) as string), laid().get(far[0] as string)]).toMatchObject([
      { kind: 'pace', to: day(FURTHEST), late: false },
      { kind: 'far', late: true },
      { kind: 'far', late: false },
    ]);
  });

  it('a pause moves the cards behind it, and without its end nobody knows their days', () => {
    daily();
    const ids = cards(4);
    add('first', day(30), ids);
    changeTimeline(b, { do: 'pause', reason: 'holiday', from: day(2), to: day(5) }, NOW, HUMAN);
    expect(said(ids)).toEqual(['1-1', '6-6', '7-7', '8-8']);
    changeTimeline(b, { do: 'resume', from: day(2) }, NOW, HUMAN);
    changeTimeline(b, { do: 'pause', reason: 'holiday', to: day(2) }, NOW, HUMAN);
    expect(said(ids)).toEqual(['3-3', '4-4', '5-5', '6-6']);
    changeTimeline(b, { do: 'resume' }, NOW, HUMAN);
    changeTimeline(b, { do: 'pause', reason: 'no contract', from: day(3) }, NOW, HUMAN);
    expect(said(ids)).toEqual(['1-1', '2-2', 'none', 'none']);
    changeTimeline(b, { do: 'resume', from: day(3) }, NOW, HUMAN);
    changeTimeline(b, { do: 'pause', reason: 'no contract' }, NOW, HUMAN);
    expect(laid().size).toBe(0);
  });

  it('nothing for a cancelled project, a board without a timeline, work of a milestone that is over', () => {
    expect(layoutOf(emptyBoard(), today).size).toBe(0);
    daily();
    const [kept, dropped] = [cards(1), cards(1)];
    const id = add('dropped', day(5), dropped);
    add('kept', day(9), kept);
    changeTimeline(b, { do: 'cancel', id, reason: 'no need' }, NOW, HUMAN);
    expect(said([...kept, ...dropped])).toEqual(['1-1', 'none']);
    changeTimeline(b, { do: 'cancel_project', reason: 'no money' }, NOW, HUMAN);
    expect(laid().size).toBe(0);
  });

  it('nothing is written to the board, and 500 cards are laid out at once', () => {
    daily();
    for (let m = 0; m < 10; m++) add(`m${m}`, day(5 + m * 3), cards(50));
    const was = JSON.stringify(b);
    const from = performance.now();
    expect(laid().size).toBe(500);
    expect(performance.now() - from).toBeLessThan(500);
    expect(JSON.stringify(b)).toBe(was);
  });
});

describe('without a pace', () => {
  it('the cards share the days up to the date, more cards than days too; those of no milestone have none', () => {
    const [first, second, crowd, loose] = [cards(2), cards(3), cards(4), cards(1)];
    add('first', day(3), first);
    add('second', day(9), second);
    add('crowd', day(11), crowd);
    expect(laid().get(first[0] as string)?.kind).toBe('even');
    expect(said([...first, ...second, ...crowd, ...loose])).toEqual(['0-1', '2-3', '4-5', '6-7', '8-9', '10-10', '10-10', '11-11', '11-11', 'none']);
  });
  it('two milestones of one day share its days; a date that has passed has none to give', () => {
    const [a, c, over] = [cards(1), cards(1), cards(1)];
    add('a', day(3), a);
    add('c', day(3), c);
    add('over', day(-2), over, ago(5));
    expect(said([...a, ...c, ...over])).toEqual(['0-1', '2-3', '0-0 late']);
  });
  it('a milestone with nothing to lay out leaves its days to the next one', () => {
    const [waits, mine, later] = [cards(1, 'verify'), cards(1), cards(2)];
    add('empty', day(5));
    add('waits', day(10), waits);
    add('planned', day(15), mine);
    plan(mine[0] as string, day(1), day(2));
    add('later', day(19), later);
    expect(said(later)).toEqual(['0-9', '10-19']);
  });
  it('a date inside of a pause shares the last day before it, and nothing is red only because of that', () => {
    const [before, inside] = [cards(1), cards(2)];
    add('before', day(4), before);
    add('inside', day(7), inside);
    changeTimeline(b, { do: 'pause', reason: 'holiday', from: day(5), to: day(9) }, NOW, HUMAN);
    expect(said([...before, ...inside])).toEqual(['0-4', '4-4', '4-4']);
  });
  it('what is planned and what waits takes none of them, and a pause is stepped over', () => {
    const [idle, waits] = [cards(3), cards(1, 'verify')];
    add('first', day(5), [...idle, ...waits]);
    plan(idle[0] as string, day(1), day(2));
    changeTimeline(b, { do: 'pause', reason: 'holiday', from: day(1), to: day(2) }, NOW, HUMAN);
    expect(said([...idle, ...waits])).toEqual(['none', '0-3', '4-5', 'none']);
  });
});

describe('the days of a card in words', () => {
  const TODAY = '2026-12-28';
  const at = (to: string, safe: string | null = null, late = false): Laid => ({ kind: 'pace', from: to, to, safe, late });
  const both = (say: () => string) => (['en', 'ru'] as const).map((l) => (setLangResolver(() => l), say()));
  it('a day for three weeks, then a part of the month', () => {
    const said = (to: string) => both(() => laidWords(at(to), TODAY));
    expect(said('2027-01-18')).toEqual(['by 18 Jan', 'к 18 янв']);
    expect(said('2027-01-19')).toEqual(['mid-January', 'середина января']);
    expect(said('2027-01-21')).toEqual(['late January', 'конец января']);
    expect(said('2027-02-10')).toEqual(['early February', 'начало февраля']);
  });
  it('the hint has both days of the forecast, also of a card that is far', () => {
    expect(both(() => laidHint(at('2027-01-28', '2027-02-09'), '2027-02-18', TODAY))).toEqual([
      'Most likely 28 January, to be safe - 9 February. If the pace stays as it is',
      'Скорее всего 28 января, с запасом - 9 февраля. Если темп не изменится',
    ]);
    expect(both(() => laidHint(at('2027-01-28', null, true), '2027-01-20', TODAY))).toEqual([
      'Most likely 28 January, to be safe - more than two months ahead. If the pace stays as it is. Its milestone is earlier: 20 January',
      'Скорее всего 28 января, с запасом - больше чем через два месяца. Если темп не изменится. Дата точки раньше: 20 января',
    ]);
  });
  it('days that are only shared say that they are no forecast', () => {
    const even: Laid = { kind: 'even', from: TODAY, to: '2027-01-05', late: false };
    expect(both(() => `${laidWords(even, TODAY)}. ${laidHint(even, '2027-01-20', TODAY)}`)).toEqual([
      'until 5 Jan. 28 December - 5 January. The days are shared evenly up to the date. This is not a forecast yet',
      'до 5 янв. 28 декабря - 5 января. Дни поделены поровну до даты. Это ещё не прогноз',
    ]);
    // They are not named more exactly than those of a forecast.
    expect(both(() => laidWords({ ...even, to: '2027-03-03' }, TODAY))).toEqual(['early March', 'начало марта']);
    expect(both(() => laidWords({ kind: 'far', late: false }, TODAY))).toEqual(['not soon', 'не скоро']);
  });
});

describe('days planned by hand', () => {
  it('do not hold when they end after the date, or the date has passed', () => {
    const days = { from: day(-6), to: day(-4) };
    expect([isPlanLate(days, day(3), today), isPlanLate(days, day(-2), today), isPlanLate({ from: day(1), to: day(4) }, day(3), today), isPlanLate(days, undefined, today)]).toEqual([false, true, true, false]);
  });

  it('come back with one step, and those that are over by now do not keep the others away', () => {
    const [idle, busy] = [cards(2), cards(1, 'build')];
    const all = [...idle, ...busy];
    add('first', day(20), all);
    plan(idle[0] as string, day(5), day(8));
    const planned = (id: string) => b.cards.find((c) => c.id === id)?.planned;
    // As it is a few days after they were planned.
    Object.assign(b.cards.find((c) => c.id === idle[1]) ?? {}, { planned: { from: day(-2), to: day(3) } });
    Object.assign(b.cards.find((c) => c.id === busy[0]) ?? {}, { planned: { from: day(-6), to: day(-1) } });
    const away: Command = { kind: 'timeline', change: { do: 'plan', cards: all.map((id) => ({ id })) } };
    const back = backOf(b, away, today) ?? [];
    const send = (commands: readonly Command[]) => commands.forEach((c) => c.kind === 'timeline' && changeTimeline(b, c.change, NOW, HUMAN));
    send([away]);
    expect(all.map(planned)).toEqual([undefined, undefined, undefined]);
    // All of it as it was is refused by the board.
    expect(() => send(back)).toThrow('have passed');
    const { go, lost } = backNow(b, back, today);
    send(go);
    expect([all.map(planned), lost]).toEqual([[{ from: day(5), to: day(8) }, { from: today, to: day(3) }, undefined], busy]);
    // Nothing of it can come back: the board says so itself.
    const over: Command[] = [{ kind: 'timeline', change: { do: 'plan', cards: [{ id: busy[0] as string, from: day(-6), to: day(-1) }] } }];
    expect(backNow(b, over, today)).toEqual({ go: over, lost: [] });
  });

  it('a card is kept on the days that are seen while a date is tried', () => {
    daily();
    const [first, second] = [cards(2), cards(2)];
    const id = add('first', day(10), first);
    add('second', day(20), second);
    const moves = [{ id, from: day(10), to: day(30) }];
    plan(first[1] as string, day(8), day(9));
    const seen = withAll(b, moves, today);
    expect(daysOf(layoutOf(seen, today).get(first[0] as string))).toBe('3-3');
    expect(seen.cards.find((c) => c.id === first[1])?.planned).toEqual({ from: day(28), to: day(29) });
    expect(withAll(b, [], today)).toBe(b);
  });
});

describe('a folded milestone', () => {
  const whole = (id: string) => wholeOf(partsOf(b).get(id) ?? { open: [], accepted: [] }, forecastsOf(b, today).get(id), laid(), today);
  it('goes up to the forecast, or to a card planned further than that', () => {
    daily();
    const ids = cards(3);
    const id = add('first', day(20), ids);
    expect(whole(id)).toMatchObject({ began: undefined, ahead: { from: day(1), to: forecastsOf(b, today).get(id)?.likely }, isFar: false, isEven: false });
    plan(ids[0] as string, day(10), day(12));
    expect(whole(id).ahead).toEqual({ from: day(1), to: day(12) });
  });
  it('with its only card planned for later stands on those days', () => {
    daily();
    const ids = cards(1);
    const id = add('first', day(20), ids);
    plan(ids[0] as string, day(10), day(12));
    expect(whole(id).ahead).toEqual({ from: day(10), to: day(12) });
  });
  it('without a pace has its shared days, and says so', () => {
    const id = add('first', day(5), cards(2));
    expect(whole(id)).toMatchObject({ ahead: { from: today, to: day(5) }, isEven: true });
  });
  it('further than the count goes out of the scale; with work begun it goes on from today; with nothing left there is nothing ahead', () => {
    daily();
    const far = add('far', day(90), [...cards(1, 'build'), ...cards(FURTHEST + 1)]);
    expect(whole(far)).toMatchObject({ isFar: true, ahead: { from: today } });
    expect(whole(far).began).toBeDefined();
    const waits = add('waits', day(95), cards(1, 'verify'));
    expect(whole(waits).ahead).toBeUndefined();
    expect(whole('M-1')).toMatchObject({ ahead: undefined, ended: day(-1) });
  });
});

describe('the button that folds all', () => {
  const going = ['M-2', 'M-3'];
  it('looks only at the milestones that go on: one that is reached meanwhile does not keep it from unfolding', () => {
    expect([isAllFolded(null, going), isAllFolded(new Set(['M-1', '']), going), isAllFolded(new Set(['M-3']), going)]).toEqual([true, true, false]);
  });
  it('brings back what was unfolded, and leaves what the person has opened since', () => {
    expect([...unfoldedAgain(new Set(['', 'passed']), new Set(['M-2']), going)]).toEqual(['', 'passed', 'M-2']);
    expect([...unfoldedAgain(new Set(), new Set(['M-1']), going)]).toEqual(going);
    expect([...unfoldedAgain(null, new Set(), going)]).toEqual(going);
  });
});

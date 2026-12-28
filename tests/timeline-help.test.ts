// Whether a milestone will be ready in time, in one word; what would help it; and how what was done here is taken back. The rules of the board itself are asked, as the server asks them.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCard, emptyBoard, localIso, moveCard, updateCard, validateBoard } from '../src/domain/board';
import type { Board, Milestone } from '../src/domain/board';
import { forecastsOf } from '../src/domain/outlook';
import type { Forecast } from '../src/domain/outlook';
import { changeTimeline, dayPlus, partsOf } from '../src/domain/timeline';
import { setLangResolver } from '../src/i18n';
import { backOf } from '../src/kanban/timeline/past';
import type { Command } from '../src/kanban/timeline/past';
import { movesWith, stepsOf, verdictOf } from '../src/kanban/timeline/verdict';
import { HUMAN } from './helpers';

const now = new Date();
const today = localIso(now).slice(0, 10);
const day = (n: number) => dayPlus(today, n);
const ago = (days: number) => localIso(new Date(now.getTime() - days * 86_400_000));
const NOW = localIso(now);
const speak = (l: 'en' | 'ru') => setLangResolver(() => l);
afterEach(() => speak('en'));

let b: Board;
beforeEach(() => (b = emptyBoard()));
const milestone = (id: string) => b.timeline?.milestones.find((m) => m.id === id) as Milestone;
const add = (title: string, due: string, cards: string[] = [], more: { readonly pinned?: boolean } = {}, at = NOW) => (changeTimeline(b, { do: 'add', title, due, cards, ...more }, at, HUMAN) as Milestone).id;
/** `stage`: accepted, handed over, in work or not begun; so many days ago. */
function card(title: string, stage: 'inbox' | 'build' | 'verify' | 'release' = 'inbox', days = 0): string {
  const { id } = createCard(b, { title, criteria: [{ text: 'works', done: true }] }, ago(80), HUMAN);
  const way = { inbox: [], build: ['build'], verify: ['build', 'verify'], release: ['build', 'verify', 'release'] } as const;
  for (const to of way[stage]) moveCard(b, id, to, null, ago(days), HUMAN);
  return id;
}
/** A card accepted on every second day of the last three weeks: that is the pace. */
const pace = () => add('Before', day(-1), Array.from({ length: 11 }, (_, i) => card(`done ${i}`, 'release', 1 + i * 2)), {}, ago(40));

describe('one word', () => {
  const m: Milestone = { id: 'M-1', title: 'Shop', due: '2027-01-20', created_at: '2026-11-01T10:00:00+05:00', shifts: [] };
  const TODAY = '2026-12-28';
  const f = (likely: string | null, safe: string | null, late = false, why: Forecast['why'] = null): Forecast => ({ likely, safe, late, why });
  const word = (said: Forecast | undefined, standing: Parameters<typeof verdictOf>[1] = 'going', it = m, lead = true) => {
    const v = verdictOf(it, standing, said, TODAY, lead);
    return v && [v.text, v.tone, v.needsHelp];
  };
  it('follows from the forecast and the date', () => {
    speak('ru');
    expect(word(f('2027-01-28', '2027-02-04', true))).toEqual(['не хватает 8 дней', 'late', true]);
    expect(word(f('2027-01-22', '2027-01-30'))).toEqual(['нужно быстрее', 'strong', true]);
    expect(word(f('2027-01-18', '2027-01-25'))).toEqual(['впритык', 'strong', true]);
    expect(word(f('2027-01-18', null, false, 'far'))).toEqual(['впритык', 'strong', true]);
    expect(word(f('2027-01-10', '2027-01-20'))).toEqual(['успеваем', 'calm', false]);
    expect(word(f('2027-01-05', '2027-01-09'))).toEqual(['запас 11 дней', 'calm', false]);
    expect(word(f(null, null, false, 'young'))).toEqual(['рано судить', 'calm', false]);
    expect(word(f(null, null, true, 'far'))).toEqual(['не успеваем', 'late', true]);
    // The board looks nine weeks ahead: a date within them will not hold, of a later one nothing is known.
    expect([word(f(null, null, false, 'far')), word(f(null, null, false, 'far'), 'going', { ...m, due: '2027-06-01' })]).toEqual([['нужно быстрее', 'strong', true], ['рано судить', 'calm', false]]);
  });
  it('and from what the milestone is', () => {
    speak('ru');
    expect(word(f(null, null, false, 'handed_over'), 'handed_over')).toEqual(['ждёт только вас', 'waits', false]);
    // Whoever does not accept is not waited for.
    expect(word(f(null, null, false, 'handed_over'), 'handed_over', m, false)).toEqual(['ждёт приёмки', 'calm', false]);
    expect(word(undefined, 'going', { ...m, due: '2026-12-25' })).toEqual(['просрочена на 3 дня', 'late', true]);
    expect(word(f(null, null, false, 'paused'))).toEqual(['на паузе', 'calm', false]);
    expect([word(undefined, 'empty'), word(undefined, 'cancelled'), word(undefined, 'reached')]).toEqual([['нет карточек', 'calm', false], ['отменена', 'calm', false], null]);
    // The one who leads has a button there.
    expect([word(undefined, 'accepted'), word(undefined, 'accepted', m, false)]).toEqual([null, ['всё принято', 'calm', false]]);
  });
});

describe('what would help', () => {
  it('to accept what waits, to leave the last card for the next one, to move the date; each with its own forecast', () => {
    pace();
    const [waits, idle] = [[card('a', 'verify', 2), card('c', 'verify', 1)], [card('d'), card('e'), card('g')]];
    const id = add('Shop', day(2), [...waits, ...idle]);
    const next = add('Delivery', day(40), [card('h')]);
    const is = JSON.stringify(b);
    const steps = stepsOf(b, milestone(id), partsOf(b).get(id)!, today);
    expect(steps.map((s) => s.kind)).toEqual(['accept', 'next', 'shift']);
    expect(steps[0]?.text).toBe('Accept 2 cards that wait for you');
    expect(steps[1]).toMatchObject({ text: 'Leave "g" for the next milestone', card: idle[2], into: next });
    const before = forecastsOf(b, today).get(id)!;
    // Fewer cards are left, so the day comes nearer; another date does not change the pace.
    for (const s of steps.slice(0, 2)) expect(s.forecast!.likely! < before.likely!).toBe(true);
    expect(steps[2]).toMatchObject({ due: before.safe, forecast: { likely: before.likely, safe: before.safe, late: false }, verdict: { text: 'in time' } });
    // Nothing of it has happened.
    expect(JSON.stringify(b)).toBe(is);
  });
  it('nothing is proposed that is not there', () => {
    pace();
    const id = add('Shop', day(60), [card('a')]);
    expect(stepsOf(b, milestone(id), partsOf(b).get(id)!, today)).toEqual([]);
  });
  it('a date somebody counts on does not travel with another one', () => {
    const [a, pinned, last] = [add('Shop', day(5)), add('Delivery', day(9), [], { pinned: true }), add('Opening', day(12))];
    expect(movesWith(b, milestone(a), day(8)).map((x) => [x.id, x.to])).toEqual([[a, day(8)], [last, day(15)]]);
    expect(movesWith(b, milestone(a), day(3)).map((x) => x.id)).toEqual([a]);
    expect(milestone(pinned).due).toBe(day(9));
  });
});

describe('taken back', () => {
  const run = (c: Command): Milestone | null =>
    c.kind === 'timeline' ? changeTimeline(b, c.change, NOW, HUMAN) : (c.kind === 'card' ? updateCard(b, c.id, c.patch, NOW, HUMAN) : moveCard(b, c.id, c.stage, c.before, NOW, HUMAN), null);
  /** What the person sees: not when it was written, and not that it was moved there and back. */
  const seen = () => ({
    cards: b.cards.map(({ id, title, stage, milestone: of = null, planned = null }) => ({ id, title, stage, of, planned })),
    milestones: (b.timeline?.milestones ?? []).map(({ id, title, due, pinned, cancelled, reached }) => ({ id, title, due, isPinned: pinned !== undefined, cancelled: cancelled?.reason, reached: reached?.on })),
  });
  const thereAndBack = (c: Command) => {
    const [was, before] = [structuredClone(b), seen()];
    const made = run(c);
    expect(seen()).not.toEqual(before);
    const back = backOf(was, c, today, made?.id);
    expect(back).not.toBeNull();
    back?.forEach(run);
    expect(seen()).toEqual(before);
    expect(validateBoard(b)).toEqual([]);
  };
  let cards: string[];
  beforeEach(() => {
    cards = ['a', 'c', 'd', 'e'].map((title) => card(title));
    add('Shop', day(10), cards.slice(0, 2));
    add('Delivery', day(20), cards.slice(2, 3));
    changeTimeline(b, { do: 'plan', cards: [{ id: cards[0]!, from: day(2), to: day(4) }, { id: cards[2]!, from: day(12), to: day(15) }] }, NOW, HUMAN);
  });
  const change = (what: Extract<Command, { kind: 'timeline' }>['change']): Command => ({ kind: 'timeline', change: what });

  it('a move with all that went along, also when the days of a card had to stop at today', () => {
    thereAndBack(change({ do: 'shift', moves: [{ id: 'M-1', from: day(10), to: day(17) }, { id: 'M-2', from: day(20), to: day(27) }] }));
    thereAndBack(change({ do: 'shift', moves: [{ id: 'M-1', from: day(10), to: day(3) }] }));
  });
  it('planned days, new ones and changed ones', () => {
    thereAndBack(change({ do: 'plan', cards: [{ id: cards[0]!, from: day(5), to: day(9) }, { id: cards[1]!, from: day(1), to: day(1) }] }));
    thereAndBack(change({ do: 'plan', cards: [{ id: cards[0]! }] }));
  });
  it('a new milestone, a name, a pin, a cancelled one', () => {
    thereAndBack(change({ do: 'add', title: 'Opening', due: day(30) }));
    thereAndBack(change({ do: 'edit', id: 'M-1', title: 'Payment' }));
    thereAndBack(change({ do: 'edit', id: 'M-1', pinned: true }));
    thereAndBack(change({ do: 'cancel', id: 'M-2', reason: 'Not needed' }));
  });
  it('cards that were chosen: each goes back to where it was', () => {
    thereAndBack(change({ do: 'edit', id: 'M-1', add: [cards[2]!, cards[3]!], take: [cards[0]!] }));
  });
  it('a card: its name, its milestone, its turn', () => {
    thereAndBack({ kind: 'card', id: cards[0]!, patch: { title: 'Pay by card' } });
    thereAndBack({ kind: 'card', id: cards[3]!, patch: { milestone: 'M-1' } });
    thereAndBack({ kind: 'place', id: cards[0]!, stage: 'inbox', before: null });
    thereAndBack({ kind: 'place', id: cards[3]!, stage: 'inbox', before: cards[1]! });
  });
  it('what somebody was told, and what cannot come back as it was, no button wipes', () => {
    changeTimeline(b, { do: 'edit', id: 'M-1', pinned: true }, NOW, HUMAN);
    for (const c of [
      change({ do: 'shift', moves: [{ id: 'M-1', from: day(10), to: day(12) }], cause: 'client' }),
      change({ do: 'shift', moves: [{ id: 'M-2', from: day(20), to: day(22) }], cause: 'more_work' }),
      change({ do: 'explain', id: 'M-2', cause: 'client' }),
      change({ do: 'edit', id: 'M-1', pinned: false }),
      change({ do: 'remove', id: 'M-2' }),
      change({ do: 'pause', reason: 'Holidays', from: day(1) }),
    ]) expect(backOf(b, c, today)).toBeNull();
    for (const to of ['build', 'verify', 'release'] as const) moveCard(b, cards[2]!, to, null, NOW, HUMAN);
    changeTimeline(b, { do: 'reach', id: 'M-2' }, NOW, HUMAN);
    // It would be reached today once more, and not on its own day.
    expect(backOf(b, change({ do: 'reopen', id: 'M-2' }), today)).toBeNull();
  });
});

// The scale of the timeline: which days are on it, where they stand, what is written over them; and which rows are shown under it. No browser is needed for that.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { askQuestion, createCard, emptyBoard, localIso, moveCard } from '../src/domain/board';
import type { Board, Milestone } from '../src/domain/board';
import { changeTimeline, dayPlus, daysTo } from '../src/domain/timeline';
import type { Stretch } from '../src/domain/timeline';
import { setLangResolver } from '../src/i18n';
import { daysInTurn, factsOf, firstOpen, foldedOf, neighbours, placeInColumn, planOf } from '../src/kanban/timeline/plan';
import { barsOf, dayAt, labelsOf, rangeOf, sideOf, spanOf, stillHolds, ticksOf, viewsOf, widthOf, xOf } from '../src/kanban/timeline/scale';
import type { Axis, Label, Range } from '../src/kanban/timeline/scale';
import { AGENT, HUMAN } from './helpers';

const today = '2026-12-27';
const speak = (l: 'en' | 'ru') => setLangResolver(() => l);
afterEach(() => speak('en'));

const lastOf = (r: Range) => dayPlus(r.first, r.days - 1);
const axis = (px: number, first = '2026-11-01', days = 140): Axis => ({ first, days, px });

describe('the days of the scale', () => {
  it('eight days before the earliest one, and ten after the last one', () => {
    const r = rangeOf(['2026-11-13', '2027-02-19', '2026-12-11'], today);
    expect([r.first, lastOf(r)]).toEqual(['2026-11-05', '2027-03-01']);
  });

  it('today is always on it, and six weeks ahead are the least', () => {
    const none = rangeOf([], today);
    expect([none.first, lastOf(none)]).toEqual(['2026-12-19', '2027-02-17']);
    const ahead = rangeOf(['2027-06-10'], today);
    expect([ahead.first, lastOf(ahead)]).toEqual(['2026-12-19', '2027-06-20']);
    const behind = rangeOf(['2026-03-05'], today);
    expect([behind.first, lastOf(behind)]).toEqual(['2026-02-25', '2027-02-17']);
  });

  it('a date somebody has spoiled by hand neither stretches nor breaks it', () => {
    const good = rangeOf(['2027-02-19'], today);
    expect(rangeOf(['2027-02-19', '9999-12-31', '0001-01-01', '2026-13-45', 'soon'], today)).toEqual(good);
    // The furthest date the board takes is on it.
    expect(daysTo(today, lastOf(rangeOf(['2036-12-27'], today)))).toBe(3653 + 10);
  });

  it('stays as it is after a small move, and is counted anew when something is out of it or it is half empty', () => {
    const was = rangeOf(['2026-11-13', '2027-02-19'], today);
    const after = (...days: string[]) => stillHolds(was, rangeOf(days, today));
    expect(after('2026-11-13', '2027-02-19')).toBe(true);
    expect([after('2026-11-13', '2027-02-26'), after('2026-11-13', '2027-02-27')]).toEqual([true, false]); // three days are left after the last date, or less
    expect(after('2026-11-13', '2027-02-01')).toBe(true);
    expect(after('2026-10-30', '2027-02-19')).toBe(false);
    expect(after('2026-12-30')).toBe(false);
  });
});

describe('how the scale is looked at', () => {
  const plan = rangeOf(['2026-11-13', '2027-02-19'], today);
  const now = daysTo('1970-01-01', today) + 0.5;
  it('at first today stands at a fifth of the window, and all that is ahead is in it', () => {
    for (const wide of [560, 840, 1400]) {
      const { home } = viewsOf(plan, today, wide, []);
      expect(((now - home.left) * home.px) / wide).toBeCloseTo(0.2, 6);
      expect(home.left + wide / home.px).toBeGreaterThanOrEqual(daysTo('1970-01-01', '2027-02-19') + 1);
    }
    // Of a near plan the days do not become as wide as a hand.
    expect(viewsOf(rangeOf([], today), today, 3000, []).home.px).toBe(24);
  });
  it('the whole plan is from its first day to its last one', () => {
    const { whole } = viewsOf(plan, today, 840, []);
    expect([whole.left, whole.left + 840 / whole.px]).toEqual([daysTo('1970-01-01', plan.first), daysTo('1970-01-01', dayPlus(plan.first, plan.days))]);
  });
  it('there are days to go to on both sides: back to the first work, ahead for a new milestone', () => {
    const { room, least, most, home, whole } = viewsOf(plan, today, 840, ['2026-08-03', '0001-01-01']);
    expect(room.first).toBe('2026-08-01');
    expect(daysTo('2027-02-19', lastOf(room))).toBeGreaterThanOrEqual(120);
    expect(room.days * least).toBeGreaterThanOrEqual(840);
    for (const px of [home.px, whole.px]) expect(px >= least && px <= most).toBe(true);
  });
});

describe('places', () => {
  it('a node stands in the middle of its day, and the same place is the same day again', () => {
    for (const px of [0.4, 2.7, 4.5, 11, 40]) {
      const a = axis(px);
      for (const day of ['2026-11-01', '2026-12-27', '2027-02-28', '2027-03-01']) if (px > 2) expect(dayAt(a, xOf(a, day))).toBe(day);
    }
    expect([xOf(axis(10), '2026-11-01'), xOf(axis(10), '2026-11-02')]).toEqual([5, 15]);
    expect(dayAt(axis(10), -1)).toBe('2026-10-31');
  });

  it('a pause takes its first day and its last one', () => {
    expect(spanOf(axis(10), '2026-11-03', '2026-11-04')).toEqual({ x: 20, wide: 20 });
  });
});

describe('the bar of a card', () => {
  const at = (day: string, hour = 12) => new Date(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8)), hour).toISOString();
  const s = (stage: Stretch['stage'], from: string, to: string | null): Stretch => ({ stage, from, to });
  const now = xOf(axis(10), today);

  it('work and waiting follow each other with a pixel between them; stages of work are one piece', () => {
    const [a, b, c, d] = [at('2026-11-02'), at('2026-11-04'), at('2026-11-06'), at('2026-11-09')];
    expect(barsOf(axis(10), [s('design', a, b), s('build', b, c), s('verify', c, d)], now)).toEqual([
      { x: 15, wide: 39, waits: false },
      { x: 55, wide: 29, waits: true },
    ]);
  });

  it('a card that lay in Inbox in between has a gap', () => {
    const bars = barsOf(axis(10), [s('build', at('2026-11-02'), at('2026-11-04')), s('build', at('2026-11-08'), at('2026-11-10'))], now);
    expect(bars.map((b) => b.x)).toEqual([15, 75]);
  });

  it('what goes on ends at the line of today, and what has only begun is seen', () => {
    const [open] = barsOf(axis(10), [s('build', at('2026-12-20'), null)], now);
    expect((open?.x ?? 0) + (open?.wide ?? 0)).toBe(now - 1);
    for (const hour of [1, 12, 23]) {
      const [bar] = barsOf(axis(10), [s('verify', at(today, hour), null)], now);
      expect(bar?.wide).toBeGreaterThanOrEqual(3);
      expect((bar?.x ?? 0) + (bar?.wide ?? 0)).toBeLessThanOrEqual(now);
    }
  });
});

describe('what is written over the scale', () => {
  const SIZE = widthOf('сегодня') + 12;
  /** Two lines, and nothing in one of them runs into another. */
  const overlaps = (labels: readonly Label[]) =>
    (['month', 'day'] as const).flatMap((kind) => labels.filter((l) => l.kind === kind).filter((l, i, line) => i > 0 && (line[i - 1]?.x ?? 0) + widthOf(line[i - 1]?.text ?? '') > l.x).map((l) => l.text));
  const written = (a: Axis, from = 0, wide = Math.round(a.days * a.px)) => {
    const ticks = ticksOf(a, from, wide).map((k) => ({ ...k, x: k.x - from }));
    return labelsOf(ticks, xOf(a, today) - from, SIZE, wide);
  };
  const months = (labels: readonly Label[]) => labels.filter((l) => l.kind === 'month').map((l) => l.text);

  it('months with the year where it changes, shorter ones where there is no room', () => {
    speak('ru');
    expect(months(written(axis(4.6)))).toEqual(['Ноябрь', 'Декабрь', 'Январь 2027', 'Февраль', 'Март']);
    expect(months(written(axis(1.4)))).toEqual(['Нояб', 'Дек', '2027', 'Февр']);
    speak('en');
    expect(months(written(axis(4.6)))).toEqual(['November', 'December', 'January 2027', 'February', 'March']);
  });

  it('close up there are Mondays too, closer every day, and far away only quarters or years', () => {
    speak('ru');
    const days = (px: number) => ticksOf(axis(px), 0, 900).filter((k) => k.kind === 'day').map((k) => k.names[0]);
    expect(days(12).slice(0, 5)).toEqual(['2', '9', '16', '23', '30']);
    expect(days(30).slice(0, 5)).toEqual(['1', '2', '3', '4', '5']);
    expect(days(4.4)).toEqual([]);
    expect(ticksOf(axis(0.5, '2026-11-01', 1200), 0, 600).map((k) => k.names[0])).toEqual(['Октябрь', 'Январь 2027', 'Апрель', 'Июль', 'Октябрь', 'Январь 2028', 'Апрель', 'Июль', 'Октябрь', 'Январь 2029', 'Апрель', 'Июль', 'Октябрь', 'Январь 2030']);
    expect(ticksOf(axis(0.17, '2026-11-01', 3700), 0, 600).map((k) => k.names[0]).slice(0, 3)).toEqual(['2026', '2027', '2028']);
  });

  it('all months have a name, or all quarters, or all years: there are no holes between them', () => {
    for (const l of ['ru', 'en'] as const) {
      speak(l);
      // From twenty years in a narrow window.
      for (let px = 0.036; px < 14; px *= 1.03) {
        const a = axis(px, '2028-01-01', Math.ceil(900 / px));
        const ticks = ticksOf(a, 0, 900);
        const named = labelsOf(ticks, xOf(a, today), SIZE, 900).filter((x) => x.kind === 'month').map((x) => x.x);
        // The last one may begin too near to the edge.
        const missing = ticks.filter((k) => k.kind === 'month' && k.x >= 0).slice(0, -1).filter((k) => !named.includes(k.x + 6));
        expect(missing, `${px} px a day`).toEqual([]);
      }
    }
  });

  it('the month the window begins in keeps its name', () => {
    speak('ru');
    const a = axis(20);
    expect(written(a, xOf(a, '2026-12-10'), 600)[0]).toMatchObject({ x: 6, text: 'Декабрь', kind: 'month' });
  });

  it('nothing is written over anything else nor over the word of today, at any closeness and in any part of the scale', () => {
    for (const l of ['ru', 'en'] as const) {
      speak(l);
      for (const px of [0.17, 0.5, 1.2, 1.9, 2.7, 4.5, 7.9, 8, 10, 15, 23, 40, 64]) {
        const a = axis(px, '2026-11-01', 400);
        for (const from of [0, 13, 170, 555, 1200]) for (const wide of [240, 420, 900]) {
          const [labels, now] = [written(a, from, wide), xOf(a, today) - from];
          expect(overlaps(labels), `${px} px a day from ${from}, ${wide} wide`).toEqual([]);
          expect(labels.every((x) => x.x >= 0 && x.x + widthOf(x.text) <= wide)).toBe(true);
          expect(labels.filter((x) => x.kind === 'day' && x.x < now + SIZE / 2 && x.x + widthOf(x.text) > now - SIZE / 2)).toEqual([]);
        }
      }
    }
  });
});

describe('the side of a date', () => {
  it('right, unless that side is taken more than the left one', () => {
    const edge = { from: 600, to: Infinity, cost: 4 };
    expect(sideOf(300, 60, [edge])).toBe('right');
    expect(sideOf(560, 60, [edge])).toBe('left');
    expect(sideOf(300, 60, [edge, { from: 320, to: 350, cost: 2 }])).toBe('left');
    // Both sides are taken: the cheaper one.
    expect(sideOf(300, 60, [{ from: 320, to: 350, cost: 2 }, { from: 250, to: 251, cost: 1 }])).toBe('left');
    expect(sideOf(30, 60, [{ from: -Infinity, to: 0, cost: 4 }, { from: 40, to: 50, cost: 2 }])).toBe('right');
  });
});

describe('the rows under the scale', () => {
  const now = new Date();
  const day = (n: number) => dayPlus(localIso(now).slice(0, 10), n);
  const ago = (days: number) => localIso(new Date(now.getTime() - days * 86_400_000));
  let b: Board;
  const add = (title: string, due: string, cards: string[] = []) => changeTimeline(b, { do: 'add', title, due, cards }, ago(90), HUMAN) as Milestone;
  /** A card that came to its stage so many days ago. */
  const make = (title: string, stage: 'inbox' | 'build' | 'verify' | 'release', days = 0) => {
    const { id } = createCard(b, { title, criteria: [{ text: 'works', done: true }] }, ago(80), HUMAN);
    const way = { inbox: [], build: ['build'], verify: ['build', 'verify'], release: ['build', 'verify', 'release'] } as const;
    way[stage].forEach((s, i) => moveCard(b, id, s, null, ago(days + way[stage].length - 1 - i), HUMAN));
    return id;
  };
  const titles = (stops: ReturnType<typeof planOf>['all']) => stops.map((s) => s.m.title);
  beforeEach(() => (b = emptyBoard()));

  it('reached ones are one row, cancelled ones another, and one that is overdue is hidden in neither', () => {
    for (const n of [60, 20]) changeTimeline(b, { do: 'reach', id: add(`reached ${n}`, day(-n)).id }, ago(n), HUMAN);
    add('next', day(10));
    add('overdue', day(-45));
    changeTimeline(b, { do: 'cancel', id: add('cancelled', day(-70)).id, reason: 'no need' }, ago(5), HUMAN);
    const plan = planOf(b, null);
    expect([plan.passed, plan.stops, plan.off].map(titles)).toEqual([['reached 60', 'reached 20'], ['overdue', 'next'], ['cancelled']]);
    expect(titles(plan.all)).toEqual(['reached 60', 'overdue', 'reached 20', 'next', 'cancelled']);
    // Whoever searches wants to see what was found.
    const found = planOf(b, () => true);
    expect([titles(found.passed), titles(found.off), titles(found.stops)]).toEqual([[], [], titles(plan.all)]);
  });

  it('cards stand in the order in which they were accepted, and then in the one they will be; the nearest milestone with cards is unfolded', () => {
    const [second, first, idle, waits, early, late] = [make('second', 'inbox'), make('first', 'build', 2), make('idle', 'inbox'), make('waits', 'verify', 1), make('early', 'release', 20), make('late', 'release', 4)];
    const loose = [make('loose, not begun', 'inbox'), make('loose', 'build', 1)];
    make('accepted, in no milestone', 'release', 3);
    add('empty', day(3));
    const { id } = add('first', day(5), [second, first, idle, late, early, waits]);
    const plan = planOf(b, null);
    expect(plan.all[1]?.cards.map((c) => c.id)).toEqual([early, late, waits, first, second, idle]);
    expect(plan.loose.map((c) => c.id)).toEqual(loose.reverse());
    expect(firstOpen(plan)).toBe(id);
  });

  it('a card changes its turn among those of its stage, and the board has the same order', () => {
    const [a, x, c, d] = [make('a', 'inbox'), make('of another milestone', 'inbox'), make('c', 'inbox'), make('d', 'build', 1)] as [string, string, string, string];
    add('first', day(5), [a, c, d]);
    const queue = () => planOf(b, null).all[0]!.cards;
    const card = (id: string) => b.cards.find((k) => k.id === id)!;
    const others = (id: string) => queue().filter((k) => k.id !== id);
    expect(queue().map((k) => k.id)).toEqual([d, a, c]);
    // c before a: before a on the board too, and the card of the other milestone stays between nobody.
    expect(placeInColumn(b, others(c), card(c), 1)).toBe(a);
    // Where it stands already nothing has to change, and neither when it would pass a card of another stage.
    expect([placeInColumn(b, others(c), card(c), 2), placeInColumn(b, others(d), card(d), 2), placeInColumn(b, others(a), card(a), 0)]).toEqual([undefined, undefined, undefined]);
    expect(placeInColumn(b, others(a), card(a), 2)).toBe(null);
    moveCard(b, a, 'inbox', null, localIso(now), HUMAN);
    expect([queue().map((k) => k.id), b.cards.filter((k) => k.stage === 'inbox').map((k) => k.id)]).toEqual([[d, c, a], [x, c, a]]);
    expect(neighbours(queue(), card(c))).toEqual({ before: undefined, after: card(a) });
    expect(neighbours(queue(), card(d))).toEqual({ before: undefined, after: undefined });
  });

  it('cards that have not begun stand one after another up to the date, after what is in work', () => {
    const [one, two, busy] = [make('one', 'inbox'), make('two', 'inbox'), make('busy', 'build', 1)] as [string, string, string];
    add('first', day(9), [one, two, busy]);
    const turn = () => daysInTurn(planOf(b, null).all[0]!, day(0));
    expect(turn()).toEqual([{ id: one, from: day(0), to: day(4) }, { id: two, from: day(5), to: day(9) }]);
    b.cards.find((k) => k.id === busy)!.planned = { from: day(0), to: day(3) };
    expect(turn()).toEqual([{ id: one, from: day(4), to: day(6) }, { id: two, from: day(7), to: day(9) }]);
    // No days are left: a day each, and it is seen that the last one ends too late.
    b.cards.find((k) => k.id === busy)!.planned = { from: day(0), to: day(9) };
    expect(turn()).toEqual([{ id: one, from: day(10), to: day(10) }, { id: two, from: day(11), to: day(11) }]);
  });

  it('a search leaves the milestones it has found, and those with cards it has found', () => {
    const [one, two, three] = [make('one', 'inbox'), make('two', 'inbox'), make('three', 'inbox')];
    const [a, c] = [add('by its card', day(5), [one, two]), add('by its title', day(6), [])];
    add('not found', day(7), [three]);
    const plan = planOf(b, (id) => [two, c.id].includes(id));
    expect(plan.all.map((s) => [s.m.id, s.cards.map((x) => x.id)])).toEqual([[a.id, [two]], [c.id, []]]);
    // How many cards a milestone has does not depend on what is searched for.
    expect(plan.all[0]?.parts.open.length).toBe(2);
  });

  it('accepted cards are one row where there are many cards and many accepted ones', () => {
    for (let i = 0; i < 16; i++) make(`card ${i}`, 'inbox');
    const [accepted, rest] = [b.cards.slice(0, 6), b.cards.slice(6)];
    for (const card of accepted) card.stage = 'release';
    expect(foldedOf(b.cards)).toEqual({ accepted, rest });
    expect(foldedOf(b.cards.slice(1))).toEqual({ accepted: [], rest: b.cards.slice(1) }); // 15 cards
    accepted[0]!.stage = 'build';
    expect(foldedOf(b.cards).accepted).toEqual([]); // 5 accepted
  });

  it('says what waits for the human and what stands still, and nothing when there is nothing', () => {
    const facts = (lead = true, held: string[] = []) => factsOf(planOf(b, null).all[0]!, lead, (id) => held.includes(id));
    const [still, asked] = [make('still', 'build', 4), make('asked', 'build', 6)];
    const { id } = add('first', day(5), [make('waits', 'verify', 2), still, asked, make('moves', 'build', 1), make('idle', 'inbox')]);
    expect(facts()).toEqual({ waits: 'waiting for you: 1, the longest for 2 days', still: 'no movement for more than 3 days: 2' });
    askQuestion(b, asked, { question: 'Which bank?', options: ['The first', 'The second'] }, ago(5), AGENT);
    speak('ru');
    expect(facts()).toEqual({ waits: 'ждут вас: 2, дольше всех 5 дней', still: 'без движения больше 3 дней: 1' });
    expect(facts(false, [still])).toEqual({ waits: 'ждут решения: 2, дольше всех 5 дней', still: '' });
    changeTimeline(b, { do: 'cancel', id, reason: 'no need' }, localIso(now), HUMAN);
    expect(facts()).toEqual({ waits: '', still: '' });
  });

  it('a milestone that was reached and has work again says so, and is not folded away with the others', () => {
    const [done, back] = [make('done', 'release', 60), make('back', 'release', 60)];
    for (const n of [60, 50]) changeTimeline(b, { do: 'reach', id: add(`reached ${n}`, day(-n), n === 60 ? [done, back] : []).id }, ago(n), HUMAN);
    expect(titles(planOf(b, null).passed)).toEqual(['reached 60', 'reached 50']);
    const card = b.cards.find((c) => c.id === back)!;
    card.stage = 'build';
    const plan = planOf(b, null);
    expect([titles(plan.passed), titles(plan.stops)]).toEqual([['reached 50'], ['reached 60']]);
    const facts = () => factsOf(planOf(b, null).all[0]!, true, () => false);
    expect(facts()).toEqual({ waits: '', still: 'sent back: 1' });
    card.stage = 'verify';
    card.history.push({ from: 'build', to: 'verify', at: ago(2) });
    expect(facts()).toEqual({ waits: 'waiting for you: 1, the longest for 2 days', still: 'sent back: 1' });
    card.stage = 'release';
    expect(facts()).toEqual({ waits: '', still: '' });
  });

  it('a moment written by hand that nobody can read breaks nothing', () => {
    const [waits, asked] = [make('waits', 'verify', 2), make('asked', 'build', 3)];
    add('first', day(5), [waits, asked]);
    askQuestion(b, asked, { question: 'Which bank?', options: ['The first', 'The second'] }, ago(3), AGENT);
    for (const card of b.cards) for (const h of card.history) h.at = '18.12.2026';
    const plan = planOf(b, null);
    expect(plan.all[0]?.cards.map((c) => c.id)).toEqual([waits, asked]);
    expect(factsOf(plan.all[0]!, true, () => false).waits).toBe('waiting for you: 2, the longest for 3 days');
  });
});

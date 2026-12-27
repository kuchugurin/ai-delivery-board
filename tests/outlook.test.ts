// The forecast of the timeline: known answers, the edges, and the same by throwing dice.
import { describe, expect, it } from 'vitest';
import { FURTHEST, OLD_ENOUGH, isLate, outlookOf } from '../src/domain/outlook';
import type { NoDay, Outlook } from '../src/domain/outlook';

const TODAY = '2026-12-27';
const back = (n: number, from = TODAY): string => new Date(Date.parse(`${from}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
/** counts[0] is yesterday, counts[1] the day before... and one card 40 days ago, so that the board is not young. */
const days = (counts: number[], from = TODAY): string[] => [...counts.flatMap((n, i) => Array<string>(n).fill(back(i + 1, from))), back(40, from)];
const said = (accepted: string[], open: number[], today = TODAY): string => outlookOf(accepted, today, open).map((o) => `${o.likely}/${o.safe}/${o.why}`).join(' ');
const why = (accepted: string[], open = [2]): NoDay | null => outlookOf(accepted, TODAY, open)[0].why;
/** The first day on which 1-(1-p)^d reaches the chance. */
const firstDay = (p: number, chance: number): number => Math.ceil(Math.log(1 - chance) / Math.log(1 - p));

describe('when so many cards will be accepted', () => {
  it('one card a day, every day: there is no chance in it', () => expect(said(days(Array(21).fill(1)), [3, 4, 1])).toBe('3/3/null 7/7/null 8/8/null'));
  it('two cards a day: 3 cards take 2 days', () => expect(said(days(Array(21).fill(2)), [3])).toBe('2/2/null'));
  it('3 days of 21, each is enough: 1-(6/7)^d reaches 1/2 on day 5 and 9/10 on day 15', () => {
    expect([firstDay(1 / 7, 0.5), firstDay(1 / 7, 0.9)]).toEqual([5, 15]);
    expect(said(days([0, 5, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0, 5]), [1])).toBe('5/15/null');
  });
  it('a young board, one card every second day of 14: 1 card 1/4, 2 cards 3/7; a half that comes out exactly is a half', () => {
    expect(said([1, 3, 5, 7, 9, 11, 13, 15].map((n) => back(n)), [1, 1])).toBe('1/4/null 3/7/null');
  });
  it('a burst: 27 cards in one day and two single ones; 20 cards wait for the next burst, 1-(20/21)^d', () => {
    expect([firstDay(1 / 21, 0.5), firstDay(1 / 21, 0.9)]).toEqual([15, 48]);
    expect(said(days([0, 27, 0, 0, 1, 0, 0, 0, 1]), [20])).toBe('15/48/null');
  });
  it('13 days since the first acceptance is young, 14 is not', () => {
    const a = (n: number) => [back(n), back(1), back(3), back(5)];
    expect([why(a(OLD_ENOUGH - 1)), why(a(OLD_ENOUGH)), why([])]).toEqual(['young', null, 'young']);
  });
  it('one evening with 27 cards is not a pace, nor are two; three are', () => {
    expect([why(days([0, 27])), why(days([0, 27, 1])), why(days([0, 27, 1, 1]))]).toEqual(['few', 'few', null]);
  });
  it('three weeks of silence: nothing is said', () => expect(why([22, 23, 24, 50].map((n) => back(n)))).toBe('few'));
  it('the day of the first acceptance does not make the pace', () => expect(why([16, 4, 2].map((n) => back(n)))).toBe('few'));
  it('today, and a day that has not come (another zone), do not make the pace', () => {
    const a = days([1, 0, 2, 0, 0, 3, 0, 1]);
    expect(outlookOf([...a, TODAY, TODAY, back(-1)], TODAY, [4, 4])).toEqual(outlookOf(a, TODAY, [4, 4]));
  });
  it('too far: no day; the likely one may be there without the safe one', () => {
    const slow = days([1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1]);
    expect(said(slow, [30])).toBe('null/null/far');
    const [x] = outlookOf(slow, TODAY, [7]);
    expect(x.likely !== null && x.likely < FURTHEST && x.safe === null && x.why === 'far').toBe(true);
  });
  it('63 days ahead is still said, 64 is not; a day that is no day is passed over', () => {
    expect(said(days(Array(21).fill(1)), [63, 1])).toBe('63/63/null null/null/far');
    expect(said([...days(Array(21).fill(1)), '', 'yesterday'], [3])).toBe('3/3/null');
  });
  it('nothing open: no day, and the next one is counted as if it were not there', () => {
    const a = days([1, 0, 2, 0, 0, 3, 0, 1]);
    const x = outlookOf(a, TODAY, [0, 4, 0, 2]);
    expect([x[0].why, x[2].why]).toEqual(['nothing_open', 'nothing_open']);
    expect([x[1], x[3]]).toEqual(outlookOf(a, TODAY, [4, 2]));
    expect(outlookOf(a, TODAY, [])).toEqual([]);
  });
  it('over the new year and a leap day', () => {
    for (const t of ['2028-03-05', '2027-01-05']) expect(said(days(Array(21).fill(1), t), [10], t)).toBe('10/10/null');
  });
  it('late: only when twice the pace does not make it', () => {
    const o = (likely: number | null, no: NoDay | null = null): Outlook => ({ likely, safe: null, why: no });
    expect([isLate(o(20), 9), isLate(o(21), 9), isLate(o(2), 0), isLate(o(3), 0), isLate(o(1), -1)]).toEqual([false, true, false, true, true]);
    expect([isLate(o(null, 'far'), 30), isLate(o(null, 'far'), 31), isLate(o(null, 'few'), 5)]).toEqual([true, false, false]);
  });
});

const dice = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
describe('against chance', () => {
  it('the same as by dice, on 100 made-up boards, 20000 throws each', () => {
    const r = dice(3);
    let checked = 0;
    for (let b = 0; b < 100; b++) {
      const share = 0.15 + r() * 0.7;
      const counts = Array.from({ length: 21 }, () => (r() < share ? 1 + Math.floor(r() * 6) : 0));
      const open = [1 + Math.floor(r() * 6), Math.floor(r() * 8), 1 + Math.floor(r() * 9)];
      const got = outlookOf(days(counts), TODAY, open);
      if (got[0].why === 'few') continue;
      const need = open.map((_, i) => open.slice(0, i + 1).reduce((x, y) => x + y, 0));
      const by = need.map(() => Array<number>(FURTHEST + 2).fill(0));
      const N = 20_000;
      for (let n = 0; n < N; n++) for (let have = 0, d = 0, i = 0; i < need.length && d <= FURTHEST;) { d++; have += counts[Math.floor(r() * 21)]; while (i < need.length && have >= need[i]) by[i++][Math.min(d, FURTHEST + 1)]++; }
      got.forEach((x, i) => {
        if (x.why === 'nothing_open') return;
        const chance = (d: number) => by[i].slice(0, d + 1).reduce((a, c) => a + c, 0) / N;
        for (const [d, p] of [[x.likely, 0.5], [x.safe, 0.9]] as const) {
          if (d === null) { expect(chance(FURTHEST) < p + 0.015).toBe(true); continue; }
          expect(chance(d) > p - 0.015 && chance(d - 1) < p + 0.015, `board ${b}, day ${d}: ${chance(d - 1)}, ${chance(d)}`).toBe(true);
          checked++;
        }
      });
    }
    expect(checked > 250, String(checked)).toBe(true);
  });
  it('more open cards never bring the day nearer, more accepted ones never put it off, the order does not matter', () => {
    const r = dice(8);
    const v = ([x]: Outlook[]) => [x.likely ?? 999, x.safe ?? 999];
    for (let b = 0; b < 200; b++) {
      const counts = Array.from({ length: 21 }, () => (r() < 0.4 ? 1 + Math.floor(r() * 4) : 0));
      const k = 1 + Math.floor(r() * 15);
      const base = outlookOf(days(counts), TODAY, [k]);
      if (base[0].why === 'few') continue;
      const [l, s] = v(base), [l1, s1] = v(outlookOf(days(counts), TODAY, [k + 1]));
      const one = counts.findIndex((n) => n > 0);
      const [l2, s2] = v(outlookOf(days(counts.map((n, i) => (i === one ? n + 1 : n))), TODAY, [k]));
      expect(l1 >= l && s1 >= s && s >= l && l2 <= l && s2 <= s).toBe(true);
      expect(outlookOf(days(counts).reverse(), TODAY, [k])).toEqual(base);
    }
  });
  it('500 cards are counted at once', () => {
    const t = performance.now();
    outlookOf(days(Array.from({ length: 21 }, (_, i) => i % 3)), TODAY, [100, 100, 100, 100, 100]);
    expect(performance.now() - t < 150).toBe(true);
  });
});

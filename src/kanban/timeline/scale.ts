// The geometry of the timeline: which days are on the scale, where a day stands, what is written over it, on which side of its node a date goes. Pure: no DOM and no clock.
// A place is a whole pixel from the left edge of the first day, whichever part of the scale the window shows.
import { LIMITS, localIso } from '../../domain/board.ts';
import { dayPlus, daysTo, waitsForHuman } from '../../domain/timeline.ts';
import type { Stretch } from '../../domain/timeline.ts';
import { locale } from '../../i18n/index.ts';

// ---------------------------------------------------------------------------------------------- the days of the scale

/** So many days from the first one. */
export interface Range {
  readonly first: string;
  readonly days: number;
}
/** The days, and how many pixels each of them takes. */
export interface Axis extends Range {
  readonly px: number;
}

/** Empty days after the last date: a milestone is moved later more often than earlier. */
const AFTER = 21;
/** A date further from today than this was not put here by a human: it is not on the scale, and the others do not shrink because of it. */
const FURTHEST = LIMITS.yearsAhead * 366;

const monthOf = (day: string): string => `${day.slice(0, 7)}-01`;
const monthPlus = (day: string, n: number): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);

/** From the first of the month of the earliest day that is shown to three weeks after the last one, and two months at least. */
export function rangeOf(shown: readonly string[], today: string): Range {
  const near = [today, ...shown.filter((day) => Math.abs(daysTo(today, day)) <= FURTHEST)].sort();
  const first = monthOf(near[0] as string);
  return { first, days: Math.max(daysTo(first, near.at(-1) as string) + AFTER + 1, daysTo(first, monthPlus(first, 2))) };
}

/**
 * Whether the scale can stay as it is after a date has moved: all that has to be on it is there, with a week to spare, and it is not half empty. A scale that is
 * drawn anew after every drop takes the node from under the hand.
 */
export const stillHolds = (range: Range, wanted: Range): boolean =>
  range.first <= wanted.first && daysTo(dayPlus(wanted.first, wanted.days), dayPlus(range.first, range.days)) >= 7 - AFTER && range.days <= wanted.days * 1.5;

// ---------------------------------------------------------------------------------------------- places

const startOf = (axis: Axis, day: string): number => Math.round(daysTo(axis.first, day) * axis.px);
/** The middle of a day: there its node stands. */
export const xOf = (axis: Axis, day: string): number => Math.round((daysTo(axis.first, day) + 0.5) * axis.px);
export const dayAt = (axis: Axis, x: number): string => dayPlus(axis.first, Math.floor(x / axis.px));
/** Whole days: from the first moment of the one to the last moment of the other. */
export const spanOf = (axis: Axis, from: string, to: string): { readonly x: number; readonly wide: number } => {
  const x = startOf(axis, from);
  return { x, wide: startOf(axis, dayPlus(to, 1)) - x };
};
/** A moment, by the clock of the one who looks. */
function momentOf(axis: Axis, at: string): number {
  const here = localIso(new Date(at));
  return Math.round((daysTo(axis.first, here.slice(0, 10)) + (Number(here.slice(11, 13)) * 60 + Number(here.slice(14, 16))) / 1440) * axis.px);
}

/** A part of the bar of a card: work, or work that waits for the human. */
export interface Bar {
  readonly x: number;
  readonly wide: number;
  readonly waits: boolean;
}
/** What is shorter than this would not be seen. */
const LEAST = 3;
/** The stages one after another, up to the line of today, which stands in the middle of its day. What differs only by the name of the stage is one piece. */
export function barsOf(axis: Axis, stretches: readonly Stretch[], now: number): Bar[] {
  const pieces: { from: number; to: number; readonly waits: boolean; end: string | null }[] = [];
  for (const s of stretches) {
    const [from, to] = [Math.min(now, momentOf(axis, s.from)), s.to === null ? now : Math.min(now, momentOf(axis, s.to))];
    const [last, waits] = [pieces.at(-1), waitsForHuman(s.stage)];
    if (last?.waits === waits && last.end === s.from) [last.to, last.end] = [to, s.to];
    else pieces.push({ from, to, waits, end: s.to });
  }
  // A pixel of air between two of them.
  return pieces.map(({ from, to, waits }) => ({ x: Math.min(from, to - LEAST), wide: Math.max(LEAST, to - from - 1), waits }));
}

// ---------------------------------------------------------------------------------------------- what is written over it

export interface Tick {
  readonly x: number;
  readonly kind: 'month' | 'week';
  /** Its name, and a shorter one for where that has no room. */
  readonly names: readonly string[];
}

/** How wide a text of 12 px is, rather more than less: there is nothing here to measure it with. */
export const widthOf = (text: string): number => Math.ceil(text.length * 6.8);
/** Between a line and what is written beside it. */
const AIR = 6;
/** From here on a week is wide enough to have a line. */
export const WEEKS_FROM = 8;
/** So much the longest name of a month takes, and a year. */
const NAME_ROOM = AIR + widthOf('2026');

const names = new Map<string, string>();
/** Twelve in a language, and each is made once: that is slow, and the scale is drawn on every step of the hand. */
function nameOf(month: string): string {
  const key = `${locale()} ${month.slice(5, 7)}`;
  const name = names.get(key) ?? new Intl.DateTimeFormat(locale(), { month: 'short', timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`)).replace('.', '');
  names.set(key, name);
  return name;
}
const isMonday = (day: string): boolean => new Date(`${day}T00:00:00Z`).getUTCDay() === 1;

/** The lines in a part of the scale, from left to right. The month that has begun before it is there too: its name is still needed. */
export function ticksOf(axis: Axis, from: number, wide: number): Tick[] {
  const [first, last] = [dayAt(axis, from), dayAt(axis, from + wide)];
  // Months, quarters, years, five years: the shortest of them has room for its name, or only some would be named.
  const step = [1, 3, 12].find((n) => (n * 30 - 2) * axis.px >= NAME_ROOM) ?? 60;
  const ticks: Tick[] = [];
  for (let month = monthPlus(first, -((Number(first.slice(0, 4)) * 12 + Number(first.slice(5, 7)) - 1) % step)); month <= last; month = monthPlus(month, step)) {
    const [name, year] = [nameOf(month), month.slice(0, 4)];
    ticks.push({ x: startOf(axis, month), kind: 'month', names: step >= 12 ? [year] : month.endsWith('-01-01') ? [`${name} ${year}`, year] : [name] });
  }
  if (axis.px >= WEEKS_FROM) {
    let day = first;
    while (!isMonday(day)) day = dayPlus(day, 1);
    // One that is the first of its month has a line already.
    for (; day <= last; day = dayPlus(day, 7)) if (!day.endsWith('-01')) ticks.push({ x: startOf(axis, day), kind: 'week', names: [String(Number(day.slice(8)))] });
  }
  return ticks.sort((a, b) => a.x - b.x);
}

export interface Label {
  readonly x: number;
  readonly text: string;
  readonly kind: 'month' | 'week' | 'today';
}

/**
 * Which names are written over the scale, and where; in pixels of the window, like `ticks` and `now`. A name stands inside its own month, at its line or after
 * the word of today, or it is not written. The word stands on the side where it costs fewer names.
 */
export function labelsOf(ticks: readonly Tick[], now: number, word: string, wide: number): Label[] {
  const months = ticks.filter((k) => k.kind === 'month');
  const written = (at: number | null) => {
    const labels: Label[] = at === null ? [] : [{ x: at, text: word, kind: 'today' }];
    const isFree = (x: number, size: number) => x + size <= wide && labels.every((l) => x >= l.x + widthOf(l.text) + AIR || x + size + AIR <= l.x);
    let lost = 0;
    months.forEach(({ x, names }, i) => {
      // The month the window begins in keeps its name at the edge.
      const start = Math.max(0, x) + AIR;
      const end = months[i + 1]?.x ?? wide;
      for (const text of names)
        for (const place of at === null ? [start] : [start, Math.max(at + widthOf(word), now) + AIR]) {
          if (place < start || place + widthOf(text) > end || !isFree(place, widthOf(text))) continue;
          labels.push({ x: place, text, kind: 'month' });
          return;
        }
      lost += names.length;
    });
    for (const { x, kind, names } of ticks) {
      const text = names[0] ?? '';
      if (kind !== 'week' || x < 0) continue;
      if (isFree(x + AIR, widthOf(text))) labels.push({ x: x + AIR, text, kind });
      else lost += 0.1;
    }
    return { labels, lost };
  };
  const size = widthOf(word);
  const sides = now < 0 || now > wide ? [] : [now - AIR - size, now + AIR].filter((x) => x >= 0 && x + size <= wide);
  const best = sides.map(written).sort((a, b) => a.lost - b.lost)[0] ?? written(null);
  return [...best.labels].sort((a, b) => a.x - b.x);
}

// ---------------------------------------------------------------------------------------------- the date beside its node

/** What is in the way of a date, and how bad it is to cover it. */
export interface Block {
  readonly from: number;
  readonly to: number;
  readonly cost: number;
}
/** A date stands on the right of its node, and on the left where the right side is taken more than the left one. `size`: from the node to the far end of the date. */
export function sideOf(x: number, size: number, blocks: readonly Block[]): 'left' | 'right' {
  const cost = (from: number, to: number) => blocks.reduce((sum, b) => (from < b.to && to > b.from ? sum + b.cost : sum), 0);
  return cost(x + AIR, x + size) > cost(x - size, x - AIR) ? 'left' : 'right';
}

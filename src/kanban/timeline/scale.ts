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

/** Empty days before the first date of the plan and after the last one. */
const [BEFORE, AFTER] = [8, 10];
/** So many days ahead are looked at in any case: a plan of one near date has room to grow. */
const AHEAD = 42;
/** A date further from today than this was not put here by a human: it is not on the scale, and the others do not shrink because of it. */
const FURTHEST = LIMITS.yearsAhead * 366;
const isNear = (today: string, day: string): boolean => Math.abs(daysTo(today, day)) <= FURTHEST;

const monthPlus = (day: string, n: number): string => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 10);

/** The days of the plan: from the earliest of its days to the last one, with some air on both sides. */
export function rangeOf(shown: readonly string[], today: string): Range {
  const near = [today, dayPlus(today, AHEAD), ...shown.filter((day) => isNear(today, day))].sort();
  const first = dayPlus(near[0] as string, -BEFORE);
  return { first, days: daysTo(first, near.at(-1) as string) + AFTER + 1 };
}

/**
 * Whether the scale can stay as it is after a date has moved: all that has to be on it is there, with a few days to spare, and it is not half empty. A scale that is
 * drawn anew after every drop takes the node from under the hand.
 */
export const stillHolds = (range: Range, wanted: Range): boolean =>
  range.first <= wanted.first && daysTo(dayPlus(wanted.first, wanted.days), dayPlus(range.first, range.days)) >= 3 - AFTER && range.days <= wanted.days * 1.5;

/** Pixels a day: closer there is nothing more to see, and further the days run into each other. */
const [CLOSEST, WIDEST, FURTHER] = [64, 24, 1.5];
/** Today stands here at first: what is ahead has four times the room of what is behind. */
const TODAY_AT = 0.2;
/** Free days after the plan, for a new milestone. */
const BEYOND = 120;
/** The days are counted from here where they have to stay in place while the scale begins with another one. */
const ZERO = '1970-01-01';

/** How close the scale is looked at, and the day at the left edge of the window, counted from 1970 with its part. */
export interface View {
  readonly px: number;
  readonly left: number;
}
export interface Views {
  /** All the days one can go to. */
  readonly room: Range;
  /** At first: today at a fifth of the window, and all that is ahead. */
  readonly home: View;
  /** From the first milestone to the last one. */
  readonly whole: View;
  readonly least: number;
  readonly most: number;
}
/** `earliest`: the first day something is drawn on. */
export function viewsOf(plan: Range, today: string, wide: number, earliest: readonly string[]): Views {
  const now = daysTo(ZERO, today) + 0.5;
  const px = Math.min(WIDEST, (wide * (1 - TODAY_AT)) / (daysTo(plan.first, today) * -1 + plan.days));
  const home = { px, left: now - (wide * TODAY_AT) / px };
  const whole = { px: Math.min(CLOSEST, wide / plan.days), left: daysTo(ZERO, plan.first) };
  const least = Math.min(FURTHER, whole.px, home.px);
  const first = [plan.first, dayPlus(ZERO, Math.floor(home.left)), ...earliest.filter((day) => isNear(today, day)).map((day) => dayPlus(day, -2))].sort()[0] as string;
  return { room: { first, days: Math.max(daysTo(first, plan.first) + plan.days + BEYOND, Math.ceil(wide / least)) }, home, whole, least, most: CLOSEST };
}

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
  readonly kind: 'month' | 'day';
  /** Its name, and shorter ones for where that has no room. */
  readonly names: readonly string[];
}

/** How wide a text of 12 px is, rather more than less: there is nothing here to measure it with. */
export const widthOf = (text: string): number => Math.ceil(text.length * 6.8);
/** Between a line and what is written beside it. */
const AIR = 6;
/** From here on every Monday has its number, and from there on every day. */
const [WEEKS_FROM, DAYS_FROM] = [4.5, 22];
/** From here on a weekend is wide enough to be seen. */
export const WEEKENDS_FROM = 3;
/** So much the longest name of a month takes, and a year. */
const NAME_ROOM = AIR + widthOf('2026');

const names = new Map<string, string>();
/** Twelve in a language, and each is made once: that is slow, and the scale is drawn on every step of the hand. */
function nameOf(month: string, how: 'long' | 'short'): string {
  const key = `${locale()} ${how} ${month.slice(5, 7)}`;
  const name = names.get(key) ?? new Intl.DateTimeFormat(locale(), { month: how, timeZone: 'UTC' }).format(new Date(`${month}T00:00:00Z`)).replace('.', '').replace(/^./, (a) => a.toUpperCase());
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
    const [long, short, year] = [nameOf(month, 'long'), nameOf(month, 'short'), month.slice(0, 4)];
    const isNew = month.endsWith('-01-01');
    ticks.push({ x: startOf(axis, month), kind: 'month', names: step >= 12 ? [year] : isNew ? [`${long} ${year}`, `${short} ${year}`, year] : [long, short] });
  }
  if (axis.px >= WEEKS_FROM) {
    for (let day = first; day <= last; day = dayPlus(day, 1)) if (axis.px >= DAYS_FROM || isMonday(day)) ticks.push({ x: startOf(axis, day), kind: 'day', names: [String(Number(day.slice(8)))] });
  }
  return ticks.sort((a, b) => a.x - b.x);
}

export interface Label {
  readonly x: number;
  readonly text: string;
  readonly kind: 'month' | 'day';
}

/**
 * Which names are written over the scale, and where; in pixels of the window, like `ticks` and `now`. The months are one line and the days under them another. In that
 * second line the word of today stands over its own day, `size` wide, and what would run into it is not written. A name of a month stands inside its own month: the one
 * the window begins in keeps it at the edge.
 */
export function labelsOf(ticks: readonly Tick[], now: number, size: number, wide: number): Label[] {
  const months = ticks.filter((k) => k.kind === 'month');
  const written = months.flatMap(({ x, names }, i): Label[] => {
    const start = Math.max(0, x) + AIR;
    const text = names.find((name) => start + widthOf(name) <= Math.min(wide, months[i + 1]?.x ?? wide));
    return text === undefined ? [] : [{ x: start, text, kind: 'month' }];
  });
  const isFree = (from: number, to: number) => from >= 0 && to <= wide && (to + AIR <= now - size / 2 || from - AIR >= now + size / 2);
  const days = ticks.flatMap(({ x, kind, names: [text = ''] }): Label[] => (kind === 'day' && isFree(x + AIR, x + AIR + widthOf(text)) ? [{ x: x + AIR, text, kind }] : []));
  return [...written, ...days];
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

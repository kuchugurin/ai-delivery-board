// What the windows of the timeline propose, when they ask for a cause, how they list cards, and what exactly they send. Pure: a window only draws it.
import { CAUSES, HUMAN_GATE, Refusal, emptyBoard, goesOn, isAccepted, milestoneOf, pauseOn } from '../../domain/board.ts';
import type { Board, Card, Milestone, Pause, Shift } from '../../domain/board.ts';
import { changeTimeline, dayPlus, daysTo, inOrder, movesAlong, movesByPause, plansAlong } from '../../domain/timeline.ts';
import type { Move, TimelineChange } from '../../domain/timeline.ts';
import { count, t } from '../../i18n/index.ts';
import { EMPTY_FILTER, matchesFilter, valueTitle, valuesOf } from '../view.ts';
import { dayLong } from './words.ts';

// ---------------------------------------------------------------------------------------------- the rules, before anything is sent

/**
 * What the rules say to a change; `null`: nothing. They are asked on a copy, so the board stays as it is. The cards of the change are left out: a
 * board has thousands of them, and which one can be ticked is seen in the list.
 */
export function refusalOf(board: Board, change: TimelineChange, now: string): Refusal | null {
  const { cards: _cards, add: _add, take: _take, ...asked } = change as Readonly<Record<string, unknown>>;
  const copy: Board = { ...board, cards: [], archive: [], trash: [] };
  if (board.timeline) copy.timeline = structuredClone(board.timeline);
  try {
    changeTimeline(copy, asked, now, HUMAN_GATE);
    return null;
  } catch (e) {
    if (e instanceof Refusal) return e;
    throw e;
  }
}

/** Not wrong, only not filled in yet: the button waits, and nobody is told off for it. */
const NOT_YET: ReadonlySet<string> = new Set(['invalid_body', 'title_required', 'reason_required', 'cause_required', 'day_required']);
/** What a window says about its fields before they are sent. */
export const wordsOf = (refusal: Refusal | null): string | null => (refusal === null || NOT_YET.has(refusal.code) ? null : refusal.message);

/** Where Enter sends a window: in a field, on a tick, in the parts of a date. Where a card is looked for it does not: nobody has done with the window there. */
export const sendsByEnter = (role: string | null, type: string | null): boolean => role === 'spinbutton' || (type !== null && type !== 'search');

/** Whether the field holds a whole day. A year is typed digit by digit, and on the way to 2027 it is 2, 20 and 202. */
export const isWhole = (day: string): boolean => day >= '1000';
/** What is wrong with a day a milestone is to be ready by. While it is being typed nothing is said. */
export const dayTrouble = (day: string, now: string): string | null => (isWhole(day) ? (refusalOf(emptyBoard(), { do: 'add', title: 'M', due: day }, now)?.message ?? null) : null);

/** What a window is about is on this board: without it there is nothing to show. `id`: a milestone. */
export const isThere = (board: Board, about: { readonly kind: string; readonly id?: string }, today: string): boolean =>
  about.id !== undefined ? milestoneOf(board, about.id) !== undefined : about.kind !== 'resume' || pauseOn(board, today) !== null;

/** Milestones of a refused change that somebody has removed meanwhile, by the names the window still has for them; `null`: all are there. */
export function goneWords(was: Board, is: Board, change: TimelineChange): string | null {
  const gone = change.do === 'shift' ? change.moves.filter((x) => milestoneOf(is, x.id) === undefined).map((x) => `"${milestoneOf(was, x.id)?.title ?? x.id}"`) : [];
  return gone.length === 0 ? null : t(`Not there any more: ${gone.join(', ')}. Nothing was moved: look again.`, `Уже нет: ${gone.join(', ')}. Ничего не сдвинуто: посмотрите ещё раз.`);
}

// ---------------------------------------------------------------------------------------------- which dates move

/** A date the board proposes to move. */
export interface Row extends Move {
  readonly title: string;
  /** Somebody counts on it. */
  readonly pinned: boolean;
}

function rowsOf(board: Board, moves: readonly Move[], now: string): Row[] {
  const { timeline } = board;
  return moves.flatMap((x) => {
    const m = milestoneOf(board, x.id);
    if (!timeline || !m) return [];
    // One date that is refused stops the whole command, so it is not proposed.
    const alone = { ...board, timeline: { ...timeline, milestones: [m] } };
    return refusalOf(alone, { do: 'shift', moves: [x], cause: CAUSES[0].id }, now) === null ? [{ ...x, title: m.title, pinned: m.pinned !== undefined }] : [];
  });
}

/** What can go along with a milestone that is moved to this day. */
export const rowsOfShift = (board: Board, m: Milestone, to: string, now: string): Row[] => rowsOf(board, movesAlong(board, m, to), now);

/** What a pause moves when its last day is known. Without one nobody can say by how much. */
export const rowsOfPause = (board: Board, from: string, to: string, now: string): Row[] => (from === '' || to === '' || to < from ? [] : rowsOf(board, movesByPause(board, from, to), now));

/** Pauses that have not begun yet: until then they can be taken back. */
export const plannedPauses = (board: Board, today: string): readonly Pause[] => (board.timeline?.pauses ?? []).filter((p) => p.from > today);
/** "since 15 December", "from 10 January to 15 January", "on 10 January". */
export function pauseDays({ from, to }: Pause, today: string): string {
  const first = dayLong(from, today);
  if (to === from) return t(`on ${first}`, first);
  if (to === undefined) return t(`${from > today ? 'from' : 'since'} ${first}`, `с ${first}`);
  return t(`from ${first} to ${dayLong(to, today)}`, `с ${first} по ${dayLong(to, today)}`);
}

/** How many days the project has stood still by today, which is not one of them: it is a working day again. */
export const daysStood = (pause: Pause, today: string): number => Math.max(0, daysTo(pause.from, today));

/**
 * When the project goes on: every date that was ahead when it stopped, later by the days it stood. If dates were moved beforehand, for a pause with a
 * last day, then only they are proposed, and they come back by the days that are left of it: added once more, the pause would be counted twice. They
 * come back by all of it when it is taken back before it has begun.
 */
export function rowsOfResume(board: Board, pause: Pause, now: string): Row[] {
  const stood = daysStood(pause, now.slice(0, 10));
  const withIt = (s: Shift | undefined) => s?.cause === 'pause' && s.at === pause.at;
  const before = (board.timeline?.milestones ?? []).filter((m) => goesOn(m) && m.shifts.some(withIt));
  if (pause.to === undefined || before.length === 0) return rowsOf(board, movesByPause(board, pause.from, dayPlus(pause.from, stood - 1)), now);
  const back = stood - (daysTo(pause.from, pause.to) + 1);
  // A date that a human has moved since says already what they think.
  return rowsOf(board, inOrder(before.filter((m) => withIt(m.shifts.at(-1)))).map((m) => ({ id: m.id, from: m.due, to: dayPlus(m.due, back) })), now);
}

/** What the person has ticked or unticked, by milestone. The rest stands as the board proposes it. */
export type Picks = ReadonlyMap<string, boolean>;
export const NO_PICKS: Picks = new Map();
/** A pinned date goes along only when a human says so for it. */
export const isTicked = (row: Row, picks: Picks): boolean => picks.get(row.id) ?? !row.pinned;
export const picked = (picks: Picks, rows: readonly Row[], on: boolean): Picks => new Map([...picks, ...rows.map((r) => [r.id, on] as const)]);
/** Exactly what is on the screen: the date as it stands there now and the one it becomes. */
export const tickedOf = (rows: readonly Row[], picks: Picks): Move[] => rows.filter((r) => isTicked(r, picks)).map(({ id, from, to }) => ({ id, from, to }));

/** The days of the cards that would travel with these dates. */
export const plansWith = (board: Board, moves: readonly Move[], today: string): ReadonlyMap<string, { readonly from: string; readonly to: string }> => new Map(plansAlong(board, moves, today).map((x) => [x.card.id, x.planned]));
/** The board as it would be with these dates: that is what the forecast is asked about. */
export function withMoves(board: Board, moves: readonly Move[]): Board {
  if (!board.timeline) return board;
  const to = new Map(moves.map((x) => [x.id, x.to]));
  return { ...board, timeline: { ...board.timeline, milestones: board.timeline.milestones.map((m) => ({ ...m, due: to.get(m.id) ?? m.due })) } };
}

/** The same, and the planned days of the cards that travel with them: the board as it is on the screen while dates are tried. */
export function withAll(board: Board, moves: readonly Move[], today: string): Board {
  if (moves.length === 0) return board;
  const plans = plansWith(board, moves, today);
  return { ...withMoves(board, moves), cards: board.cards.map((c) => ({ ...c, planned: plans.get(c.id) ?? c.planned })) };
}

// ---------------------------------------------------------------------------------------------- what is sent

/** After a verb: "Move 3 milestones". */
export const howMany = (n: number): string => count(n, ['milestone', 'milestones'], ['точку', 'точки', 'точек']);

/** The milestone itself is the first of the moves; none while it stands where it stood. */
export const movesOfShift = (m: Milestone, to: string, along: readonly Move[]): Move[] => (to === m.due ? [] : [{ id: m.id, from: m.due, to }, ...along]);
/** Somebody counts on one of these dates, so the person is asked why it moves. */
export const asksCause = (board: Board, moves: readonly Move[], now: string): boolean => refusalOf(board, { do: 'shift', moves }, now)?.code === 'cause_required';

export interface Why {
  /** One of CAUSES; `null` while none is chosen. */
  readonly cause: string | null;
  readonly reason: string;
  /** With "something else": the day it happened. */
  readonly day: string;
}
/** Only "something else" has to be told in words and with its day. */
export const isOther = (cause: string | null): boolean => cause === 'other';
const reasonOf = ({ cause, reason, day }: Why) => ({ ...(cause === null ? {} : { cause }), ...(reason.trim() === '' ? {} : { reason }), ...(isOther(cause) && day !== '' ? { day } : {}) });
/** Why a date that is written already has moved. */
export const explainOf = (id: string, why: Why): TimelineChange => ({ do: 'explain', id, cause: '', ...reasonOf(why) });
/** `why`: `null` when it is not asked. What was chosen while it was, and is not on the screen any more, is not sent. */
export const shiftOf = (moves: readonly Move[], why: Why | null): TimelineChange => ({
  do: 'shift',
  moves,
  ...(why === null ? {} : reasonOf(why)),
});

export interface MilestoneForm {
  readonly title: string;
  readonly pinned: boolean;
  readonly cards: ReadonlySet<string>;
}
export const addOf = ({ title, pinned, cards }: MilestoneForm, due: string): TimelineChange => ({ do: 'add', title, due, ...(pinned ? { pinned } : {}), ...(cards.size > 0 ? { cards: [...cards] } : {}) });
/** Somebody has changed the milestone under the window: what the person has ticked and unticked stays so, all other cards are where they are now. */
export function tickedAnew(ticked: ReadonlySet<string>, was: ReadonlySet<string>, is: ReadonlySet<string>): ReadonlySet<string> {
  const [add, take] = [[...ticked].filter((id) => !was.has(id)), [...was].filter((id) => !ticked.has(id))];
  return ticks(ticks(is, add, true), take, false);
}
/** Only what the person has changed; `null`: nothing. `was`: the cards that are in it, as the window shows it. */
export function editOf(m: Milestone, was: ReadonlySet<string>, { title, pinned, cards }: MilestoneForm): TimelineChange | null {
  const [add, take] = [[...cards].filter((id) => !was.has(id)), [...was].filter((id) => !cards.has(id))];
  const changed = {
    ...(title.trim() === m.title ? {} : { title }),
    ...(pinned === (m.pinned !== undefined) ? {} : { pinned }),
    ...(add.length > 0 ? { add } : {}),
    ...(take.length > 0 ? { take } : {}),
  };
  return Object.keys(changed).length === 0 ? null : { do: 'edit', id: m.id, ...changed };
}

/** `to`: empty when nobody knows the last day. A pause from today is sent without its first day: whoever writes it down knows what day it is there. */
export const pauseOf = (reason: string, from: string, to: string, moves: readonly Move[], today: string): TimelineChange => ({
  do: 'pause',
  reason,
  ...(from === today ? {} : { from }),
  ...(to === '' ? {} : { to }),
  ...(moves.length > 0 ? { moves } : {}),
});
/**
 * A pause that lasts ends, whatever its first day is. Only one that has not begun yet is named by it: with a day, a pause that somebody has ended meanwhile
 * would be wiped from the history.
 */
export const resumeOf = (pause: Pause, moves: readonly Move[], today: string): TimelineChange => ({ do: 'resume', ...(pause.from > today ? { from: pause.from } : {}), ...(moves.length > 0 ? { moves } : {}) });

// ---------------------------------------------------------------------------------------------- the cards of a milestone

export interface CardLine {
  readonly id: string;
  readonly title: string;
  /** The title of the other milestone it is in, and which it leaves when it is ticked. */
  readonly elsewhere: string | null;
}
export interface CardGroup {
  readonly id: string;
  readonly title: string;
  readonly lines: readonly CardLine[];
}

export const cardsIn = (board: Board, id: string): ReadonlySet<string> => new Set([...board.cards, ...board.archive].filter((c) => c.milestone === id).map((c) => c.id));

/**
 * The cards to choose from: those that are not accepted by their sections, and after them the accepted ones, those in the archive too. What is in this
 * milestone already comes first. `own`: this milestone, `null` for a new one. The search is the one of the board.
 */
export function groupsOf(board: Board, own: string | null, query = ''): CardGroup[] {
  const filter = { ...EMPTY_FILTER, query };
  const isOver = (c: Card) => isAccepted(c.stage);
  const open = board.cards.filter((c) => !isOver(c));
  const isOwn = (c: Card) => own !== null && c.milestone === own;
  const lineOf = (c: Card): CardLine => ({ id: c.id, title: c.title, elsewhere: isOwn(c) ? null : (milestoneOf(board, c.milestone)?.title ?? null) });
  const sections = valuesOf(open, 'section').map((section) => ({ id: `section:${section}`, title: valueTitle('section', section), cards: open.filter((c) => c.section === section) }));
  const accepted: readonly Card[] = [...board.cards.filter(isOver), ...board.archive];
  const ownFirst = <T>(list: readonly T[], is: (x: T) => boolean) => [...list.filter(is), ...list.filter((x) => !is(x))];
  return [...ownFirst(sections, (s) => s.cards.some(isOwn)), { id: 'accepted', title: t('Accepted', 'Принятые'), cards: ownFirst(accepted, isOwn) }]
    .map(({ id, title, cards }) => ({ id, title, lines: cards.filter((c) => matchesFilter(c, filter)).map(lineOf) }))
    .filter((g) => g.lines.length > 0);
}

/** The same for the window that asks what has to be done by a day: this milestone, no milestone, other ones. What is accepted is not asked about. */
export function placesOf(board: Board, own: string, query = ''): CardGroup[] {
  const filter = { ...EMPTY_FILTER, query };
  const [mine, loose, others]: [CardLine[], CardLine[], CardLine[]] = [[], [], []];
  for (const c of board.cards) {
    if (isAccepted(c.stage) || !matchesFilter(c, filter)) continue;
    const at = milestoneOf(board, c.milestone);
    (at?.id === own ? mine : at === undefined ? loose : others).push({ id: c.id, title: c.title, elsewhere: at === undefined || at.id === own ? null : at.title });
  }
  return [
    { id: 'own', title: t('In this milestone already', 'Уже в этой точке'), lines: mine },
    { id: 'loose', title: t('In no milestone', 'Без точки'), lines: loose },
    { id: 'others', title: t('In other milestones', 'В других точках'), lines: others },
  ].filter((g) => g.lines.length > 0);
}

/** The first so many lines, and how many are left out: nobody reads a list of a thousand cards, and it is slow to draw. */
export function firstOf(groups: readonly CardGroup[], limit: number): { readonly shown: CardGroup[]; readonly more: number } {
  let left = limit;
  const shown = groups.map((g) => {
    const lines = g.lines.slice(0, left);
    left -= lines.length;
    return { ...g, lines };
  });
  const count = (list: readonly CardGroup[]) => list.reduce((n, g) => n + g.lines.length, 0);
  return { shown: shown.filter((g) => g.lines.length > 0), more: count(groups) - count(shown) };
}

/** What the tick of a group is about: a card of another milestone comes here only by a tick of its own. */
export const freeOf = (group: CardGroup): string[] => group.lines.filter((l) => l.elsewhere === null).map((l) => l.id);
export const ticks = (was: ReadonlySet<string>, ids: readonly string[], on: boolean): ReadonlySet<string> => new Set(on ? [...was, ...ids] : [...was].filter((id) => !ids.includes(id)));

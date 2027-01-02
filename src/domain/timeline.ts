// The timeline of a project: what has to be ready and by what day (milestones), how those days move, when the project stands still.
// It is optional: a board without milestones knows nothing of it. Everything here is changed by a human; an agent reads it and puts
// cards into milestones (createCard and updateCard in board.ts), and starts nothing while the work is stopped (haltRefusal there).
// A pure module like board.ts: no I/O and no clock. Days are text, YYYY-MM-DD: such a day has no zone.
//
// What the board does not decide for the human:
//   - which date is a promise. A date moves freely until it is pinned; a pinned one moves only with a cause;
//   - that a milestone is reached. Its cards have to be accepted first, and then a human says so;
//   - what else moves. The board proposes, the human ticks, and exactly what they saw on the screen is what is written;
//   - when a card is worked on. The human may draw its days ahead (`plan`): the forecast does not know of them and no agent is held to them.
import { t } from '../i18n/index.ts';
import { AGENT_GATE, CAUSES, LIMITS, Refusal, STAGE_IDS, acceptedAt, cardId, cleanReason, goesOn, importCards, isAccepted, isValidDate, line, openQuestions, pauseOn, requireHuman } from './board.ts';
import type { Board, Card, Gate, ImportedCard, Milestone, Pause, Shift, StageId, Timeline } from './board.ts';

/** What can be done to a timeline: one command, so there is one door to guard. */
export const TIMELINE_ACTS = ['add', 'edit', 'shift', 'explain', 'plan', 'reach', 'reopen', 'cancel', 'remove', 'pause', 'resume', 'cancel_project', 'restore_project'] as const;
export type TimelineAct = (typeof TIMELINE_ACTS)[number];

/** One date that moves, as the human saw it: a date that has become another one meanwhile is not moved. */
export interface Move {
  readonly id: string;
  readonly from: string;
  readonly to: string;
}

/** The days one card is planned for, the first and the last one included. Without them it is planned for none. */
export interface PlannedCardDays {
  readonly id: string;
  readonly from?: string;
  readonly to?: string;
}

/** What comes from the page. `do` says which of the acts it is; every act takes only what it knows. */
export type TimelineChange =
  | { readonly do: 'add'; readonly title: string; readonly due: string; readonly pinned?: boolean; readonly cards?: readonly string[] }
  | { readonly do: 'edit'; readonly id: string; readonly title?: string; readonly pinned?: boolean; readonly add?: readonly string[]; readonly take?: readonly string[] }
  /** The first of the moves is the milestone the human moved, the others go along with it. */
  | { readonly do: 'shift'; readonly moves: readonly Move[]; readonly cause?: string; readonly reason?: string; readonly day?: string }
  /** Why the date moved the last time, when nobody has said it then. */
  | { readonly do: 'explain'; readonly id: string; readonly cause: string; readonly reason?: string; readonly day?: string }
  | { readonly do: 'plan'; readonly cards: readonly PlannedCardDays[] }
  /** It was reached on the day the last of its cards was accepted, or today when it has none. */
  | { readonly do: 'reach' | 'reopen' | 'remove'; readonly id: string }
  | { readonly do: 'cancel'; readonly id: string; readonly reason: string }
  | { readonly do: 'pause'; readonly reason: string; readonly from?: string; readonly to?: string; readonly moves?: readonly Move[] }
  /** `from`: the first day of the pause that is taken back; without it, the one that lasts today ends. */
  | { readonly do: 'resume'; readonly from?: string; readonly moves?: readonly Move[] }
  | { readonly do: 'cancel_project'; readonly reason: string }
  | { readonly do: 'restore_project' };

const KNOWN: Readonly<Record<TimelineAct, readonly string[]>> = {
  add: ['title', 'due', 'pinned', 'cards'],
  edit: ['id', 'title', 'pinned', 'add', 'take'],
  shift: ['moves', 'cause', 'reason', 'day'],
  explain: ['id', 'cause', 'reason', 'day'],
  plan: ['cards'],
  reach: ['id'],
  reopen: ['id'],
  cancel: ['id', 'reason'],
  remove: ['id'],
  pause: ['reason', 'from', 'to', 'moves'],
  resume: ['from', 'moves'],
  cancel_project: ['reason'],
  restore_project: [],
};

// ---------------------------------------------------------------------------------------------- days

const DAY_MS = 86_400_000;
export const numberOf = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
/** The day that is so many days away. */
export const dayPlus = (day: string, n: number): string => new Date((numberOf(day) + n) * DAY_MS).toISOString().slice(0, 10);
/** How many days from one day to another; below zero when the second one is earlier. */
export const daysTo = (from: string, to: string): number => numberOf(to) - numberOf(from);
/** A moment that has a place on the scale. In a file that was edited by hand there may be another one, and the board opens all the same. */
export const isMoment = (at: string): boolean => isValidDate(at.slice(0, 10)) && !Number.isNaN(Date.parse(at));

// ---------------------------------------------------------------------------------------------- what a milestone consists of

export interface Parts {
  /** Not accepted yet. */
  readonly open: readonly Card[];
  /** Accepted, those in the archive too. */
  readonly accepted: readonly Card[];
}
const NOTHING: Parts = { open: [], accepted: [] };

/** The cards of every milestone. What lies in the trash is not a part of anything. */
export function partsOf(board: Board): ReadonlyMap<string, Parts> {
  const all = new Map<string, { open: Card[]; accepted: Card[] }>((board.timeline?.milestones ?? []).map((m) => [m.id, { open: [], accepted: [] }]));
  for (const card of board.cards) all.get(card.milestone ?? '')?.[isAccepted(card.stage) ? 'accepted' : 'open'].push(card);
  for (const card of board.archive) all.get(card.milestone ?? '')?.accepted.push(card);
  return all;
}

/** The queue: the nearer a card is to being accepted, the earlier its turn; those of one stage go as they stand on the board. */
export const inTurn = (cards: readonly Card[]): Card[] => [...cards].sort((a, b) => STAGE_IDS.indexOf(b.stage) - STAGE_IDS.indexOf(a.stage));

/** Whether this project has a timeline at all: without one nothing on the page and nothing for agents speaks of it. */
export const hasTimeline = (board: Pick<Board, 'timeline'>): boolean => {
  const it = board.timeline;
  return it !== undefined && (it.milestones.length > 0 || it.pauses.length > 0 || it.cancelled !== undefined);
};

/** Where it stands on the scale: the day it was reached, or the day it is due. */
export const dayOfMilestone = (m: Milestone): string => m.reached?.on ?? m.due;
/** In the order of their days; those of one day in the order they were made. */
export const inOrder = (milestones: readonly Milestone[]): Milestone[] =>
  [...milestones].sort((a, b) => daysTo(dayOfMilestone(b), dayOfMilestone(a)) || Number(a.id.slice(2)) - Number(b.id.slice(2)));

const later = (board: Pick<Board, 'timeline'>, from: string, days: number): Move[] =>
  inOrder((board.timeline?.milestones ?? []).filter((x) => goesOn(x) && x.due >= from)).map((x) => ({ id: x.id, from: x.due, to: dayPlus(x.due, days) }));
/** What the board proposes to move along when this milestone goes to a later day: all that stand after it, by as many days. An earlier day pulls nothing. */
export function movesAlong(board: Pick<Board, 'timeline'>, m: Milestone, to: string): Move[] {
  const days = daysTo(m.due, to);
  return days <= 0 ? [] : later(board, m.due, days).filter((x) => x.id !== m.id);
}
/** What it proposes to move for a pause: all that were due on its first day or later, by its length. */
export const movesByPause = (board: Pick<Board, 'timeline'>, from: string, to: string): Move[] => later(board, from, daysTo(from, to) + 1);

/** Its work has begun: what is planned of it then is only the end. */
export const isBegun = (card: Pick<Card, 'stage'>): boolean => card.stage !== 'inbox';
/**
 * The days of the cards that travel with these dates: of those that have not begun, by as many days as their milestone, and not into the past. The page
 * shows it while a date is tried.
 */
export function plansAlong(board: Pick<Board, 'cards'>, moves: readonly Move[], today: string): { readonly card: Card; readonly planned: { from: string; to: string } }[] {
  const by = new Map(moves.map((x) => [x.id, daysTo(x.from, x.to)]));
  return board.cards.flatMap((card) => {
    const [days, was] = [by.get(card.milestone ?? ''), card.planned];
    if (!days || !was || isBegun(card)) return [];
    const from = [dayPlus(was.from, days), today].sort()[1] as string;
    return [{ card, planned: { from, to: dayPlus(was.to, daysTo(was.from, from)) } }];
  });
}

/** A line of the log about a card that an act with a milestone has put into it or taken out of it. The line of the act itself tells what was done. */
export const isAlong = (line: { readonly card: string | null; readonly milestone?: string }): boolean => line.card !== null && line.milestone !== undefined;

// ---------------------------------------------------------------------------------------------- the command

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Every change of the timeline. Like the other commands it changes the given board in place, and whoever calls it saves nothing when it
 * refuses. Returns the milestone it was about.
 */
export function changeTimeline(board: Board, sent: unknown, now: string, gate: Gate = AGENT_GATE): Milestone | null {
  requireHuman(
    gate,
    'Milestones, their dates and a pause of the project are up to the human. You can put a card into a milestone: pass milestone to update_card. If a date will not hold, say so with ask_human and name the date that would.',
    'Контрольные точки, их даты и паузу проекта решает человек. Вы можете добавить карточку в точку: передайте milestone в update_card. Если к дате не успеть, скажите об этом через ask_human и назовите день, к которому получится.',
  );
  if (!isObj(sent) || !TIMELINE_ACTS.includes(sent.do as TimelineAct)) {
    throw new Refusal('invalid_body', t(`Expected an object with do: ${TIMELINE_ACTS.join(', ')}.`, `Ожидается объект с полем do: ${TIMELINE_ACTS.join(', ')}.`), 400);
  }
  const act = sent.do as TimelineAct;
  const { do: _do, ...rest } = sent;
  assertKnown(rest, KNOWN[act]);
  const tl: Timeline = board.timeline ?? { next_milestone: 1, milestones: [], pauses: [] };
  const about = ACTS[act]({ board, tl, a: rest, now, today: now.slice(0, 10) });
  // One that has given out no number and stops nothing is none.
  if (tl.next_milestone === 1 && !hasTimeline({ timeline: tl })) delete board.timeline;
  else board.timeline = tl;
  return about;
}

function assertKnown(sent: Readonly<Record<string, unknown>>, known: readonly string[]): void {
  const unknown = Object.keys(sent).filter((k) => sent[k] !== undefined && !known.includes(k));
  if (unknown.length > 0) throw new Refusal('unknown_field', t(`Unknown fields: ${unknown.sort().join(', ')}.`, `Неизвестные поля: ${unknown.sort().join(', ')}.`), 400);
}

/** A milestone from a file. */
export interface ImportedMilestone {
  readonly title: string;
  readonly due: string;
  readonly pinned?: boolean;
}
/** A card from a file: `milestone` can be the place of a milestone in the same file, from 0. */
export type PlannedCard = Omit<ImportedCard, 'milestone'> & { readonly milestone?: string | number | null };

/**
 * A plan from a file that a person has looked through: its milestones, then its cards (importCards), all of it or nothing. It only adds: the milestones
 * that are there keep their dates, and none of them is reached or cancelled by a file.
 */
export function importPlan(board: Board, sent: unknown, now: string, gate: Gate = AGENT_GATE): Card[] {
  const { cards, milestones = [] } = isObj(sent) ? sent : {};
  if (!Array.isArray(milestones) || !milestones.every(isObj)) throw new Refusal('invalid_list', t('milestones is a list of {title, due}.', 'milestones - список {title, due}.'), 400);
  const made = milestones.map((m) => {
    assertKnown(m, ['title', 'due', 'pinned']);
    try {
      return (changeTimeline(board, { title: m.title, due: m.due, do: 'add' }, now, gate) as Milestone).id;
    } catch (e) {
      if (!(e instanceof Refusal) || typeof m.title !== 'string') throw e;
      throw new Refusal(e.code, `"${m.title.slice(0, 80)}": ${e.message}`, e.status);
    }
  });
  const placed = (c: unknown): unknown => (isObj(c) && typeof c.milestone === 'number' ? { ...c, milestone: made[c.milestone] ?? String(c.milestone) } : c);
  // A plan can begin with its dates.
  const born = made.length > 0 && Array.isArray(cards) && cards.length === 0 ? [] : importCards(board, Array.isArray(cards) ? cards.map(placed) : cards, now, gate);
  // A pinned date remembers how much work there was, so it is pinned when the work has come.
  milestones.forEach((m, i) => pinnedOf(m) && changeTimeline(board, { do: 'edit', id: made[i], pinned: true }, now, gate));
  return born;
}

interface At {
  readonly board: Board;
  readonly tl: Timeline;
  /** What was sent, not checked yet. */
  readonly a: Readonly<Record<string, unknown>>;
  readonly now: string;
  readonly today: string;
}

const ACTS: Readonly<Record<TimelineAct, (at: At) => Milestone | null>> = {
  add(at) {
    const { board, tl, a, now } = at;
    assertRoom(tl);
    if (tl.milestones.length >= LIMITS.milestonesKept) {
      throw new Refusal('too_many_milestones', t(`A project keeps up to ${LIMITS.milestonesKept} milestones, those that are over too. Remove one that is not needed.`, `В проекте хранится до ${LIMITS.milestonesKept} контрольных точек вместе с закрытыми. Удалите ненужную.`));
    }
    const [title, due, cards, pinned] = [titleOf(a), comingDay(at, a.due), cardsNamed(board, a.cards), pinnedOf(a)];
    // A card may name a number nobody has: a merge of the file can lose a milestone. It is not given out, or that card would be in the new one by itself.
    const named = new Set([...board.cards, ...board.archive, ...board.trash].map((c) => c.milestone));
    while (named.has(`M-${tl.next_milestone}`)) tl.next_milestone += 1;
    const m: Milestone = { id: `M-${tl.next_milestone}`, title, due, created_at: now, shifts: [] };
    tl.next_milestone += 1;
    tl.milestones.push(m);
    tie(cards, m.id, now);
    if (pinned) pin(m, cards.length, now);
    return m;
  },

  edit(at) {
    const { board, a, now } = at;
    const m = found(at);
    const [title, add, take, pinned] = [a.title === undefined ? m.title : titleOf(a), cardsNamed(board, a.add), cardsNamed(board, a.take), pinnedOf(a)];
    if (add.length > 0 || pinned) assertGoesOn(m);
    m.title = title;
    tie(add.filter((c) => c.milestone !== m.id), m.id, now);
    tie(take.filter((c) => c.milestone === m.id), null, now);
    if (pinned && !m.pinned) {
      const { open, accepted } = partsOf(board).get(m.id) ?? NOTHING;
      pin(m, open.length + accepted.length, now);
    }
    if (pinned === false) delete m.pinned;
    return m;
  },

  shift(at) {
    const moves = movesNamed(at);
    if (moves.length === 0) throw new Refusal('invalid_body', t('Expected moves: [{id, from, to}].', 'Ожидается moves: [{id, from, to}].'), 400);
    const why = whyMoved(at);
    const { cause } = why;
    const pinned = moves.find(({ m }) => m.pinned);
    if (pinned && cause === undefined) {
      throw new Refusal('cause_required', t(`The date of "${pinned.m.title}" is pinned. Say why it moves.`, `Дата точки "${pinned.m.title}" закреплена. Скажите, почему она сдвигается.`));
    }
    const [{ m }, ...along] = moves;
    takeAlong(at, moves);
    put(m, moves[0].to, why, at.now);
    for (const x of along) put(x.m, x.to, { cause, with: m.id }, at.now);
    return m;
  },

  explain(at) {
    const m = found(at);
    const last = m.shifts.at(-1);
    if (!last || !isUnsaid(last) || last.with !== undefined) {
      throw new Refusal('nothing_to_explain', t(`The last change of the date of "${m.title}" has its cause already, or there was none.`, `У последнего сдвига точки "${m.title}" причина уже есть, или сдвигов не было.`));
    }
    const why = whyMoved(at);
    if (why.cause === undefined) throw new Refusal('cause_required', t(`Say why the date of "${m.title}" has moved.`, `Скажите, почему сдвинулась дата точки "${m.title}".`));
    say(last, why);
    // Those that went along with it were moved by the same act, and for the same cause.
    for (const x of at.tl.milestones) {
      const its = x.shifts.at(-1);
      if (its?.with === m.id && its.at === last.at && isUnsaid(its)) say(its, { cause: why.cause });
    }
    return m;
  },

  plan(at) {
    const { board, a, today } = at;
    const sent = a.cards;
    if (!Array.isArray(sent) || sent.length === 0 || sent.length > 5000 || !sent.every(isObj) || new Set(sent.map((x) => x.id)).size !== sent.length) {
      throw new Refusal('invalid_list', t('cards is a list of {id, from, to}, each card once.', 'cards - список {id, from, to}, каждая карточка один раз.'), 400);
    }
    const days = sent.map((x) => {
      assertKnown(x, ['id', 'from', 'to']);
      const card = board.cards.find((c) => c.id === x.id);
      if (!card) throw new Refusal('card_not_found', t(`Not on the board: ${String(x.id).slice(0, 20)}.`, `Нет на доске: ${String(x.id).slice(0, 20)}.`), 404);
      if (isAccepted(card.stage)) throw new Refusal('card_accepted', t(`${card.id} is accepted already: there is nothing left to plan.`, `${card.id} уже принята: планировать в ней нечего.`));
      const isNone = (day: unknown) => day === undefined || day === null;
      if (isNone(x.from) && isNone(x.to)) return { card, planned: undefined };
      const [from, to] = [dayNamed(at, x.from), dayNamed(at, x.to)];
      if (to < from) throw new Refusal('invalid_date', t('The last day is before the first one.', 'Последний день раньше первого.'));
      // The first day may be behind when the work has begun, or when it stood there already and only the end moves.
      if (to < today || (from < today && !isBegun(card) && from !== card.planned?.from)) {
        throw new Refusal('date_passed', t('These days have passed. Choose today or later.', 'Эти дни уже прошли. Выберите сегодня или позже.'));
      }
      return { card, planned: { from, to } };
    });
    // Not a change of the work, so `updated_at` of the cards stays as it is.
    for (const { card, planned } of days) {
      if (planned) card.planned = planned;
      else delete card.planned;
    }
    return null;
  },

  reach(at) {
    const { board, now, today } = at;
    const m = found(at);
    assertGoesOn(m);
    const parts = partsOf(board).get(m.id) ?? NOTHING;
    if (parts.open.length > 0) {
      const left = parts.open.slice(0, 5).map((c) => c.id).join(', ') + (parts.open.length > 5 ? '...' : '');
      throw new Refusal('cards_open', t(`"${m.title}" can be marked as reached only when all its cards are accepted. Not accepted yet: ${left}.`, `Отметить точку "${m.title}" пройденной можно, когда приняты все её карточки. Ещё не приняты: ${left}.`));
    }
    // A card may have been accepted where the next day has begun already.
    const on = acceptedOn(parts) ?? today;
    m.reached = { at: now, on: on < today ? on : today };
    return m;
  },

  reopen(at) {
    const m = found(at);
    if (goesOn(m)) throw new Refusal('not_closed', t(`"${m.title}" is neither reached nor cancelled.`, `Точка "${m.title}" и так в работе.`));
    assertRoom(at.tl);
    delete m.reached;
    delete m.cancelled;
    return m;
  },

  cancel(at) {
    const m = found(at);
    assertGoesOn(m);
    m.cancelled = { at: at.now, reason: whyNot(at.a) };
    return m;
  },

  remove(at) {
    const { board, tl, now } = at;
    const m = found(at);
    if (m.reached) assertGoesOn(m);
    if ((partsOf(board).get(m.id) ?? NOTHING).accepted.length > 0) {
      throw new Refusal(
        'milestone_has_work',
        m.cancelled
          ? t(`"${m.title}" has accepted work in it, so it cannot be removed. It is cancelled already and stays in the history.`, `Точку "${m.title}" не удалить: в ней есть принятая работа. Она уже отменена и останется в истории.`)
          : t(`"${m.title}" has accepted work in it, so it cannot be removed. Cancel it instead: it stays in the history.`, `Точку "${m.title}" не удалить: в ней есть принятая работа. Отмените точку, и она останется в истории.`),
      );
    }
    tie([...board.cards, ...board.archive, ...board.trash].filter((c) => c.milestone === m.id), null, now);
    tl.milestones.splice(tl.milestones.indexOf(m), 1);
    return m;
  },

  pause(at) {
    const { tl, a, now, today } = at;
    const reason = cleanReason(a.reason, () => new Refusal('reason_required', t('Say in one line why the project is paused: agents will read it.', 'Напишите одной строкой, почему проект на паузе: это прочтут и агенты.')));
    const [from, to] = [a.from === undefined || a.from === null ? today : dayNamed(at, a.from), a.to === undefined || a.to === null ? undefined : dayNamed(at, a.to)];
    if (to !== undefined && to < from) throw new Refusal('invalid_date', t('The last day of the pause is before its first day.', 'Последний день паузы раньше первого.'));
    if (tl.pauses.length >= LIMITS.pauses) throw new Refusal('too_many_pauses', t(`Up to ${LIMITS.pauses} pauses in a project.`, `В проекте до ${LIMITS.pauses} пауз.`));
    const other = tl.pauses.find((x) => (to === undefined || x.from <= to) && (x.to === undefined || from <= x.to));
    if (other) throw new Refusal('pause_overlaps', t(`There is a pause on these days already: "${other.reason}".`, `На эти дни пауза уже стоит: "${other.reason}".`));
    const pause: Pause = { at: now, from, ...(to === undefined ? {} : { to }), reason };
    moveByPause(at, pause);
    tl.pauses.push(pause);
    tl.pauses.sort((x, y) => (x.from < y.from ? -1 : 1));
    return null;
  },

  resume(at) {
    const { board, tl, a, today } = at;
    const from = a.from === undefined || a.from === null ? null : dayNamed(at, a.from);
    const pause = from === null ? pauseOn(board, today) : (tl.pauses.find((x) => x.from === from) ?? null);
    if (!pause) throw new Refusal('not_paused', t('The project is not paused.', 'Проект не на паузе.'));
    const over = pause.to !== undefined && pause.to < today;
    moveByPause(at, pause);
    // Today is a working day again. A pause that had not begun, or is taken back afterwards, was never there.
    if (pause.from >= today || over) tl.pauses.splice(tl.pauses.indexOf(pause), 1);
    else pause.to = dayPlus(today, -1);
    return null;
  },

  cancel_project({ tl, a, now }) {
    if (tl.cancelled) throw new Refusal('already_cancelled', t('This project is cancelled already.', 'Этот проект уже отменён.'));
    tl.cancelled = { at: now, reason: whyNot(a) };
    return null;
  },

  restore_project({ tl }) {
    if (!tl.cancelled) throw new Refusal('not_cancelled', t('This project is not cancelled.', 'Этот проект не отменён.'));
    delete tl.cancelled;
    return null;
  },
};

// ---------------------------------------------------------------------------------------------- what the acts are made of

function titleOf(a: Readonly<Record<string, unknown>>): string {
  const title = line({ title: a.title ?? '' }, 'title', LIMITS.milestone, t('What will be ready', 'Что будет готово'));
  if (!/[\p{L}\p{N}]/u.test(title)) throw new Refusal('title_required', t('Say what will be ready.', 'Напишите, что будет готово.'));
  return title;
}
const whyNot = (a: Readonly<Record<string, unknown>>): string =>
  cleanReason(a.reason, () => new Refusal('reason_required', t('Say in one line why this will not be done: agents will read it.', 'Напишите одной строкой, почему это не делаем: это прочтут и агенты.')));

/** Whether somebody counts on the date; `undefined`: nothing was said about it. */
function pinnedOf({ pinned }: Readonly<Record<string, unknown>>): boolean | undefined {
  if (pinned === undefined || pinned === null) return undefined;
  if (typeof pinned !== 'boolean') throw new Refusal('invalid_body', t('pinned is true or false.', 'pinned - это true или false.'), 400);
  return pinned;
}

function assertRoom({ milestones }: Timeline): void {
  if (milestones.filter(goesOn).length < LIMITS.milestones) return;
  throw new Refusal('too_many_milestones', t(`Up to ${LIMITS.milestones} milestones go on at once. First say that one is reached, or cancel one.`, `Одновременно в работе до ${LIMITS.milestones} контрольных точек. Сначала отметьте одну пройденной или отмените.`));
}

function dayNamed({ today }: At, day: unknown): string {
  if (typeof day !== 'string' || !isValidDate(day)) throw new Refusal('invalid_date', t('The date must look like YYYY-MM-DD.', 'Дата - в виде ГГГГ-ММ-ДД.'));
  if (Math.abs(daysTo(today, day)) > LIMITS.yearsAhead * 366) throw new Refusal('date_out_of_range', t(`This is more than ${LIMITS.yearsAhead} years from today. Check the year.`, `Между этим днём и сегодняшним больше ${LIMITS.yearsAhead} лет. Проверьте год.`));
  return day;
}
/** A day something is planned for. */
function comingDay(at: At, sent: unknown): string {
  const day = dayNamed(at, sent);
  if (day < at.today) throw new Refusal('date_passed', t('This day has passed. Choose today or later.', 'Этот день уже прошёл. Выберите сегодня или позже.'));
  return day;
}

function milestoneNamed({ tl }: At, id: unknown): Milestone {
  const m = typeof id === 'string' ? tl.milestones.find((x) => x.id === id) : undefined;
  if (!m) throw new Refusal('milestone_not_found', t('This milestone is not there any more. It may have been removed in another window.', 'Этой контрольной точки уже нет. Возможно, её удалили в другом окне.'), 404);
  return m;
}
const found = (at: At): Milestone => milestoneNamed(at, at.a.id);

function assertGoesOn(m: Milestone): void {
  if (goesOn(m)) return;
  throw new Refusal(
    'milestone_closed',
    m.reached ? t(`"${m.title}" is reached. Reopen it first.`, `Точка "${m.title}" уже пройдена. Сначала верните её в работу.`) : t(`"${m.title}" is cancelled. Reopen it first.`, `Точка "${m.title}" отменена. Сначала верните её в работу.`),
  );
}

/** Cards on the board or in the archive. */
function cardsNamed(board: Board, sent: unknown): Card[] {
  if (sent === undefined || sent === null) return [];
  if (!Array.isArray(sent) || sent.length > 5000 || !sent.every((x) => typeof x === 'string')) throw new Refusal('invalid_list', t(`Expected a list of card ids, such as ["${cardId(12)}"].`, `Ожидается список номеров карточек, например ["${cardId(12)}"].`), 400);
  const known = new Map([...board.cards, ...board.archive].map((c) => [c.id, c as Card]));
  const ids = [...new Set(sent as string[])];
  const missing = ids.filter((id) => !known.has(id));
  if (missing.length > 0) throw new Refusal('card_not_found', t(`Not on the board: ${missing.slice(0, 5).join(', ')}.`, `Нет на доске: ${missing.slice(0, 5).join(', ')}.`), 404);
  return ids.map((id) => known.get(id) as Card);
}

function tie(cards: readonly Card[], milestone: string | null, now: string): void {
  for (const card of cards) {
    if (milestone === null) delete card.milestone;
    else card.milestone = milestone;
    card.updated_at = now;
  }
}
const pin = (m: Milestone, cards: number, now: string): void => void (m.pinned = { at: now, first: m.due, cards });

/** The dates that were sent, every one of them checked before any is moved. */
function movesNamed(at: At): { m: Milestone; to: string }[] {
  const sent = at.a.moves ?? [];
  if (!Array.isArray(sent) || sent.length > LIMITS.milestones || !sent.every(isObj) || new Set(sent.map((x) => x.id)).size !== sent.length) {
    throw new Refusal('invalid_list', t('moves is a list of {id, from, to}, each milestone once.', 'moves - список {id, from, to}, каждая точка один раз.'), 400);
  }
  return sent.map((x) => {
    const m = milestoneNamed(at, x.id);
    assertGoesOn(m);
    const to = comingDay(at, x.to);
    if (x.from !== m.due) throw new Refusal('date_changed', t(`The date of "${m.title}" has been changed meanwhile. Nothing was moved: look again.`, `Дату точки "${m.title}" тем временем изменили. Ничего не сдвинуто: посмотрите ещё раз.`), 409);
    if (to === m.due) throw new Refusal('same_date', t(`"${m.title}" is due on this day already.`, `У точки "${m.title}" и так эта дата.`));
    if (m.shifts.length >= LIMITS.shifts) throw new Refusal('too_many_shifts', t(`The date of "${m.title}" has been changed ${LIMITS.shifts} times, and the board keeps no more. Cancel this milestone and set a new one.`, `Дату точки "${m.title}" меняли ${LIMITS.shifts} раз, больше доска не хранит. Отмените точку и поставьте новую.`));
    return { m, to };
  });
}

function causeOf(sent: unknown): string | undefined {
  if (sent === undefined || sent === null || sent === '') return undefined;
  const known = CAUSES.map((c) => c.id as string).filter((id) => id !== 'pause');
  if (typeof sent !== 'string' || !known.includes(sent)) throw new Refusal('invalid_cause', t(`The cause is one of: ${known.join(', ')}.`, `Причина - одна из: ${known.join(', ')}.`));
  return sent;
}

/** Why a date moves, as it was sent. "Something else" says nothing by itself: what happened and when has to come with it. */
function whyMoved(at: At): Pick<Shift, 'cause' | 'reason' | 'day'> {
  const { a, today } = at;
  const cause = causeOf(a.cause);
  const isNone = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');
  const reason = isNone(a.reason) ? undefined : cleanReason(a.reason, () => new Refusal('invalid_reason', t('Write the reason in words.', 'Напишите причину словами.')));
  const day = isNone(a.day) ? undefined : dayNamed(at, a.day);
  if (day !== undefined && day > today) throw new Refusal('day_ahead', t('This day has not come yet. When did it happen?', 'Этот день ещё не наступил. Когда это случилось?'));
  if (cause === 'other' && reason === undefined) throw new Refusal('reason_required', t('Say what happened: "something else" tells nothing by itself.', 'Напишите, что случилось: само "Другое" ни о чём не говорит.'));
  if (cause === 'other' && day === undefined) throw new Refusal('day_required', t('Say on which day it happened.', 'Скажите, в какой день это случилось.'));
  return { cause, reason, day };
}

/** The days of the cards go with the dates. Before the dates themselves are moved. */
function takeAlong({ board, today }: At, moves: readonly { readonly m: Milestone; readonly to: string }[]): void {
  for (const { card, planned } of plansAlong(board, moves.map(({ m, to }) => ({ id: m.id, from: m.due, to })), today)) card.planned = planned;
}

function moveByPause(at: At, pause: Pause): void {
  const moves = movesNamed(at);
  takeAlong(at, moves);
  for (const { m, to } of moves) put(m, to, { cause: 'pause', reason: pause.reason }, at.now);
}

const isUnsaid = (s: Pick<Shift, 'cause' | 'reason' | 'day'>): boolean => s.cause === undefined && s.reason === undefined && s.day === undefined;
const say = (s: Shift, said: Pick<Shift, 'cause' | 'reason' | 'day' | 'with'>): void => void Object.assign(s, Object.fromEntries(Object.entries(said).filter(([, v]) => v !== undefined)));

/** A date nobody counts on is tried on: several changes of one day are one line, and none at all when the date came back. */
function put(m: Milestone, to: string, said: Pick<Shift, 'cause' | 'reason' | 'day' | 'with'>, now: string): void {
  const last = m.shifts.at(-1);
  const again = last !== undefined && last.at.slice(0, 10) === now.slice(0, 10) && last.with === said.with && isUnsaid(last) && isUnsaid(said);
  const from = again ? last.from : m.due;
  if (again) m.shifts.pop();
  if (from !== to) {
    const line: Shift = { at: now, from, to };
    say(line, said);
    m.shifts.push(line);
  }
  m.due = to;
}

// ---------------------------------------------------------------------------------------------- what the board has seen

/** A time in one stage, from one moment to another; `to: null` lasts until now. */
export interface Stretch {
  readonly stage: StageId;
  readonly from: string;
  readonly to: string | null;
}

/**
 * How the card went through the stages, from the moment its work began until it was accepted: the bar on the scale. Time in Inbox, in the
 * archive and in the trash is not work and is left out, so a card that came back to Inbox has a gap in its bar.
 */
export function stretchesOf(card: Pick<Card, 'history'>): Stretch[] {
  const moves = card.history.filter((h) => h.from !== h.to && isMoment(h.at));
  return moves.flatMap((h, i) => {
    const stage = h.to as StageId;
    return STAGE_IDS.includes(stage) && stage !== 'inbox' && !isAccepted(stage) ? [{ stage, from: h.at, to: moves[i + 1]?.at ?? null }] : [];
  });
}

/** The stage in which the work waits for the human. */
export const waitsForHuman = (stage: StageId): boolean => stage === 'verify';
/** Cards of a milestone the human has to look at now. */
export const waitingOf = (parts: Parts): Card[] => parts.open.filter((c) => waitsForHuman(c.stage) || openQuestions(c).length > 0);

/** Where the work of a milestone stands, whatever its date is. */
export type Standing = 'cancelled' | 'reached' | 'accepted' | 'empty' | 'handed_over' | 'going' | 'not_begun';
export function standingOf(m: Milestone, parts: Parts = NOTHING): Standing {
  if (m.cancelled) return 'cancelled';
  if (m.reached) return 'reached';
  if (parts.open.length === 0) return parts.accepted.length > 0 ? 'accepted' : 'empty';
  if (parts.open.every((c) => waitsForHuman(c.stage))) return 'handed_over';
  return parts.accepted.length > 0 || parts.open.some((c) => c.stage !== 'inbox') ? 'going' : 'not_begun';
}

/** The day the last of its cards was accepted; `null` when the board does not know. */
export const acceptedOn = (parts: Parts): string | null => parts.accepted.flatMap((c) => acceptedAt(c)?.slice(0, 10) ?? []).filter(isValidDate).sort().at(-1) ?? null;

/** What an agent is told about the milestones that go on, the nearest first. */
export const milestonesForAgents = (board: Board): { id: string; title: string; due: string; accepted: string }[] => {
  const parts = partsOf(board);
  return inOrder((board.timeline?.milestones ?? []).filter(goesOn)).map((m) => {
    const { open, accepted } = parts.get(m.id) ?? NOTHING;
    return { id: m.id, title: m.title, due: m.due, accepted: `${accepted.length} of ${open.length + accepted.length}` };
  });
};

// How the cards are looked at: the filter, the grouping and the colours. Pure functions, shared by the board and the list.
// Nothing of this is written to a board file.

import { ACCEPTED_STAGES, DATA_CLASSES, TRACKS, goesOn, hasCriteria, localIso, milestoneOf, openQuestions } from '../domain/board.ts';
import type { Board, Card, DataClassId, Milestone, TrackId } from '../domain/board.ts';
import { inOrder } from '../domain/timeline.ts';
import { t } from '../i18n/index.ts';
import { dayShort } from './timeline/words.ts';

// ---------------------------------------------------------------------------------------------- filter

/** Questions about the state of a card, asked with one check mark each. */
export const ONLY = [
  { id: 'asked', get title() { return t('Waiting for your answer', 'Ждут вашего ответа'); } },
  { id: 'held', get title() { return t('An agent is at work', 'В работе у агента'); } },
  { id: 'recent', get title() { return t('Changed in the last 7 days', 'Менялись за 7 дней'); } },
  { id: 'no_criteria', get title() { return t('Without acceptance criteria', 'Без критериев приёмки'); } },
  { id: 'pull_trouble', get title() { return t('Pull request needs attention', 'Pull request требует внимания'); } },
] as const;
export type OnlyId = (typeof ONLY)[number]['id'];

export interface KanbanFilter {
  readonly query: string;
  readonly tracks: ReadonlySet<TrackId>;
  readonly dataClasses: ReadonlySet<DataClassId>;
  /** `null`: any; an empty string: cards without one. */
  readonly section: string | null;
  readonly owner: string | null;
  readonly only: ReadonlySet<OnlyId>;
}

export const EMPTY_FILTER: KanbanFilter = { query: '', tracks: new Set(), dataClasses: new Set(), section: null, owner: null, only: new Set() };

/** What the card itself does not know: who holds it now, what GitHub says, what was said when it was handed over and what its milestone is called. */
export interface CardFacts {
  readonly held: boolean;
  readonly pullTrouble: boolean;
  /** The search has found its words in what was said at a hand-over. */
  readonly said?: boolean;
  /** The title of its milestone. */
  readonly milestone?: string;
}

/** How many conditions are set, the search aside: it is always in sight. */
export const conditionsOf = (f: KanbanFilter): number => f.tracks.size + f.dataClasses.size + f.only.size + (f.section === null ? 0 : 1) + (f.owner === null ? 0 : 1);
export const filterIsActive = (f: KanbanFilter): boolean => f.query.trim() !== '' || conditionsOf(f) > 0;

const WEEK = 7 * 86_400_000;
const NO_FACTS: CardFacts = { held: false, pullTrouble: false };

export function matchesFilter(card: Card, f: KanbanFilter, facts: CardFacts = NO_FACTS, now: number = Date.now()): boolean {
  if (f.tracks.size > 0 && !f.tracks.has(card.track)) return false;
  if (f.dataClasses.size > 0 && !f.dataClasses.has(card.data_class)) return false;
  if (f.section !== null && card.section !== f.section) return false;
  if (f.owner !== null && card.ok_owner !== f.owner) return false;
  if (f.only.has('asked') && openQuestions(card).length === 0) return false;
  if (f.only.has('held') && !facts.held) return false;
  if (f.only.has('pull_trouble') && !facts.pullTrouble) return false;
  if (f.only.has('no_criteria') && hasCriteria(card)) return false;
  if (f.only.has('recent') && !(now - Date.parse(card.updated_at) <= WEEK)) return false;
  return facts.said === true || matchesQuery(card, f.query, facts.milestone);
}

function matchesQuery(card: Card, query: string, milestone = ''): boolean {
  const q = query.trim().toLowerCase();
  return q === '' || [card.id, card.title, card.section, card.ok_owner, milestone, ...card.criteria.map((c) => c.text)].some((s) => s.toLowerCase().includes(q));
}

/**
 * The same search for the tabs that speak of cards by number: the costs and the log. They remember cards that have left the
 * board, so the archive and the trash are looked through as well, and a deleted card is found by its number. The log speaks of
 * milestones too: one is found by its title.
 */
export function finds(
  board: { readonly cards: readonly Card[]; readonly archive: readonly Card[]; readonly trash: readonly Card[] } & Pick<Board, 'timeline'>,
  query: string,
  saidIn: ReadonlySet<string> = new Set(),
): (id: string | null) => boolean {
  const q = query.trim().toLowerCase();
  if (q === '') return () => true;
  const found = new Set([
    ...[...board.cards, ...board.archive, ...board.trash].filter((c) => matchesQuery(c, q, milestoneOf(board, c.milestone)?.title)).map((c) => c.id),
    ...(board.timeline?.milestones ?? []).filter((m) => m.title.toLowerCase().includes(q)).map((m) => m.id),
  ]);
  return (id) => id !== null && (found.has(id) || saidIn.has(id) || id.toLowerCase().includes(q));
}

export function toggled<T>(set: ReadonlySet<T>, value: T, on: boolean = !set.has(value)): Set<T> {
  const next = new Set(set);
  if (on) next.add(value);
  else next.delete(value);
  return next;
}

// ---------------------------------------------------------------------------------------------- grouping

/** A field of the card that splits the board into groups. */
export type GroupField = 'section' | 'track' | 'data_class' | 'ok_owner' | 'milestone';
export type GroupBy = GroupField | 'none';
export type ColourField = 'section' | 'track' | 'data_class';
export type ColourBy = ColourField | 'none';

export const GROUPS = [
  { id: 'none', get title() { return t('No grouping', 'Без группировки'); } },
  { id: 'section', get title() { return t('Section', 'Раздел'); } },
  { id: 'track', get title() { return t('Task size', 'Размер задачи'); } },
  { id: 'data_class', get title() { return t('Data class', 'Класс данных'); } },
  { id: 'ok_owner', get title() { return t('Who says OK', 'Владелец "ок"'); } },
] as const satisfies ReadonlyArray<{ id: GroupBy; title: string }>;
const BY_MILESTONE = { id: 'milestone', get title() { return t('Milestone', 'Контрольная точка'); } } as const satisfies { id: GroupBy; title: string };

type WithTimeline = Pick<Board, 'timeline'>;
/** What this board can be grouped by: by milestone only where there are milestones. */
export const groupingsOf = (board: WithTimeline): ReadonlyArray<{ readonly id: GroupBy; readonly title: string }> => (board.timeline?.milestones.length ? [...GROUPS, BY_MILESTONE] : GROUPS);
/** How this board is grouped. The choice is remembered for all the projects of a person, and not every one of them has milestones. */
export const groupOf = (view: Pick<KanbanView, 'group'>, board: WithTimeline): GroupBy => groupingsOf(board).find((g) => g.id === view.group)?.id ?? 'none';

export const COLOURS = [
  { id: 'section', get title() { return t('Section', 'Раздел'); } },
  { id: 'track', get title() { return t('Size', 'Размер'); } },
  { id: 'data_class', get title() { return t('Data class', 'Класс данных'); } },
] as const satisfies ReadonlyArray<{ id: ColourField; title: string }>;

/** The day a milestone is due, or what has become of it. */
export function milestoneDay(m: Milestone, today: string = localIso(new Date()).slice(0, 10)): string {
  if (m.cancelled) return t('cancelled', 'отменена');
  return m.reached ? t(`reached ${dayShort(m.reached.on, today)}`, `пройдена ${dayShort(m.reached.on, today)}`) : dayShort(m.due, today);
}
/** A milestone where cards are spoken of. */
export const milestoneTitle = (m: Milestone, today?: string): string => `${m.title} · ${milestoneDay(m, today)}`;
/** The milestones a card can be put into: those that go on, by their days. The ones in `kept` stay whatever has become of them. */
export const milestonesFor = (board: WithTimeline, ...kept: readonly (string | null | undefined)[]): Milestone[] =>
  inOrder((board.timeline?.milestones ?? []).filter((m) => goesOn(m) || kept.includes(m.id)));

/** With more milestones reached than this, all but the last few share one row: a board of thirty releases does not begin with the past. */
export const REACHED = { shown: 5, kept: 3 };
const EARLIER = 'earlier';
/** What the field says about a card, as the value of its row. A milestone the board no longer knows is none. */
export function valueBy(field: GroupField, board: WithTimeline = {}): (card: Card) => string {
  if (field !== 'milestone') return (card) => card[field];
  const milestones = inOrder(board.timeline?.milestones ?? []);
  const reached = milestones.filter((m) => m.reached);
  const earlier = new Set(reached.length > REACHED.shown ? reached.slice(0, -REACHED.kept) : []);
  const rows = new Map(milestones.map((m) => [m.id, earlier.has(m) ? EARLIER : m.id]));
  return (card) => rows.get(card.milestone ?? '') ?? '';
}
/** The row of a milestone that is reached or cancelled: nothing is added to it, and it is folded until somebody looks into it. */
export const isOver = (field: GroupField, value: string, board: WithTimeline): boolean => field === 'milestone' && value !== '' && !goesOn(milestoneOf(board, value));

/** How a value of the field reads on the screen. */
export function valueTitle(field: GroupField, value: string, board: WithTimeline = {}): string {
  if (field === 'track') return TRACKS.find((x) => x.id === value)?.title ?? value;
  if (field === 'data_class') return DATA_CLASSES.find((x) => x.id === value)?.title ?? value;
  if (field === 'milestone') {
    const m = milestoneOf(board, value);
    if (m !== undefined) return milestoneTitle(m);
    return value === EARLIER ? t('Reached earlier', 'Пройдено раньше') : t('No milestone', 'Без точки');
  }
  if (value !== '') return value;
  return field === 'section' ? t('No section', 'Без раздела') : t('Nobody is named', 'Никто не назван');
}

/** The values of the field on this board, in the order they are shown: known lists keep theirs, milestones go by their days, the rest goes by open work. */
export function valuesOf(cards: readonly Card[], field: GroupField, board: WithTimeline = {}): string[] {
  const present = new Set(cards.map(valueBy(field, board)));
  if (field === 'track') return TRACKS.map((x) => x.id as string).filter((x) => present.has(x));
  if (field === 'data_class') return DATA_CLASSES.map((x) => x.id as string).filter((x) => present.has(x));
  if (field === 'milestone') return [EARLIER, ...inOrder(board.timeline?.milestones ?? []).map((m) => m.id), ''].filter((x) => present.has(x));
  const open = new Map<string, number>();
  for (const c of cards) if (!ACCEPTED_STAGES.includes(c.stage)) open.set(c[field], (open.get(c[field]) ?? 0) + 1);
  return [...present].sort((a, b) => Number(a === '') - Number(b === '') || (open.get(b) ?? 0) - (open.get(a) ?? 0) || a.localeCompare(b));
}

// ---------------------------------------------------------------------------------------------- colours

/** How many colours can still be told apart. The rest of the values stays without one. */
export const MARKS = 7;

/**
 * Which colour a value has, 1 to 7. A colour belongs to the value and not to its place in a sorted list: the filter does
 * not repaint the cards. With more than seven sections the seven largest get one, the archive counted.
 */
export function marksOf(board: { readonly cards: readonly Card[]; readonly archive: readonly Card[] }, field: ColourField): Map<string, number> {
  if (field === 'track') return new Map(TRACKS.map((x, i) => [x.id, i + 1]));
  if (field === 'data_class') return new Map(DATA_CLASSES.map((x, i) => [x.id, i + 1]));
  const seen = new Map<string, { cards: number; first: number }>();
  for (const c of [...board.cards, ...board.archive]) {
    if (c.section === '') continue;
    const n = Number(c.id.slice(2));
    const was = seen.get(c.section);
    seen.set(c.section, was ? { cards: was.cards + 1, first: Math.min(was.first, n) } : { cards: 1, first: n });
  }
  const largest = [...seen].sort(([, a], [, b]) => b.cards - a.cards || a.first - b.first).slice(0, MARKS);
  return new Map(largest.sort(([, a], [, b]) => a.first - b.first).map(([section], i) => [section, i + 1]));
}

// ---------------------------------------------------------------------------------------------- the face of a card

/**
 * What a card may say besides its title, number and progress. All of it is in the card window anyway, so on the board it is
 * shown only when asked for. What needs a person (a question, no criteria, sensitive data, an agent at work, trouble with a pull request)
 * is not on this list: a card always shows it.
 */
export const FACTS = [
  { id: 'track', get title() { return t('Task size', 'Размер задачи'); } },
  { id: 'section', get title() { return t('Section', 'Раздел'); } },
  { id: 'data_class', get title() { return t('Data class', 'Класс данных'); } },
  { id: 'ok_owner', get title() { return t('Who says OK', 'Владелец "ок"'); } },
  { id: 'date', get title() { return t('Date', 'Дата'); } },
  { id: 'work', get title() { return t('Commit and documents', 'Коммит и документы'); } },
] as const;
export type FactId = (typeof FACTS)[number]['id'];

// ---------------------------------------------------------------------------------------------- what is remembered

export interface KanbanView {
  readonly group: GroupBy;
  /** What the cards say, in the order of `FACTS`. */
  readonly facts: readonly FactId[];
  /** The switch of the colours. Switched on again, they go by the same field as before. */
  readonly coloured: boolean;
  /** `null`: not chosen yet, so by section where the project has sections, and by task size where it has none. */
  readonly colour: ColourField | null;
}
export const DEFAULT_VIEW: KanbanView = { group: 'none', facts: ['track'], coloured: true, colour: null };

export function colourOf(view: KanbanView, cards: readonly Card[]): ColourBy {
  if (!view.coloured) return 'none';
  return view.colour ?? (cards.some((c) => c.section !== '') ? 'section' : 'track');
}

/** What the browser kept, checked: an older page may have written something else. */
export function readView(text: string | null): KanbanView {
  try {
    const raw = JSON.parse(text ?? '{}') as { group?: unknown; facts?: unknown; coloured?: unknown; colour?: unknown };
    const facts = raw.facts;
    return {
      group: [...GROUPS, BY_MILESTONE].find((g) => g.id === raw.group)?.id ?? DEFAULT_VIEW.group,
      facts: Array.isArray(facts) ? FACTS.map((f) => f.id).filter((id) => facts.includes(id)) : DEFAULT_VIEW.facts,
      // An earlier page kept "no colours" as one of the fields.
      coloured: raw.coloured !== false && raw.colour !== 'none',
      colour: COLOURS.find((c) => c.id === raw.colour)?.id ?? DEFAULT_VIEW.colour,
    };
  } catch {
    return DEFAULT_VIEW;
  }
}

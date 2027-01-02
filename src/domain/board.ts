// The SDLC board: rules and commands. A pure module with no I/O and no clock. Both the server (it decides and writes the
// file) and the page (it explains in advance why something is not allowed) import it: one rule lives in one place.
//
// Rules the server holds:
//   - a card without acceptance criteria does not leave Inbox;
//   - Plan and Build hold no more cards than their WIP limit;
//   - Release is entered only from Verify, with every criterion checked, and Retro only from Release;
//   - an agent hands a card over with what it decided by itself; a card of size Large (`full`) also with a short report, and one
//     with sensitive data with its risks. A human is never held up by a report an agent owes;
//   - ACCEPTANCE IS A HUMAN ACT: Release, Retro, the archive, deletion and WIP limits are closed to agents, and so is
//     loosening a card (a lower data class or track, rewritten criteria once the work has started);
//     No setting opens this to an agent, and what the human said in a chat does not either: the board could not check it;
//   - a card id (K-001, K-002, ...) is never reused, not even after deletion: docs/pdlc/<id>/ may refer to it;
//   - only accepted work goes to the archive; the trash needs a one-line reason. A card moves whole and is never in two
//     places at once;
//   - a move made by a human is their word: it leaves a journal line that the agent reads and acknowledges;
//   - the timeline (milestones, their dates, a pause of the project) is the human's, and it is optional: see timeline.ts. While the
//     project is paused or cancelled, agents start nothing new; what is begun may be handed over.
//
// The file format is snake_case and described in docs/DATA-CONTRACT.md: it is a contract with the projects that read
// <project>/board/tasks.json themselves.

import { t } from '../i18n/index.ts';

export const SCHEMA = 3;
export const BOARD_FILE = 'board/tasks.json';
export const ACTIVITY_FILE = 'board/activity.jsonl';
export const PDLC_DIR = 'docs/pdlc';

// `hint` is a getter: the text is read in the language of whoever asks, not of the module load.
export const STAGES = [
  { id: 'inbox', title: 'Inbox', get hint() { return t('Incoming: a request or an idea. It leaves only with acceptance criteria.', 'Входящее: запрос или идея. Дальше - только с критериями приёмки.'); } },
  { id: 'discovery', title: 'Discovery', get hint() { return t('Understand the task: whose problem, why, what already exists.', 'Понять задачу: чья проблема, зачем, что уже есть.'); } },
  { id: 'design', title: 'Design', get hint() { return t('The solution and its boundary: how it will work.', 'Решение и его граница: как будет устроено.'); } },
  { id: 'plan', title: 'Plan', get hint() { return t('Steps, and a check that the work fits. WIP limit.', 'Шаги и проверка, что работа влезает. WIP-лимит.'); } },
  { id: 'build', title: 'Build', get hint() { return t('In progress. WIP limit.', 'Делается. WIP-лимит.'); } },
  { id: 'verify', title: 'Verify', get hint() { return t('Checked against the acceptance criteria.', 'Проверка по критериям приёмки.'); } },
  { id: 'release', title: 'Release', get hint() { return t('A person accepted the work.', 'Работу принял человек.'); } },
  { id: 'retro', title: 'Retro', get hint() { return t('What we learned. The card is closed.', 'Что узнали. Карточка закрыта.'); } },
] as const;

export type StageId = (typeof STAGES)[number]['id'];
export const STAGE_IDS: readonly StageId[] = STAGES.map((s) => s.id);
export const stageTitle = (id: StageId): string => STAGES.find((s) => s.id === id)?.title ?? id;

export const WIP_STAGES = ['plan', 'build'] as const;
export type WipStage = (typeof WIP_STAGES)[number];
export const DEFAULT_WIP: Readonly<Record<WipStage, number>> = { plan: 3, build: 3 };
export const isWipStage = (s: string): s is WipStage => (WIP_STAGES as readonly string[]).includes(s);

/** Accepted work: only from here does a card go to the archive or get committed from the board. */
export const ACCEPTED_STAGES: readonly StageId[] = ['release', 'retro'];

/** Task size on the screen. In the file, the API and the connector the field keeps its first name, `track`: agents write it. */
export const TRACKS = [
  { id: 'trivial', get title() { return t('Trivial', 'Мелкая'); } },
  { id: 'small', get title() { return t('Small', 'Средняя'); } },
  // The stored value is older than the word people read.
  { id: 'full', get title() { return t('Large', 'Крупная'); } },
] as const;
export type TrackId = (typeof TRACKS)[number]['id'];

// From the least to the most sensitive: the order is used (an agent may raise the class but not lower it).
export const DATA_CLASSES = [
  { id: 'public', get title() { return t('Public', 'Открытые'); } },
  { id: 'internal', get title() { return t('Internal', 'Внутренние'); } },
  { id: 'confidential', get title() { return t('Confidential', 'Конфиденциальные'); } },
  { id: 'personal', get title() { return t('Personal data', 'Персональные данные'); } },
] as const;
export type DataClassId = (typeof DATA_CLASSES)[number]['id'];
/** Classes that must not reach a public repository and are handed over with their risks, whatever the size. */
export const SENSITIVE_DATA_CLASSES: readonly DataClassId[] = ['confidential', 'personal'];

/** Places off the board. `word` is for the journal and the dialog. */
export const SHELVES = [
  { id: 'archive', get title() { return t('Archive', 'Архив'); }, get word() { return t('archive', 'архив'); } },
  { id: 'trash', get title() { return t('Trash', 'Корзина'); }, get word() { return t('trash', 'корзина'); } },
] as const;
export type ShelfId = (typeof SHELVES)[number]['id'];
export const shelfWord = (id: ShelfId): string => SHELVES.find((s) => s.id === id)?.word ?? id;

export const LIMITS = {
  title: 200,
  criterion: 300,
  /** What was got on a criterion: "40 of 40". The rest belongs to the record and the documents. */
  result: 300,
  criteria: 50,
  /** The name of a check that can be run again. */
  test: 100,
  /** Pinned requirements that hold at once in one section: whoever works there answers for each of them, every time. */
  requirements: 30,
  /** All that a project keeps, those that were dropped too. */
  requirementsKept: 1000,
  /** Cards that come from a file at once. */
  imported: 300,
  owner: 100,
  line: 500,
  section: 120,
  /** The name of a new section. An older, longer one stays valid: cards may keep it and join it. */
  newSection: 40,
  record: 50_000,
  reason: 200,
  /** What the human answered to a question. */
  word: 500,
  /** Each part of the report of a hand-over. Short on purpose: it is read before accepting, and every word costs tokens. */
  report: 600,
  /** A question of an agent to the human, and one way to answer it. */
  question: 300,
  option: 150,
  options: 4,
  /** Waiting at once on one card: more of them is a card nobody has thought through. */
  openQuestions: 3,
  questions: 50,
  /** What an agent decided without the human, one line each, said when it hands the card over. */
  ownDecision: 200,
  ownDecisions: 10,
  sourceField: 60,
  wipMin: 1,
  wipMax: 99,
  /** Estimated spend of a task in tokens (see economics.ts). A trillion is more than any task will ever take. */
  estimateMax: 1_000_000_000_000,
  pulls: 20,
  /** Milestones that go on at once, and all that a project keeps, those that are over too. */
  milestones: 50,
  milestonesKept: 500,
  milestone: 100,
  /** Changes of the date of one milestone. */
  shifts: 100,
  pauses: 50,
  /** How far from today a milestone may stand: a slip in the year is noticed at once. */
  yearsAhead: 10,
} as const;

/** Who checks a criterion, from the least strict: an agent may raise it but not lower it. Absent: whoever does the work. */
export const CHECKERS = [
  { id: 'other_agent', get title() { return t('Another agent', 'Другой агент'); } },
  { id: 'human', get title() { return t('A person', 'Человек'); } },
] as const;
export type CheckerId = (typeof CHECKERS)[number]['id'];
export const checkerTitle = (id: CheckerId): string => CHECKERS.find((c) => c.id === id)?.title ?? id;

/** Only `text` and `done` are always there: cards older than the rest stay as they are. The gates read `done` and nothing else. */
export interface Criterion {
  text: string;
  /** Checked, and it holds. */
  done: boolean;
  /** Checked, and it does not hold. An open criterion without this mark has not been checked. */
  failed?: true;
  /** What was got, in one line: "40 of 40", "38 of 40"; for one that is not checked, why. */
  result?: string;
  check_by?: CheckerId;
  /** Who gave the mark and the result: the name of the agent, empty if it gave none; `null` is a human. Set by the board. */
  checked_by?: string | null;
  /** The mark was given before the card was sent back, and nobody has looked since. Set by the board, gone with the next answer. */
  before_return?: true;
  /** The name of a check that gave the result and can be run again. Without it there is only the word of whoever checked. */
  test?: string;
  /** A human wants it to hold in later work too. When the card is accepted, the mark becomes a requirement (Requirement) and is gone from here. */
  pin?: true;
}

/** What is said of a pinned requirement in later work. */
export const STANDS = ['holds', 'broken', 'unchecked'] as const;
export type Stands = (typeof STANDS)[number];

/** What showed that a requirement holds. A test can be run again and the word of an agent cannot, so the two are told apart. */
export interface Proof {
  /** What was got: "12 of 12". */
  result?: string;
  test?: string;
  /** Who said so: the name of an agent, empty if it gave none; `null` is a human. */
  checked_by?: string | null;
  /** That agent had not done the work itself. Set by the board when the work is accepted. */
  other?: true;
}

/** What was said about one pinned requirement in the work of a card. It stays with the card in the words of that day. */
export interface RequirementAnswer extends Proof {
  /** Of the requirement: R-1. */
  id: string;
  /** Its words then. An answer to other words is no answer. */
  text: string;
  state: Stands;
  /** Said before the card was sent back, and not since. */
  before_return?: true;
}

/** A human has changed the words of a requirement or dropped it: the business wants something else now. */
export interface RequirementChange {
  at: string;
  reason: string;
  /** The card that has brought it up. */
  card?: string;
  /** Who did it, on a board that several people work on. */
  by?: string;
}

/**
 * A criterion that has to hold after its card is accepted too: a human has pinned it. Whoever works in the same section later says whether it does. Where it
 * was shown last is not kept here but found on the accepted cards (requirements.ts), so work that is taken back takes its proof along.
 */
export interface Requirement {
  /** R-1, R-2: never reused. */
  id: string;
  text: string;
  /** The section of the board it holds in. */
  section: string;
  /** The card it was accepted with. */
  card: string;
  at: string;
  /** Who pinned it, on a board that several people work on. */
  by?: string;
  /** What had shown it on that card. */
  proof: Proof;
  /** How its words have changed, the oldest first. `was`: the words before. */
  changes?: (RequirementChange & { was: string })[];
  /** It is not wanted any more. */
  dropped?: RequirementChange;
}

/** What was accepted once and has to go on holding. A board where nothing was ever pinned has none of it. */
export interface Requirements {
  /** The number of the next one. */
  next: number;
  /** In the order they were pinned. */
  list: Requirement[];
}

/** A criterion of an accepted card as it was before a human changed or removed it. */
export interface FormerCriterion {
  text: string;
  /** What had been got on it. */
  result?: string;
  /** When it was changed. */
  at: string;
  /** Who changed it, on a board that several people work on. */
  by?: string;
}

/** Where a card was or went: a stage or a place off the board. */
export type Place = StageId | ShelfId;

export interface StageMove {
  at: string;
  from: Place;
  to: Place;
  /** The human's words an agent quoted when it moved the card to Release. Absent when a human moved it. */
  word?: string;
  /** Why the card was sent back (see isReturn). Absent on other moves and on returns made before the board asked. */
  reason?: string;
  /**
   * What the agent decided without the human, said when it handed the card over (see isHandOver). An empty list is its word that there
   * was nothing. Absent on other moves, on moves by a human and on those made before the board asked.
   */
  own_decisions?: string[];
  /** Accepted by one press together with others (acceptTogether): how many cards there were in all. Absent when it was accepted by itself. */
  together?: number;
}

/**
 * A choice that is the human's to make, asked by an agent on the card. It is open until `closed_at`; then it has either an `answer` or
 * the reason why it was `withdrawn`. It stays on the card: who decided what, and when.
 */
export interface Question {
  /** From 1, in the order they were asked. */
  id: number;
  text: string;
  options: string[];
  /** The number of the option the agent would take, from 1. */
  advice?: number;
  at: string;
  /** The name of the agent, empty if it gave none. */
  asked_by: string;
  closed_at?: string;
  /** One of the options or the human's own words. */
  answer?: string;
  /** `null`: the human, on the board page. A name: the agent that quotes what the human said elsewhere. */
  answered_by?: string | null;
  withdrawn?: string;
}

/** Where the card was imported from: the system and its number there ("jira", "ABC-242"). */
export interface CardSource {
  system: string;
  ref: string;
}

export interface Card {
  id: string;
  title: string;
  track: TrackId;
  data_class: DataClassId;
  criteria: Criterion[];
  /** The card's documents in the project: docs/pdlc/<id>/. */
  docs: string;
  /** Who accepts the work. */
  ok_owner: string;
  date: string;
  stage: StageId;
  /** What is true about the work right now, in one line. */
  state: string;
  /** What comes next, in one line. */
  next: string;
  /** The topic or backlog section the card belongs to. */
  section: string;
  /** The task record in sections (see record.ts): what it is, why, how to check it, the commit message. */
  record: string;
  /**
   * In the file only: the text of an accepted card is in the database of the board, and `record` is empty (see server/records.ts).
   * The board reads the text back, so whoever sees this sees a text that the database does not have.
   */
  record_ref?: RecordRef;
  source: CardSource | null;
  /**
   * Estimated spend of the task in tokens, set by a human or an agent. Optional: absent or `null` means a forecast from
   * the history of accepted cards (see economics.ts).
   */
  estimate_tokens?: number | null;
  /**
   * Numbers of the card's pull requests on GitHub, set by a human or an agent. Optional: a pull request that names the card
   * is found without it (see server/pulls.ts).
   */
  pull_requests?: number[];
  /** The card whose defect this one repairs, on the same board. Optional. */
  fixes?: string | null;
  /** The milestone this card is a part of. Optional. */
  milestone?: string | null;
  /**
   * The days ahead a human has planned for it, the first and the last one included. Only the timeline writes it (timeline.ts): the forecast does not know
   * of it, and no agent is held to it. Optional.
   */
  planned?: { from: string; to: string };
  /** What agents have asked the human about this card, the oldest first. Optional. */
  questions?: Question[];
  /**
   * Criteria of the accepted card that a human has changed or removed, the oldest first: what was accepted does not become something else without a
   * trace. Only the board writes it (see updateCard). Optional.
   */
  former_criteria?: FormerCriterion[];
  /** What was said here about the pinned requirements of its section. When the card is accepted it is written down for the last time. Optional. */
  requirements?: RequirementAnswer[];
  /** What the work was expected to take when it started. Only the board writes it, once (see firstForecast). */
  forecast?: SavedForecast;
  created_at: string;
  updated_at: string;
  history: StageMove[];
}

/** Where the text of the card is and which one it is. */
export interface RecordRef {
  in: 'board.db';
  sha256: string;
  chars: number;
}

/** About how much, and between what the middle half of such cards lies; `null` where there are too few of them to say. */
export interface ForecastSpan {
  about: number;
  low: number | null;
  high: number | null;
}

export const SAVED_BASES = ['track', 'all', 'manual'] as const;

/** A forecast that can be held against what came out: made before the work, and nothing changes it afterwards. */
export interface SavedForecast {
  at: string;
  /** Accepted cards of the same size, or the estimate on the card. `all`, cards of every size, is only in older boards: nothing is counted from it now. */
  basis: (typeof SAVED_BASES)[number];
  /** The size the card had then. */
  track: TrackId;
  /** How many accepted cards it is made from; 0 for an estimate. */
  cards: number;
  tokens: ForecastSpan;
  /** At API prices of that day; `null` when none of those cards has a price. */
  usd: ForecastSpan | null;
}

export interface ShelfInfo {
  at: string;
  /** Where the card returns: the stage it left. */
  from: StageId;
  /** Why it is not being done: for the trash; `null` in the archive. */
  reason: string | null;
}

export interface ShelvedCard extends Card {
  shelf: ShelfInfo;
}

/** A journal line: a move or an answer made by a human. The agent reads the journal first and acknowledges the lines it has used. */
export interface JournalEntry {
  id: string;
  at: string;
  card: string;
  /** An `answer` moves nothing: `from` and `to` are the stage of the card, `reason` is what was answered. */
  kind: 'move' | 'shelve' | 'restore' | 'answer';
  from: Place;
  to: Place;
  /** The card it was put before; `null` means at the end, or that order is not the point. */
  before: string | null;
  reason: string | null;
  /** The same line in words. */
  text: string;
}

/** Why a date somebody counts on has moved. `pause` is written by the board, when a project goes on after a pause. */
export const CAUSES = [
  { id: 'client', get title() { return t('The client asked', 'Попросил заказчик'); } },
  { id: 'regulator', get title() { return t('Regulator', 'Регулятор'); } },
  { id: 'others', get title() { return t('Waited for others', 'Ждали других'); } },
  { id: 'more_work', get title() { return t('More work came in', 'Добавилась работа'); } },
  { id: 'harder', get title() { return t('Harder than we thought', 'Сложнее, чем думали'); } },
  { id: 'priority', get title() { return t('Other work came first', 'Другое важнее'); } },
  { id: 'outside', get title() { return t('Outside circumstances', 'Внешние обстоятельства'); } },
  { id: 'other', get title() { return t('Something else', 'Другое'); } },
  { id: 'pause', get title() { return t('Pause', 'Пауза'); } },
] as const;
export type CauseId = (typeof CAUSES)[number]['id'];
export const causeTitle = (id: string): string => CAUSES.find((c) => c.id === id)?.title ?? id;

/** One change of the date of a milestone. Days are YYYY-MM-DD. */
export interface Shift {
  at: string;
  from: string;
  to: string;
  /** Always there when the date was pinned. One of CAUSES; a newer board may know more of them, and the file still opens here. */
  cause?: string;
  /** The same in the words of the human, one line. Always there with `other`, which says nothing by itself. */
  reason?: string;
  /** The day it happened, by the words of the human. Always there with `other`. */
  day?: string;
  /** The milestone that was moved, when this one went along with it. */
  with?: string;
  /** Who moved it. Only a board with several people says it. */
  by?: string;
}

/** A result with a date. What it consists of are the cards that name it. */
export interface Milestone {
  /** M-1, M-2: never reused. */
  id: string;
  title: string;
  /** The day it has to be ready by, as it stands now. */
  due: string;
  /**
   * Somebody counts on this date. It moves only with a cause, and with others only when the human says so for it. `first` is the date
   * it was pinned at, `cards` is how many cards there were then: what the date has to be held against.
   */
  pinned?: { at: string; first: string; cards: number };
  created_at: string;
  /** The oldest first. */
  shifts: Shift[];
  /** A human said that it is done, which they can only when all its cards are accepted. `on` is the day it was. */
  reached?: { at: string; on: string };
  /** It will not be done. Its cards stay with it and agents do not start them, so that it can be brought back as it was. */
  cancelled?: { at: string; reason: string };
}

/** Days when the project stands still, the first and the last one included. Without `to`: until a human lets it go on. */
export interface Pause {
  at: string;
  from: string;
  to?: string;
  reason: string;
}

/** What has to be ready and by what day. A board without milestones has none of it. */
export interface Timeline {
  next_milestone: number;
  milestones: Milestone[];
  /** The earliest first; they do not overlap. */
  pauses: Pause[];
  /** The whole project is cancelled. Nothing on the board is deleted. */
  cancelled?: { at: string; reason: string };
}

export interface Board {
  schema: number;
  /** Grows with every write. A write with a stale version is refused, so nothing is overwritten silently. */
  version: number;
  next_number: number;
  next_journal: number;
  wip: Record<WipStage, number>;
  /** The order within a stage is the order in this list. */
  cards: Card[];
  /** Newest first. */
  archive: ShelvedCard[];
  trash: ShelvedCard[];
  /** Newest first. */
  journal: JournalEntry[];
  /** Absent until the first milestone or pause (see timeline.ts). */
  timeline?: Timeline;
  /** Absent until the first criterion is pinned (see requirements.ts). */
  requirements?: Requirements;
}

/** Card fields set by a human or an agent. */
export interface CardFields {
  title: string;
  track: TrackId;
  data_class: DataClassId;
  criteria: Criterion[];
  ok_owner: string;
  date: string;
  state: string;
  next: string;
  section: string;
  record: string;
  estimate_tokens?: number | null;
  pull_requests?: number[];
  fixes?: string | null;
  milestone?: string | null;
}
/** A criterion as it is sent: what is left out stays as it is, `false`, an empty string and `null` take it away. */
export interface CriterionPatch {
  text: string;
  done: boolean;
  failed?: boolean;
  result?: string;
  check_by?: CheckerId | null;
  test?: string;
  pin?: boolean;
}
/** What is said of one requirement. The others keep their answers. */
export interface RequirementPatch {
  id: string;
  state: Stands;
  /** What was got; for one that is not checked, why. */
  result: string;
  test?: string;
  /** The words it was checked by: when a human has changed them meanwhile, the answer is refused. */
  text?: string;
}
export type CardPatch = Partial<Omit<CardFields, 'criteria'>> & { criteria?: readonly CriterionPatch[]; requirements?: readonly RequirementPatch[]; stage?: StageId };
export type CardInput = Partial<CardFields> & { stage?: StageId; source?: CardSource | null };
/** See importCards. */
export type ImportedCard = Omit<CardInput, 'fixes'> & { fixes?: string | number };

/** Who writes: a human signed in on the board page, or an agent (any script) through the API. */
export type Actor = 'human' | 'agent';

/**
 * The report of a hand-over: what a human needs to accept a big piece of work without reading the code, and to find out later why it
 * is the way it is. It is kept in the database of the board, not on the card and not in files (see server/hand-overs.ts).
 */
export interface Report {
  /** What was done and why this way. */
  readonly solution: string | null;
  /** Who read the code and what they found. */
  readonly review: string | null;
  /** What can go wrong with the data and what stops it. */
  readonly risks: string | null;
}
export const REPORT_PARTS = ['solution', 'review', 'risks'] as const;

/** Why an agent does not count as another one: it did the work itself, it gave no name, or it is not known who did the work. */
export type NotAnother = 'same' | 'nameless' | 'unknown';

/** What the rules need to know besides the board: who is asking and what they say along with it. */
export interface Gate {
  readonly actor: Actor;
  /** Why the card goes back, one line. Asked for by a return and by nothing else. */
  readonly reason?: unknown;
  /** What the agent decided without the human. Asked for by a hand-over and by nothing else. */
  readonly own_decisions?: unknown;
  /** The report of a hand-over, by its parts. */
  readonly report?: { readonly [part in keyof Report]?: unknown };
  /** Gets the report of a hand-over that the rules let through. */
  readonly onHandOver?: (report: Report) => void;
  /** What the agent calls itself. */
  readonly name?: string | null;
  /**
   * Why the agent is not another one than those who did the work on this card; `null`: it is. Asked only when a criterion wants to know, and when work is
   * accepted, about those who have checked it. `name`: the agent in question, otherwise the one that writes.
   */
  readonly notAnother?: (name?: string) => NotAnother | null;
  /** The same gate at another card, for a write about several: who did the work and who checked it is another matter there. */
  readonly at?: (card: string) => Gate;
  /** What the card is expected to take. Asked once, when it enters Build for the first time. */
  readonly forecast?: (board: Board, card: Card) => SavedForecast | null;
}
/** The default of every command. It is the strictest one, so a forgotten argument closes a gate rather than opens it. */
export const AGENT_GATE: Gate = { actor: 'agent' };
export const HUMAN_GATE: Gate = { actor: 'human' };

/** A refusal a person sees: a code for the machine, a sentence for the screen, an HTTP status for the API. */
export class Refusal extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, message: string, status = 422) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
    this.status = status;
  }
}

export function emptyBoard(): Board {
  return {
    schema: SCHEMA,
    version: 0,
    next_number: 1,
    next_journal: 1,
    wip: { ...DEFAULT_WIP },
    cards: [],
    archive: [],
    trash: [],
    journal: [],
  };
}

export const cardId = (n: number): string => `K-${String(n).padStart(3, '0')}`;
export const docsLink = (id: string): string => `${PDLC_DIR}/${id}/`;
/** Something a person can see: not only spaces and invisible characters. */
const visible = (text: string): boolean => /[^\s\p{C}]/u.test(text);
export const hasCriteria = (card: Pick<Card, 'criteria'>): boolean => card.criteria.some((c) => visible(c.text));
export const stageCards = (board: Board, stage: StageId): Card[] => board.cards.filter((c) => c.stage === stage);
export const cardLabel = (card: Pick<Card, 'id' | 'title'>): string => `${card.id} (${card.title})`;
export const placeTitle = (p: Place): string => (STAGE_IDS.includes(p as StageId) ? stageTitle(p as StageId) : shelfWord(p as ShelfId));

/** Local time with offset: "2026-10-20T14:03:00+03:00". Its first 10 characters are the default card date. */
export function localIso(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${off >= 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** "20.10.2026 14:03" from a local ISO time: how a journal line shows it. */
export const stamp = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)} ${iso.slice(11, 16)}`;

// ---------------------------------------------------------------------------------------------- reading the file

const CARD_ID_RE = /^K-\d{3,}$/;
export const MILESTONE_ID_RE = /^M-[1-9]\d{0,8}$/;
export const REQUIREMENT_ID_RE = /^R-[1-9]\d{0,8}$/;
const JOURNAL_ID_RE = /^J-\d+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const wipOk = (v: number) => v >= LIMITS.wipMin && v <= LIMITS.wipMax;
const oneOf = <T extends string>(list: readonly { id: T }[], v: unknown): v is T => list.some((x) => x.id === v);
const isPlace = (v: unknown): v is Place => STAGE_IDS.includes(v as StageId) || oneOf(SHELVES, v);

export function isValidDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/**
 * A schema 1 file has no archive, trash, journal or task record: the new fields are empty. A schema 2 file has the texts of all
 * its cards in it. The next write saves the current schema. Nothing from the old file is lost.
 */
export function upgradeBoard(raw: unknown): unknown {
  // Until 0.10.0 a project could let agents accept on the word of a human. Nobody but a human does now, whatever its file says.
  if (isObj(raw) && 'accept_by' in raw) return upgradeBoard(Object.fromEntries(Object.entries(raw).filter(([key]) => key !== 'accept_by')));
  if (isObj(raw) && raw.schema === 2) return { ...raw, schema: SCHEMA };
  if (!isObj(raw) || raw.schema !== 1 || !Array.isArray(raw.cards)) return raw;
  return {
    ...raw,
    schema: SCHEMA,
    next_journal: 1,
    cards: raw.cards.map((c) => (isObj(c) ? { state: '', next: '', section: '', record: '', source: null, ...c } : c)),
    archive: [],
    trash: [],
    journal: [],
  };
}

const isAmount = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
const isSpan = (x: unknown): boolean => isObj(x) && isAmount(x.about) && ((x.low === null && x.high === null) || (isAmount(x.low) && isAmount(x.high) && x.low <= x.high));
const isForecast = (x: unknown): boolean =>
  isObj(x) &&
  typeof x.at === 'string' &&
  SAVED_BASES.includes(x.basis as SavedForecast['basis']) &&
  oneOf(TRACKS, x.track) &&
  isInt(x.cards) &&
  x.cards >= 0 &&
  isSpan(x.tokens) &&
  (x.usd === null || isSpan(x.usd));

const isCriterion = (x: unknown): boolean =>
  isObj(x) &&
  typeof x.text === 'string' &&
  typeof x.done === 'boolean' &&
  (x.failed === undefined || (x.failed === true && !x.done)) &&
  (x.result === undefined || typeof x.result === 'string') &&
  (x.check_by === undefined || oneOf(CHECKERS, x.check_by)) &&
  (x.checked_by === undefined || x.checked_by === null || typeof x.checked_by === 'string') &&
  [x.before_return, x.pin].every((v) => v === undefined || v === true) &&
  (x.test === undefined || typeof x.test === 'string');

const isProof = (x: unknown): boolean =>
  isObj(x) && [x.result, x.test].every((v) => v === undefined || typeof v === 'string') && (x.checked_by === undefined || x.checked_by === null || typeof x.checked_by === 'string') && (x.other === undefined || x.other === true);
const isAnswer = (x: unknown): boolean =>
  isProof(x) && isObj(x) && typeof x.id === 'string' && REQUIREMENT_ID_RE.test(x.id) && typeof x.text === 'string' && STANDS.includes(x.state as Stands) && (x.before_return === undefined || x.before_return === true);
const isChange = (x: unknown): boolean => isObj(x) && [x.at, x.reason].every((v) => typeof v === 'string') && [x.card, x.by].every((v) => v === undefined || typeof v === 'string');
const isRequirement = (x: unknown): boolean =>
  isObj(x) &&
  [x.id, x.text, x.section, x.card, x.at].every((v) => typeof v === 'string') &&
  REQUIREMENT_ID_RE.test(x.id as string) &&
  (x.by === undefined || typeof x.by === 'string') &&
  isProof(x.proof) &&
  (x.changes === undefined || (Array.isArray(x.changes) && x.changes.every((c) => isChange(c) && typeof (c as { was?: unknown }).was === 'string'))) &&
  (x.dropped === undefined || isChange(x.dropped));

const isQuestion = (x: unknown): boolean => {
  if (!isObj(x) || !isInt(x.id) || x.id < 1 || ![x.text, x.at, x.asked_by].every((v) => typeof v === 'string')) return false;
  if (!Array.isArray(x.options) || x.options.length < 2 || !x.options.every((o) => typeof o === 'string')) return false;
  if (x.advice !== undefined && !(isInt(x.advice) && x.advice >= 1 && x.advice <= x.options.length)) return false;
  if (x.closed_at === undefined) return x.answer === undefined && x.answered_by === undefined && x.withdrawn === undefined;
  const answered = typeof x.answer === 'string' && (x.answered_by === null || typeof x.answered_by === 'string') && x.withdrawn === undefined;
  return typeof x.closed_at === 'string' && (answered || (typeof x.withdrawn === 'string' && x.answer === undefined && x.answered_by === undefined));
};

const isFormer = (x: unknown): boolean => isObj(x) && [x.text, x.at].every((v) => typeof v === 'string') && [x.result, x.by].every((v) => v === undefined || typeof v === 'string');

const isRecordRef = (x: unknown): boolean => isObj(x) && x.in === 'board.db' && typeof x.sha256 === 'string' && /^[0-9a-f]{64}$/.test(x.sha256) && isInt(x.chars) && x.chars >= 1;

const isMove = (x: unknown): boolean =>
  isObj(x) &&
  typeof x.at === 'string' &&
  isPlace(x.from) &&
  isPlace(x.to) &&
  [x.word, x.reason].every((v) => v === undefined || typeof v === 'string') &&
  (x.own_decisions === undefined || (Array.isArray(x.own_decisions) && x.own_decisions.every((d) => typeof d === 'string'))) &&
  (x.together === undefined || (isInt(x.together) && x.together > 1));

function cardProblems(c: unknown, at: string, p: string[]): string | null {
  if (!isObj(c)) {
    p.push(`${at} is not an object`);
    return null;
  }
  const id = typeof c.id === 'string' && CARD_ID_RE.test(c.id) ? c.id : null;
  if (id === null) p.push(`${at}.id must look like K-001`);
  if (typeof c.title !== 'string' || c.title.trim() === '') p.push(`${at}.title must be a non-empty string`);
  if (!STAGE_IDS.includes(c.stage as StageId)) p.push(`${at}.stage must be one of ${STAGE_IDS.join(', ')}`);
  if (!oneOf(TRACKS, c.track)) p.push(`${at}.track must be one of ${TRACKS.map((t) => t.id).join(', ')}`);
  if (!oneOf(DATA_CLASSES, c.data_class)) p.push(`${at}.data_class must be one of ${DATA_CLASSES.map((d) => d.id).join(', ')}`);
  if (!Array.isArray(c.criteria) || !c.criteria.every(isCriterion)) {
    p.push(`${at}.criteria must be a list of {text, done} with optional failed: true, result, check_by, checked_by, before_return: true, test and pin: true`);
  }
  for (const key of ['ok_owner', 'docs', 'state', 'next', 'section', 'record', 'created_at', 'updated_at'] as const) {
    if (typeof c[key] !== 'string') p.push(`${at}.${key} must be a string`);
  }
  if (c.record_ref !== undefined && !isRecordRef(c.record_ref)) p.push(`${at}.record_ref must be {in: board.db, sha256, chars} as the board wrote it, or absent`);
  if (typeof c.date !== 'string' || !isValidDate(c.date)) p.push(`${at}.date must be a YYYY-MM-DD date`);
  if (c.estimate_tokens !== undefined && c.estimate_tokens !== null && !(isInt(c.estimate_tokens) && c.estimate_tokens >= 0)) {
    p.push(`${at}.estimate_tokens must be an integer >= 0 or null`);
  }
  if (c.pull_requests !== undefined && !(Array.isArray(c.pull_requests) && c.pull_requests.every((n) => isInt(n) && n >= 1))) {
    p.push(`${at}.pull_requests must be a list of integers >= 1`);
  }
  if (c.fixes !== undefined && c.fixes !== null && !(typeof c.fixes === 'string' && CARD_ID_RE.test(c.fixes))) {
    p.push(`${at}.fixes must look like K-001, or be null`);
  }
  if (c.milestone !== undefined && c.milestone !== null && !(typeof c.milestone === 'string' && MILESTONE_ID_RE.test(c.milestone))) {
    p.push(`${at}.milestone must look like M-1, or be null`);
  }
  if (c.planned !== undefined && !isPlanned(c.planned)) p.push(`${at}.planned must be {from, to} with two YYYY-MM-DD dates, to not before from, or absent`);
  if (c.questions !== undefined && !(Array.isArray(c.questions) && c.questions.every(isQuestion) && new Set(c.questions.map((q) => q.id)).size === c.questions.length)) {
    p.push(`${at}.questions must be a list of {id, text, options, at, asked_by} with optional advice; a closed one has closed_at and either answer with answered_by, or withdrawn`);
  }
  if (c.former_criteria !== undefined && !(Array.isArray(c.former_criteria) && c.former_criteria.every(isFormer))) {
    p.push(`${at}.former_criteria must be a list of {text, at} with optional strings result and by, as the board wrote it, or absent`);
  }
  if (c.requirements !== undefined && !(Array.isArray(c.requirements) && c.requirements.every(isAnswer))) {
    p.push(`${at}.requirements must be a list of {id: R-1, text, state} with optional result, test, checked_by, other: true and before_return: true, or absent`);
  }
  if (c.forecast !== undefined && !isForecast(c.forecast)) {
    p.push(`${at}.forecast must be {at, basis, track, cards, tokens, usd} as the board wrote it, or absent`);
  }
  if (c.source !== null && !(isObj(c.source) && typeof c.source.system === 'string' && typeof c.source.ref === 'string')) {
    p.push(`${at}.source must be null or {system, ref}`);
  }
  if (!Array.isArray(c.history) || !c.history.every(isMove)) {
    p.push(`${at}.history must be a list of {at, from, to} with an optional string word and reason, an optional list of strings own_decisions and an optional number together`);
  }
  return id;
}

const isDay = (x: unknown): x is string => typeof x === 'string' && isValidDate(x);
const isText = (x: unknown): x is string => typeof x === 'string';
const isEnding = (x: unknown): boolean => isObj(x) && isText(x.at) && isText(x.reason);
const isShift = (x: unknown): boolean =>
  isObj(x) && isText(x.at) && isDay(x.from) && isDay(x.to) && [x.cause, x.reason, x.with, x.by].every((v) => v === undefined || isText(v)) && (x.day === undefined || isDay(x.day));
const isPlanned = (x: unknown): boolean => isObj(x) && isDay(x.from) && isDay(x.to) && x.to >= x.from;
const isMilestone = (x: unknown): boolean =>
  isObj(x) &&
  isText(x.id) &&
  MILESTONE_ID_RE.test(x.id) &&
  isText(x.title) &&
  isDay(x.due) &&
  isText(x.created_at) &&
  (x.pinned === undefined || (isObj(x.pinned) && isText(x.pinned.at) && isDay(x.pinned.first) && isInt(x.pinned.cards) && x.pinned.cards >= 0)) &&
  Array.isArray(x.shifts) &&
  x.shifts.every(isShift) &&
  (x.reached === undefined || (isObj(x.reached) && isText(x.reached.at) && isDay(x.reached.on))) &&
  (x.cancelled === undefined || isEnding(x.cancelled));
const isPause = (x: unknown): boolean => isObj(x) && isText(x.at) && isDay(x.from) && (x.to === undefined || (isDay(x.to) && x.to >= x.from)) && isText(x.reason);

/**
 * The timeline of the file. One problem here and the whole board does not open, so only what the code cannot work without is a problem: a cause this
 * version does not know is shown as it is, and a card that names a milestone lost in a merge is simply in none.
 */
function timelineProblems(line: unknown, p: string[]): void {
  if (line === undefined) return;
  if (!isObj(line) || !isInt(line.next_milestone) || !Array.isArray(line.milestones) || !Array.isArray(line.pauses)) {
    p.push('timeline must be {next_milestone, milestones, pauses} with an optional cancelled, or absent');
    return;
  }
  const next = line.next_milestone;
  const ids = new Set<string>();
  line.milestones.forEach((m: unknown, i: number) => {
    const at = `timeline.milestones[${i}]`;
    if (!isMilestone(m)) p.push(`${at} must be {id: M-1, title, due, created_at, shifts} with optional pinned, reached and cancelled`);
    else {
      const { id } = m as Milestone;
      if (ids.has(id)) p.push(`${at}.id ${id} is there twice`);
      if (Number(id.slice(2)) >= next) p.push(`${at}.id ${id} is not below next_milestone`);
      ids.add(id);
    }
  });
  if (!line.pauses.every(isPause)) p.push('timeline.pauses must be a list of {at, from, reason} with an optional to that is not before from');
  if (line.cancelled !== undefined && !isEnding(line.cancelled)) p.push('timeline.cancelled must be {at, reason}, or absent');
}

/** The pinned requirements of the file. One that names a card lost in a merge stays: it still has to hold. */
function requirementProblems(sent: unknown, p: string[]): void {
  if (sent === undefined) return;
  if (!isObj(sent) || !isInt(sent.next) || !Array.isArray(sent.list)) {
    p.push('requirements must be {next, list}, or absent');
    return;
  }
  const { next } = sent;
  const ids = new Set<string>();
  sent.list.forEach((r: unknown, i: number) => {
    const at = `requirements.list[${i}]`;
    if (!isRequirement(r)) return void p.push(`${at} must be {id: R-1, text, section, card, at, proof} with optional by, changes and dropped`);
    const { id } = r as Requirement;
    if (ids.has(id)) p.push(`${at}.id ${id} is there twice`);
    if (Number(id.slice(2)) >= next) p.push(`${at}.id ${id} is not below requirements.next`);
    ids.add(id);
  });
}

/** Structural problems of the file (schema 3). An empty list means it can be read and written. */
export function validateBoard(raw: unknown): string[] {
  if (!isObj(raw)) return ['the file root is not an object'];
  const p: string[] = [];
  if (raw.schema !== SCHEMA) p.push(`schema must be ${SCHEMA} (1 and 2 are upgraded on read)`);
  if (!isInt(raw.version) || raw.version < 0) p.push('version must be an integer >= 0');
  if (!isInt(raw.next_number) || raw.next_number < 1) p.push('next_number must be an integer >= 1');
  if (!isInt(raw.next_journal) || raw.next_journal < 1) p.push('next_journal must be an integer >= 1');
  const wip = raw.wip;
  if (!isObj(wip) || WIP_STAGES.some((s) => !isInt(wip[s]) || !wipOk(wip[s] as number))) {
    p.push(`wip must hold integer plan and build from ${LIMITS.wipMin} to ${LIMITS.wipMax}`);
  }
  const seen = new Map<string, string>();
  const note = (id: string | null, at: string) => {
    if (id === null) return;
    const was = seen.get(id);
    if (was) p.push(`${at}.id ${id} is already in ${was}: a card cannot be in two places at once`);
    seen.set(id, at);
    if (isInt(raw.next_number) && Number(id.slice(2)) >= raw.next_number) p.push(`${at}.id ${id} is not below next_number`);
  };
  for (const list of ['cards', 'archive', 'trash'] as const) {
    const items = raw[list];
    if (!Array.isArray(items)) {
      p.push(`${list} must be a list`);
      continue;
    }
    items.forEach((c: unknown, i: number) => {
      const at = `${list}[${i}]`;
      note(cardProblems(c, at, p), at);
      if (list !== 'cards' && isObj(c)) {
        const s = c.shelf;
        if (!isObj(s) || typeof s.at !== 'string' || !STAGE_IDS.includes(s.from as StageId) || (s.reason !== null && typeof s.reason !== 'string')) {
          p.push(`${at}.shelf must be {at, from: stage, reason: string or null}`);
        } else if (list === 'trash' && (typeof s.reason !== 'string' || s.reason.trim() === '')) {
          p.push(`${at}.shelf.reason is required in the trash`);
        }
      }
    });
  }
  if (!Array.isArray(raw.journal)) p.push('journal must be a list');
  else {
    raw.journal.forEach((j: unknown, i: number) => {
      const at = `journal[${i}]`;
      if (
        !isObj(j) ||
        typeof j.id !== 'string' ||
        !JOURNAL_ID_RE.test(j.id) ||
        typeof j.at !== 'string' ||
        typeof j.card !== 'string' ||
        !['move', 'shelve', 'restore', 'answer'].includes(j.kind as string) ||
        !isPlace(j.from) ||
        !isPlace(j.to) ||
        (j.before !== null && typeof j.before !== 'string') ||
        (j.reason !== null && typeof j.reason !== 'string') ||
        typeof j.text !== 'string'
      ) {
        p.push(`${at} must be {id: J-1, at, card, kind, from, to, before, reason, text}`);
      }
    });
  }
  timelineProblems(raw.timeline, p);
  requirementProblems(raw.requirements, p);
  return p.length > 20 ? [...p.slice(0, 20), '…'] : p;
}

// ---------------------------------------------------------------------------------------------- card fields

const squash = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');
const FIELD_KEYS = new Set(['title', 'track', 'data_class', 'criteria', 'ok_owner', 'date', 'stage', 'state', 'next', 'section', 'record', 'source', 'estimate_tokens', 'pull_requests', 'fixes', 'milestone', 'requirements']);

export function line(data: Record<string, unknown>, key: string, max: number, label: string): string {
  const v = data[key];
  if (typeof v !== 'string') throw new Refusal(`invalid_${key}`, t(`${label} must be a string.`, `${label} - строка.`));
  const s = squash(v);
  if (s.length > max) throw new Refusal(`${key}_too_long`, t(`${label}: no longer than ${max} characters.`, `${label} - не длиннее ${max} знаков.`));
  return s;
}

/** Check and normalise card fields. Empty criteria are dropped. */
function cleanFields(data: unknown, partial: boolean): SentFields {
  if (!isObj(data)) throw new Refusal('invalid_body', t('Expected an object with card fields.', 'Ожидается объект с полями карточки.'), 400);
  const unknown = Object.keys(data).filter((k) => !FIELD_KEYS.has(k));
  if (unknown.length) throw new Refusal('unknown_field', t(`Unknown fields: ${unknown.sort().join(', ')}.`, `Неизвестные поля: ${unknown.sort().join(', ')}.`), 400);
  const out: SentFields = {};
  if ('title' in data || !partial) {
    if (typeof data.title !== 'string' || data.title.trim() === '') throw new Refusal('title_required', t('The card needs a title.', 'Нужно название карточки.'));
    out.title = line(data, 'title', LIMITS.title, t('Title', 'Название'));
  }
  if ('track' in data) {
    if (!oneOf(TRACKS, data.track)) throw new Refusal('invalid_track', t('Task size (track) must be trivial, small or full (Large on the page).', 'Размер задачи (track) - trivial, small или full (на странице "Крупная").'));
    out.track = data.track;
  }
  if ('data_class' in data) {
    if (!oneOf(DATA_CLASSES, data.data_class)) {
      throw new Refusal('invalid_data_class', t(`Data class must be one of: ${DATA_CLASSES.map((d) => d.id).join(', ')}.`, `Класс данных - один из: ${DATA_CLASSES.map((d) => d.id).join(', ')}.`));
    }
    out.data_class = data.data_class;
  }
  if ('criteria' in data) out.criteria = cleanCriteria(data.criteria);
  if ('requirements' in data) out.requirements = cleanAnswers(data.requirements);
  if ('ok_owner' in data) out.ok_owner = line(data, 'ok_owner', LIMITS.owner, t('Who accepts', 'Кто принимает'));
  if ('state' in data) out.state = line(data, 'state', LIMITS.line, t('State', 'Состояние'));
  if ('next' in data) out.next = line(data, 'next', LIMITS.line, t('Next', 'Что дальше'));
  if ('section' in data) out.section = line(data, 'section', LIMITS.section, t('Section', 'Раздел'));
  if ('record' in data) {
    if (typeof data.record !== 'string') throw new Refusal('invalid_record', t('The description (record) must be a string.', 'Описание (record) - строка.'));
    // Not /\s+$/: on a long row of spaces in the middle it takes minutes, and everybody else waits.
    const record = data.record.replace(/\r\n?/g, '\n').trimEnd();
    if (record.length > LIMITS.record) throw new Refusal('record_too_long', t(`The description (record): no longer than ${LIMITS.record} characters.`, `Описание (record) - не длиннее ${LIMITS.record} знаков.`));
    out.record = record;
  }
  if ('estimate_tokens' in data) {
    const e = data.estimate_tokens;
    if (e === null) out.estimate_tokens = null;
    else if (isInt(e) && e >= 0 && e <= LIMITS.estimateMax) out.estimate_tokens = e === 0 ? null : e;
    else throw new Refusal('invalid_estimate', t('The estimate must be a whole number of tokens from 0 to a trillion, or null.', 'Оценка расхода - целое число токенов от 0 до триллиона или null.'));
  }
  if ('pull_requests' in data) {
    const list = data.pull_requests;
    if (!Array.isArray(list) || list.length > LIMITS.pulls || !list.every((n) => isInt(n) && n >= 1 && n <= 1e9)) {
      throw new Refusal('invalid_pull_requests', t(`Pull requests are a list of up to ${LIMITS.pulls} numbers, such as [14].`, `Pull request'ы - список номеров, до ${LIMITS.pulls}, например [14].`));
    }
    out.pull_requests = [...new Set(list as number[])];
  }
  if ('fixes' in data) {
    const id = data.fixes === '' ? null : data.fixes;
    if (id !== null && !(typeof id === 'string' && CARD_ID_RE.test(id))) throw new Refusal('invalid_fixes', t('fixes is the id of a card, such as K-012, or null.', 'fixes - номер карточки, например K-012, или null.'));
    out.fixes = id;
  }
  if ('milestone' in data) {
    const id = data.milestone === '' ? null : data.milestone;
    if (id !== null && !(typeof id === 'string' && MILESTONE_ID_RE.test(id))) throw new Refusal('invalid_milestone', t('milestone is the id of a milestone, such as M-2, or null.', 'milestone - номер контрольной точки, например M-2, или null.'));
    out.milestone = id;
  }
  if ('date' in data) {
    if (typeof data.date !== 'string' || !isValidDate(data.date)) throw new Refusal('invalid_date', t('The date must look like YYYY-MM-DD.', 'Дата - в виде ГГГГ-ММ-ДД.'));
    out.date = data.date;
  }
  if ('stage' in data) {
    if (!STAGE_IDS.includes(data.stage as StageId)) throw new Refusal('unknown_stage', t('There is no such stage.', 'Такой стадии нет.'));
    out.stage = data.stage as StageId;
  }
  if ('source' in data) {
    const s = data.source;
    if (s === null) out.source = null;
    else if (isObj(s) && typeof s.system === 'string' && typeof s.ref === 'string' && s.system.trim() && s.ref.trim()) {
      out.source = {
        system: line(s, 'system', LIMITS.sourceField, t('Source system', 'Источник: система')),
        ref: line(s, 'ref', LIMITS.sourceField, t('Source number', 'Источник: номер')),
      };
    } else throw new Refusal('invalid_source', t('Source must be null or {system, ref} with non-empty strings.', 'Источник - null или {system, ref} непустыми строками.'));
  }
  return out;
}

/**
 * The criteria as they were sent. A key that was left out is `undefined` here and keeps what the card says (see settleCriteria): a
 * client that knows only {text, done} must not wipe the results. `checked_by` is not taken from anybody.
 */
function cleanCriteria(raw: unknown): SentCriterion[] {
  if (!Array.isArray(raw)) throw new Refusal('invalid_criteria', t('Acceptance criteria must be a list.', 'Критерии приёмки - список.'));
  const out: SentCriterion[] = [];
  for (const item of raw) {
    const c = typeof item === 'string' ? { text: item } : item;
    if (!isObj(c) || typeof c.text !== 'string') throw new Refusal('invalid_criteria', t('A criterion must be a string or {text, done}.', 'Критерий приёмки - строка или {text, done}.'));
    const text = squash(c.text);
    if (!visible(text)) continue;
    if (text.length > LIMITS.criterion) throw new Refusal('criterion_too_long', t(`A criterion is longer than ${LIMITS.criterion} characters.`, `Критерий длиннее ${LIMITS.criterion} знаков.`));
    if (c.check_by !== undefined && c.check_by !== null && !oneOf(CHECKERS, c.check_by)) {
      throw new Refusal('invalid_check_by', t('check_by is other_agent, human or null.', 'check_by - other_agent, human или null.'));
    }
    const done = c.done === true;
    out.push({
      text,
      done,
      failed: done ? false : c.failed === undefined ? undefined : c.failed === true,
      result: c.result === undefined ? undefined : c.result === null ? '' : line(c, 'result', LIMITS.result, t('Result', 'Результат')),
      check_by: c.check_by as CheckerId | null | undefined,
      before_return: c.before_return === true,
      test: c.test === undefined ? undefined : c.test === null ? '' : line(c, 'test', LIMITS.test, t('The name of the test', 'Название теста')),
      pin: c.pin === undefined ? undefined : c.pin === true,
    });
  }
  if (out.length > LIMITS.criteria) throw new Refusal('too_many_criteria', t(`No more than ${LIMITS.criteria} criteria per card.`, `Не больше ${LIMITS.criteria} критериев на карточку.`));
  return out;
}

/** What is said about the requirements, each of them once. What was got is asked for of every one: for one that is not checked it is the reason. */
function cleanAnswers(raw: unknown): SentAnswer[] {
  if (!Array.isArray(raw) || !raw.every(isObj)) throw new Refusal('invalid_requirements', t('requirements is a list of {id, state, result, test, text}.', 'requirements - список {id, state, result, test, text}.'));
  const out = raw.map((x): SentAnswer => {
    const id = String(x.id ?? '').slice(0, 20);
    if (!STANDS.includes(x.state as Stands)) throw new Refusal('invalid_requirements', t(`Say for ${id} whether it holds: state is ${STANDS.join(', ')}.`, `Скажите про ${id}, держится ли: state - ${STANDS.join(', ')}.`));
    const result = x.result === undefined || x.result === null ? '' : line(x, 'result', LIMITS.result, t('Result', 'Результат'));
    if (!/[\p{L}\p{N}]/u.test(result)) {
      throw new Refusal('result_required', x.state === 'unchecked' ? t(`Say in one line why ${id} is not checked.`, `Скажите одной строкой, почему ${id} не проверено.`) : t(`Say in one line what you got when you checked ${id}: for example "40 of 40".`, `Скажите одной строкой, что получили, когда проверяли ${id}: например "40 из 40".`));
    }
    const test = x.test === undefined || x.test === null || x.state === 'unchecked' ? '' : line(x, 'test', LIMITS.test, t('The name of the test', 'Название теста'));
    return { id, state: x.state as Stands, result, test, text: typeof x.text === 'string' ? x.text : null, before_return: x.before_return === true };
  });
  if (new Set(out.map((x) => x.id)).size !== out.length) throw new Refusal('invalid_requirements', t('Say one thing about each requirement.', 'О каждом требовании скажите что-то одно.'));
  return out;
}

interface SentAnswer {
  readonly id: string;
  readonly state: Stands;
  readonly result: string;
  readonly test: string;
  /** The words it was checked by. `null`: the writer has not said. */
  readonly text: string | null;
  readonly before_return: boolean;
}
type SentFields = Omit<CardInput, 'criteria'> & { criteria?: SentCriterion[]; requirements?: SentAnswer[] };
interface SentCriterion {
  readonly text: string;
  readonly done: boolean;
  readonly failed: boolean | undefined;
  readonly result: string | undefined;
  readonly check_by: CheckerId | null | undefined;
  /** Sent back the way it was read: whoever repeats the whole card has not looked again. */
  readonly before_return: boolean;
  readonly test: string | undefined;
  readonly pin: boolean | undefined;
}

const strictness = (by: CheckerId | null | undefined) => CHECKERS.findIndex((c) => c.id === by);

/** What to do about it, where the refusal alone does not say. */
const NOT_ANOTHER: Readonly<Record<NotAnother, readonly [en: string, ru: string]>> = {
  same: ['', ''],
  nameless: [' The board does not know who you are: give your name in the X-Agent-Name header.', ' Доска не знает, кто вы: назовите себя в заголовке X-Agent-Name.'],
  unknown: [' The board does not know who did the work: leave it to a person.', ' Доска не знает, кто делал работу: оставьте критерий человеку.'],
};

/** Why this agent may not say that the criterion holds; `null` means it may. */
function checkRefusal(by: CheckerId | undefined, text: string, gate: Gate): Refusal | null {
  if (by === undefined) return null;
  if (by === 'human') {
    return humanOnly(
      `A person checks this criterion: "${text}". Leave it unchecked and write in the result what to look at.`,
      `Этот критерий проверяет человек: "${text}". Не отмечайте его, а в результате напишите, что посмотреть.`,
    );
  }
  const why = gate.notAnother === undefined ? 'unknown' : gate.notAnother();
  if (why === null) return null;
  return new Refusal(
    'other_agent_required',
    t(
      `This criterion is for another agent or a person to check, not whoever did the work: "${text}".${NOT_ANOTHER[why][0]}`,
      `Этот критерий проверяет другой агент или человек, а не тот, кто делал работу: "${text}".${NOT_ANOTHER[why][1]}`,
    ),
    403,
  );
}

/**
 * What the criteria become. The old ones are found by their text. A mark and its result belong together: a new mark does not keep the
 * old words, and an agent that checks a criterion says what it got.
 */
function settleCriteria(was: readonly Criterion[], sent: readonly SentCriterion[], gate: Gate): Criterion[] {
  const left = [...was];
  return sent.map((sentAs) => {
    let c = sentAs;
    const at = left.findIndex((x) => x.text === c.text);
    const old = at === -1 ? undefined : left.splice(at, 1)[0];
    if (gate.actor !== 'human' && old !== undefined && c.check_by !== undefined && strictness(c.check_by) < strictness(old.check_by)) {
      throw humanOnly('Only a person lets somebody less strict check a criterion.', 'Смягчить, кто проверяет критерий, может только человек.');
    }
    const pin = c.pin ?? old?.pin === true;
    if (gate.actor !== 'human' && pin !== (old?.pin === true)) throw humanOnly('What has to hold in later work is pinned by a person.', 'Что должно держаться и дальше, закрепляет человек.');
    const by = (c.check_by === undefined ? old?.check_by : c.check_by) ?? undefined;
    // A stricter checker has not looked yet: the mark somebody else gave before does not count for it.
    if (c.done && old?.done === true && old.checked_by !== null && strictness(by) > strictness(old.check_by)) {
      // Its words stay under its name: whoever checks next sees what was got.
      if (c.result === undefined || c.result === (old.result ?? '')) {
        const { check_by: _was, ...rest } = old;
        return { ...rest, done: false, ...(by === undefined ? {} : { check_by: by }) };
      }
      c = { ...c, done: false };
    }
    const failed = c.failed ?? (old?.failed === true && !c.done);
    const marked = c.done !== (old?.done ?? false) || failed !== (old?.failed ?? false);
    const result = c.result ?? (marked ? '' : (old?.result ?? ''));
    // After a return the same "40 of 40" is news: it was got from the work as it is now.
    const again = old?.before_return === true && c.result !== undefined && !c.before_return;
    // The name of a test is a part of the answer: nobody puts it to the mark of somebody else.
    const said = marked || again || result !== (old?.result ?? '') || (c.test !== undefined && c.test !== (old?.test ?? '') && (c.done || failed));
    // Anyone may say that it does not hold or why it is not checked. That it holds, only whoever may check it.
    if (said && c.done && gate.actor !== 'human') {
      const refusal = checkRefusal(by, c.text, gate);
      if (refusal) throw refusal;
      // What an agent wrote when the criterion was open cannot say now that it holds. Another agent may well get the same.
      if (result === '' || (old?.done !== true && result === old?.result && old.checked_by === (gate.name ?? ''))) throw new Refusal(
        'result_required',
        t(`Say in one line what you got when you checked "${c.text}": for example "40 of 40".`, `Скажите одной строкой, что получили, когда проверяли "${c.text}": например "40 из 40".`),
      );
    }
    const checkedBy = said ? (gate.actor === 'human' ? null : (gate.name ?? '')) : old?.checked_by;
    // The test belongs to the result it gave: a new answer without one is a word.
    const test = c.test ?? (said ? '' : (old?.test ?? ''));
    return {
      text: c.text,
      done: c.done,
      ...(failed ? { failed: true as const } : {}),
      ...(result === '' ? {} : { result }),
      ...(by === undefined ? {} : { check_by: by }),
      ...(checkedBy === undefined || (!c.done && !failed && result === '') ? {} : { checked_by: checkedBy }),
      ...(old?.before_return === true && !said ? { before_return: true as const } : {}),
      ...(test === '' || (!c.done && !failed) ? {} : { test }),
      ...(pin ? { pin: true as const } : {}),
    };
  });
}

// ---------------------------------------------------------------------------------------------- pinned requirements

/** The requirements that hold in a section now, the oldest first. */
export const requirementsIn = (board: Pick<Board, 'requirements'>, section: string): Requirement[] => (board.requirements?.list ?? []).filter((r) => r.dropped === undefined && r.section === section);

/** The words it was pinned with. */
export const firstWords = (r: Requirement): string => r.changes?.[0]?.was ?? r.text;
/** The requirement this criterion has become; `undefined`: it is not pinned, or not any more. */
export const pinnedAs = (board: Pick<Board, 'requirements'>, card: Pick<Card, 'id' | 'section'>, criterion: Pick<Criterion, 'text'>): Requirement | undefined =>
  (board.requirements?.list ?? []).find((r) => r.dropped === undefined && (r.card === card.id ? firstWords(r) === criterion.text || r.text === criterion.text : r.section === card.section && r.text === criterion.text));

/** One requirement, and what is said of it in the work of a card. */
export interface MustHold {
  readonly requirement: Requirement;
  /** `null`: nobody has said anything about it as it stands now. */
  readonly answer: RequirementAnswer | null;
  readonly state: Stands;
}
/**
 * What the work on this card has to answer for: everything that is pinned in its section, except what it says itself in its own criteria. What it has broken
 * goes with it into any other section, and so nobody gets it accepted by moving a card. When a human has changed the words, the answer to the former ones
 * does not count.
 */
export const mustHold = (board: Pick<Board, 'requirements'>, card: Pick<Card, 'id' | 'section' | 'criteria' | 'requirements'>): MustHold[] =>
  (board.requirements?.list ?? [])
    .filter((r) => r.dropped === undefined && (r.section === card.section || card.requirements?.some((a) => a.state === 'broken' && a.id === r.id && a.text === r.text)))
    .filter((r) => !card.criteria.some((c) => c.text === r.text))
    .map((requirement) => {
      const answer = card.requirements?.find((a) => a.id === requirement.id && a.text === requirement.text) ?? null;
      // What was said before the card was sent back is about other work.
      return { requirement, answer, state: answer === null || answer.before_return ? 'unchecked' : answer.state };
    });
/** What was accepted before and does not hold in this work. */
export const brokenBy = (board: Pick<Board, 'requirements'>, card: Pick<Card, 'id' | 'section' | 'criteria' | 'requirements'>): MustHold[] => mustHold(board, card).filter((x) => x.state === 'broken');

/** What a card says of the requirements after these answers. An answer takes the place of the former one. */
function settleAnswers(board: Board, card: Card, sent: readonly SentAnswer[], gate: Gate): RequirementAnswer[] {
  if (isAccepted(card.stage)) throw new Refusal('card_accepted', t(`${card.id} is accepted: what was said there of the requirements stays as it is.`, `${card.id} принята: сказанное в ней о требованиях остаётся как есть.`));
  const asked = mustHold(board, card);
  const said = sent.map(({ id, state, result, test, text, before_return }): RequirementAnswer => {
    const it = asked.find((x) => x.requirement.id === id);
    if (it === undefined) {
      const ids = asked.map((x) => x.requirement.id).join(', ');
      throw new Refusal('no_such_requirement', ids === '' ? t(`${card.id} has no pinned requirements to answer for.`, `У ${card.id} нет закреплённых требований, о которых нужно отвечать.`) : t(`${card.id} does not answer for ${id}. It answers for: ${ids}.`, `${card.id} не отвечает за ${id}. Она отвечает за: ${ids}.`));
    }
    if (text !== null && text !== it.requirement.text) {
      throw new Refusal('requirement_changed', t(`${id} has been changed meanwhile. It says now: "${it.requirement.text}". Check that.`, `${id} тем временем изменили. Теперь оно звучит так: "${it.requirement.text}". Проверьте это.`), 409);
    }
    // Sent back as it was read, together with the mark that it is an old one: nobody has looked anew.
    const old = it.answer;
    if (before_return && old?.before_return && old.state === state && old.result === result && (old.test ?? '') === test) return old;
    return { id, text: it.requirement.text, state, result, ...(test === '' ? {} : { test }), checked_by: gate.actor === 'human' ? null : (gate.name ?? '') };
  });
  const kept = (card.requirements ?? []).filter((a) => !said.some((x) => x.id === a.id));
  return [...kept, ...said];
}

/** Whoever checked it is another agent than those who did the work. What is not known is not another. */
const byAnother = (checkedBy: string | null | undefined, gate: Gate): boolean => typeof checkedBy === 'string' && checkedBy !== '' && gate.notAnother?.(checkedBy) === null;
const proofOf = ({ result, test, checked_by }: Proof, gate: Gate): Proof => ({
  ...(result === undefined ? {} : { result }),
  ...(test === undefined ? {} : { test }),
  ...(checked_by === undefined ? {} : { checked_by }),
  ...(byAnother(checked_by, gate) ? { other: true as const } : {}),
});

const tooManyThere = () =>
  new Refusal(
    'too_many_requirements',
    t(
      `Up to ${LIMITS.requirements} requirements hold in one section: every new task there answers for each of them. Drop one that is not needed.`,
      `В одном разделе держится до ${LIMITS.requirements} требований: за каждое отвечает каждая новая задача. Снимите ненужное.`,
    ),
  );

/** Where a card belongs, there belongs what was accepted with it: a human who moves the card takes its requirements along. */
function takeAlong(board: Board, card: Card, section: string): void {
  const mine = (board.requirements?.list ?? []).filter((r) => r.card === card.id && r.section === card.section);
  const there = requirementsIn(board, section);
  const holding = mine.filter((r) => r.dropped === undefined);
  const twice = holding.find((r) => there.some((x) => x.text === r.text));
  if (twice) {
    throw new Refusal('same_requirement', t(`${card.id} takes its requirements along, and that section already has this one: "${twice.text}". Drop one of the two first.`, `${card.id} переносит с собой свои требования, а в том разделе уже есть такое: "${twice.text}". Сначала снимите одно из двух.`));
  }
  if (holding.length > 0 && there.length + holding.length > LIMITS.requirements) throw tooManyThere();
  for (const r of mine) r.section = section;
}

/** The pinned criteria of accepted work become requirements. What is one already is not taken twice. */
export function pinAll(board: Board, card: Card, now: string, gate: Gate): void {
  if (!card.criteria.some((c) => c.pin)) return;
  const all: Requirements = board.requirements ?? { next: 1, list: [] };
  for (const c of card.criteria.filter((x) => x.pin)) {
    if (pinnedAs(board, card, c) !== undefined) continue;
    if (requirementsIn(board, card.section).length >= LIMITS.requirements) throw tooManyThere();
    if (all.list.length >= LIMITS.requirementsKept) {
      throw new Refusal(
        'too_many_requirements',
        t(
          `This project has had ${LIMITS.requirementsKept} requirements, the dropped ones among them, and cannot take one more. Take the pin off.`,
          `В этом проекте уже было ${LIMITS.requirementsKept} требований, считая снятые, и ещё одно не поместится. Снимите булавку.`,
        ),
      );
    }
    // A test that ran before the card was sent back has shown nothing of the work as it is now: what is left is the word of whoever gave the mark.
    const { test: _test, ...word } = c;
    all.list.push({ id: `R-${all.next}`, text: c.text, section: card.section, card: card.id, at: now, proof: c.before_return ? proofOf(word, { actor: gate.actor }) : proofOf(c, gate) });
    all.next += 1;
    board.requirements = all;
  }
  card.criteria = card.criteria.map(({ pin: _pin, ...c }) => c);
}

/**
 * The work is accepted. What it said of the requirements is written down as it stands: also that something was not checked, and what was broken until a human
 * changed or dropped the requirement. Nothing changes it later.
 */
function writeDown(board: Board, card: Card, gate: Gate): void {
  const asked = mustHold(board, card);
  const setAside = (card.requirements ?? []).filter((a) => a.state === 'broken' && !asked.some((x) => x.answer === a));
  const said = asked.map(({ requirement: { id, text }, answer }): RequirementAnswer => {
    if (answer === null) return { id, text, state: 'unchecked' };
    const { result: _r, test: _t, checked_by: _c, other: _o, ...rest } = answer;
    return { ...rest, ...proofOf(answer, gate) };
  });
  if (setAside.length + said.length > 0) card.requirements = [...setAside, ...said];
  else delete card.requirements;
}

/** The card stands as it was accepted: what it leaves behind for later work. */
function leaveBehind(board: Board, card: Card, from: StageId, now: string, gate: Gate, pinsLater = false): void {
  if (!isAccepted(card.stage)) return;
  if (!isAccepted(from)) writeDown(board, card, gate);
  if (!pinsLater) pinAll(board, card, now, gate);
}

const trashNeedsReason = () => new Refusal('reason_required', t('The trash needs a one-line reason: why this is not being done.', 'В корзину - с причиной одной строкой: почему не делаем.'));
const returnNeedsReason = () =>
  new Refusal(
    'return_reason_required',
    t('Say in one line what to redo. Without it the card cannot be sent back.', 'Напишите одной строкой, что переделать. Без этого карточку не вернуть.'),
  );

/** A reason: one line. Typographic quotes become straight ones, since autocorrect puts them in by itself. */
export function cleanReason(reason: unknown, missing: () => Refusal): string {
  const said = (typeof reason === 'string' ? reason : '').trim().replace(/[\u00ab\u00bb\u201c-\u201e]/g, '"');
  if (!/[\p{L}\p{N}]/u.test(said)) throw missing(); // invisible characters and bare punctuation are not a reason
  if (/\p{Cc}/u.test(said)) throw new Refusal('invalid_reason', t('The reason must be a single line, without line breaks.', 'Причина - одна строка: без переводов строк.'));
  if (said.length > LIMITS.reason) throw new Refusal('reason_too_long', t(`The reason can have up to ${LIMITS.reason} characters; this one has ${said.length}.`, `Причина - до ${LIMITS.reason} знаков, а в ней ${said.length}.`));
  return said;
}

/** An answer to a question: an option, or the human's own words. */
function cleanAnswer(answer: unknown): string {
  const said = squash(typeof answer === 'string' ? answer : '').replace(/[\u00ab\u00bb\u201c-\u201e]/g, '"');
  if (!/[\p{L}\p{N}]/u.test(said)) throw new Refusal('answer_required', t('Choose an option or write your own answer.', 'Выберите вариант или напишите свой ответ.'));
  if (said.length > LIMITS.word) throw new Refusal('answer_too_long', t(`The answer: up to ${LIMITS.word} characters.`, `Ответ - до ${LIMITS.word} знаков.`));
  return said;
}

// ---------------------------------------------------------------------------------------------- rules

const stageIndex = (s: StageId) => STAGE_IDS.indexOf(s);
export const isAccepted = (s: StageId): boolean => ACCEPTED_STAGES.includes(s);
export const isSensitive = (card: Pick<Card, 'data_class'>): boolean => SENSITIVE_DATA_CLASSES.includes(card.data_class);
export const criteriaDone = (card: Pick<Card, 'criteria'>): boolean => hasCriteria(card) && card.criteria.every((c) => c.done);

/**
 * Sent back to be redone: from Verify, or from accepted work, to a stage before Verify. Release to Verify is not a return: the
 * acceptance is taken back, and what follows is decided in Verify.
 */
export const isReturn = (from: Place, to: Place): boolean =>
  (from === 'verify' || isAccepted(from as StageId)) && STAGE_IDS.includes(to as StageId) && stageIndex(to as StageId) < stageIndex('verify');

/** The reason of a return; empty for any other move. */
const returnReason = (from: StageId, to: StageId, gate: Gate): string => (isReturn(from, to) ? cleanReason(gate.reason, returnNeedsReason) : '');

/** The marks given so far are of the work as it was: they stay with their words, and say so until somebody looks again. */
const beforeReturn = (criteria: readonly Criterion[]): Criterion[] => criteria.map((c) => (c.done || c.failed ? { ...c, before_return: true } : c));

/**
 * How many criteria the work meets as it is now. A mark from before the return counts for nothing while the card is in work; when it is handed over
 * again, whoever accepts it sees how old the mark is, and decides.
 */
export const metCount = (card: Pick<Card, 'criteria' | 'stage'>): number =>
  card.criteria.filter((c) => c.done && !(c.before_return === true && stageIndex(card.stage) < stageIndex('verify'))).length;

const answersBeforeReturn = (card: Card): void => {
  if (card.requirements !== undefined) card.requirements = card.requirements.map((a) => ({ ...a, before_return: true }));
};

/** Handed over for a check: into Verify from a stage before it. */
export const isHandOver = (from: Place, to: Place): boolean => to === 'verify' && STAGE_IDS.includes(from as StageId) && stageIndex(from as StageId) < stageIndex('verify');

/**
 * An agent hands work over together with what it decided by itself: otherwise the human learns of it later or never. The board cannot
 * know what was left out of the list, but an empty one has to be said.
 */
function ownDecisions(gate: Gate): string[] {
  const said = gate.own_decisions;
  if (said === undefined || said === null) {
    throw new Refusal(
      'own_decisions_required',
      t(
        'Say in own_decisions what you decided without the human: what was left out or added, a behaviour, a limit, a library. One line each. If there was nothing, pass an empty list: the card will show that you say so.',
        'Скажите в own_decisions, что вы решили без человека: что не вошло или добавлено, поведение, ограничение, библиотека. По строке на каждое. Если ничего - передайте пустой список: карточка покажет, что так сказали вы.',
      ),
    );
  }
  const texts = Array.isArray(said) ? said.map((x) => (typeof x === 'string' ? squash(x).replace(/[\u00ab\u00bb\u201c-\u201e]/g, '"') : '')) : [''];
  if (!texts.every((x) => /[\p{L}\p{N}]/u.test(x))) {
    throw new Refusal('invalid_own_decisions', t('own_decisions is a list of lines: what you chose, and instead of what.', 'own_decisions - список строк: что вы выбрали и вместо чего.'));
  }
  if (texts.length > LIMITS.ownDecisions) {
    throw new Refusal('too_many_own_decisions', t(`Name up to ${LIMITS.ownDecisions} decisions, those the human would ask about.`, `Назовите до ${LIMITS.ownDecisions} решений: те, о которых человек спросил бы.`));
  }
  if (texts.some((x) => x.length > LIMITS.ownDecision)) {
    throw new Refusal('own_decision_too_long', t(`A decision: up to ${LIMITS.ownDecision} characters. The details go into the description (record).`, `Решение - до ${LIMITS.ownDecision} знаков. Подробности - в описание (record).`));
  }
  return texts;
}

/** The parts of the report this card is handed over with. */
export const reportAsked = (card: Pick<Card, 'track' | 'data_class'>): (keyof Report)[] => [
  ...(card.track === 'full' ? (['solution', 'review'] as const) : []),
  ...(isSensitive(card) ? (['risks'] as const) : []),
];

/**
 * Nobody has said how this criterion stands in the work as it is now. A yes of a person, and one that only another agent or a person may renew, is not
 * asked of whoever hands the card over: the card shows that it is from before the return.
 */
const unanswered = (c: Criterion): boolean =>
  c.done ? c.before_return === true && c.check_by === undefined && c.checked_by !== null : c.before_return === true || (c.result ?? '') === '';

/** Long enough to know a criterion by. */
const NAMED = 60;
/** `rest`: what else the hand-over lacks, so that the agent does not learn it from the next refusal. */
function everyCriterionAnswered(card: Pick<Card, 'criteria'>, rest: readonly string[]): void {
  const listed = (which: (c: Criterion) => boolean) =>
    card.criteria.flatMap((c, i) => (unanswered(c) && which(c) ? [`${i + 1} "${c.text.length > NAMED ? `${c.text.slice(0, NAMED - 1)}…` : c.text}"`] : [])).join(', ');
  const [silent, old] = [listed((c) => c.before_return !== true), listed((c) => c.before_return === true)];
  if (silent === '' && old === '') return;
  const also = rest.join(', ');
  throw new Refusal(
    'criteria_unanswered',
    t(
      `Before you hand the card over, say what came out on every criterion.${silent === '' ? '' : ` Nothing is said about: ${silent}.`}${old === '' ? '' : ` Checked before the card was sent back, so check again: ${old}.`} Write it in the result of the criterion. If you could not check it, leave it open and say why; if a person or another agent is to check it, say what to look at.${also === '' ? '' : ` The move to Verify also needs ${also}.`}`,
      `Прежде чем сдать карточку, скажите, что вышло по каждому критерию.${silent === '' ? '' : ` Ничего не сказано: ${silent}.`}${old === '' ? '' : ` Проверены до возврата, проверьте ещё раз: ${old}.`} Напишите это в результате критерия. Не смогли проверить - оставьте открытым и скажите почему; проверять человеку или другому агенту - скажите, на что смотреть.${also === '' ? '' : ` Для переноса в Verify ещё нужно: ${also}.`}`,
    ),
  );
}

/** What was accepted before in this section has to be looked at again, or nobody learns that new work has broken it. */
function everyRequirementAnswered(silent: readonly MustHold[], rest: readonly string[]): void {
  if (silent.length === 0) return;
  const listed = silent.map(({ requirement: { id, text } }) => `${id} "${text.length > NAMED ? `${text.slice(0, NAMED - 1)}…` : text}"`).join(', ');
  const also = rest.join(', ');
  throw new Refusal(
    'requirements_unanswered',
    t(
      `This was accepted before and has to go on holding: ${listed}. Check each on the work as it is now and say in requirements what came out: holds, broken, or unchecked with the reason.${also === '' ? '' : ` The move to Verify also needs ${also}.`}`,
      `Это уже принято раньше и должно держаться: ${listed}. Проверьте каждое на работе, какая она сейчас, и скажите в requirements, что вышло: holds (держится), broken (сломано) или unchecked (не проверено) с причиной.${also === '' ? '' : ` Для переноса в Verify ещё нужно: ${also}.`}`,
    ),
  );
}

/** What is asked of an agent, and only at a hand-over: a word on every criterion and every pinned requirement, the report, then what it decided by itself. */
function handOver(board: Board, card: Pick<Card, 'id' | 'section' | 'track' | 'data_class' | 'criteria' | 'requirements'>, from: StageId, to: StageId, gate: Gate): string[] | null {
  if (gate.actor === 'human' || !isHandOver(from, to)) return null;
  const said = Object.fromEntries(
    REPORT_PARTS.map((part) => {
      const text = gate.report?.[part];
      return [part, typeof text === 'string' && /[\p{L}\p{N}]/u.test(text) ? text.trim().replace(/[\u00ab\u00bb\u201c-\u201e]/g, '"') : null];
    }),
  ) as unknown as Report;
  const missing = reportAsked(card).filter((part) => said[part] === null);
  // Everything that is missing at once: every refusal costs the agent another turn.
  const lacks = [...missing, ...(gate.own_decisions === undefined || gate.own_decisions === null ? ['own_decisions'] : [])];
  const silent = mustHold(board, card).filter(({ answer }) => answer === null || answer.before_return === true);
  everyCriterionAnswered(card, [...(silent.length === 0 ? [] : [`requirements (${silent.map((x) => x.requirement.id).join(', ')})`]), ...lacks]);
  everyRequirementAnswered(silent, lacks);
  if (missing.length > 0) {
    const names = lacks.join(', ');
    throw new Refusal(
      'report_required',
      t(
        `Hand this card over with ${names}, up to ${LIMITS.report} characters each. solution: what you did and why this way. review: who read the code and what they found; say so if nobody did. risks: what can go wrong with the data and what stops it. Two or three sentences, no files.`,
        `Сдайте эту карточку вместе с ${names}, каждое - до ${LIMITS.report} знаков. solution: что сделали и почему так. review: кто читал код и что нашёл; если никто - так и скажите. risks: что может пойти не так с данными и что этому мешает. Две-три фразы, без файлов.`,
      ),
    );
  }
  const long = REPORT_PARTS.find((part) => (said[part]?.length ?? 0) > LIMITS.report);
  if (long) {
    throw new Refusal('report_too_long', t(`${long} has ${said[long]?.length} characters of ${LIMITS.report}. Leave what the human needs in order to accept.`, `В ${long} ${said[long]?.length} знаков из ${LIMITS.report}. Оставьте то, что нужно человеку для приёмки.`));
  }
  const own = ownDecisions(gate);
  gate.onHandOver?.(said);
  return own;
}

/** What agents decided without the human, by hand-over, the newest first. */
export const ownDecisionsOf = (card: Pick<Card, 'history'>): { readonly at: string; readonly list: readonly string[] }[] =>
  card.history.flatMap((h) => (h.own_decisions === undefined ? [] : [{ at: h.at, list: h.own_decisions }])).reverse();

const humanOnly = (en: string, ru: string): Refusal => new Refusal('human_only', t(en, ru), 403);
/** Commands that belong to a human alone. */
export function requireHuman(gate: Gate, en: string, ru: string): void {
  if (gate.actor !== 'human') throw humanOnly(en, ru);
}

/** Every time a human accepted the card, the first one first. Coming back from Retro, the archive or the trash is not a second acceptance. */
export const acceptancesOf = (card: Pick<Card, 'history'>): string[] => card.history.filter((h) => h.to === 'release' && !['retro', 'archive', 'trash'].includes(h.from)).map((h) => h.at);
/** When a human accepted the card last; `null`: they have not, or the board does not know. */
export const acceptedAt = (card: Pick<Card, 'history'>): string | null => acceptancesOf(card).at(-1) ?? null;
/** How many others were accepted by the same press; 0: it was accepted by itself, or has not been accepted. */
export const acceptedAlong = (card: Pick<Card, 'history'>): number => ([...card.history].reverse().find((h) => h.from === 'verify' && h.to === 'release')?.together ?? 1) - 1;

/** What an agent quoted when it accepted the card, which it could do until 0.10.0; `null` when a human accepted it. */
export const acceptedOnWord = (card: Pick<Card, 'history'>): string | null => [...card.history].reverse().find((h) => h.from === 'verify' && h.to === 'release')?.word ?? null;

export type MovingCard = Pick<Card, 'id' | 'stage' | 'criteria' | 'track' | 'data_class' | 'milestone' | 'section' | 'requirements'>;

export const milestoneOf = (board: Pick<Board, 'timeline'>, id: string | null | undefined): Milestone | undefined => (id ? board.timeline?.milestones.find((m) => m.id === id) : undefined);
/** Whether cards can still come to this milestone: it is there, not reached and not cancelled. */
export const goesOn = (m: Milestone | undefined): boolean => m !== undefined && !m.reached && !m.cancelled;

/** How many cards the WIP limit counts in this stage. Those of a cancelled milestone stand there, but nobody works on them. */
export const wipCount = (board: Board, stage: StageId): number => stageCards(board, stage).filter((c) => !milestoneOf(board, c.milestone)?.cancelled).length;

function wipRefusal(board: Board, stage: StageId): Refusal | null {
  if (!isWipStage(stage)) return null;
  const [limit, count] = [board.wip[stage], wipCount(board, stage)];
  if (count < limit) return null;
  return new Refusal(
    'wip_limit',
    t(
      `${stageTitle(stage)} already holds ${count} of ${limit}: the WIP limit. Finish or return one of its cards first.`,
      `В ${stageTitle(stage)} уже ${count} из ${limit} - WIP-лимит. Сначала доведите или верните одну из карточек.`,
    ),
  );
}

/** The pause this day is in; `null`: the project is not paused. */
export const pauseOn = (board: Pick<Board, 'timeline'>, day: string): Pause | null => board.timeline?.pauses.find((x) => x.from <= day && (x.to === undefined || day <= x.to)) ?? null;

/**
 * What stops the work on this card today: the project is cancelled or paused, or its milestone is cancelled. `null`: nothing does. It is said to
 * agents; a human is never stopped by it. Without a card: what stops the whole project.
 */
export function haltRefusal(board: Pick<Board, 'timeline'>, card: Pick<Card, 'milestone'>, today: string): Refusal | null {
  const stopped = (en: string, ru: string) =>
    new Refusal('work_stopped', t(`${en} Start nothing new here. What is in Build may be finished and handed over in Verify.`, `${ru} Ничего нового здесь не начинайте. То, что уже в Build, можно доделать и сдать в Verify.`));
  const { cancelled } = board.timeline ?? {};
  if (cancelled) return stopped(`This project is cancelled: "${cancelled.reason}".`, `Этот проект отменён: "${cancelled.reason}".`);
  const pause = pauseOn(board, today);
  if (pause) {
    return stopped(
      `This project is paused${pause.to ? ` through ${pause.to}` : ' until a person resumes it'}: "${pause.reason}".`,
      `Этот проект на паузе${pause.to ? ` по ${pause.to} включительно` : ', пока человек его не продолжит'}: "${pause.reason}".`,
    );
  }
  const m = milestoneOf(board, card.milestone);
  return m?.cancelled ? stopped(`${m.id} "${m.title}" is cancelled: "${m.cancelled.reason}".`, `Точка ${m.id} "${m.title}" отменена: "${m.cancelled.reason}".`) : null;
}
/** Where work is done. While its work is stopped, an agent brings no card there and none out of Inbox. */
const WORK_STAGES: readonly StageId[] = ['discovery', 'design', 'plan', 'build'];
const haltedOnTheWay = (board: Board, card: Pick<Card, 'stage' | 'milestone'>, to: StageId, gate: Gate, today: string): Refusal | null =>
  gate.actor !== 'human' && (WORK_STAGES.includes(to) || (card.stage === 'inbox' && to !== 'inbox')) ? haltRefusal(board, card, today) : null;

/** Why an agent may not take this card to work on it; `null` means it may. What was begun may be finished also while the work is stopped. */
export function takeRefusal(board: Board, card: Pick<Card, 'id' | 'stage' | 'milestone'>, today: string): Refusal | null {
  if (isAccepted(card.stage)) return new Refusal('card_accepted', t(`${card.id} is accepted: there is nothing to work on.`, `${card.id} принята: работать над ней не нужно.`));
  return card.stage === 'inbox' ? haltRefusal(board, card, today) : null;
}

const noCriteria = () =>
  new Refusal(
    'criteria_required',
    t(
      'A card without acceptance criteria does not leave Inbox. Add at least one criterion.',
      'Без критериев приёмки карточка не уходит дальше Inbox. Добавьте хотя бы один критерий.',
    ),
  );

/** Why the card cannot enter the stage today; `null` means it can. Reordering within a stage is always allowed. */
export function moveRefusal(board: Board, card: MovingCard, stage: StageId, gate: Gate, today: string): Refusal | null {
  if (!STAGE_IDS.includes(stage)) return new Refusal('unknown_stage', t('There is no such stage.', 'Такой стадии нет.'));
  if (card.stage === stage) return null;
  if (stage !== 'inbox' && !hasCriteria(card)) return noCriteria();
  if (gate.actor !== 'human' && (isAccepted(stage) || isAccepted(card.stage))) {
    return humanOnly(
      'Accepting work and reopening accepted work is up to a person on the board page. An agent hands the card over in Verify.',
      'Принять работу или вернуть принятое может только человек на странице доски. Агент сдаёт карточку в Verify.',
    );
  }
  const halted = haltedOnTheWay(board, card, stage, gate, today);
  if (halted) return halted;
  if (stage === 'release' && card.stage !== 'verify' && card.stage !== 'retro') {
    return new Refusal('release_from_verify', t('Move the card to Verify first. Work is accepted from there.', 'Сначала перенесите карточку в Verify: принимают оттуда.'));
  }
  if (stage === 'retro' && card.stage !== 'release') {
    return new Refusal('retro_from_release', t('Retro is entered only from Release.', 'В Retro карточка входит только из Release.'));
  }
  if (stage === 'release' && !criteriaDone(card)) {
    const open = card.criteria.filter((c) => !c.done).length;
    return new Refusal(
      'criteria_open',
      t(
        `Not ready to accept. Criteria still unchecked: ${open}. Check them or send the card back.`,
        `Принять пока нельзя, не отмечено критериев: ${open}. Проверьте их или верните карточку.`,
      ),
    );
  }
  const broken = stage === 'release' && card.stage === 'verify' ? brokenBy(board, card) : [];
  if (broken.length > 0) {
    const listed = broken.map((x) => `"${x.requirement.text}"`).join(', ');
    return new Refusal(
      'requirement_broken',
      t(
        `This work breaks what was accepted before: ${listed}. Send it back. If the business wants something else now, change the requirement or drop it.`,
        `Эта работа ломает принятое раньше: ${listed}. Верните её. Если изменился сам бизнес, измените требование или снимите его.`,
      ),
    );
  }
  return wipRefusal(board, stage);
}

/** What an agent may still write on an accepted card. The rest, the commit message included, is what was accepted. */
const OPEN_AFTER_ACCEPT = new Set(['state', 'next', 'section', 'estimate_tokens', 'pull_requests', 'fixes', 'milestone']);

/**
 * Taking the card back to Plan does not undo it, or an agent would step back, ease the criteria and return. Both ends of a move
 * count: a card that came to the board in Build has no move into it, only the one out.
 */
const buildStarted = (card: Card) => [card.stage, ...card.history.flatMap((h) => [h.from, h.to])].some((s) => STAGE_IDS.indexOf(s as StageId) >= stageIndex('build'));

/** An agent may tighten a card but not loosen it: otherwise it could walk around the gate it has to pass. */
function agentEditRefusal(board: Board, card: Card, fields: Partial<CardFields>): Refusal | null {
  const changed = (Object.keys(fields) as (keyof CardFields)[]).filter((k) => JSON.stringify(fields[k]) !== JSON.stringify(card[k]));
  if (isAccepted(card.stage) && changed.some((k) => !OPEN_AFTER_ACCEPT.has(k))) {
    return humanOnly('This card is accepted: only a person changes what was accepted.', 'Карточка принята: то, что принято, меняет только человек.');
  }
  const rank = (list: readonly { id: string }[], id: string) => list.findIndex((x) => x.id === id);
  if (fields.data_class !== undefined && rank(DATA_CLASSES, fields.data_class) < rank(DATA_CLASSES, card.data_class)) {
    return humanOnly('Only a person lowers the data class.', 'Понизить класс данных может только человек.');
  }
  if (fields.track !== undefined && rank(TRACKS, fields.track) < rank(TRACKS, card.track)) {
    return humanOnly('Only a person makes the task size smaller.', 'Уменьшить размер задачи может только человек.');
  }
  if (fields.ok_owner !== undefined && card.ok_owner !== '' && fields.ok_owner !== card.ok_owner) {
    return humanOnly('Only a person changes who accepts the card.', 'Сменить, кто принимает карточку, может только человек.');
  }
  if (milestoneOf(board, card.milestone) && fields.milestone !== undefined && fields.milestone !== card.milestone) {
    return humanOnly(
      `${card.id} is a part of ${card.milestone}. Only a person takes a card out of a milestone or moves it to another one.`,
      `${card.id} входит в ${card.milestone}. Убрать карточку из контрольной точки или перенести в другую может только человек.`,
    );
  }
  if (fields.section !== undefined && fields.section !== card.section && card.criteria.some((c) => c.pin)) {
    return humanOnly(
      'This card has pinned criteria, and they go on holding in its section. Only a person moves the card to another one.',
      'В карточке есть закреплённые критерии, и держаться они должны в её разделе. Перенести карточку в другой раздел может только человек.',
    );
  }
  if (fields.section !== undefined && fields.section !== card.section && buildStarted(card) && requirementsIn(board, card.section).length > 0) {
    return humanOnly(
      `Work has started, and its section "${card.section}" has pinned requirements. Only a person moves the card to another section.`,
      `Работа уже началась, а в разделе "${card.section}" есть закреплённые требования. Перенести карточку в другой раздел может только человек.`,
    );
  }
  if (fields.criteria !== undefined) {
    const kept = new Set(fields.criteria.map((c) => c.text));
    // Other words are another criterion, and the pin would go without anybody noticing.
    if (card.criteria.some((c) => c.pin && !kept.has(c.text))) {
      return humanOnly('This criterion is pinned: it has to go on holding, so only a person rewrites or removes it.', 'Этот критерий закреплён: он должен держаться и дальше, поэтому переписать или убрать его может только человек.');
    }
    if (buildStarted(card) && card.criteria.some((c) => !kept.has(c.text))) {
      return humanOnly(
        'Work has started, so only a person can rewrite or remove a criterion. If one is wrong, use ask_human. You can still add new ones.',
        'Работа уже началась: переписать или убрать критерий может только человек. Если критерий неверный, спросите через ask_human. Добавить новый вы можете сами.',
      );
    }
  }
  return null;
}

export function findCard(board: Board, id: string): Card {
  const card = board.cards.find((c) => c.id === id);
  if (card) return card;
  const shelf = (['archive', 'trash'] as const).find((s) => board[s].some((c) => c.id === id));
  if (shelf) throw new Refusal('card_shelved', t(`Card ${id} is in the ${shelf}: return it to the board first.`, `Карточка ${id} лежит в ${shelf === 'archive' ? 'архиве' : 'корзине'}: сначала верните её на доску.`), 409);
  throw new Refusal('card_not_found', t(`Card ${id} is not on the board. It may have been deleted in another window.`, `Карточки ${id} нет на доске - возможно, её удалили в другом окне.`), 404);
}

function appendToStage(cards: Card[], card: Card, stage: StageId): void {
  let last = -1;
  cards.forEach((c, i) => {
    if (c.stage === stage) last = i;
  });
  cards.splice(last === -1 ? cards.length : last + 1, 0, card);
}

/** Put the card into the stage before `beforeId` (`null` means at the end). */
function place(board: Board, card: Card, stage: StageId, beforeId: string | null): void {
  if (beforeId === card.id) return; // "before itself" changes nothing
  const cards = board.cards;
  cards.splice(cards.indexOf(card), 1);
  card.stage = stage;
  if (beforeId === null) appendToStage(cards, card, stage);
  else cards.splice(cards.findIndex((c) => c.id === beforeId), 0, card);
}

/**
 * The first entry into Build is the last moment when a forecast is a forecast. A return does not write a new one, and a card that
 * started before the board kept forecasts stays without: made afterwards, it would say nothing.
 */
function firstForecast(board: Board, card: Card, to: StageId, gate: Gate): void {
  if (to !== 'build' || buildStarted(card)) return;
  const forecast = gate.forecast?.(board, card) ?? null;
  if (forecast) card.forecast = forecast;
}

const orderKey = (board: Board) => board.cards.map((c) => `${c.id}:${c.stage}`).join(',');

function journal(board: Board, actor: Actor, entry: Omit<JournalEntry, 'id' | 'text'>, card: Card): void {
  if (actor !== 'human') return;
  const before = entry.before === null ? null : board.cards.find((c) => c.id === entry.before) ?? null;
  const where = before === null ? '' : t(`, before ${cardLabel(before)}`, `, перед ${cardLabel(before)}`);
  const route = entry.from === entry.to ? `${placeTitle(entry.to)}${where || t(', to the end', ', в конец')}` : `${placeTitle(entry.from)} → ${placeTitle(entry.to)}${where}`;
  const text = `${stamp(entry.at)} - ${cardLabel(card)}: ${route}${entry.reason === null ? '' : `: "${entry.reason}"`}`;
  board.journal.unshift({ id: `J-${board.next_journal}`, text, ...entry });
  board.next_journal += 1;
}

// ---------------------------------------------------------------------------------------------- commands
// Each command changes the given board in place. The store hands it a copy and writes the file only if the command did
// not refuse, so a refusal damages nothing.

/** The sections of the board and how many cards each holds, the largest first. */
export function sectionsOf(cards: readonly Card[]): [string, number][] {
  const n = new Map<string, number>();
  for (const c of cards) if (c.section !== '') n.set(c.section, (n.get(c.section) ?? 0) + 1);
  return [...n].sort(([, a], [, b]) => b - a);
}

/**
 * A section gathers cards, so its name is a short topic. Without a limit it turns into a note: a date, a reason, a quote, and
 * then a second section for the same topic. That text belongs to the record of the card.
 */
function checkSection(board: Board, name: string | undefined): void {
  if (name === undefined || name.length <= LIMITS.newSection) return;
  const known = sectionsOf([...board.cards, ...board.archive]).map(([s]) => s);
  if (known.includes(name)) return;
  const short = known.filter((s) => s.length <= LIMITS.newSection).slice(0, 15).join(', ');
  throw new Refusal(
    'section_too_long',
    t(
      `The name of a new section: a short topic, up to ${LIMITS.newSection} characters. Dates, reasons and quotes go into the description (record).${short === '' ? '' : ` Already on the board: ${short}.`}`,
      `Название нового раздела - короткая тема, до ${LIMITS.newSection} знаков. Даты, причины и цитаты - в описание (record).${short === '' ? '' : ` Уже есть на доске: ${short}.`}`,
    ),
  );
}

/** The card that is repaired has to be there: on the board, in the archive or in the trash. */
function checkFixes(board: Board, id: string | null | undefined, own: string | null): void {
  if (id === undefined || id === null) return;
  if (id === own) throw new Refusal('invalid_fixes', t('A card does not fix itself.', 'Карточка не исправляет саму себя.'));
  if (![...board.cards, ...board.archive, ...board.trash].some((c) => c.id === id)) {
    throw new Refusal('invalid_fixes', t(`There is no card ${id} in this project.`, `Карточки ${id} в этом проекте нет.`));
  }
}

function checkMilestone(board: Board, id: string | null | undefined): void {
  if (id === undefined || id === null) return;
  const m = milestoneOf(board, id);
  if (goesOn(m)) return;
  if (m) {
    throw new Refusal(
      'milestone_closed',
      m.reached
        ? t(`${id} "${m.title}" is reached: nothing is added to it. Choose another milestone or none.`, `Точка ${id} "${m.title}" пройдена: карточку в неё уже не добавить. Выберите другую точку или никакую.`)
        : t(`${id} "${m.title}" is cancelled. Choose another milestone or none.`, `Точка ${id} "${m.title}" отменена. Выберите другую точку или никакую.`),
    );
  }
  const open = (board.timeline?.milestones ?? []).filter(goesOn).map((x) => `${x.id} "${x.title}"`).join(', ');
  throw new Refusal(
    'invalid_milestone',
    open === ''
      ? t('This project has no milestones. A person adds them on the page.', 'В этом проекте нет контрольных точек. Их добавляет человек на странице.')
      : t(`There is no milestone ${id} here. There are: ${open}.`, `Контрольной точки ${id} здесь нет. Есть: ${open}.`),
  );
}

export function createCard(board: Board, data: unknown, now: string, gate: Gate = AGENT_GATE): Card {
  const fields = cleanFields(data, false);
  checkSection(board, fields.section);
  checkFixes(board, fields.fixes, null);
  checkMilestone(board, fields.milestone);
  // A repair belongs where the broken thing belongs, unless said otherwise.
  const repaired = fields.fixes ? [...board.cards, ...board.archive].find((c) => c.id === fields.fixes)?.milestone : undefined;
  const milestone = fields.milestone === undefined ? (goesOn(milestoneOf(board, repaired)) ? repaired : undefined) : fields.milestone;
  if (fields.requirements !== undefined) throw new Refusal('unknown_field', t('A new card has nothing to say of the requirements yet.', 'Новой карточке ещё нечего сказать о требованиях.'), 400);
  if (fields.stage !== undefined && fields.stage !== 'inbox') {
    throw new Refusal('create_in_inbox', t('A new card starts in Inbox.', 'Новая карточка заводится в Inbox.'));
  }
  const id = cardId(board.next_number);
  const card: Card = {
    id,
    title: fields.title as string,
    track: fields.track ?? 'small',
    data_class: fields.data_class ?? 'internal',
    criteria: settleCriteria([], fields.criteria ?? [], gate),
    docs: docsLink(id),
    ok_owner: fields.ok_owner ?? '',
    date: fields.date ?? now.slice(0, 10),
    stage: 'inbox',
    state: fields.state ?? '',
    next: fields.next ?? '',
    section: fields.section ?? '',
    record: fields.record ?? '',
    source: fields.source ?? null,
    ...(fields.estimate_tokens ? { estimate_tokens: fields.estimate_tokens } : {}),
    ...(fields.pull_requests?.length ? { pull_requests: fields.pull_requests } : {}),
    ...(fields.fixes ? { fixes: fields.fixes } : {}),
    ...(milestone ? { milestone } : {}),
    created_at: now,
    updated_at: now,
    history: [],
  };
  board.next_number += 1;
  appendToStage(board.cards, card, 'inbox');
  return card;
}

/**
 * Cards from a file that a person has looked through, all of them or none. Each is a new card by the rules of a new card; one that says where
 * it stands is moved there by the rules of a move. A file accepts nothing: that is done by a person, on the board. `fixes` can be the place of an
 * earlier card in the same list, from 0: their numbers are given out here.
 */
export function importCards(board: Board, list: unknown, now: string, gate: Gate = AGENT_GATE): Card[] {
  if (gate.actor !== 'human') throw humanOnly('Only a person imports cards from a file.', 'Карточки из файла загружает только человек.');
  if (!Array.isArray(list) || list.length === 0 || list.length > LIMITS.imported) {
    throw new Refusal('invalid_import', t(`From 1 to ${LIMITS.imported} cards at once.`, `За один раз - от 1 до ${LIMITS.imported} карточек.`), 400);
  }
  const made: Card[] = [];
  for (const sent of list as unknown[]) {
    const { stage = 'inbox', fixes, ...rest } = isObj(sent) ? sent : {};
    const fields: Record<string, unknown> = { ...rest, ...(fixes === undefined ? {} : { fixes: typeof fixes === 'number' ? (made[fixes]?.id ?? String(fixes)) : fixes }) };
    try {
      if (isAccepted(stage as StageId)) throw new Refusal('import_accepted', t('A file cannot accept work.', 'Файл не может принять работу.'), 403);
      const card = createCard(board, fields, now, gate);
      made.push(stage === 'inbox' ? card : moveCard(board, card.id, stage, null, now, gate));
    } catch (e) {
      if (!(e instanceof Refusal) || typeof fields.title !== 'string') throw e;
      throw new Refusal(e.code, `"${fields.title.slice(0, 80)}": ${e.message}`, e.status);
    }
  }
  return made;
}

/**
 * What an edit takes away from the criteria of a card that was ever accepted: everything that is not there any more in the same words. While it stands
 * accepted, with the same result as well; back in work, a new result is what everybody waits for.
 */
function formerOf(card: Card, is: readonly Criterion[], at: string): FormerCriterion[] {
  const accepted = isAccepted(card.stage);
  if (!accepted && acceptancesOf(card).length === 0) return [];
  return card.criteria.filter((c) => !is.some((x) => x.text === c.text && (!accepted || x.result === c.result))).map(({ text, result }) => ({ text, ...(result === undefined ? {} : { result }), at }));
}

export function updateCard(board: Board, id: string, patch: unknown, now: string, gate: Gate = AGENT_GATE): Card {
  const card = findCard(board, id);
  const { stage = card.stage, source, criteria, requirements, ...rest } = cleanFields(patch, true);
  checkSection(board, rest.section);
  if (rest.fixes !== card.fixes) checkFixes(board, rest.fixes, card.id);
  if (rest.milestone !== card.milestone) checkMilestone(board, rest.milestone);
  if (source !== undefined) throw new Refusal('source_immutable', t('The source is set when the card is created and does not change.', 'Источник карточки задаётся при заведении и не меняется.'));
  const fields: Partial<CardFields> = rest;
  if (gate.actor !== 'human') {
    // First what the edit would do to the card, whoever made it: a list that drops a criterion is refused for that, not for a result.
    const refusal = agentEditRefusal(board, card, criteria === undefined ? rest : { ...rest, criteria: settleCriteria(card.criteria, criteria, { ...gate, actor: 'human' }) });
    if (refusal) throw refusal;
  }
  if (criteria !== undefined) fields.criteria = settleCriteria(card.criteria, criteria, gate);
  const candidate: Card = { ...card, ...fields };
  if (requirements !== undefined) candidate.requirements = settleAnswers(board, candidate, requirements, gate);
  if (stage !== card.stage) {
    const refusal = moveRefusal(board, candidate, stage, gate, now.slice(0, 10));
    if (refusal) throw refusal;
  } else if (stage !== 'inbox' && !hasCriteria(candidate) && hasCriteria(card)) {
    // Criteria cannot be emptied past Inbox. A card imported without them can be edited; it just goes no further.
    throw new Refusal(
      'criteria_required',
      t(`The card is already in ${stageTitle(stage)}: its acceptance criteria cannot be empty.`, `Карточка уже в ${stageTitle(stage)}: критерии приёмки у неё не могут быть пустыми.`),
    );
  }
  const from = card.stage;
  const why = returnReason(from, stage, gate);
  const own = handOver(board, candidate, from, stage, gate);
  const former = formerOf(card, candidate.criteria, now);
  if (gate.actor === 'human' && candidate.section !== card.section) takeAlong(board, card, candidate.section);
  Object.assign(card, fields, requirements === undefined ? {} : { requirements: candidate.requirements }, { updated_at: now });
  if (former.length > 0) card.former_criteria = [...(card.former_criteria ?? []), ...former];
  if (stage !== from) {
    if (isReturn(from, stage)) {
      card.criteria = beforeReturn(card.criteria);
      answersBeforeReturn(card);
    }
    firstForecast(board, card, stage, gate);
    place(board, card, stage, null);
    card.history.push({ at: now, from, to: stage, ...(why ? { reason: why } : {}), ...(own ? { own_decisions: own } : {}) });
    journal(board, gate.actor, { at: now, card: card.id, kind: 'move', from, to: stage, before: null, reason: why || null }, card);
  }
  leaveBehind(board, card, from, now, gate);
  return card;
}

/** A move that is a part of one press on several cards (together.ts): whoever makes it pins what is pinned on them when all of them have moved. */
export interface Along {
  readonly together?: number;
  readonly pinsLater?: boolean;
}

export function moveCard(board: Board, id: string, stage: unknown, beforeId: unknown, now: string, gate: Gate = AGENT_GATE, along: Along = {}): Card {
  const card = findCard(board, id);
  if (!STAGE_IDS.includes(stage as StageId)) throw new Refusal('unknown_stage', t('There is no such stage.', 'Такой стадии нет.'));
  const to = stage as StageId;
  const before = beforeId ?? null;
  if (before !== null) {
    if (typeof before !== 'string') throw new Refusal('invalid_before', t('before_id must be a card id or null.', 'before_id - id карточки или null.'), 400);
    if (findCard(board, before).stage !== to) {
      throw new Refusal('before_not_in_stage', t(`Card ${before} is not in ${stageTitle(to)}.`, `Карточка ${before} стоит не в ${stageTitle(to)}.`));
    }
  }
  const refusal = moveRefusal(board, card, to, gate, now.slice(0, 10));
  if (refusal) throw refusal;
  const from = card.stage;
  const why = returnReason(from, to, gate);
  const own = handOver(board, card, from, to, gate);
  const was = orderKey(board);
  firstForecast(board, card, to, gate);
  place(board, card, to, before as string | null);
  if (orderKey(board) === was) return card; // an empty move leaves neither history nor a journal line
  if (isReturn(from, to)) {
    card.criteria = beforeReturn(card.criteria);
    answersBeforeReturn(card);
  }
  if (from !== to) card.history.push({ at: now, from, to, ...(why ? { reason: why } : {}), ...(own ? { own_decisions: own } : {}), ...(along.together === undefined ? {} : { together: along.together }) });
  card.updated_at = now;
  journal(board, gate.actor, { at: now, card: card.id, kind: 'move', from, to, before: before as string | null, reason: why || null }, card);
  leaveBehind(board, card, from, now, gate, along.pinsLater);
  return card;
}

/** Questions that wait for the human. */
export const openQuestions = (card: Pick<Card, 'questions'>): Question[] => (card.questions ?? []).filter((q) => q.closed_at === undefined);
/** What the human has decided about this card, the newest first. */
export const decisionsOf = (card: Pick<Card, 'questions'>): Question[] => (card.questions ?? []).filter((q) => q.answer !== undefined).reverse();

/**
 * An agent asks the human to choose. Nothing is closed by an open question: the rules of the stages stay as they are, and whether the
 * work may go on without the answer is for the agent and the human to say.
 */
export function askQuestion(board: Board, id: string, asked: { question?: unknown; options?: unknown; advice?: unknown }, now: string, gate: Gate = AGENT_GATE): Card {
  if (gate.actor === 'human') throw new Refusal('agent_only', t('Questions on a card are asked by agents. Write yours into the card itself.', 'Вопросы на карточке задают агенты. Своё впишите в саму карточку.'), 403);
  const card = findCard(board, id);
  const text = line({ question: asked.question }, 'question', LIMITS.question, t('The question', 'Вопрос'));
  if (!visible(text)) throw new Refusal('invalid_question', t('Say in one sentence what has to be decided.', 'Скажите одной фразой, что нужно решить.'));
  const list = Array.isArray(asked.options) ? asked.options : [];
  const options = list.map((option) => line({ option }, 'option', LIMITS.option, t('An option', 'Вариант')));
  if (options.length < 2 || options.length > LIMITS.options || !options.every(visible) || new Set(options.map((o) => o.toLowerCase())).size !== options.length) {
    throw new Refusal('invalid_options', t(`Give 2 to ${LIMITS.options} different options. The person can always answer in their own words.`, `Дайте от 2 до ${LIMITS.options} разных вариантов. Ответить своими словами человек может всегда.`));
  }
  const advice = asked.advice ?? undefined;
  if (advice !== undefined && !(isInt(advice) && advice >= 1 && advice <= options.length)) {
    throw new Refusal('invalid_advice', t('advice is the number of one of the options, from 1.', 'advice - номер одного из вариантов, с 1.'));
  }
  if (openQuestions(card).length >= LIMITS.openQuestions) {
    throw new Refusal('too_many_questions', t(`${LIMITS.openQuestions} questions already wait on ${card.id}. Get them answered first, or take back what is no longer needed.`, `На ${card.id} уже ждут ответа вопросы: ${LIMITS.openQuestions}. Сначала дождитесь ответов или снимите ненужные.`));
  }
  const before = card.questions ?? [];
  if (before.length >= LIMITS.questions) throw new Refusal('too_many_questions', t(`No more than ${LIMITS.questions} questions per card.`, `Не больше ${LIMITS.questions} вопросов на карточку.`));
  card.questions = [...before, { id: (before.at(-1)?.id ?? 0) + 1, text, options, ...(advice === undefined ? {} : { advice }), at: now, asked_by: gate.name ?? '' }];
  card.updated_at = now;
  return card;
}

function openQuestion(card: Card, id: unknown): Question {
  const q = card.questions?.find((x) => x.id === id);
  if (!q) throw new Refusal('question_not_found', t(`${card.id} has no question number ${String(id)}.`, `У ${card.id} нет вопроса номер ${String(id)}.`), 404);
  if (q.closed_at !== undefined) throw new Refusal('question_closed', t('This question is closed already. Read the card again.', 'Этот вопрос уже закрыт. Перечитайте карточку.'), 409);
  return q;
}

/** The human answers on the page. An agent can only quote what the human said elsewhere, and the card shows it as a quote. */
export function answerQuestion(board: Board, id: string, question: unknown, answer: unknown, now: string, gate: Gate = AGENT_GATE): Card {
  const card = findCard(board, id);
  const q = openQuestion(card, question);
  const said = cleanAnswer(answer);
  Object.assign(q, { closed_at: now, answer: said, answered_by: gate.actor === 'human' ? null : (gate.name ?? '') });
  card.updated_at = now;
  if (gate.actor === 'human') {
    const text = `${stamp(now)} - ${cardLabel(card)}: "${q.text}" - "${said}"`;
    board.journal.unshift({ id: `J-${board.next_journal}`, at: now, card: card.id, kind: 'answer', from: card.stage, to: card.stage, before: null, reason: said, text });
    board.next_journal += 1;
  }
  return card;
}

/** The agent no longer needs the answer, and says why. */
export function withdrawQuestion(board: Board, id: string, question: unknown, reason: unknown, now: string, gate: Gate = AGENT_GATE): Card {
  if (gate.actor === 'human') throw new Refusal('agent_only', t('An agent takes its question back. You can answer that it is not needed.', 'Вопрос снимает агент. Вы можете ответить, что он не нужен.'), 403);
  const card = findCard(board, id);
  const q = openQuestion(card, question);
  const why = cleanReason(reason, () => new Refusal('reason_required', t('Say in one line why the answer is no longer needed.', 'Скажите одной строкой, почему ответ больше не нужен.')));
  Object.assign(q, { closed_at: now, withdrawn: why });
  card.updated_at = now;
  return card;
}

/** Take a card off the board: to the archive (accepted work, by a human) or to the trash (with a reason). */
export function shelveCard(board: Board, id: string, shelf: unknown, reason: unknown, now: string, gate: Gate = AGENT_GATE): ShelvedCard {
  if (!oneOf(SHELVES, shelf)) throw new Refusal('unknown_shelf', t('There are two places off the board: archive and trash.', 'Места вне доски два: archive и trash.'), 400);
  const card = findCard(board, id);
  if (shelf === 'archive' || isAccepted(card.stage)) {
    requireHuman(gate, 'Only a person takes accepted work off the board.', 'Убрать принятое с доски может только человек.');
  }
  if (shelf === 'archive' && !isAccepted(card.stage)) {
    throw new Refusal('archive_only_accepted', t(`Only accepted work (Release, Retro) goes to the archive, and ${card.id} is in ${stageTitle(card.stage)}.`, `В архив уходит только принятое (Release, Retro), а ${card.id} стоит в ${stageTitle(card.stage)}.`));
  }
  const said = shelf === 'trash' ? cleanReason(reason, trashNeedsReason) : null;
  board.cards.splice(board.cards.indexOf(card), 1);
  const shelved: ShelvedCard = {
    ...card,
    updated_at: now,
    history: [...card.history, { at: now, from: card.stage, to: shelf }],
    shelf: { at: now, from: card.stage, reason: said },
  };
  board[shelf].unshift(shelved);
  journal(board, gate.actor, { at: now, card: card.id, kind: 'shelve', from: card.stage, to: shelf, before: null, reason: said }, card);
  return shelved;
}

/**
 * Return from the archive or the trash to the end of the stage the card left. It had already earned that stage, so only
 * the criteria and the WIP limit are checked again; an accepted card is returned by a human.
 */
export function restoreCard(board: Board, id: string, now: string, gate: Gate = AGENT_GATE): Card {
  const shelf = (['archive', 'trash'] as const).find((s) => board[s].some((c) => c.id === id));
  if (!shelf) {
    if (board.cards.some((c) => c.id === id)) throw new Refusal('not_shelved', t(`Card ${id} is already on the board.`, `Карточка ${id} и так на доске.`));
    throw new Refusal('card_not_found', t(`Card ${id} is neither in the archive nor in the trash.`, `Карточки ${id} нет ни в архиве, ни в корзине.`), 404);
  }
  const shelved = board[shelf].find((c) => c.id === id) as ShelvedCard;
  const { shelf: info, ...rest } = shelved;
  const card: Card = { ...rest, stage: info.from };
  if (isAccepted(info.from)) requireHuman(gate, 'Only a person returns accepted work to the board.', 'Вернуть принятое на доску может только человек.');
  const refusal = info.from !== 'inbox' && !hasCriteria(card) ? noCriteria() : (haltedOnTheWay(board, card, info.from, gate, now.slice(0, 10)) ?? wipRefusal(board, info.from));
  if (refusal) throw refusal;
  board[shelf].splice(board[shelf].indexOf(shelved), 1);
  // The milestone was reached without this card, and stays so.
  if (!isAccepted(info.from) && milestoneOf(board, card.milestone)?.reached) delete card.milestone;
  card.updated_at = now;
  card.history = [...card.history, { at: now, from: shelf, to: info.from }];
  appendToStage(board.cards, card, info.from);
  journal(board, gate.actor, { at: now, card: card.id, kind: 'restore', from: shelf, to: info.from, before: null, reason: null }, card);
  return card;
}

/** Delete for good, from the board or the trash, by a human. The number is not reused. The archive is history and stays. */
export function deleteCard(board: Board, id: string, gate: Gate = AGENT_GATE): void {
  requireHuman(gate, 'Only a person deletes a card. An agent can move it to the trash with a reason.', 'Удалить карточку может только человек. Агент может убрать её в корзину с причиной.');
  const inTrash = board.trash.findIndex((c) => c.id === id);
  if (inTrash !== -1) {
    board.trash.splice(inTrash, 1);
    return;
  }
  board.cards.splice(board.cards.indexOf(findCard(board, id)), 1);
}

/** The agent has used these journal lines, so they go. An unknown id is refused: removing the wrong line is worse than none. */
export function ackJournal(board: Board, ids: unknown): number {
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((x) => typeof x !== 'string')) {
    throw new Refusal('invalid_ids', t('ids must be a non-empty list of journal line ids (J-1, J-2, ...).', 'ids - непустой список номеров строк журнала (J-1, J-2, …).'), 400);
  }
  const missing = (ids as string[]).filter((x) => !board.journal.some((j) => j.id === x));
  if (missing.length) throw new Refusal('journal_not_found', t(`No such journal lines: ${missing.join(', ')}. Read the journal again.`, `Строк журнала нет: ${missing.join(', ')}. Перечитайте журнал.`), 404);
  board.journal = board.journal.filter((j) => !(ids as string[]).includes(j.id));
  return ids.length;
}

export function setWip(board: Board, stage: unknown, limit: unknown, gate: Gate = AGENT_GATE): void {
  requireHuman(gate, 'Only a person changes a WIP limit.', 'WIP-лимит меняет только человек.');
  if (typeof stage !== 'string' || !isWipStage(stage)) throw new Refusal('not_wip_stage', t('Only Plan and Build have a WIP limit.', 'WIP-лимит есть только у Plan и Build.'));
  if (!isInt(limit) || !wipOk(limit)) {
    throw new Refusal('invalid_wip', t(`A WIP limit is a whole number from ${LIMITS.wipMin} to ${LIMITS.wipMax}.`, `WIP-лимит - целое число от ${LIMITS.wipMin} до ${LIMITS.wipMax}.`));
  }
  board.wip[stage] = limit;
}

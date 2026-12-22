// The SDLC board: rules and commands. A pure module with no I/O and no clock. Both the server (it decides and writes the
// file) and the page (it explains in advance why something is not allowed) import it: one rule lives in one place.
//
// Rules the server holds:
//   - a card without acceptance criteria does not leave Inbox;
//   - Plan and Build hold no more cards than their WIP limit;
//   - Release is entered only from Verify, with every criterion checked, and Retro only from Release;
//   - a card of size Large (`full`), or one with sensitive data, needs its artifacts (docs/pdlc/<id>/) before Build and Release;
//   - ACCEPTANCE IS A HUMAN ACT: Release, Retro, the archive, deletion and WIP limits are closed to agents, and so is
//     loosening a card (a lower data class or track, rewritten criteria once the work has started);
//   - a human may let agents carry their word (`accept_by: 'word'`): then an agent moves Verify → Release by quoting what
//     the human said, and the quote stays on the card;
//   - a card id (K-001, K-002, ...) is never reused, not even after deletion: docs/pdlc/<id>/ may refer to it;
//   - only accepted work goes to the archive; the trash needs a one-line reason. A card moves whole and is never in two
//     places at once;
//   - a move made by a human is their word: it leaves a journal line that the agent reads and acknowledges.
//
// The file format is snake_case and described in docs/DATA-CONTRACT.md: it is a contract with the projects that read
// <project>/board/tasks.json themselves.

import { t } from '../i18n/index.ts';

export const SCHEMA = 2;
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
  { id: 'release', title: 'Release', get hint() { return t('Accepted: a human said OK.', 'Выпущено: человек сказал "ок".'); } },
  { id: 'retro', title: 'Retro', get hint() { return t('What we learned. The card is closed.', 'Что узнали. Карточка закрыта.'); } },
] as const;

export type StageId = (typeof STAGES)[number]['id'];
export const STAGE_IDS: readonly StageId[] = STAGES.map((s) => s.id);
export const stageTitle = (id: StageId): string => STAGES.find((s) => s.id === id)?.title ?? id;

export const WIP_STAGES = ['plan', 'build'] as const;
export type WipStage = (typeof WIP_STAGES)[number];
export const DEFAULT_WIP: Readonly<Record<WipStage, number>> = { plan: 3, build: 3 };
export const isWipStage = (s: string): s is WipStage => (WIP_STAGES as readonly string[]).includes(s);

/**
 * How work is accepted: by a human's hand on the board page, or also by an agent that quotes the human's word. Only a
 * human switches it; a board without the field accepts by hand.
 */
export const ACCEPT_MODES = [
  { id: 'page', get title() { return t('By hand on this page', 'Рукой на этой странице'); } },
  { id: 'word', get title() { return t('Also by an agent, on my word', 'Ещё и агент, по моему слову'); } },
] as const;
export type AcceptMode = (typeof ACCEPT_MODES)[number]['id'];

/** Accepted work: only from here does a card go to the archive or get committed from the board. */
export const ACCEPTED_STAGES: readonly StageId[] = ['release', 'retro'];

/** Task size on the screen. In the file, the API and the connector the field keeps its first name, `track`: agents write it. */
export const TRACKS = [
  { id: 'trivial', title: 'Trivial' },
  { id: 'small', title: 'Small' },
  // The stored value is older than the word people read.
  { id: 'full', title: 'Large' },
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
/** Classes that must not reach a public repository and need a threat model on any track. */
export const SENSITIVE_DATA_CLASSES: readonly DataClassId[] = ['confidential', 'personal'];

/** Places off the board. `word` is for the journal and the dialog. */
export const SHELVES = [
  { id: 'archive', get title() { return t('Archive', 'Архив'); }, get word() { return t('archive', 'архив'); } },
  { id: 'trash', get title() { return t('Trash', 'Корзина'); }, get word() { return t('trash', 'корзина'); } },
] as const;
export type ShelfId = (typeof SHELVES)[number]['id'];
export const shelfWord = (id: ShelfId): string => SHELVES.find((s) => s.id === id)?.word ?? id;

/**
 * Artifacts: files in docs/pdlc/<id>/ that prove a step was done. `before` is the stage they open. All four are asked of
 * the full track; a card with sensitive data needs a threat model on any track.
 */
export const ARTIFACTS = [
  { file: 'design.md', before: 'build', sensitive: false, get title() { return t('Design', 'Решение'); } },
  { file: 'threat-model.md', before: 'build', sensitive: true, get title() { return t('Threat model', 'Модель угроз'); } },
  { file: 'verification.md', before: 'release', sensitive: false, get title() { return t('Verification results', 'Результаты проверки'); } },
  { file: 'review.md', before: 'release', sensitive: false, get title() { return t('Code and security review', 'Ревью кода и безопасности'); } },
] as const;
export type ArtifactFile = (typeof ARTIFACTS)[number]['file'];
/** `draft` - the file is there but still a template: too short or with a TODO left in it. */
export type ArtifactState = 'ok' | 'draft' | 'missing';

export const LIMITS = {
  title: 200,
  criterion: 300,
  criteria: 50,
  owner: 100,
  line: 500,
  section: 120,
  /** The name of a new section. An older, longer one stays valid: cards may keep it and join it. */
  newSection: 40,
  record: 50_000,
  reason: 200,
  /** What the human said when they accepted the work, quoted by an agent. */
  word: 500,
  sourceField: 60,
  wipMin: 1,
  wipMax: 99,
  /** Estimated spend of a task in tokens (see economics.ts). A trillion is more than any task will ever take. */
  estimateMax: 1_000_000_000_000,
  pulls: 20,
} as const;

export interface Criterion {
  text: string;
  done: boolean;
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
  /** Who says OK, that is, accepts the work. */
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
  created_at: string;
  updated_at: string;
  history: StageMove[];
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

/** A journal line: a move made by a human. The agent reads the journal first and acknowledges the lines it has used. */
export interface JournalEntry {
  id: string;
  at: string;
  card: string;
  kind: 'move' | 'shelve' | 'restore';
  from: Place;
  to: Place;
  /** The card it was put before; `null` means at the end, or that order is not the point. */
  before: string | null;
  reason: string | null;
  /** The same line in words. */
  text: string;
}

export interface Board {
  schema: number;
  /** Grows with every write. A write with a stale version is refused, so nothing is overwritten silently. */
  version: number;
  next_number: number;
  next_journal: number;
  wip: Record<WipStage, number>;
  /** Optional: absent means `page`. */
  accept_by?: AcceptMode;
  /** The order within a stage is the order in this list. */
  cards: Card[];
  /** Newest first. */
  archive: ShelvedCard[];
  trash: ShelvedCard[];
  /** Newest first. */
  journal: JournalEntry[];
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
}
export type CardPatch = Partial<CardFields> & { stage?: StageId };
export type CardInput = Partial<CardFields> & { stage?: StageId; source?: CardSource | null };

/** Who writes: a human signed in on the board page, or an agent (any script) through the API. */
export type Actor = 'human' | 'agent';

/** What the rules need to know besides the board: who is asking and which artifacts of the card are finished. */
export interface Gate {
  readonly actor: Actor;
  readonly artifacts: readonly string[];
  /** The human's words an agent quotes to accept the work. Counts only on a board with `accept_by: 'word'`. */
  readonly word?: unknown;
  /** Why the card goes back, one line. Asked for by a return and by nothing else. */
  readonly reason?: unknown;
}
/** The default of every command. It is the strictest one, so a forgotten argument closes a gate rather than opens it. */
export const AGENT_GATE: Gate = { actor: 'agent', artifacts: [] };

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
 * A schema 1 file has no archive, trash, journal or task record. It is read as schema 2 with the new fields empty, and
 * the next write saves schema 2. Nothing from the old file is lost.
 */
export function upgradeBoard(raw: unknown): unknown {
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
  if (!Array.isArray(c.criteria) || c.criteria.some((x) => !isObj(x) || typeof x.text !== 'string' || typeof x.done !== 'boolean')) {
    p.push(`${at}.criteria must be a list of {text, done}`);
  }
  for (const key of ['ok_owner', 'docs', 'state', 'next', 'section', 'record', 'created_at', 'updated_at'] as const) {
    if (typeof c[key] !== 'string') p.push(`${at}.${key} must be a string`);
  }
  if (typeof c.date !== 'string' || !isValidDate(c.date)) p.push(`${at}.date must be a YYYY-MM-DD date`);
  if (c.estimate_tokens !== undefined && c.estimate_tokens !== null && !(isInt(c.estimate_tokens) && c.estimate_tokens >= 0)) {
    p.push(`${at}.estimate_tokens must be an integer >= 0 or null`);
  }
  if (c.pull_requests !== undefined && !(Array.isArray(c.pull_requests) && c.pull_requests.every((n) => isInt(n) && n >= 1))) {
    p.push(`${at}.pull_requests must be a list of integers >= 1`);
  }
  if (c.source !== null && !(isObj(c.source) && typeof c.source.system === 'string' && typeof c.source.ref === 'string')) {
    p.push(`${at}.source must be null or {system, ref}`);
  }
  if (!Array.isArray(c.history) || c.history.some((h) => !isObj(h) || typeof h.at !== 'string' || !isPlace(h.from) || !isPlace(h.to) || [h.word, h.reason].some((x) => x !== undefined && typeof x !== 'string'))) {
    p.push(`${at}.history must be a list of {at, from, to} with an optional string word and reason`);
  }
  return id;
}

/** Structural problems of the file (schema 2). An empty list means it can be read and written. */
export function validateBoard(raw: unknown): string[] {
  if (!isObj(raw)) return ['the file root is not an object'];
  const p: string[] = [];
  if (raw.schema !== SCHEMA) p.push(`schema must be ${SCHEMA} (1 is upgraded on read)`);
  if (!isInt(raw.version) || raw.version < 0) p.push('version must be an integer >= 0');
  if (!isInt(raw.next_number) || raw.next_number < 1) p.push('next_number must be an integer >= 1');
  if (!isInt(raw.next_journal) || raw.next_journal < 1) p.push('next_journal must be an integer >= 1');
  const wip = raw.wip;
  if (!isObj(wip) || WIP_STAGES.some((s) => !isInt(wip[s]) || !wipOk(wip[s] as number))) {
    p.push(`wip must hold integer plan and build from ${LIMITS.wipMin} to ${LIMITS.wipMax}`);
  }
  if (raw.accept_by !== undefined && !oneOf(ACCEPT_MODES, raw.accept_by)) p.push(`accept_by must be one of ${ACCEPT_MODES.map((m) => m.id).join(', ')}, or absent`);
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
        !['move', 'shelve', 'restore'].includes(j.kind as string) ||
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
  return p.length > 20 ? [...p.slice(0, 20), '…'] : p;
}

// ---------------------------------------------------------------------------------------------- card fields

const squash = (s: string) => s.split(/\s+/).filter(Boolean).join(' ');
const FIELD_KEYS = new Set(['title', 'track', 'data_class', 'criteria', 'ok_owner', 'date', 'stage', 'state', 'next', 'section', 'record', 'source', 'estimate_tokens', 'pull_requests']);

function line(data: Record<string, unknown>, key: string, max: number, label: string): string {
  const v = data[key];
  if (typeof v !== 'string') throw new Refusal(`invalid_${key}`, t(`${label} must be a string.`, `${label} - строка.`));
  const s = squash(v);
  if (s.length > max) throw new Refusal(`${key}_too_long`, t(`${label}: no longer than ${max} characters.`, `${label} - не длиннее ${max} знаков.`));
  return s;
}

/** Check and normalise card fields. Empty criteria are dropped. */
export function cleanFields(data: unknown, partial: boolean): CardInput {
  if (!isObj(data)) throw new Refusal('invalid_body', t('Expected an object with card fields.', 'Ожидается объект с полями карточки.'), 400);
  const unknown = Object.keys(data).filter((k) => !FIELD_KEYS.has(k));
  if (unknown.length) throw new Refusal('unknown_field', t(`Unknown fields: ${unknown.sort().join(', ')}.`, `Неизвестные поля: ${unknown.sort().join(', ')}.`), 400);
  const out: CardInput = {};
  if ('title' in data || !partial) {
    if (typeof data.title !== 'string' || data.title.trim() === '') throw new Refusal('title_required', t('The card needs a title.', 'Нужно название карточки.'));
    out.title = line(data, 'title', LIMITS.title, t('Title', 'Название'));
  }
  if ('track' in data) {
    if (!oneOf(TRACKS, data.track)) throw new Refusal('invalid_track', t('Task size (track) must be trivial, small or full (Large on the page).', 'Размер задачи (track) - trivial, small или full (на странице Large).'));
    out.track = data.track;
  }
  if ('data_class' in data) {
    if (!oneOf(DATA_CLASSES, data.data_class)) {
      throw new Refusal('invalid_data_class', t(`Data class must be one of: ${DATA_CLASSES.map((d) => d.id).join(', ')}.`, `Класс данных - один из: ${DATA_CLASSES.map((d) => d.id).join(', ')}.`));
    }
    out.data_class = data.data_class;
  }
  if ('criteria' in data) out.criteria = cleanCriteria(data.criteria);
  if ('ok_owner' in data) out.ok_owner = line(data, 'ok_owner', LIMITS.owner, t('Who says OK', 'Владелец слова "ок"'));
  if ('state' in data) out.state = line(data, 'state', LIMITS.line, t('State', 'Состояние'));
  if ('next' in data) out.next = line(data, 'next', LIMITS.line, t('Next', 'Что дальше'));
  if ('section' in data) out.section = line(data, 'section', LIMITS.section, t('Section', 'Раздел'));
  if ('record' in data) {
    if (typeof data.record !== 'string') throw new Refusal('invalid_record', t('The task record must be a string.', 'Запись задачи - строка.'));
    const record = data.record.replace(/\r\n?/g, '\n').replace(/\s+$/, '');
    if (record.length > LIMITS.record) throw new Refusal('record_too_long', t(`The task record: no longer than ${LIMITS.record} characters.`, `Запись задачи - не длиннее ${LIMITS.record} знаков.`));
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

function cleanCriteria(raw: unknown): Criterion[] {
  if (!Array.isArray(raw)) throw new Refusal('invalid_criteria', t('Acceptance criteria must be a list.', 'Критерии приёмки - список.'));
  const out: Criterion[] = [];
  for (const item of raw) {
    const c = typeof item === 'string' ? { text: item, done: false } : item;
    if (!isObj(c) || typeof c.text !== 'string') throw new Refusal('invalid_criteria', t('A criterion must be a string or {text, done}.', 'Критерий приёмки - строка или {text, done}.'));
    const text = squash(c.text);
    if (!visible(text)) continue;
    if (text.length > LIMITS.criterion) throw new Refusal('criterion_too_long', t(`A criterion is longer than ${LIMITS.criterion} characters.`, `Критерий длиннее ${LIMITS.criterion} знаков.`));
    out.push({ text, done: c.done === true });
  }
  if (out.length > LIMITS.criteria) throw new Refusal('too_many_criteria', t(`No more than ${LIMITS.criteria} criteria per card.`, `Не больше ${LIMITS.criteria} критериев на карточку.`));
  return out;
}

const trashNeedsReason = () => new Refusal('reason_required', t('The trash needs a one-line reason: why this is not being done.', 'В корзину - с причиной одной строкой: почему не делаем.'));
const returnNeedsReason = () =>
  new Refusal(
    'return_reason_required',
    t('A card goes back from Verify or from accepted work with a one-line reason: what has to be redone.', 'Назад из Verify и из принятого карточка идёт с причиной одной строкой: что переделать.'),
  );

/** A reason: one line. Typographic quotes become straight ones, since autocorrect puts them in by itself. */
function cleanReason(reason: unknown, missing: () => Refusal): string {
  const said = (typeof reason === 'string' ? reason : '').trim().replace(/[\u00ab\u00bb\u201c-\u201e]/g, '"');
  if (!/[\p{L}\p{N}]/u.test(said)) throw missing(); // invisible characters and bare punctuation are not a reason
  if (/\p{Cc}/u.test(said)) throw new Refusal('invalid_reason', t('The reason must be a single line, without line breaks.', 'Причина - одна строка: без переводов строк.'));
  if (said.length > LIMITS.reason) throw new Refusal('reason_too_long', t(`The reason can have up to ${LIMITS.reason} characters; this one has ${said.length}.`, `Причина - до ${LIMITS.reason} знаков, а в ней ${said.length}.`));
  return said;
}

/** The human's words, quoted by an agent: one line, as said. Empty when there are none. */
function cleanWord(word: unknown): string {
  if (word === undefined || word === null) return '';
  if (typeof word !== 'string') throw new Refusal('invalid_word', t('word must be a string: what the human said.', 'word - строка: что сказал человек.'), 400);
  const said = squash(word);
  if (!/[\p{L}\p{N}]/u.test(said)) return ''; // invisible characters and bare punctuation are not a word
  if (said.length > LIMITS.word) throw new Refusal('word_too_long', t(`Quote up to ${LIMITS.word} characters: the sentence in which the human accepted the work.`, `Цитата - до ${LIMITS.word} знаков: фраза, которой человек принял работу.`));
  return said;
}

// ---------------------------------------------------------------------------------------------- rules

const stageIndex = (s: StageId) => STAGE_IDS.indexOf(s);
const isAccepted = (s: StageId) => ACCEPTED_STAGES.includes(s);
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

const humanOnly = (en: string, ru: string) => new Refusal('human_only', t(en, ru), 403);
/** Commands that belong to a human alone. */
function requireHuman(gate: Gate, en: string, ru: string): void {
  if (gate.actor !== 'human') throw humanOnly(en, ru);
}

/** Every artifact this card will need on its way to Release. */
export const artifactsFor = (card: Pick<Card, 'track' | 'data_class'>) =>
  ARTIFACTS.filter((a) => card.track === 'full' || (a.sensitive && isSensitive(card)));

/** Artifacts the move must have: those whose stage it crosses; into Release, all of them, whatever path led there. */
function artifactsToEnter(card: MovingCard, stage: StageId) {
  return artifactsFor(card).filter((a) => {
    if (stage === 'release') return true;
    const opens = stageIndex(a.before);
    return stageIndex(card.stage) < opens && opens <= stageIndex(stage);
  });
}

export const acceptMode = (board: Pick<Board, 'accept_by'>): AcceptMode => board.accept_by ?? 'page';
/** What the human said when an agent accepted the card for them; `null` when a human accepted it by hand. */
export const acceptedOnWord = (card: Pick<Card, 'history'>): string | null => [...card.history].reverse().find((h) => h.from === 'verify' && h.to === 'release')?.word ?? null;

export type MovingCard = Pick<Card, 'id' | 'stage' | 'criteria' | 'track' | 'data_class'>;

function wipRefusal(board: Board, stage: StageId): Refusal | null {
  if (!isWipStage(stage)) return null;
  const limit = board.wip[stage];
  if (stageCards(board, stage).length < limit) return null;
  return new Refusal(
    'wip_limit',
    t(
      `${stageTitle(stage)} already holds ${stageCards(board, stage).length} of ${limit}: the WIP limit. Finish or return one of its cards first.`,
      `В ${stageTitle(stage)} уже ${stageCards(board, stage).length} из ${limit} - WIP-лимит. Сначала доведите или верните одну из карточек.`,
    ),
  );
}

const noCriteria = () =>
  new Refusal(
    'criteria_required',
    t(
      'A card without acceptance criteria does not leave Inbox. Add at least one criterion.',
      'Без критериев приёмки карточка не уходит дальше Inbox. Добавьте хотя бы один критерий.',
    ),
  );

/** Why the card cannot enter the stage; `null` means it can. Reordering within a stage is always allowed. */
export function moveRefusal(board: Board, card: MovingCard, stage: StageId, gate: Gate = AGENT_GATE): Refusal | null {
  if (!STAGE_IDS.includes(stage)) return new Refusal('unknown_stage', t('There is no such stage.', 'Такой стадии нет.'));
  if (card.stage === stage) return null;
  if (stage !== 'inbox' && !hasCriteria(card)) return noCriteria();
  if (gate.actor !== 'human' && (isAccepted(stage) || isAccepted(card.stage))) {
    if (acceptMode(board) !== 'word' || card.stage !== 'verify' || stage !== 'release') {
      return humanOnly(
        'Accepting work and reopening accepted work is up to a human on the board page. An agent hands the card over in Verify.',
        'Принять работу или вернуть принятое может только человек на странице доски. Агент сдаёт карточку в Verify.',
      );
    }
    if (cleanWord(gate.word) === '') {
      return new Refusal(
        'word_required',
        t(
          'This project accepts work on the word of a human. Quote in word what they said about this card. If they have not said it, leave the card in Verify and ask.',
          'В этом проекте работу принимают по слову человека. Процитируйте в word, что он сказал об этой карточке. Если не говорил - оставьте карточку в Verify и спросите.',
        ),
        403,
      );
    }
  }
  if (stage === 'release' && card.stage !== 'verify' && card.stage !== 'retro') {
    return new Refusal('release_from_verify', t('Release is entered only from Verify.', 'В Release карточка входит только из Verify.'));
  }
  if (stage === 'retro' && card.stage !== 'release') {
    return new Refusal('retro_from_release', t('Retro is entered only from Release.', 'В Retro карточка входит только из Release.'));
  }
  if (stage === 'release' && !criteriaDone(card)) {
    const open = card.criteria.filter((c) => !c.done).length;
    return new Refusal(
      'criteria_open',
      t(`Not every acceptance criterion is checked: ${open} left.`, `Отмечены не все критерии приёмки: осталось ${open}.`),
    );
  }
  const missing = artifactsToEnter(card, stage).filter((a) => !gate.artifacts.includes(a.file));
  if (missing.length) {
    const files = missing.map((a) => a.file).join(', ');
    return new Refusal(
      'artifacts_required',
      t(`${stageTitle(stage)} needs finished files in ${docsLink(card.id)}: ${files}.`, `Для ${stageTitle(stage)} нужны готовые файлы в ${docsLink(card.id)}: ${files}.`),
    );
  }
  return wipRefusal(board, stage);
}

/** What an agent may still write on an accepted card. The rest, the commit message included, is what was accepted. */
const OPEN_AFTER_ACCEPT = new Set(['state', 'next', 'section', 'estimate_tokens', 'pull_requests']);

/**
 * Taking the card back to Plan does not undo it, or an agent would step back, ease the criteria and return. Both ends of a move
 * count: a card that came to the board in Build has no move into it, only the one out.
 */
const buildStarted = (card: Card) => [card.stage, ...card.history.flatMap((h) => [h.from, h.to])].some((s) => STAGE_IDS.indexOf(s as StageId) >= stageIndex('build'));

/** An agent may tighten a card but not loosen it: otherwise it could walk around the gate it has to pass. */
function agentEditRefusal(card: Card, fields: Partial<CardFields>): Refusal | null {
  const changed = (Object.keys(fields) as (keyof CardFields)[]).filter((k) => JSON.stringify(fields[k]) !== JSON.stringify(card[k]));
  if (isAccepted(card.stage) && changed.some((k) => !OPEN_AFTER_ACCEPT.has(k))) {
    return humanOnly('This card is accepted: only a human changes what was accepted.', 'Карточка принята: то, что принято, меняет только человек.');
  }
  const rank = (list: readonly { id: string }[], id: string) => list.findIndex((x) => x.id === id);
  if (fields.data_class !== undefined && rank(DATA_CLASSES, fields.data_class) < rank(DATA_CLASSES, card.data_class)) {
    return humanOnly('Only a human lowers the data class.', 'Понизить класс данных может только человек.');
  }
  if (fields.track !== undefined && rank(TRACKS, fields.track) < rank(TRACKS, card.track)) {
    return humanOnly('Only a human makes the task size smaller.', 'Уменьшить размер задачи может только человек.');
  }
  if (fields.ok_owner !== undefined && card.ok_owner !== '' && fields.ok_owner !== card.ok_owner) {
    return humanOnly('Only a human changes who says OK.', 'Сменить того, кто говорит "ок", может только человек.');
  }
  if (fields.criteria !== undefined && buildStarted(card)) {
    const kept = new Set(fields.criteria.map((c) => c.text));
    if (card.criteria.some((c) => !kept.has(c.text))) {
      return humanOnly(
        'Once Build has started, an agent can add and check criteria but not rewrite or remove them.',
        'С начала Build агент может добавлять и отмечать критерии, но не переписывать и не убирать их.',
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
      `The name of a new section: a short topic, up to ${LIMITS.newSection} characters. Dates, reasons and quotes go into the record.${short === '' ? '' : ` Already on the board: ${short}.`}`,
      `Название нового раздела - короткая тема, до ${LIMITS.newSection} знаков. Даты, причины и цитаты - в запись карточки.${short === '' ? '' : ` Уже есть на доске: ${short}.`}`,
    ),
  );
}

export function createCard(board: Board, data: unknown, now: string): Card {
  const fields = cleanFields(data, false);
  checkSection(board, fields.section);
  if (fields.stage !== undefined && fields.stage !== 'inbox') {
    throw new Refusal('create_in_inbox', t('A new card starts in Inbox.', 'Новая карточка заводится в Inbox.'));
  }
  const id = cardId(board.next_number);
  const card: Card = {
    id,
    title: fields.title as string,
    track: fields.track ?? 'small',
    data_class: fields.data_class ?? 'internal',
    criteria: fields.criteria ?? [],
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
    created_at: now,
    updated_at: now,
    history: [],
  };
  board.next_number += 1;
  appendToStage(board.cards, card, 'inbox');
  return card;
}

export function updateCard(board: Board, id: string, patch: unknown, now: string, gate: Gate = AGENT_GATE): Card {
  const card = findCard(board, id);
  const { stage = card.stage, source, ...fields } = cleanFields(patch, true);
  checkSection(board, fields.section);
  if (source !== undefined) throw new Refusal('source_immutable', t('The source is set when the card is created and does not change.', 'Источник карточки задаётся при заведении и не меняется.'));
  if (gate.actor !== 'human') {
    const refusal = agentEditRefusal(card, fields);
    if (refusal) throw refusal;
  }
  const candidate = { ...card, ...fields };
  if (stage !== card.stage) {
    const refusal = moveRefusal(board, candidate, stage, gate);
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
  Object.assign(card, fields, { updated_at: now });
  if (stage !== from) {
    place(board, card, stage, null);
    card.history.push({ at: now, from, to: stage, ...(why ? { reason: why } : {}) });
    journal(board, gate.actor, { at: now, card: card.id, kind: 'move', from, to: stage, before: null, reason: why || null }, card);
  }
  return card;
}

export function moveCard(board: Board, id: string, stage: unknown, beforeId: unknown, now: string, gate: Gate = AGENT_GATE): Card {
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
  const refusal = moveRefusal(board, card, to, gate);
  if (refusal) throw refusal;
  const from = card.stage;
  const why = returnReason(from, to, gate);
  const was = orderKey(board);
  place(board, card, to, before as string | null);
  if (orderKey(board) === was) return card; // an empty move leaves neither history nor a journal line
  // The quote is kept only where it opened the gate: an agent took the card into Release.
  const word = to === 'release' && gate.actor !== 'human' ? cleanWord(gate.word) : '';
  if (from !== to) card.history.push({ at: now, from, to, ...(word ? { word } : {}), ...(why ? { reason: why } : {}) });
  card.updated_at = now;
  journal(board, gate.actor, { at: now, card: card.id, kind: 'move', from, to, before: before as string | null, reason: why || null }, card);
  return card;
}

/** Take a card off the board: to the archive (accepted work, by a human) or to the trash (with a reason). */
export function shelveCard(board: Board, id: string, shelf: unknown, reason: unknown, now: string, gate: Gate = AGENT_GATE): ShelvedCard {
  if (!oneOf(SHELVES, shelf)) throw new Refusal('unknown_shelf', t('There are two places off the board: archive and trash.', 'Места вне доски два: archive и trash.'), 400);
  const card = findCard(board, id);
  if (shelf === 'archive' || isAccepted(card.stage)) {
    requireHuman(gate, 'Only a human takes accepted work off the board.', 'Убрать принятое с доски может только человек.');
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
  if (isAccepted(info.from)) requireHuman(gate, 'Only a human returns accepted work to the board.', 'Вернуть принятое на доску может только человек.');
  const refusal = info.from !== 'inbox' && !hasCriteria(card) ? noCriteria() : wipRefusal(board, info.from);
  if (refusal) throw refusal;
  board[shelf].splice(board[shelf].indexOf(shelved), 1);
  card.updated_at = now;
  card.history = [...card.history, { at: now, from: shelf, to: info.from }];
  appendToStage(board.cards, card, info.from);
  journal(board, gate.actor, { at: now, card: card.id, kind: 'restore', from: shelf, to: info.from, before: null, reason: null }, card);
  return card;
}

/** Delete for good, from the board or the trash, by a human. The number is not reused. The archive is history and stays. */
export function deleteCard(board: Board, id: string, gate: Gate = AGENT_GATE): void {
  requireHuman(gate, 'Only a human deletes a card. An agent can move it to the trash with a reason.', 'Удалить карточку может только человек. Агент может убрать её в корзину с причиной.');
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
  requireHuman(gate, 'Only a human changes a WIP limit.', 'WIP-лимит меняет только человек.');
  if (typeof stage !== 'string' || !isWipStage(stage)) throw new Refusal('not_wip_stage', t('Only Plan and Build have a WIP limit.', 'WIP-лимит есть только у Plan и Build.'));
  if (!isInt(limit) || !wipOk(limit)) {
    throw new Refusal('invalid_wip', t(`A WIP limit is a whole number from ${LIMITS.wipMin} to ${LIMITS.wipMax}.`, `WIP-лимит - целое число от ${LIMITS.wipMin} до ${LIMITS.wipMax}.`));
  }
  board.wip[stage] = limit;
}

export function setAcceptMode(board: Board, mode: unknown, gate: Gate = AGENT_GATE): void {
  requireHuman(gate, 'Only a human decides who may accept work.', 'Кто может принимать работу, решает только человек.');
  if (!oneOf(ACCEPT_MODES, mode)) throw new Refusal('invalid_accept_by', t('accept_by must be page or word.', 'accept_by - page или word.'), 400);
  board.accept_by = mode;
}

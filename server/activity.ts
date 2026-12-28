// The activity log of a project: <project>/board/activity.jsonl, one JSON object per line, append only. Unlike the
// journal in tasks.json (a human's word, which the agent acknowledges and removes), this file records EVERY write by
// everyone, and every refusal at a gate, and nothing in the product deletes from it.
//
// Lines are chained: `hash` covers the line and the previous hash, so an edited, removed or reordered line shows up in
// `verifyChain`. It is tamper-EVIDENT, not tamper-proof: whoever can write the file can rebuild the whole chain, and lines
// cut off the end leave a chain that is still whole.
//
// The agent names itself in headers (X-Agent-Name, X-Agent-Model, X-Agent-Session). The server cannot check that, and
// says so in the contract. Card titles and texts are NOT logged: only field names, so the log leaks less than the board.

import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import { dirname, join } from 'node:path';
import { ACTIVITY_FILE, MILESTONE_ID_RE, Refusal } from '../src/domain/board.ts';
import type { Actor, Board, NotAnother, Place } from '../src/domain/board.ts';
import { TIMELINE_ACTS, isAlong } from '../src/domain/timeline.ts';
import type { TimelineAct } from '../src/domain/timeline.ts';
import { t } from '../src/i18n/index.ts';
import { isWork } from './claims.ts';
import { APPEND, withFile } from './open-file.ts';

export interface AgentIdentity {
  readonly name: string | null;
  readonly model: string | null;
  readonly session: string | null;
}

export interface ActivityFacts {
  readonly at: string;
  readonly actor: Actor;
  /** What the agent said about itself; `null` for a human. */
  readonly agent: AgentIdentity | null;
  /** create, update, move, shelve, restore, delete, ask, answer, withdraw, wip, ack, artifacts, commit, push; timeline_add and the other acts of timeline.ts. */
  readonly action: string;
  readonly card: string | null;
  /** The milestone it was about. Only in lines of the timeline; one that names a card as well says that the act has put it into a milestone or taken it out. */
  readonly milestone?: string;
  readonly from: string | null;
  readonly to: string | null;
  /** Names of the changed fields, never their values. */
  readonly fields: readonly string[];
  /** The refusal code when a rule said no; `null` when it was done. */
  readonly refused: string | null;
  readonly board_version: number | null;
}

export interface ActivityEntry extends ActivityFacts {
  readonly n: number;
  readonly prev: string;
  readonly hash: string;
}

export interface ActivityReport {
  /** Newest first. */
  readonly entries: readonly ActivityEntry[];
  readonly total: number;
  /** The number of the first line where the chain breaks; `null` means it is intact. Absent where the log is not a file and has no chain: on a server. */
  readonly broken_at?: number | null;
  /** Who last sent a card to the archive or the trash, by card id. From the whole log, not only from `entries`. */
  readonly shelved: Readonly<Record<string, Pick<ActivityFacts, 'at' | 'actor' | 'agent'>>>;
}

const GENESIS = '0'.repeat(64);
const HEADER_VALUE = /[^\w.:/@+ -]/g;

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hashOf = (entry: Omit<ActivityEntry, 'hash'>) => sha(JSON.stringify(entry));

/** What an agent calls itself, cut to a line that is safe to store and show. */
export const identity = (v: string | string[] | undefined): string | null => {
  const s = (Array.isArray(v) ? v[0] : v)?.replace(HEADER_VALUE, '').trim().slice(0, 80);
  return s ? s : null;
};

export const agentOf = (h: IncomingHttpHeaders): AgentIdentity => ({
  name: identity(h['x-agent-name']),
  model: identity(h['x-agent-model']),
  session: identity(h['x-agent-session']),
});

/**
 * What the log says about a change of the timeline: what was done, to which milestone, and the names of what was sent. It is made of what came from
 * outside and is not checked yet, so nothing but known words gets into it.
 */
export function timelineFacts(sent: unknown): { readonly action: string; readonly milestone?: string; readonly fields: readonly string[] } {
  const a = typeof sent === 'object' && sent !== null ? (sent as Readonly<Record<string, unknown>>) : {};
  const act = TIMELINE_ACTS.find((x: TimelineAct) => x === a.do);
  const first: unknown = Array.isArray(a.moves) ? (a.moves[0] as { id?: unknown } | null | undefined)?.id : undefined;
  const id = a.id ?? (act === 'shift' ? first : undefined);
  return {
    action: act === undefined ? 'timeline' : `timeline_${act}`,
    ...(typeof id === 'string' && MILESTONE_ID_RE.test(id) ? { milestone: id } : {}),
    fields: act === undefined ? [] : Object.keys(a).filter((k) => k !== 'do' && k !== 'id' && a[k] !== undefined),
  };
}

/** Which card is in which milestone. */
export const tiesOf = (b: Board): ReadonlyMap<string, string | null> => new Map([...b.cards, ...b.archive, ...b.trash].map((c) => [c.id, c.milestone ?? null]));
/**
 * The cards that an act of the timeline has put into a milestone or taken out of one, each with its place. In the log they get the line
 * that a change of this field on the card itself gives, so that no card changes without a word. `was`: the ties before the act.
 */
export const retied = (was: ReadonlyMap<string, string | null>, is: Board): { readonly card: string; readonly place: Place }[] =>
  [...is.cards.map((card) => ({ card, place: card.stage })), ...is.archive.map((card) => ({ card, place: 'archive' as const })), ...is.trash.map((card) => ({ card, place: 'trash' as const }))]
    .filter(({ card }) => was.has(card.id) && was.get(card.id) !== (card.milestone ?? null))
    .map(({ card, place }) => ({ card: card.id, place }));

const PRODUCTS = ['claude', 'codex', 'cursor', 'opencode', 'hermes'];
/** One product under its different names: "Claude Code", "claude-code 2.1.356". */
function productOf(name: string): string {
  const plain = name.toLowerCase().replace(/[\s/]v?\d[\w.+-]*$/, '').replace(/[^\p{L}\p{N}]/gu, '');
  return PRODUCTS.find((p) => plain.includes(p)) ?? plain;
}

/** A line of the log, as far as this question goes. */
export type Trace = Pick<ActivityFacts, 'actor' | 'from' | 'to' | 'refused'> & { readonly agent: Pick<AgentIdentity, 'name'> | null };

/**
 * Why the agent is not another one than those who did the work: wrote to the card in Build, brought it there or handed it over. Sending
 * it back from Verify is a check and not work. What is not known is not another: an agent without a name, a log without the work.
 * `traces`: the lines about this card.
 */
export function notAnotherThan(traces: readonly Trace[], name: string | null): NotAnother | null {
  if (name === null) return 'nameless';
  const before = (place: string | null) => place !== null && (place === 'inbox' || isWork(place));
  const works = (e: Trace) => e.from === 'build' || (before(e.from) && (e.to === 'build' || e.to === 'verify'));
  const authors = traces.filter((e) => e.actor === 'agent' && e.refused === null && works(e));
  const names = authors.map((e) => e.agent?.name);
  if (names.some((x) => typeof x === 'string' && productOf(x) === productOf(name))) return 'same';
  return names.length === 0 || names.some((x) => typeof x !== 'string') ? 'unknown' : null;
}

export const notAnotherAgent = (projectDir: string, card: string, name: string | null): NotAnother | null =>
  notAnotherThan(
    linesOf(textOf(projectDir))
      .filter((l) => l.includes(`"${card}"`))
      .map(parse)
      .filter((e): e is ActivityEntry => e !== null && e.card === card),
    name,
  );

const pathOf = (projectDir: string) => join(projectDir, ...ACTIVITY_FILE.split('/'));

const textOf = (projectDir: string): string => (existsSync(pathOf(projectDir)) ? readFileSync(pathOf(projectDir), 'utf8') : '');
const linesOf = (text: string): string[] => text.split('\n').filter((l) => l !== '');

function parse(line: string): ActivityEntry | null {
  try {
    const e = JSON.parse(line) as ActivityEntry;
    return typeof e === 'object' && e !== null && typeof e.hash === 'string' && Number.isInteger(e.n) ? e : null;
  } catch {
    return null;
  }
}

/**
 * Called before a change is made. A log that cannot be written stops the change: otherwise the board would hold a write
 * nobody can trace. A project without board/ gets its log with its first card.
 */
export function assertLogWritable(projectDir: string): void {
  const path = pathOf(projectDir);
  if (!existsSync(dirname(path))) return;
  try {
    // Windows opens a folder for appending without a word, so ask what it is.
    withFile(path, APPEND, (_fd, st) => {
      if (!st.isFile()) throw new Error('not a file');
    });
  } catch (e) {
    throw new Refusal('broken_log', t(`The activity log cannot be written (${path}: ${(e as Error).message}), so nothing was changed.`, `Журнал действий не записывается (${path}: ${(e as Error).message}), поэтому ничего не изменено.`), 500);
  }
}

/** Synchronous on purpose, like the board file: two writes cannot interleave between reading the tail and appending. */
export function appendActivity(projectDir: string, ...lines: readonly ActivityFacts[]): void {
  const text = textOf(projectDir);
  const known = linesOf(text);
  const last = known.length ? parse(known[known.length - 1] as string) : null;
  // An unreadable tail (a torn write) does not stop the log: the chain goes on and the break stays visible.
  let prev = last?.hash ?? (known.length ? sha(known[known.length - 1] as string) : GENESIS);
  const added = lines.map((facts, i) => {
    const entry = { n: known.length + 1 + i, ...facts, prev };
    prev = hashOf(entry);
    return `${JSON.stringify({ ...entry, hash: prev })}\n`;
  });
  // After a torn write the file does not end with a new line; without one the next entry would be lost in the torn one.
  const eol = text === '' || text.endsWith('\n') ? '' : '\n';
  appendFileSync(pathOf(projectDir), `${eol}${added.join('')}`, 'utf8');
}

export function verifyChain(lines: readonly string[]): number | null {
  let prev = GENESIS;
  for (const [i, line] of lines.entries()) {
    const e = parse(line);
    if (e === null) return i + 1;
    const { hash, ...rest } = e;
    if (e.n !== i + 1 || e.prev !== prev || hashOf(rest) !== hash) return i + 1;
    prev = hash;
  }
  return null;
}

/**
 * The last lines. Those that only say which card an act with a milestone took along are counted apart: a milestone of 500 cards would leave no
 * line for all that was done before it.
 */
export function readActivity(projectDir: string, limit = 500): ActivityReport {
  const lines = linesOf(textOf(projectDir));
  const all = lines.map(parse);
  const room = { own: limit, along: limit };
  const entries = [...all].reverse().filter((e): e is ActivityEntry => room[e !== null && isAlong(e) ? 'along' : 'own']-- > 0 && e !== null);
  const shelved = Object.fromEntries(
    all.flatMap((e) => (e?.action === 'shelve' && e.card !== null && e.refused === null ? [[e.card, { at: e.at, actor: e.actor, agent: e.agent }]] : [])),
  );
  return { entries, total: lines.length, broken_at: verifyChain(lines), shelved };
}

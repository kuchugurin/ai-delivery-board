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
import { ACTIVITY_FILE, MILESTONE_ID_RE, REQUIREMENT_ID_RE, Refusal, brokenBy, isReturn } from '../src/domain/board.ts';
import type { Actor, Board, Card, NotAnother, Place, RequirementAnswer } from '../src/domain/board.ts';
import { agentTitle, productOf } from '../src/domain/agents.ts';
import { REQUIREMENT_ACTS } from '../src/domain/requirements.ts';
import type { RequirementAct } from '../src/domain/requirements.ts';
import { TIMELINE_ACTS, isAlong } from '../src/domain/timeline.ts';
import type { TimelineAct } from '../src/domain/timeline.ts';
import { checkedOn } from '../src/domain/together.ts';
import type { Checked } from '../src/domain/together.ts';
import { handedOver } from '../src/domain/waiting.ts';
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
  /** create, update, move, shelve, restore, delete, ask, answer, withdraw, wip, ack, artifacts, commit, push; timeline_add and the other acts of timeline.ts; requirement_change, requirement_drop. */
  readonly action: string;
  readonly card: string | null;
  /** The milestone it was about. Only in lines of the timeline; one that names a card as well says that the act has put it into a milestone or taken it out. */
  readonly milestone?: string;
  /** The pinned requirement a human has changed or dropped. */
  readonly requirement?: string;
  readonly from: string | null;
  readonly to: string | null;
  /** Names of the changed fields, never their values. */
  readonly fields: readonly string[];
  /** The refusal code when a rule said no; `null` when it was done. */
  readonly refused: string | null;
  readonly board_version: number | null;
  /** The person, or the one whose agent it was, on a board that several people work on; `null`: not known. The log of this computer has no such word: one person works here. */
  readonly person?: string | null;
  /** It was whoever reads this, or an agent of theirs. */
  readonly yours?: boolean;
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
  readonly shelved: Readonly<Record<string, Pick<ActivityFacts, 'at' | 'actor' | 'agent' | 'person' | 'yours'>>>;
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

/** The same of a pinned requirement. `id` comes from the address. */
export function requirementFacts(id: string, sent: Readonly<Record<string, unknown>>): { readonly action: string; readonly requirement?: string } {
  const act = REQUIREMENT_ACTS.find((x: RequirementAct) => x === sent.do);
  return { action: act === undefined ? 'requirement' : `requirement_${act}`, ...(REQUIREMENT_ID_RE.test(id) ? { requirement: id } : {}) };
}

/** The same of a file: the names of the lists it has brought. */
export const importFacts = (sent: Readonly<Record<string, unknown>>): readonly string[] => ['cards', 'milestones'].filter((k) => Array.isArray(sent[k]) && sent[k].length > 0);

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

/** A line of the log about one card, as far as the questions go who did the work and what was written since. */
export type Trace = Pick<ActivityFacts, 'at' | 'actor' | 'action' | 'from' | 'to' | 'refused' | 'fields'> & { readonly agent: Pick<AgentIdentity, 'name'> | null };

const before = (place: string | null) => place !== null && (place === 'inbox' || isWork(place));
const worked = (e: Trace) => e.actor === 'agent' && e.refused === null && (e.from === 'build' || (before(e.from) && (e.to === 'build' || e.to === 'verify')));

/**
 * The names of the agents that did the work, one for each line: they wrote to the card in Build, brought it there or handed it over. Sending it back from
 * Verify is a check and not work. `traces`: the lines about this card.
 */
const namesOf = (traces: readonly Trace[]): (string | null | undefined)[] => traces.filter(worked).map((e) => e.agent?.name);

/** Besides `criteria`, when a write has marked one as not holding, or has said it anew. These are the words of somebody who checks, and no repair. */
const failedBy = (was: Pick<Card, 'criteria'>, is: Pick<Card, 'criteria'>): readonly string[] =>
  is.criteria.some((c) => c.failed === true && !was.criteria.some((x) => x.failed === true && x.text === c.text && x.result === c.result)) ? ['failed'] : [];

/** Changed by the board itself along with a write, so naming them in the log says nothing about the writer. */
const NOISE = new Set(['updated_at', 'history', 'stage', 'shelf', 'forecast', 'questions', 'former_criteria']);
/**
 * What was said on a card of the pinned requirements, without what the board writes by itself: when the card is sent back, the answers become old ones, and
 * when it is accepted, what nobody has answered is written down too.
 */
const answersOf = (card: Card, was: Card): Partial<RequirementAnswer>[] =>
  [...(card.requirements ?? [])].sort((a, b) => (`${a.id} ${a.text}` < `${b.id} ${b.text}` ? -1 : 1)).filter((a) => a.result !== undefined).map(({ before_return, other: _other, ...a }) => (before_return && was.requirements?.some((x) => x.id === a.id && x.before_return) ? { ...a, before_return } : a));
/** What the writer has changed on the card, by the names of the fields. */
export function writtenIn(was: Card, is: Card): string[] {
  // That a mark has become old is said by the board: whoever sent the card back has not written the criteria. That it is old no more is the word of the writer.
  const criteria = is.criteria.map(({ before_return, ...c }, i) => (before_return && was.criteria[i]?.before_return ? { ...c, before_return } : c));
  const now: Card = { ...is, criteria };
  const answered = JSON.stringify(answersOf(was, was)) !== JSON.stringify(answersOf(is, was));
  return [
    ...Object.keys({ ...was, ...now }).filter((k) => !NOISE.has(k) && (k === 'requirements' ? answered : JSON.stringify(now[k as keyof Card]) !== JSON.stringify(was[k as keyof Card]))),
    ...failedBy(was, is),
  ];
}

/** Where a card belongs and whom it concerns. Whoever writes only these has put it in order and has not worked on it. */
const FACTS = ['section', 'date', 'track', 'data_class', 'ok_owner', 'milestone', 'docs', 'fixes', 'estimate_tokens'];
/**
 * The same for people to read, where the rule is too coarse: an agent that has sent the work back leaves a note on the card, and the card stands in Build
 * by then. It is one of those who did the work once it brings the card to Build, hands it over by itself, or marks a criterion there as one that holds: that
 * is its own repair.
 */
function workersOf(traces: readonly Trace[]): string[] {
  const checked = new Set<string>();
  return traces.flatMap((e) => {
    const name = e.agent?.name ?? '';
    if (e.actor === 'agent' && e.refused === null && e.from === 'verify' && before(e.to)) checked.add(productOf(name));
    if (!worked(e)) return [];
    if (e.from !== e.to && (e.to === 'build' || e.to === 'verify')) checked.delete(productOf(name));
    else if (e.fields.includes('criteria') && !e.fields.includes('failed')) checked.delete(productOf(name));
    else if (checked.has(productOf(name)) || (e.from === e.to && e.fields.every((f) => FACTS.includes(f)))) return [];
    return [name];
  });
}

/**
 * Who did the work on a card, for people to read: every name once, an empty one for an agent that did not say its own. One program may have several names,
 * and which of them only handed over the work of the other nobody can tell. A log without the work, as that of a board that came from elsewhere, leaves the
 * word to those who handed the card over. `handedOver`: the newest first.
 */
export function authorsOf(traces: readonly Trace[], handedOver: ReadonlyArray<{ readonly agent: string | null }>): string[] {
  const names = workersOf(traces);
  const said = names.length > 0 ? names : handedOver.flatMap((h) => (h.agent === null ? [] : [h.agent])).slice(0, 1);
  return [...new Map(said.map((x) => [agentTitle(x), x])).values()];
}

/** What was written on a card since its work came back the last time. */
export interface SinceReturn {
  /** When that was. A board may go from computer to computer without its log, and then this is an earlier return than the last one on the card. */
  readonly at: string;
  /** When the last of it was written here. A card with a later time was written on another computer since. */
  readonly until: string;
  /** By an agent, so it knows. One that has sent the work back by itself knows as well. */
  readonly heard: boolean;
  /** The names of the fields. */
  readonly fields: readonly string[];
}
/** `null`: this log does not have that return. */
export function sinceReturnOf(traces: readonly Trace[]): SinceReturn | null {
  const done = traces.filter((e) => e.refused === null);
  const at = done.map((e) => isReturn(e.from as Place, e.to as Place)).lastIndexOf(true);
  const since = done.slice(at);
  return at === -1 ? null : { at: since[0]?.at as string, until: since[since.length - 1]?.at as string, heard: since.some((e) => e.actor === 'agent'), fields: [...new Set(since.flatMap((e) => e.fields))] };
}

/** Why the agent is not another one than those who did the work. What is not known is not another: an agent without a name, a log without the work. */
export function notAnotherThan(traces: readonly Trace[], name: string | null): NotAnother | null {
  if (name === null) return 'nameless';
  const names = namesOf(traces);
  if (names.some((x) => typeof x === 'string' && productOf(x) === productOf(name))) return 'same';
  return names.length === 0 || names.some((x) => typeof x !== 'string') ? 'unknown' : null;
}

/**
 * Of the cards in Verify that are ready to be accepted: who has checked them (together.ts). The log is read once for all of them, and only when there is
 * such a card.
 */
export function checkedIn(projectDir: string, board: Board): Readonly<Record<string, Checked>> {
  const ready = board.cards.filter((c) => c.stage === 'verify' && handedOver(c, brokenBy(board, c).length > 0) === 'ready');
  if (ready.length === 0) return {};
  const lines = linesOf(textOf(projectDir));
  return Object.fromEntries(
    ready.map((card) => {
      const traces = lines.filter((l) => l.includes(`"${card.id}"`)).map(parse).filter((e): e is ActivityEntry => e !== null && e.card === card.id);
      return [card.id, checkedOn(board, card, (name) => notAnotherThan(traces, name))];
    }),
  );
}

/** The lines about one card. */
export const tracesOf = (projectDir: string, card: string): ActivityEntry[] =>
  linesOf(textOf(projectDir))
    .filter((l) => l.includes(`"${card}"`))
    .map(parse)
    .filter((e): e is ActivityEntry => e !== null && e.card === card);

const pathOf = (projectDir: string) => join(projectDir, ...ACTIVITY_FILE.split('/'));

const textOf = (projectDir: string): string => (existsSync(pathOf(projectDir)) ? readFileSync(pathOf(projectDir), 'utf8') : '');
const linesOf = (text: string): string[] => text.split('\n').filter((l) => l !== '');

/** Something was done on this board at some time. What a rule has refused is no work, and a log that cannot be read says nothing. */
export function hasLines(projectDir: string): boolean {
  try {
    return linesOf(textOf(projectDir)).some((line) => parse(line)?.refused === null);
  } catch {
    return false;
  }
}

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

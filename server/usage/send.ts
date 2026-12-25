// What the agents on this computer cost, for a board that is kept on a server. The logs are read here and stay here: what goes out is which
// card, which model, how many tokens, in which hour. No text, no path, no file name; the id of a session goes as its fingerprint.
//
// WHOSE WORK GOES. Only sessions that worked on cards of that server, seen by the connector `onmyok-<project>`, and sessions without a card
// in the folders where such work was done. Of any other work on this computer goes one number: how many tokens on which day, without a folder,
// a name, a model or a price. With it the page can say how much of the work it knows about.
//
// A LOCAL BOARD THAT WAS BROUGHT TO THE SERVER. Its cards live there now under the same numbers, so what was spent on them goes too, also what
// only the ledger of that board remembers. Nobody has to say that it has moved: the server names the marks of the first cards of a project
// (mark.ts), and a board here with the same cards is that board. `moved` says it by hand.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { BOARD_FILE } from '../../src/domain/board.ts';
import { TOKEN_KINDS, USAGE_FILE, addTokens, totalTokens, validateLedger, zeroTokens } from '../../src/domain/economics.ts';
import type { Billing, HarnessId, Tokens, UsageLedger } from '../../src/domain/economics.ts';
import { connectorName, isUnsaid, projectNamed, split } from './attribute.ts';
import type { AttributedPart, SessionTrace, Touch } from './attribute.ts';
import { keyOf, readLogs } from './logs.ts';
import type { SourceReport } from './logs.ts';
import { fingerprint, markOf } from './mark.ts';
import type { UsageSources } from './sources.ts';

/** One hour of one model on one card. */
export interface SentHour {
  readonly project: string;
  readonly hour: string;
  readonly card: string | null;
  readonly model: string;
  readonly messages: number;
  /** In the order of TOKEN_KINDS: input, cache write for 5 minutes, for an hour, cache read, output. */
  readonly tokens: readonly number[];
  /** What the agent itself has written down; `null`: it has not. */
  readonly cost_usd: number | null;
}

/** Work that belongs to no project of the server: only how much of it there was on a day of UTC. */
export interface Unplaced {
  readonly day: string;
  readonly tokens: number;
}

/** All of a session: sent again it replaces what was sent before. */
export interface SentSession {
  readonly key: string;
  readonly harness: HarnessId;
  /** What the log says about how it was paid. */
  readonly paid: Billing | null;
  /** Whose it is, when it is not the one who connected the computer (gateway.ts). */
  readonly person?: string | null;
  readonly hours: readonly SentHour[];
  readonly unplaced: readonly Unplaced[];
}

/** A session as the cache keeps it: whose it is on the server is decided later, when all of them are known. */
interface Seen {
  readonly key: string;
  readonly harness: HarnessId;
  readonly cwd: string;
  readonly ended_at: string;
  readonly paid: Billing | null;
  /** `tenant`: `server:<name>`, `local:<name or nothing>`, or nothing for work outside cards. */
  readonly parts: readonly AttributedPart[];
}

/** The local boards of this computer, found from the folders where agents have worked. */
class LocalBoards {
  readonly #over = new Map<string, string | null>();
  readonly #beside = new Map<string, readonly string[]>();

  /** The folder with a board in which this one lies. */
  over(cwd: string): string | null {
    if (cwd === '') return null;
    const at = resolve(cwd);
    const had = this.#over.get(at);
    if (had !== undefined) return had;
    const found = existsSync(join(at, BOARD_FILE)) ? at : dirname(at) === at ? null : this.over(dirname(at));
    this.#over.set(at, found);
    return found;
  }

  /** The folder of the project a session names: beside the one it works in, or inside the folder of all the projects. */
  named(name: string, cwd: string): string | null {
    if (cwd === '') return null;
    const own = this.over(cwd);
    const root = own === null ? resolve(cwd) : dirname(own);
    let beside = this.#beside.get(root);
    if (!beside) {
      beside = existsSync(root) ? readdirSync(root, { withFileTypes: true }).flatMap((x) => (x.isFile() ? [] : [x.name])) : [];
      this.#beside.set(root, beside);
    }
    const folder = projectNamed(name, beside);
    return folder === null ? null : join(root, folder);
  }

  /** The marks of the cards of a board, also of those put away. */
  marks(folder: string): ReadonlySet<string> {
    try {
      const board = JSON.parse(readFileSync(join(folder, BOARD_FILE), 'utf8')) as Record<string, unknown>;
      const cards = ['cards', 'archive', 'trash'].flatMap((x) => (Array.isArray(board[x]) ? (board[x] as { id?: unknown; created_at?: unknown }[]) : []));
      return new Set(cards.flatMap((c) => (typeof c?.id === 'string' && typeof c.created_at === 'string' ? [markOf(c.id, c.created_at)] : [])));
    } catch {
      return new Set(); // no board there, or it cannot be read
    }
  }
}

/** The repository a folder lies in, or the folder itself. */
function repositoryOf(cwd: string): string {
  for (let at = resolve(cwd); dirname(at) !== at; at = dirname(at)) if (existsSync(join(at, '.git'))) return at;
  return resolve(cwd);
}

const see = (trace: SessionTrace, local: LocalBoards): Seen => ({
  key: keyOf(trace),
  harness: trace.harness,
  cwd: trace.cwd,
  ended_at: trace.ended_at,
  paid: trace.billing_hint,
  parts: split(
    trace,
    (x: Touch) => {
      if (x.server) return { tenant: `server:${x.tenant}`, card: x.card };
      // A board that is not here was tried out on the way (attribute.ts). Of a folder without a board nobody can say that.
      const strange = !isUnsaid(x.tenant) && local.over(trace.cwd) !== null && local.named(x.tenant, trace.cwd) === null;
      return strange ? null : { tenant: `local:${x.tenant}`, card: x.card };
    },
    { tenant: '', card: null },
    'hour',
  ),
});

export const unplacedOf = (days: ReadonlyMap<string, number>): Unplaced[] => [...days].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, tokens]) => ({ day, tokens }));
const plainPath = (path: string): string => (process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path));

export interface GatherOptions {
  readonly sources: UsageSources;
  readonly cachePath: string | null;
  /** The projects of the server this computer may send to. */
  readonly projects: readonly string[];
  /** Folder of a local board -> the project its cards were brought to, as the person has said. */
  readonly moved?: Readonly<Record<string, string>>;
  /** Project -> the marks of its first cards, as the server names them. */
  readonly marks?: Readonly<Record<string, readonly string[]>>;
}
export interface OutsideFolder {
  readonly folder: string;
  readonly harnesses: readonly HarnessId[];
  readonly sessions: number;
  readonly tokens: number;
  readonly last: string;
}
export interface Gathered {
  readonly sessions: SentSession[];
  readonly reports: SourceReport[];
  /** Names that fit more than one project: their work is not sent, or it would go to the wrong one. */
  readonly unclear: string[];
  /** Where the work was done that belongs to no project of the server, the most of it first. For the person at this computer: it is not sent. */
  readonly outside: readonly OutsideFolder[];
  /** Local boards whose cards live on the server now. */
  readonly brought: readonly { readonly folder: string; readonly project: string }[];
}

export async function gather({ sources, cachePath, projects, moved = {}, marks = {} }: GatherOptions): Promise<Gathered> {
  const here = new LocalBoards();
  const { scanned, keys, reports } = await readLogs(sources, '', cachePath, 'server 2', (trace) => see(trace, here));
  const byName = new Map<string, string | null>();
  for (const project of projects) byName.set(connectorName(project), byName.has(connectorName(project)) ? null : project);
  const onServer = (name: string): string | null => byName.get(name) ?? null;

  const places = new Map(Object.entries(moved).map(([folder, project]) => [plainPath(folder), { folder: resolve(folder), project }]));
  const local = new Map(scanned.flatMap((s) => [here.over(s.cwd), ...s.parts.flatMap((p) => (p.tenant.startsWith('local:') && !isUnsaid(p.tenant.slice(6)) ? [here.named(p.tenant.slice(6), s.cwd)] : []))]).flatMap((x) => (x === null ? [] : [[plainPath(x), x]])));
  for (const [at, folder] of local) {
    if (places.has(at)) continue;
    const own = here.marks(folder);
    // A card made elsewhere does not have the same number and the same moment, so one is enough.
    const project = projects.find((p) => marks[p]?.some((m) => own.has(m)));
    if (project !== undefined) places.set(at, { folder, project });
  }
  const boards = [...places].filter(([, x]) => projects.includes(x.project)).map(([at, x]) => ({ ...x, at, name: basename(x.folder) }));
  const boardAt = (cwd: string) => (cwd === '' ? undefined : boards.find((b) => plainPath(cwd) === b.at || plainPath(cwd).startsWith(b.at + sep)));

  // Where the work of a project is done: the folder of the last session that touched its cards, and what lies in it when it is a repository.
  const work = new Map<string, { at: string; project: string; whole: boolean }>();
  for (const s of scanned) {
    const project = s.parts.map((p) => (p.tenant.startsWith('server:') ? onServer(p.tenant.slice(7)) : null)).filter((x) => x !== null).at(-1);
    if (!project || s.cwd === '') continue;
    const folder = plainPath(s.cwd);
    if ((work.get(folder)?.at ?? '') <= s.ended_at) work.set(folder, { at: s.ended_at, project, whole: existsSync(join(s.cwd, '.git')) });
  }
  const outside = (cwd: string): string | null => {
    if (cwd === '') return null;
    const here = plainPath(cwd);
    const around = [...work].filter(([folder, w]) => here === folder || (w.whole && here.startsWith(folder + sep))).sort(([a], [b]) => b.length - a.length)[0];
    return around?.[1].project ?? boardAt(cwd)?.project ?? null;
  };
  /** A card of a local board counts only when that board was brought here. When it is not said which board, it is the one of the folder. */
  const localOne = (name: string, cwd: string): string | null => {
    if (isUnsaid(name)) return boardAt(cwd)?.project ?? null;
    const named = projectNamed(name, boards.map((b) => b.name));
    return boards.find((b) => b.name === named)?.project ?? null;
  };
  const projectOf = (tenant: string, cwd: string): string | null =>
    tenant === '' ? outside(cwd) : tenant.startsWith('server:') ? onServer(tenant.slice(7)) : localOne(tenant.slice(6), cwd);

  const sessions: SentSession[] = [];
  const elsewhere = new Map<string, { folder: string; harnesses: Set<HarnessId>; sessions: number; tokens: number; last: string }>();
  const add = (s: Pick<Seen, 'key' | 'harness' | 'paid'> & { readonly cwd?: string }, parts: ReadonlyArray<Omit<AttributedPart, 'tenant' | 'hour'> & { project: string | null; hour?: string | undefined }>) => {
    const hours = new Map<string, Omit<SentHour, 'tokens' | 'messages' | 'cost_usd'> & { messages: number; tokens: Tokens; cost_usd: number | null }>();
    const lost = new Map<string, number>();
    for (const p of parts) {
      if (p.hour === undefined || totalTokens(p.tokens) === 0) continue;
      if (p.project === null) {
        lost.set(p.hour.slice(0, 10), (lost.get(p.hour.slice(0, 10)) ?? 0) + totalTokens(p.tokens));
        continue;
      }
      const key = JSON.stringify([p.project, p.hour, p.card, p.model, p.cost_usd !== null]);
      const h = hours.get(key) ?? { project: p.project, hour: p.hour, card: p.card, model: p.model, messages: 0, tokens: zeroTokens(), cost_usd: p.cost_usd === null ? null : 0 };
      hours.set(key, h);
      h.messages += p.messages;
      addTokens(h.tokens, p.tokens);
      if (h.cost_usd !== null) h.cost_usd += p.cost_usd ?? 0;
    }
    if (hours.size + lost.size === 0) return;
    if (lost.size > 0 && s.cwd !== undefined) {
      const folder = s.cwd === '' ? '' : repositoryOf(s.cwd);
      const key = folder === '' ? '' : plainPath(folder);
      const x = elsewhere.get(key) ?? { folder, harnesses: new Set<HarnessId>(), sessions: 0, tokens: 0, last: '' };
      elsewhere.set(key, x);
      x.harnesses.add(s.harness);
      x.sessions += 1;
      for (const [day, tokens] of lost) [x.tokens, x.last] = [x.tokens + tokens, day > x.last ? day : x.last];
    }
    // Of a session without a project it is not said how it was paid either.
    sessions.push({ key: fingerprint(s.key), harness: s.harness, paid: hours.size > 0 ? s.paid : null, hours: [...hours.values()].map((h) => ({ ...h, tokens: TOKEN_KINDS.map((k) => h.tokens[k]) })), unplaced: unplacedOf(lost) });
  };
  for (const s of scanned) add(s, s.parts.map((p) => ({ ...p, project: projectOf(p.tenant, s.cwd) })));
  // Logs are cleaned up after a while, and the ledger of the local board remembers.
  for (const board of boards) {
    const file = join(board.folder, USAGE_FILE);
    if (!existsSync(file)) continue;
    const ledger = JSON.parse(readFileSync(file, 'utf8')) as UsageLedger;
    if (validateLedger(ledger).length > 0) throw new Error(`${file} cannot be read as a usage ledger.`);
    for (const s of ledger.sessions) {
      const at = Date.parse(s.ended_at || s.started_at);
      if (keys.has(s.key) || Number.isNaN(at)) continue;
      const hour = `${new Date(at).toISOString().slice(0, 13)}:00:00Z`;
      add({ key: s.key, harness: s.harness, paid: s.billing_hint }, s.parts.map((p) => ({ ...p, project: board.project, hour })));
    }
  }
  const outsideOf = [...elsewhere.values()].map((x) => ({ ...x, harnesses: [...x.harnesses] })).sort((a, b) => b.tokens - a.tokens);
  return { sessions, outside: outsideOf, reports, unclear: [...byName].filter(([, project]) => project === null).map(([name]) => name), brought: boards.map(({ folder, project }) => ({ folder, project })) };
}

// ---------------------------------------------------------------------------------------------- the way to the server

/** Something the person can put right, said in one line. */
export class SendProblem extends Error {}

export interface Link {
  readonly server: string;
  readonly organisation: string;
  readonly key: string;
  readonly moved: Readonly<Record<string, string>>;
}

async function call<T>(server: string, method: 'GET' | 'POST', path: string, key: string | null, body?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(new URL(path, server), {
      method,
      redirect: 'error', // the key goes to this very server and nowhere else
      signal: AbortSignal.timeout(60_000),
      headers: { Accept: 'application/json', ...(key === null ? {} : { Authorization: `Bearer ${key}` }), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new SendProblem(`No connection to ${server}. Nothing is lost: the next run sends it.`);
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: { message?: string } }) | null;
  if (res.ok && data !== null) return data;
  throw new SendProblem(data?.error?.message ?? `${server} answered ${res.status}.`);
}

/** The address as it was given; the key and the numbers go only over HTTPS, or within this computer. */
export function serverOf(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.includes('://') ? raw : `https://${raw}`);
  } catch {
    throw new SendProblem(`${raw} is not an address of a server.`);
  }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new SendProblem('The address must begin with https://');
  return url.origin;
}

export type Places = { readonly projects: string[]; /** The marks of the first cards of a project; a server from before does not name them. */ readonly marks?: Record<string, string[]>; /** Only for a gateway: a team that works in one project. */ readonly teams?: Record<string, string> };
export const connect = (server: string, code: string, name: string): Promise<{ key: string; organisation: string }> => call(server, 'POST', '/costs/connect', null, { code, name });
export const placesOf = (link: Pick<Link, 'server' | 'key'>): Promise<Places> => call(link.server, 'GET', '/costs/projects', link.key);
export const projectsOf = async (link: Pick<Link, 'server' | 'key'>): Promise<string[]> => (await placesOf(link)).projects;
export const leave = (link: Pick<Link, 'server' | 'key'>): Promise<object> => call(link.server, 'POST', '/costs/leave', link.key, {});

/** Bytes of one request: the server takes up to a megabyte. */
const PORTION = 600_000;

/** Sends what has changed since the last time. `sentPath` remembers what that was. */
export async function send(link: Pick<Link, 'server' | 'key'>, sessions: readonly SentSession[], sentPath: string, write: (path: string, data: unknown) => void): Promise<{ sent: number }> {
  let sent: Record<string, string> = {};
  try {
    sent = JSON.parse(readFileSync(sentPath, 'utf8')) as Record<string, string>;
  } catch {
    // The first time, or the file was removed: everything goes once more and takes its own place there.
  }
  const fresh = sessions.map((s) => ({ s, text: JSON.stringify(s) })).map((x) => ({ ...x, mark: createHash('sha256').update(x.text).digest('base64url').slice(0, 22) })).filter((x) => sent[x.s.key] !== x.mark);
  let portion: typeof fresh = [];
  let size = 0;
  const go = async () => {
    if (portion.length === 0) return;
    await call(link.server, 'POST', '/costs/sessions', link.key, { sessions: portion.map((x) => x.s) });
    for (const x of portion) sent[x.s.key] = x.mark;
    write(sentPath, sent);
    [portion, size] = [[], 0];
  };
  for (const x of fresh) {
    if (size + x.text.length > PORTION || portion.length >= 500) await go();
    portion.push(x);
    size += x.text.length;
  }
  await go();
  return { sent: fresh.length };
}

/** Everything that was kept about the server, when it is left. */
export function forget(files: readonly string[]): void {
  for (const file of files) rmSync(file, { force: true });
}

/** The project of a folder whose board was brought to the server: named, or called like the folder. */
export function movedOf(raw: string, projects: readonly string[]): [string, string] {
  const [folder = '', named] = raw.split('=');
  const path = resolve(folder);
  if (!existsSync(path) || !readdirSync(path).includes('board')) throw new SendProblem(`${path} has no local board.`);
  const project = named ?? projects.find((p) => connectorName(p) === connectorName(basename(path)));
  if (project === undefined || !projects.includes(project)) throw new SendProblem(`The server has no project "${named ?? basename(path)}" for you. Name it: --moved ${folder}=<project>`);
  return [path, project];
}

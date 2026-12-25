// The usage collector: agent logs → the projects' usage ledgers (<project>/board/usage.json).
//
//   - Collecting again does not add twice: a session is kept by its key `<harness>:<id>`, and a freshly read one replaces
//     the previous one as a whole.
//   - A continued or forked session begins with a copy of the earlier one. The same answer in two logs is counted once, in the
//     log that was read first.
//   - A session whose log is already deleted (Claude Code cleans up old logs) stays in the ledger: the money is spent.
//   - A log that has not changed since the last run is not read again: fingerprints and parsed sessions are cached in the
//     board's `.cache/usage-scan.json`. The cache can be deleted: the next run just reads everything again.
//   - Only the ledger of a project with a board is written, and only if something in it changed.
//   - Work on a card that had been sent back says so (`returned`): what a return has cost can be seen. The time of a return is on the board, the
//     time of an answer in the log, so it is known to the minute.
//   - Of the sessions outside these projects the board keeps how many tokens they took and on which day (loose.ts), and nothing else.

import { relative, resolve, sep } from 'node:path';
import { isReturn, localIso } from '../../src/domain/board.ts';
import type { Board } from '../../src/domain/board.ts';
import { addTokens, dayOf, totalTokens, zeroTokens } from '../../src/domain/economics.ts';
import type { UsageLedger, UsagePart, UsageSession } from '../../src/domain/economics.ts';
import { home } from '../home.ts';
import type { Store } from '../store.ts';
import { attribute, startOfThe } from './attribute.ts';
import type { AttributedPart, SessionTrace } from './attribute.ts';
import { keyOf, readLogs } from './logs.ts';
import { keepLoose } from './loose.ts';
import type { SourceReport } from './logs.ts';
import { defaultSources } from './sources.ts';
import type { UsageSources } from './sources.ts';

/** A parsed session: what is kept in the cache and split between the ledgers. */
interface ScannedSession {
  readonly meta: Omit<UsageSession, 'parts'>;
  /** One for every minute of work on a card: the ledger has them added up. */
  readonly parts: AttributedPart[];
  /** Tokens that belong to no project of the board. */
  readonly loose: number;
}

export interface CollectReport {
  readonly at: string;
  readonly took_ms: number;
  readonly sources: SourceReport[];
  readonly tenants: Array<{ name: string; sessions: number; written: boolean; error: string | null }>;
}

export interface CollectOptions {
  readonly sources?: UsageSources;
  readonly cachePath?: string | null;
}

/** The session folder relative to the projects root: the first step of the path. Empty outside the root. */
export function folderOf(root: string, cwd: string): string {
  if (!cwd) return '';
  const rel = relative(resolve(root), resolve(cwd));
  if (rel === '' || rel.startsWith('..') || /^[A-Za-z]:/.test(rel)) return '';
  return rel.split(sep)[0].split('/')[0];
}

function scan(trace: SessionTrace, root: string, known: ReadonlySet<string>, withBoard: ReadonlySet<string>): ScannedSession {
  const folder = folderOf(root, trace.cwd);
  const parts = attribute(trace, withBoard.has(folder) ? folder : null, known, 'minute');
  const all = trace.events.reduce((n, e) => (e.kind === 'usage' ? n + totalTokens(e.tokens) : n), 0);
  return {
    loose: all - totalTokens(parts.reduce((n, p) => addTokens(n, p.tokens), zeroTokens())),
    meta: {
      key: keyOf(trace),
      harness: trace.harness,
      session: trace.session,
      folder,
      started_at: trace.started_at,
      ended_at: trace.ended_at,
      billing_hint: trace.billing_hint,
    },
    parts,
  };
}

/** The minutes in which each card was sent back, the earliest first. */
function returnsIn(board: Pick<Board, 'cards' | 'archive' | 'trash'>): ReadonlyMap<string, readonly string[]> {
  return new Map([...board.cards, ...board.archive, ...board.trash].flatMap((c) => {
    const at = c.history.filter((h) => isReturn(h.from, h.to)).flatMap((h) => startOfThe('minute', h.at) ?? []);
    return at.length > 0 ? [[c.id, at.sort()] as const] : [];
  }));
}

/** The minutes added up: of one card and one model, before its first return, after it, after the second. */
function addedUp(parts: readonly AttributedPart[], returns: ReadonlyMap<string, readonly string[]>): UsagePart[] {
  const sums = new Map<string, { card: string | null; model: string; messages: number; tokens: UsagePart['tokens']; cost_usd: number | null; returned: number }>();
  for (const { card, model, messages, tokens, cost_usd, minute } of parts) {
    const returned = card === null || minute === undefined ? 0 : (returns.get(card) ?? []).filter((at) => at <= minute).length;
    const key = `${card ?? ''}\u0000${model}\u0000${cost_usd !== null}\u0000${returned}`;
    const sum = sums.get(key) ?? { card, model, messages: 0, tokens: zeroTokens(), cost_usd: cost_usd === null ? null : 0, returned };
    sums.set(key, sum);
    sum.messages += messages;
    addTokens(sum.tokens, tokens);
    if (sum.cost_usd !== null) sum.cost_usd += cost_usd ?? 0;
  }
  return [...sums.values()].map(({ returned, cost_usd, ...sum }) => ({ ...sum, cost_usd: cost_usd === null ? null : Math.round(cost_usd * 1e6) / 1e6, ...(returned > 0 ? { returned } : {}) }));
}

let running: Promise<CollectReport> | null = null;

/** One run at a time: a second request that arrives during a run gets the same result. */
export function collectUsage(store: Store, options: CollectOptions = {}): Promise<CollectReport> {
  running ??= run(store, options).finally(() => {
    running = null;
  });
  return running;
}

async function run(store: Store, options: CollectOptions): Promise<CollectReport> {
  const started = Date.now();
  const cachePath = options.cachePath === undefined ? home('.cache', 'usage-scan.json') : options.cachePath;
  const tenantInfo = store.tenants();
  const known = new Set(tenantInfo.map((t) => t.name));
  const withBoard = new Set(tenantInfo.filter((t) => t.has_board && !t.broken).map((t) => t.name));
  // What the ledger has of a session whose log is here is replaced.
  const { scanned, keys: readKeys, reports } = await readLogs(options.sources ?? defaultSources(), '', cachePath, `4 ${[...withBoard].sort().join('|')}`, (trace) => scan(trace, store.root, known, withBoard));

  // Split by project: a session goes to the ledger of every project whose cards (or folder) it touched.
  const now = localIso(new Date());
  const tenants: CollectReport['tenants'] = [];
  for (const name of [...withBoard].sort()) {
    let ledger: UsageLedger;
    let returns: ReturnType<typeof returnsIn>;
    try {
      ledger = store.readUsage(name);
      returns = returnsIn(store.read(name));
    } catch (e) {
      tenants.push({ name, sessions: 0, written: false, error: (e as Error).message });
      continue;
    }
    const mine: UsageSession[] = scanned
      .map((s) => ({ ...s.meta, parts: addedUp(s.parts.filter((p) => p.tenant === name), returns) }))
      .filter((s) => s.parts.length > 0);
    // The log is deleted: the session stays as it was.
    const kept = ledger.sessions.filter((s) => !readKeys.has(s.key));
    const sessions = [...kept, ...mine].sort((a, b) => (a.started_at < b.started_at ? 1 : a.started_at > b.started_at ? -1 : a.key < b.key ? -1 : 1));
    const changed = JSON.stringify(sessions) !== JSON.stringify(ledger.sessions);
    if (changed) {
      try {
        store.writeUsage(name, { schema: 1, updated_at: now, sessions });
      } catch (e) {
        tenants.push({ name, sessions: sessions.length, written: false, error: (e as Error).message });
        continue;
      }
    }
    tenants.push({ name, sessions: sessions.length, written: changed, error: null });
  }
  const loose = scanned.flatMap(({ meta, loose: tokens }) => (tokens > 0 ? [{ key: meta.key, day: dayOf(meta.ended_at || meta.started_at), tokens }] : []));
  keepLoose(store.db, readKeys, loose.filter((x) => x.day !== ''));
  return { at: now, took_ms: Date.now() - started, sources: reports, tenants };
}

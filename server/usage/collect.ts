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

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { localIso } from '../../src/domain/board.ts';
import type { UsageLedger, UsageSession } from '../../src/domain/economics.ts';
import { home } from '../home.ts';
import type { Store } from '../store.ts';
import { attribute } from './attribute.ts';
import type { AttributedPart, SessionTrace } from './attribute.ts';
import { claudeLogs, codexLogs, defaultSources, readClaudeSession, readCodexSession, readOpencode } from './sources.ts';
import type { LogFile, UsageSources } from './sources.ts';

/** A parsed session: what is kept in the cache and split between the ledgers. */
interface ScannedSession {
  readonly meta: Omit<UsageSession, 'parts'>;
  readonly parts: AttributedPart[];
}

interface ScanCache {
  readonly version: number;
  /** The fingerprint of the set of projects: with another set the split may differ, so the cache is no good. */
  readonly tenants: string;
  readonly files: Record<string, ScannedFile>;
}

interface ScannedFile {
  readonly fingerprint: string;
  /** The key of the session in the ledger. */
  readonly key: string | null;
  /** `null`: the log has no answers of its own. */
  readonly session: ScannedSession | null;
  /** The answers counted in this log. */
  readonly answers: readonly string[];
}

const CACHE_VERSION = 2;

export interface SourceReport {
  readonly harness: string;
  /** How many sessions with tokens were found. */
  readonly sessions: number;
  /** How many logs were read this time (new and changed ones). */
  readonly read: number;
  readonly error: string | null;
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

/** The session without the answers another log has already counted. */
function own(trace: SessionTrace, counted: Set<string>): { trace: SessionTrace | null; answers: string[] } {
  const answers: string[] = [];
  const events = trace.events.filter((e) => {
    if (e.kind !== 'usage' || e.id === undefined) return true;
    if (counted.has(e.id)) return false;
    counted.add(e.id);
    answers.push(e.id);
    return true;
  });
  return { trace: events.some((e) => e.kind === 'usage') ? { ...trace, events } : null, answers };
}

const keyOf = (trace: SessionTrace) => `${trace.harness}:${trace.session}`;

function scan(trace: SessionTrace, root: string, known: ReadonlySet<string>, withBoard: ReadonlySet<string>): ScannedSession {
  const folder = folderOf(root, trace.cwd);
  const parts = attribute(trace, withBoard.has(folder) ? folder : null, known);
  return {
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

function readCache(path: string | null, tenants: string): ScanCache {
  const empty: ScanCache = { version: CACHE_VERSION, tenants, files: {} };
  if (path === null || !existsSync(path)) return empty;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as ScanCache;
    return raw.version === CACHE_VERSION && raw.tenants === tenants && typeof raw.files === 'object' ? raw : empty;
  } catch {
    return empty;
  }
}

function writeCache(path: string | null, cache: ScanCache): void {
  if (path === null) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(cache), 'utf8');
  renameSync(tmp, path);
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
  const sources = options.sources ?? defaultSources();
  const cachePath = options.cachePath === undefined ? home('.cache', 'usage-scan.json') : options.cachePath;
  const tenantInfo = store.tenants();
  const known = new Set(tenantInfo.map((t) => t.name));
  const withBoard = new Set(tenantInfo.filter((t) => t.has_board && !t.broken).map((t) => t.name));
  const cache = readCache(cachePath, [...withBoard].sort().join('|'));
  const nextFiles: ScanCache['files'] = {};
  const scanned: ScannedSession[] = [];
  /** Sessions whose logs are here, also those with nothing of their own: what the ledger has of them is replaced. */
  const readKeys = new Set<string>();
  const reports: SourceReport[] = [];

  const harnesses: Array<{ harness: string; logs: Array<LogFile & { read: () => Promise<SessionTrace | null> }> }> = [];
  if (sources.claudeProjectsDir) {
    harnesses.push({ harness: 'claude-code', logs: claudeLogs(sources.claudeProjectsDir, store.root).map((log) => ({ ...log, read: () => readClaudeSession(log) })) });
  }
  if (sources.codexSessionsDir) {
    harnesses.push({ harness: 'codex', logs: codexLogs(sources.codexSessionsDir).map((log) => ({ ...log, read: async () => readCodexSession(log) })) });
  }
  // What was counted before keeps its answers, also when its log is gone: a copy of them in a new log is not counted.
  const present = new Map(harnesses.flatMap((h) => h.logs.map((log) => [log.path, log.fingerprint] as const)));
  const counted = new Set<string>();
  for (const [path, file] of Object.entries(cache.files)) {
    if (present.has(path) && present.get(path) !== file.fingerprint) continue;
    nextFiles[path] = file;
    for (const id of file.answers) counted.add(id);
  }
  for (const { harness, logs } of harnesses) {
    const before = scanned.length;
    let read = 0;
    let error: string | null = null;
    for (const log of logs) {
      try {
        let file = nextFiles[log.path];
        if (!file) {
          const trace = await log.read();
          const mine = trace ? own(trace, counted) : null;
          file = { fingerprint: log.fingerprint, key: trace ? keyOf(trace) : null, session: mine?.trace ? scan(mine.trace, store.root, known, withBoard) : null, answers: mine?.answers ?? [] };
          nextFiles[log.path] = file;
          read += 1;
        }
        if (file.key !== null) readKeys.add(file.key);
        if (file.session) scanned.push(file.session);
      } catch (e) {
        error = `${log.path}: ${(e as Error).message}`;
      }
    }
    reports.push({ harness, sessions: scanned.length - before, read, error });
  }
  // opencode: the whole database, it is small.
  if (sources.opencodeDb) {
    const before = scanned.length;
    let error: string | null = null;
    try {
      for (const t of await readOpencode(sources.opencodeDb)) scanned.push(scan(t, store.root, known, withBoard));
    } catch (e) {
      error = (e as Error).message;
    }
    reports.push({ harness: 'opencode', sessions: scanned.length - before, read: error ? 0 : 1, error });
  }

  writeCache(cachePath, { version: CACHE_VERSION, tenants: cache.tenants, files: nextFiles });

  // Split by project: a session goes to the ledger of every project whose cards (or folder) it touched.
  const now = localIso(new Date());
  for (const s of scanned) readKeys.add(s.meta.key);
  const tenants: CollectReport['tenants'] = [];
  for (const name of [...withBoard].sort()) {
    let ledger: UsageLedger;
    try {
      ledger = store.readUsage(name);
    } catch (e) {
      tenants.push({ name, sessions: 0, written: false, error: (e as Error).message });
      continue;
    }
    const mine: UsageSession[] = scanned
      .map((s) => ({ ...s.meta, parts: s.parts.filter((p) => p.tenant === name).map(({ tenant: _t, ...part }) => part) }))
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
  return { at: now, took_ms: Date.now() - started, sources: reports, tenants };
}

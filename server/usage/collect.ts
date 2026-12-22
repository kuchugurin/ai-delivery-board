// The usage collector: agent logs → the projects' usage ledgers (<project>/board/usage.json).
//
//   - Collecting again does not add twice: a session is kept by its key `<harness>:<id>`, and a freshly read one replaces
//     the previous one as a whole.
//   - A session whose log is already deleted (Claude Code cleans up old logs) stays in the ledger: the money is spent.
//   - A log that has not changed since the last run is not read again: fingerprints and parsed sessions are cached in the
//     board's `.cache/usage-scan.json`. The cache can be deleted: the next run just reads everything again.
//   - Only the ledger of a project with a board is written, and only if something in it changed.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { localIso } from '../../src/domain/board.ts';
import type { UsageLedger, UsageSession } from '../../src/domain/economics.ts';
import type { Store } from '../store.ts';
import { attribute } from './attribute.ts';
import type { AttributedPart, SessionTrace } from './attribute.ts';
import { claudeLogs, codexLogs, defaultSources, readClaudeSession, readCodexSession, readOpencode } from './sources.ts';
import type { UsageSources } from './sources.ts';

/** A parsed session: what is kept in the cache and split between the ledgers. */
interface ScannedSession {
  readonly meta: Omit<UsageSession, 'parts'>;
  readonly parts: AttributedPart[];
}

interface ScanCache {
  readonly version: number;
  /** The fingerprint of the set of projects: with another set the split may differ, so the cache is no good. */
  readonly tenants: string;
  readonly files: Record<string, { fingerprint: string; session: ScannedSession | null }>;
}

const CACHE_VERSION = 1;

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

function scan(trace: SessionTrace, root: string, known: ReadonlySet<string>, withBoard: ReadonlySet<string>): ScannedSession {
  const folder = folderOf(root, trace.cwd);
  const parts = attribute(trace, withBoard.has(folder) ? folder : null, known);
  return {
    meta: {
      key: `${trace.harness}:${trace.session}`,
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
  const cachePath = options.cachePath === undefined ? resolve(process.cwd(), '.cache', 'usage-scan.json') : options.cachePath;
  const tenantInfo = store.tenants();
  const known = new Set(tenantInfo.map((t) => t.name));
  const withBoard = new Set(tenantInfo.filter((t) => t.has_board && !t.broken).map((t) => t.name));
  const cache = readCache(cachePath, [...withBoard].sort().join('|'));
  const nextFiles: ScanCache['files'] = {};
  const scanned: ScannedSession[] = [];
  const reports: SourceReport[] = [];

  const reuse = async (path: string, fingerprint: string, read: () => Promise<SessionTrace | null>): Promise<boolean> => {
    const hit = cache.files[path];
    if (hit && hit.fingerprint === fingerprint) {
      nextFiles[path] = hit;
      if (hit.session) scanned.push(hit.session);
      return false;
    }
    const trace = await read();
    const session = trace ? scan(trace, store.root, known, withBoard) : null;
    nextFiles[path] = { fingerprint, session };
    if (session) scanned.push(session);
    return true;
  };

  // Claude Code
  if (sources.claudeProjectsDir) {
    const before = scanned.length;
    let read = 0;
    let error: string | null = null;
    for (const log of claudeLogs(sources.claudeProjectsDir, store.root)) {
      try {
        if (await reuse(log.path, log.fingerprint, () => readClaudeSession(log))) read += 1;
      } catch (e) {
        error = `${log.path}: ${(e as Error).message}`;
      }
    }
    reports.push({ harness: 'claude-code', sessions: scanned.length - before, read, error });
  }
  // Codex
  if (sources.codexSessionsDir) {
    const before = scanned.length;
    let read = 0;
    let error: string | null = null;
    for (const log of codexLogs(sources.codexSessionsDir)) {
      try {
        if (await reuse(log.path, log.fingerprint, async () => readCodexSession(log))) read += 1;
      } catch (e) {
        error = `${log.path}: ${(e as Error).message}`;
      }
    }
    reports.push({ harness: 'codex', sessions: scanned.length - before, read, error });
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
  const scannedKeys = new Set(scanned.map((s) => s.meta.key));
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
    const kept = ledger.sessions.filter((s) => !scannedKeys.has(s.key));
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

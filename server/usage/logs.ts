// Every session of every agent on this computer, read once: a log that has not changed since is taken from the cache.
//
//   - A continued or forked session begins with a copy of the earlier one. The same answer in two logs is counted once, in the
//     log that was read first.
//   - The cache can be deleted: the next run just reads everything again.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { SessionTrace } from './attribute.ts';
import { claudeLogs, codexLogs, readClaudeSession, readCodexSession, readOpencode } from './sources.ts';
import type { LogFile, UsageSources } from './sources.ts';

interface ScanCache<S> {
  readonly version: number;
  /** What the sessions were read with. With another one they may come out differently, so the cache is no good. */
  readonly tenants: string;
  readonly files: Record<string, ScannedFile<S>>;
}

interface ScannedFile<S> {
  readonly fingerprint: string;
  /** The key of the session in the ledger. */
  readonly key: string | null;
  /** `null`: the log has no answers of its own. */
  readonly session: S | null;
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

export const keyOf = (trace: SessionTrace) => `${trace.harness}:${trace.session}`;

function readCache<S>(path: string | null, tenants: string): ScanCache<S> {
  const empty: ScanCache<S> = { version: CACHE_VERSION, tenants, files: {} };
  if (path === null || !existsSync(path)) return empty;
  try {
    const raw = JSON.parse(readFileSync(path, 'utf8')) as ScanCache<S>;
    return raw.version === CACHE_VERSION && raw.tenants === tenants && typeof raw.files === 'object' ? raw : empty;
  } catch {
    return empty;
  }
}

function writeCache<S>(path: string | null, cache: ScanCache<S>): void {
  if (path === null) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(cache), 'utf8');
  renameSync(tmp, path);
}

export interface LogsRead<S> {
  readonly scanned: S[];
  /** Sessions whose logs are here, also those with nothing of their own. */
  readonly keys: ReadonlySet<string>;
  readonly reports: SourceReport[];
}

/**
 * Every session of every agent on this computer, as `scan` sees it. `root`: Claude Code sessions of folders inside it; an empty one means all.
 * `stamp`: what the outcome of `scan` depends on besides the log; when it changes, the logs are read again.
 */
export async function readLogs<S>(sources: UsageSources, root: string, cachePath: string | null, stamp: string, scan: (trace: SessionTrace) => S): Promise<LogsRead<S>> {
  const cache = readCache<S>(cachePath, stamp);
  const nextFiles: ScanCache<S>['files'] = {};
  const scanned: S[] = [];
  const keys = new Set<string>();
  const reports: SourceReport[] = [];

  const harnesses: Array<{ harness: string; logs: Array<LogFile & { read: () => Promise<SessionTrace | null> }> }> = [];
  if (sources.claudeProjectsDir) {
    harnesses.push({ harness: 'claude-code', logs: claudeLogs(sources.claudeProjectsDir, root).map((log) => ({ ...log, read: () => readClaudeSession(log) })) });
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
          file = { fingerprint: log.fingerprint, key: trace ? keyOf(trace) : null, session: mine?.trace ? scan(mine.trace) : null, answers: mine?.answers ?? [] };
          nextFiles[log.path] = file;
          read += 1;
        }
        if (file.key !== null) keys.add(file.key);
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
      for (const trace of await readOpencode(sources.opencodeDb)) {
        keys.add(keyOf(trace));
        scanned.push(scan(trace));
      }
    } catch (e) {
      error = (e as Error).message;
    }
    reports.push({ harness: 'opencode', sessions: scanned.length - before, read: error ? 0 : 1, error });
  }
  writeCache(cachePath, { version: CACHE_VERSION, tenants: stamp, files: nextFiles });
  return { scanned, keys, reports };
}

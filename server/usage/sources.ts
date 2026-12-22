// The agent logs on this computer → sessions with time, tokens and card touches. Read only: the collector changes nothing
// in the logs and sends them nowhere.
//
//   Claude Code  ~/.claude/projects/<folder>/<session>.jsonl, subagents in <session>/subagents/*.jsonl. A model answer is
//                logged one line per block, with the same message.id and the same usage, so an answer is counted once.
//   Codex        ~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl[.zst]. Tokens are the difference of total_token_usage
//                between token_count events; OpenAI's input includes the cache, so cached_input_tokens is subtracted.
//   opencode     ~/.local/share/opencode/opencode.db (SQLite). opencode records the cost itself; child sessions
//                (subagents) are added to the root one.

import { createReadStream, existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { createInterface } from 'node:readline';
import { zstdDecompressSync } from 'node:zlib';
import { zeroTokens } from '../../src/domain/economics.ts';
import type { Billing, Tokens } from '../../src/domain/economics.ts';
import { t } from '../../src/i18n/index.ts';
import { touchOfTool, touchesIn } from './attribute.ts';
import type { SessionTrace, TraceEvent } from './attribute.ts';

/** Where the logs are. `null` means there is no such source. By default, the usual places on this computer. */
export interface UsageSources {
  readonly claudeProjectsDir: string | null;
  readonly codexSessionsDir: string | null;
  readonly opencodeDb: string | null;
}

export function defaultSources(): UsageSources {
  const home = homedir();
  const claude = join(process.env.CLAUDE_CONFIG_DIR ?? join(home, '.claude'), 'projects');
  const codex = join(process.env.CODEX_HOME ?? join(home, '.codex'), 'sessions');
  const opencode = join(process.env.XDG_DATA_HOME ?? join(home, '.local', 'share'), 'opencode', 'opencode.db');
  return {
    claudeProjectsDir: existsSync(claude) ? claude : null,
    codexSessionsDir: existsSync(codex) ? codex : null,
    opencodeDb: existsSync(opencode) ? opencode : null,
  };
}

/** A log file and the fingerprint by which the next run knows it has not changed. */
export interface LogFile {
  readonly path: string;
  readonly fingerprint: string;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const stamp = (path: string) => {
  const s = statSync(path);
  return `${s.size}:${Math.floor(s.mtimeMs)}`;
};
const list = (dir: string) => {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
};

/** Tools that write text to a file or keep notes: an address in that text is not a call to the board. */
const WRITES_TEXT = /^(?:Write|Edit|MultiEdit|NotebookEdit|TodoWrite|apply_patch|patch)$/i;

function touchEvents(at: string, tool: string, input: unknown): TraceEvent[] {
  const byTool = touchOfTool(tool, input);
  const text = typeof input === 'string' ? input : JSON.stringify(input ?? '');
  return (byTool ? [byTool] : WRITES_TEXT.test(tool) ? [] : touchesIn(text)).map((t) => ({ at, kind: 'touch' as const, tenant: t.tenant, card: t.card }));
}

function trace(partial: Omit<SessionTrace, 'started_at' | 'ended_at'>): SessionTrace | null {
  if (!partial.events.some((e) => e.kind === 'usage')) return null;
  // A stable sort: events of the same moment stay in log order.
  const events = partial.events.map((e, i) => ({ e, i })).sort((a, b) => (a.e.at < b.e.at ? -1 : a.e.at > b.e.at ? 1 : a.i - b.i)).map((x) => x.e);
  return { ...partial, events, started_at: events[0].at, ended_at: events[events.length - 1].at };
}

// ---------------------------------------------------------------------------------------------- Claude Code

/**
 * Claude Code sessions whose folder is inside the projects root. Claude Code names the folder by the path, with everything
 * but letters and digits replaced by "-": /work/shop → -work-shop.
 */
export function claudeLogs(dir: string, projectsRoot: string): Array<LogFile & { subagents: string[] }> {
  const prefix = projectsRoot.replace(/[^A-Za-z0-9]/g, '-');
  const out: Array<LogFile & { subagents: string[] }> = [];
  for (const d of list(dir)) {
    if (!d.isDirectory() || !d.name.toLowerCase().startsWith(prefix.toLowerCase())) continue;
    const pdir = join(dir, d.name);
    for (const f of list(pdir)) {
      if (!f.isFile() || !f.name.endsWith('.jsonl')) continue;
      const path = join(pdir, f.name);
      const subDir = join(pdir, f.name.slice(0, -'.jsonl'.length), 'subagents');
      const subagents = list(subDir)
        .filter((s) => s.isFile() && s.name.endsWith('.jsonl'))
        .map((s) => join(subDir, s.name))
        .sort();
      out.push({ path, subagents, fingerprint: [path, ...subagents].map(stamp).join('|') });
    }
  }
  return out;
}

function claudeTokens(u: Record<string, unknown>): Tokens {
  const t = zeroTokens();
  t.input = num(u.input_tokens);
  const split = isObj(u.cache_creation) ? u.cache_creation : null;
  if (split) {
    t.cache_write_5m = num(split.ephemeral_5m_input_tokens);
    t.cache_write_1h = num(split.ephemeral_1h_input_tokens);
  } else t.cache_write_5m = num(u.cache_creation_input_tokens);
  t.cache_read = num(u.cache_read_input_tokens);
  t.output = num(u.output_tokens);
  return t;
}

async function readClaudeFile(path: string, into: { events: TraceEvent[]; cwd: string | null }): Promise<void> {
  const answers = new Map<string, { index: number; event: TraceEvent }>();
  const rl = createInterface({ input: createReadStream(path, { encoding: 'utf8' }), crlfDelay: Infinity });
  const events: TraceEvent[] = [];
  for await (const line of rl) {
    if (!line.includes('"assistant"') && !line.includes('"cwd"')) continue;
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObj(o)) continue;
    if (into.cwd === null && typeof o.cwd === 'string') into.cwd = o.cwd;
    const m = o.message;
    if (o.type !== 'assistant' || !isObj(m)) continue;
    const at = typeof o.timestamp === 'string' ? o.timestamp : '';
    if (isObj(m.usage) && typeof m.id === 'string' && typeof m.model === 'string' && m.model !== '<synthetic>') {
      const model = m.usage.speed === 'fast' ? `${m.model}-fast` : m.model;
      const event: TraceEvent = { at, kind: 'usage', id: m.id, model, tokens: claudeTokens(m.usage), cost_usd: null };
      const seen = answers.get(m.id);
      // The next block of the same answer: the usage is the same or extended, so take the last one but keep the first place.
      if (seen) events[seen.index] = { ...event, at: seen.event.at };
      else {
        answers.set(m.id, { index: events.length, event });
        events.push(event);
      }
    }
    if (Array.isArray(m.content)) {
      for (const block of m.content) if (isObj(block) && block.type === 'tool_use') events.push(...touchEvents(at, String(block.name ?? ''), block.input));
    }
  }
  into.events.push(...events);
}

export async function readClaudeSession(log: LogFile & { subagents: string[] }): Promise<SessionTrace | null> {
  const acc = { events: [] as TraceEvent[], cwd: null as string | null };
  await readClaudeFile(log.path, acc);
  for (const sub of log.subagents) await readClaudeFile(sub, acc);
  return trace({ harness: 'claude-code', session: basename(log.path, '.jsonl'), cwd: acc.cwd ?? '', billing_hint: null, events: acc.events });
}

// ---------------------------------------------------------------------------------------------- Codex

export function codexLogs(dir: string): LogFile[] {
  const out: LogFile[] = [];
  const walk = (d: string) => {
    for (const e of list(d)) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.isFile() && /^rollout-.*\.jsonl(\.zst)?$/.test(e.name)) out.push({ path: p, fingerprint: stamp(p) });
    }
  };
  walk(dir);
  return out;
}

interface CodexUsage {
  input_tokens?: number;
  cached_input_tokens?: number;
  cache_write_input_tokens?: number;
  output_tokens?: number;
}

function codexTokens(u: CodexUsage): Tokens {
  const t = zeroTokens();
  const cached = num(u.cached_input_tokens);
  t.input = Math.max(0, num(u.input_tokens) - cached);
  t.cache_read = cached;
  t.cache_write_5m = num(u.cache_write_input_tokens);
  t.output = num(u.output_tokens);
  return t;
}

export function readCodexSession(log: LogFile): SessionTrace | null {
  const raw = readFileSync(log.path);
  const text = log.path.endsWith('.zst') ? zstdDecompressSync(raw).toString('utf8') : raw.toString('utf8');
  let session: string | null = null;
  let cwd = '';
  let model = 'codex';
  let plan: Billing | null = null;
  let prev: CodexUsage | null = null;
  const events: TraceEvent[] = [];
  for (const line of text.split('\n')) {
    if (line.trim() === '') continue;
    let o: unknown;
    try {
      o = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObj(o) || !isObj(o.payload)) continue;
    const p = o.payload;
    const at = typeof o.timestamp === 'string' ? o.timestamp : '';
    if (o.type === 'session_meta') {
      // The first one is this session. A forked session goes on with the record of the one it came from.
      if (session !== null) continue;
      if (typeof p.id === 'string') session = p.id;
      if (typeof p.cwd === 'string') cwd = p.cwd;
    } else if (o.type === 'turn_context') {
      if (typeof p.model === 'string') model = p.model;
      if (cwd === '' && typeof p.cwd === 'string') cwd = p.cwd;
    } else if (o.type === 'event_msg' && p.type === 'token_count') {
      // Plan limits in the event: the session runs on a ChatGPT subscription; without them, on an API key.
      if (isObj(p.rate_limits) && isObj(p.rate_limits.primary)) plan = 'subscription';
      else if (plan === null) plan = 'api';
      const info = isObj(p.info) ? p.info : null;
      const total = info && isObj(info.total_token_usage) ? (info.total_token_usage as CodexUsage) : null;
      if (!total) continue;
      let delta: CodexUsage;
      if (prev === null) delta = total;
      else {
        const keys = ['input_tokens', 'cached_input_tokens', 'cache_write_input_tokens', 'output_tokens'] as const;
        const d = Object.fromEntries(keys.map((k) => [k, num(total[k]) - num(prev?.[k])])) as Record<(typeof keys)[number], number>;
        // The counter was reset (context compaction, a new thread): take the last answer as is.
        delta = keys.some((k) => d[k] < 0) ? ((info?.last_token_usage as CodexUsage) ?? {}) : d;
      }
      prev = total;
      const tokens = codexTokens(delta);
      if (tokens.input + tokens.cache_read + tokens.output > 0) events.push({ at, kind: 'usage', model, tokens, cost_usd: null });
    } else if (o.type === 'event_msg' && p.type === 'item_completed' && isObj(p.item) && p.item.type === 'McpToolCall') {
      // Codex calls connectors from a script, so the call itself is only in this event.
      events.push(...touchEvents(at, `mcp__${String(p.item.server)}__${String(p.item.tool)}`, p.item.arguments));
    } else if (o.type === 'response_item' && typeof p.type === 'string' && p.type.endsWith('call')) {
      events.push(...touchEvents(at, `${String(p.namespace ?? '')}${String(p.name ?? '')}`, p.arguments ?? p.input ?? p.action ?? ''));
    }
  }
  return trace({ harness: 'codex', session: session ?? basename(log.path).replace(/\.jsonl(\.zst)?$/, ''), cwd, billing_hint: plan, events });
}

// ---------------------------------------------------------------------------------------------- opencode

interface Row {
  [k: string]: unknown;
}

/** All opencode sessions at once: the database is small and read whole. Subagents go to the root session. */
export async function readOpencode(dbPath: string): Promise<SessionTrace[]> {
  // The built-in module is taken from Node itself, past the bundler: vite-node (tests, scripts) does not know node:sqlite.
  const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined;
  if (!sqlite) throw new Error(t('opencode keeps its sessions in SQLite: Node 22.5 or newer is needed (node:sqlite).', 'opencode хранит сессии в SQLite - нужен Node 22.5 или новее (node:sqlite).'));
  const { DatabaseSync } = sqlite;
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const sessions = db.prepare('select id, parent_id, directory from session').all() as Row[];
    const parent = new Map(sessions.map((s) => [String(s.id), s.parent_id ? String(s.parent_id) : null]));
    const root = (id: string): string => {
      let cur = id;
      for (let i = 0; i < 20; i++) {
        const p = parent.get(cur);
        if (!p) return cur;
        cur = p;
      }
      return cur;
    };
    const dirOf = new Map(sessions.map((s) => [String(s.id), String(s.directory ?? '')]));
    const acc = new Map<string, { events: TraceEvent[]; paid: boolean }>();
    const of = (sessionId: string) => {
      const r = root(sessionId);
      const a = acc.get(r) ?? { events: [], paid: false };
      acc.set(r, a);
      return a;
    };
    for (const row of db.prepare('select session_id, time_created, data from message').all() as Row[]) {
      let m: unknown;
      try {
        m = JSON.parse(String(row.data));
      } catch {
        continue;
      }
      if (!isObj(m) || m.role !== 'assistant' || !isObj(m.tokens) || typeof m.modelID !== 'string') continue;
      const tk = m.tokens;
      const cache = isObj(tk.cache) ? tk.cache : {};
      const tokens = zeroTokens();
      tokens.input = num(tk.input);
      tokens.cache_read = num(cache.read);
      tokens.cache_write_5m = num(cache.write);
      tokens.output = num(tk.output) + num(tk.reasoning);
      if (tokens.input + tokens.cache_read + tokens.cache_write_5m + tokens.output === 0) continue;
      const cost = num(m.cost);
      const a = of(String(row.session_id));
      if (cost > 0) a.paid = true;
      a.events.push({ at: new Date(Number(row.time_created)).toISOString(), kind: 'usage', model: m.modelID, tokens, cost_usd: cost > 0 ? cost : null });
    }
    for (const row of db.prepare(`select session_id, time_created, data from part where data like '%"type":"tool"%'`).all() as Row[]) {
      let p: unknown;
      try {
        p = JSON.parse(String(row.data));
      } catch {
        continue;
      }
      if (!isObj(p) || p.type !== 'tool' || !isObj(p.state)) continue;
      of(String(row.session_id)).events.push(...touchEvents(new Date(Number(row.time_created)).toISOString(), String(p.tool ?? ''), p.state.input));
    }
    const out: SessionTrace[] = [];
    for (const [id, a] of acc) {
      // A recorded cost means API billing; tokens without a cost, the provider's subscription or a free model.
      const t = trace({ harness: 'opencode', session: id, cwd: dirOf.get(id) ?? '', billing_hint: a.paid ? 'api' : 'subscription', events: a.events });
      if (t) out.push(t);
    }
    return out;
  } finally {
    db.close();
  }
}

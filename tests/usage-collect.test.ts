// The usage collector on real files: Claude Code logs (with a subagent), Codex logs (.jsonl and .zst) and an opencode
// database in a temporary folder; the ledgers are written next to the project boards; the API returns the report.
import { createServer, request } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import Ajv2020 from 'ajv/dist/2020';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createCard, emptyBoard } from '../src/domain/board';
import { totalTokens } from '../src/domain/economics';
import type { UsageLedger } from '../src/domain/economics';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
import { collectUsage, folderOf } from '../server/usage/collect';
import type { UsageSources } from '../server/usage/sources';
import { touchOfTool } from '../server/usage/attribute';
import { readClaudeSession, readCodexSession, claudeLogs, codexLogs, readOpencode } from '../server/usage/sources';

let base: string;
let root: string;
let logs: string;
let sources: UsageSources;
let cachePath: string;

const NOW = '2026-11-20T12:00:00+03:00';
const API = 'http://127.0.0.1:7771/api/tenants';
const jsonl = (lines: unknown[]) => lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
const claudeDir = () => join(logs, 'claude');
const encoded = (path: string) => path.replace(/[^A-Za-z0-9]/g, '-');

function writeBoard(tenant: string, titles: string[]) {
  const b = emptyBoard();
  for (const t of titles) createCard(b, { title: t, criteria: ['ok'] }, NOW);
  mkdirSync(join(root, tenant, 'board'), { recursive: true });
  writeFileSync(join(root, tenant, 'board', 'tasks.json'), JSON.stringify(b, null, 2));
}

const usage = (input: number, write1h: number, read: number, output: number, extra: Record<string, unknown> = {}) => ({
  input_tokens: input,
  cache_creation_input_tokens: write1h,
  cache_read_input_tokens: read,
  output_tokens: output,
  cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: write1h },
  ...extra,
});

function writeClaude() {
  const dir = join(claudeDir(), `${encoded(root)}-alpha`);
  mkdirSync(join(dir, 'sess-1', 'subagents'), { recursive: true });
  const cwd = join(root, 'alpha');
  writeFileSync(
    join(dir, 'sess-1.jsonl'),
    jsonl([
      { type: 'user', cwd, timestamp: '2026-11-20T10:00:00.000Z', message: { role: 'user', content: 'go' } },
      // One answer is two log lines with the same id: it is counted once, with the last usage.
      { type: 'assistant', cwd, timestamp: '2026-11-20T10:00:01.000Z', message: { id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'thinking' }], usage: usage(10, 100, 1000, 5) } },
      {
        type: 'assistant',
        cwd,
        timestamp: '2026-11-20T10:00:02.000Z',
        message: { id: 'm1', model: 'claude-opus-5-5', content: [{ type: 'tool_use', input: { command: `curl -X POST ${API}/alpha/cards/K-002/move` } }], usage: usage(10, 100, 1000, 7) },
      },
      { type: 'assistant', cwd, timestamp: '2026-11-20T10:00:03.000Z', message: { id: 'm2', model: 'claude-opus-5-5', content: [{ type: 'text' }], usage: usage(1, 0, 2000, 3, { speed: 'fast' }) } },
      { type: 'assistant', cwd, timestamp: '2026-11-20T10:00:04.000Z', message: { id: 'm0', model: '<synthetic>', content: [], usage: usage(0, 0, 0, 0) } },
    ]),
  );
  // The subagent worked between the first answer and the touch, so its tokens go to the same card.
  writeFileSync(
    join(dir, 'sess-1', 'subagents', 'agent-a.jsonl'),
    jsonl([{ type: 'assistant', isSidechain: true, cwd, timestamp: '2026-11-20T10:00:01.500Z', message: { id: 's1', model: 'claude-haiku-5-5', content: [], usage: usage(50, 0, 0, 20) } }]),
  );
  // A session in alpha with no touches is outside cards.
  writeFileSync(join(dir, 'sess-2.jsonl'), jsonl([{ type: 'assistant', cwd, timestamp: '2026-11-21T09:00:00.000Z', message: { id: 'x1', model: 'claude-opus-5-5', content: [], usage: usage(1, 0, 0, 1) } }]));
  // A folder with no board and no touches goes nowhere.
  const betaDir = join(claudeDir(), `${encoded(root)}-beta`);
  mkdirSync(betaDir, { recursive: true });
  writeFileSync(join(betaDir, 'sess-3.jsonl'), jsonl([{ type: 'assistant', cwd: join(root, 'beta'), timestamp: '2026-11-21T09:00:00.000Z', message: { id: 'y1', model: 'claude-opus-5-5', content: [], usage: usage(1, 0, 0, 1) } }]));
  // A folder outside the projects root: the collector does not read it.
  mkdirSync(join(claudeDir(), 'C--elsewhere'), { recursive: true });
  writeFileSync(join(claudeDir(), 'C--elsewhere', 'z.jsonl'), 'not json\n');
}

function codexLines(sessionId: string, withPlan: boolean) {
  const limits = withPlan ? { primary: { used_percent: 3, window_minutes: 300 } } : null;
  const count = (input: number, cached: number, output: number) => ({ type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: cached, output_tokens: output } }, rate_limits: limits });
  return [
    { timestamp: '2026-11-22T10:00:00.000Z', type: 'session_meta', payload: { id: sessionId, cwd: join(root, 'alpha') } },
    { timestamp: '2026-11-22T10:00:01.000Z', type: 'turn_context', payload: { model: 'gpt-6-astra', cwd: join(root, 'alpha') } },
    { timestamp: '2026-11-22T10:00:02.000Z', type: 'event_msg', payload: count(1000, 600, 50) },
    { timestamp: '2026-11-22T10:00:03.000Z', type: 'response_item', payload: { type: 'function_call', arguments: JSON.stringify({ cmd: `curl -X POST ${API}/alpha/cards/K-001/move` }) } },
    { timestamp: '2026-11-22T10:00:03.500Z', type: 'response_item', payload: { type: 'function_call_output', output: `${API}/alpha/cards/K-002` } },
    { timestamp: '2026-11-22T10:00:04.000Z', type: 'event_msg', payload: count(3000, 2000, 150) },
    { timestamp: '2026-11-22T10:00:05.000Z', type: 'event_msg', payload: count(3000, 2000, 150) },
  ];
}

function writeCodex() {
  const dir = join(logs, 'codex', '2026', '11', '22');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'rollout-2026-11-22T10-00-00-cx1.jsonl.zst'), zstdCompressSync(Buffer.from(jsonl(codexLines('cx-1', true)))));
  writeFileSync(join(dir, 'rollout-2026-11-22T11-00-00-cx2.jsonl'), jsonl(codexLines('cx-2', false)));
}

function writeOpencode(): boolean {
  const sqlite = process.getBuiltinModule?.('node:sqlite') as typeof import('node:sqlite') | undefined;
  if (!sqlite) return false;
  const path = join(logs, 'opencode.db');
  const db = new sqlite.DatabaseSync(path);
  db.exec('create table session (id text, parent_id text, directory text); create table message (session_id text, time_created integer, data text); create table part (session_id text, time_created integer, data text);');
  db.prepare('insert into session values (?, ?, ?)').run('ses_root', null, join(root, 'alpha').replace(/\\/g, '/'));
  db.prepare('insert into session values (?, ?, ?)').run('ses_child', 'ses_root', join(root, 'alpha').replace(/\\/g, '/'));
  const t0 = Date.parse('2026-11-23T10:00:00Z');
  const msg = (cost: number) => JSON.stringify({ role: 'assistant', modelID: 'deepseek-v4-pro', providerID: 'deepseek', cost, tokens: { input: 100, output: 10, reasoning: 5, cache: { read: 1000, write: 0 } } });
  db.prepare('insert into message values (?, ?, ?)').run('ses_child', t0, msg(0.5));
  db.prepare('insert into message values (?, ?, ?)').run('ses_root', t0 + 1000, JSON.stringify({ role: 'user' }));
  db.prepare('insert into part values (?, ?, ?)').run('ses_root', t0 + 2000, JSON.stringify({ type: 'tool', tool: 'bash', state: { input: { command: `curl ${API}/alpha/cards/K-001` } } }));
  db.close();
  return true;
}

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'kanban-usage-'));
  root = join(base, 'projects');
  logs = join(base, 'logs');
  mkdirSync(join(root, 'beta'), { recursive: true });
  writeBoard('alpha', ['First', 'Second']);
  writeClaude();
  writeCodex();
  const oc = writeOpencode();
  sources = { claudeProjectsDir: claudeDir(), codexSessionsDir: join(logs, 'codex'), opencodeDb: oc ? join(logs, 'opencode.db') : null };
  cachePath = join(base, 'cache', 'usage-scan.json');
});

afterEach(() => rmSync(base, { recursive: true, force: true }));

const ledgerOf = (tenant: string): UsageLedger => JSON.parse(readFileSync(join(root, tenant, 'board', 'usage.json'), 'utf8'));
const partsOf = (l: UsageLedger, key: string) => l.sessions.find((s) => s.key === key)?.parts ?? [];

describe('agent logs', () => {
  it('Claude Code: an answer is counted once, a subagent joins the session, fast mode is its own model, synthetic answers are skipped', async () => {
    const [log] = claudeLogs(claudeDir(), root).filter((l) => l.path.endsWith('sess-1.jsonl'));
    expect(log.subagents).toHaveLength(1);
    const t = await readClaudeSession(log);
    const usages = t!.events.filter((e) => e.kind === 'usage');
    expect(usages.map((e) => (e.kind === 'usage' ? [e.model, e.tokens.output] : null))).toEqual([
      ['claude-opus-5-5', 7],
      ['claude-haiku-5-5', 20],
      ['claude-opus-5-5-fast', 3],
    ]);
    expect(usages[0].kind === 'usage' && usages[0].tokens).toEqual({ input: 10, cache_write_5m: 0, cache_write_1h: 100, cache_read: 1000, output: 7 });
    expect(t!.events.filter((e) => e.kind === 'touch')).toEqual([{ at: '2026-11-20T10:00:02.000Z', kind: 'touch', tenant: 'alpha', card: 'K-002' }]);
    expect(t!.cwd).toBe(join(root, 'alpha'));
  });

  it('Codex: tokens are the difference of the counter, the cache is subtracted from the input, plan limits mean a subscription; .zst is read', () => {
    const files = codexLogs(join(logs, 'codex'));
    expect(files).toHaveLength(2);
    const zst = readCodexSession(files.find((f) => f.path.endsWith('.zst'))!)!;
    expect(zst.session).toBe('cx-1');
    expect(zst.billing_hint).toBe('subscription');
    const u = zst.events.filter((e) => e.kind === 'usage').map((e) => (e.kind === 'usage' ? e.tokens : null));
    expect(u).toEqual([
      { input: 400, cache_write_5m: 0, cache_write_1h: 0, cache_read: 600, output: 50 },
      { input: 600, cache_write_5m: 0, cache_write_1h: 0, cache_read: 1400, output: 100 },
    ]);
    // Only a tool call is a touch, not its output.
    expect(zst.events.filter((e) => e.kind === 'touch').map((e) => (e.kind === 'touch' ? e.card : ''))).toEqual(['K-001']);
    expect(readCodexSession(files.find((f) => f.path.endsWith('.jsonl'))!)!.billing_hint).toBe('api');
  });

  it('a write through the connector is a touch, by the name each agent gives it; reading is not', () => {
    const card = { card: 'K-012', stage: 'build' };
    expect(touchOfTool('mcp__kanban__move_card', card)).toEqual({ tenant: '', card: 'K-012' });
    expect(touchOfTool('mcp__kanban-shop__update_card', card)).toEqual({ tenant: 'shop', card: 'K-012' });
    expect(touchOfTool('kanban_move_card', JSON.stringify(card))).toEqual({ tenant: '', card: 'K-012' });
    expect(touchOfTool('mcp__kanban__take_card', card)).toEqual({ tenant: '', card: 'K-012' });
    for (const name of ['mcp__kanban__get_card', 'mcp__other__move_card', 'Bash']) expect(touchOfTool(name, card)).toBe(null);
    expect(touchOfTool('mcp__kanban__move_card', { card: 'the first one' })).toBe(null);
    expect(touchOfTool('mcp__kanban__move_card', 'not json')).toBe(null);
  });

  it('Claude Code and Codex: the connector call is found in their logs', async () => {
    const dir = join(claudeDir(), `${encoded(root)}-alpha`);
    const tool = { type: 'tool_use', name: 'mcp__kanban__move_card', input: { card: 'K-001', stage: 'build' } };
    writeFileSync(join(dir, 'sess-9.jsonl'), jsonl([{ type: 'assistant', cwd: join(root, 'alpha'), timestamp: '2026-11-23T10:00:00.000Z', message: { id: 'c1', model: 'm', content: [tool], usage: usage(1, 0, 0, 1) } }]));
    const log = claudeLogs(claudeDir(), root).find((l) => l.path.endsWith('sess-9.jsonl'));
    expect((await readClaudeSession(log!))?.events).toContainEqual({ at: '2026-11-23T10:00:00.000Z', kind: 'touch', tenant: '', card: 'K-001' });
    // Codex runs connector calls from a script of its own, and reports each one in an event.
    const call = { type: 'item_completed', item: { type: 'McpToolCall', server: 'kanban', tool: 'move_card', arguments: { card: 'K-002', stage: 'verify' } } };
    const path = join(logs, 'codex', '2026', '11', '22', 'rollout-2026-11-22T12-00-00-cx3.jsonl');
    writeFileSync(path, jsonl([...codexLines('cx-3', true), { timestamp: '2026-11-22T10:00:06.000Z', type: 'event_msg', payload: call }]));
    expect(readCodexSession({ path, fingerprint: '' })?.events).toContainEqual({ at: '2026-11-22T10:00:06.000Z', kind: 'touch', tenant: '', card: 'K-002' });
  });

  it('opencode: a subagent joins the root session, the recorded cost is taken as is', async () => {
    if (!sources.opencodeDb) return;
    const [t] = await readOpencode(sources.opencodeDb);
    expect(t.session).toBe('ses_root');
    expect(t.billing_hint).toBe('api');
    expect(t.events.map((e) => e.kind)).toEqual(['usage', 'touch']);
    const u = t.events[0];
    expect(u.kind === 'usage' && [u.model, u.cost_usd, u.tokens.output]).toEqual(['deepseek-v4-pro', 0.5, 15]);
  });

  it('the session folder is the first step of the path inside the projects root', () => {
    expect(folderOf(root, join(root, 'shop', 'backend'))).toBe('shop');
    expect(folderOf(root, root)).toBe('');
    expect(folderOf(root, join(base, 'elsewhere'))).toBe('');
    expect(folderOf(root, '')).toBe('');
  });
});

describe('collecting into the project ledgers', () => {
  it('writes a ledger only for a project with a board; splits by card; collecting again changes nothing', async () => {
    const store = new Store(root);
    const first = await collectUsage(store, { sources, cachePath });
    expect(first.sources.map((s) => s.error)).toEqual(sources.opencodeDb ? [null, null, null] : [null, null]);
    expect(first.tenants).toEqual([{ name: 'alpha', sessions: sources.opencodeDb ? 5 : 4, written: true, error: null }]);
    expect(existsSync(join(root, 'beta', 'board'))).toBe(false);

    const l = ledgerOf('alpha');
    const s1 = partsOf(l, 'claude-code:sess-1');
    expect(s1.map((p) => [p.card, p.model, totalTokens(p.tokens)]).sort()).toEqual([
      ['K-002', 'claude-haiku-5-5', 70],
      ['K-002', 'claude-opus-5-5', 1117],
      ['K-002', 'claude-opus-5-5-fast', 2004],
    ]);
    expect(partsOf(l, 'claude-code:sess-2')).toEqual([{ card: null, model: 'claude-opus-5-5', messages: 1, tokens: expect.any(Object), cost_usd: null }]);
    expect(l.sessions.some((s) => s.key === 'claude-code:sess-3')).toBe(false);
    expect(partsOf(l, 'codex:cx-1')).toEqual([{ card: 'K-001', model: 'gpt-6-astra', messages: 2, tokens: expect.any(Object), cost_usd: null }]);
    expect(l.sessions.find((s) => s.key === 'codex:cx-1')).toMatchObject({ folder: 'alpha', billing_hint: 'subscription' });
    if (sources.opencodeDb) expect(partsOf(l, 'opencode:ses_root')).toEqual([expect.objectContaining({ card: 'K-001', cost_usd: 0.5 })]);
    // Newest first.
    expect(l.sessions.map((s) => s.started_at)).toEqual([...l.sessions.map((s) => s.started_at)].sort().reverse());

    const again = await collectUsage(store, { sources, cachePath });
    expect(again.tenants[0].written).toBe(false);
    expect(again.sources.find((s) => s.harness === 'claude-code')?.read).toBe(0);
    expect(ledgerOf('alpha')).toEqual(l);
  });

  it('work after a return says so, to the minute, and a return made later is seen without reading the logs again', async () => {
    const store = new Store(root);
    const cwd = join(root, 'alpha');
    const answer = (id: string, at: string, output: number) => ({ type: 'assistant', cwd, timestamp: at, message: { id, model: 'claude-opus-5-5', content: [{ type: 'tool_use', input: { command: `curl ${API}/alpha/cards/K-001` } }], usage: usage(0, 0, 0, output) } });
    writeFileSync(join(claudeDir(), `${encoded(root)}-alpha`, 'sess-9.jsonl'), jsonl([answer('r1', '2026-11-24T10:05:00.000Z', 1), answer('r2', '2026-11-24T10:41:30.000Z', 2), answer('r3', '2026-11-24T10:59:00.000Z', 4)]));
    const mine = () => partsOf(ledgerOf('alpha'), 'claude-code:sess-9').map((p) => [p.card, p.returned, p.tokens.output]);
    await collectUsage(store, { sources, cachePath });
    expect(mine()).toEqual([['K-001', undefined, 7]]);

    const path = join(root, 'alpha', 'board', 'tasks.json');
    const back = (at: string) => {
      const b = JSON.parse(readFileSync(path, 'utf8'));
      b.cards[0].history.push({ at, from: 'verify', to: 'build', reason: 'Redo' });
      writeFileSync(path, JSON.stringify(b));
    };
    back('2026-11-24T13:41:00+03:00');
    const later = await collectUsage(store, { sources, cachePath });
    expect(later.sources.find((s) => s.harness === 'claude-code')?.read).toBe(0);
    expect(mine()).toEqual([['K-001', undefined, 1], ['K-001', 1, 6]]);
    back('2026-11-24T13:50:00+03:00');
    await collectUsage(store, { sources, cachePath });
    expect(mine()).toEqual([['K-001', undefined, 1], ['K-001', 1, 2], ['K-001', 2, 4]]);
  });

  it('a deleted log does not erase its session from the ledger; a changed one replaces it and does not add up', async () => {
    const store = new Store(root);
    await collectUsage(store, { sources, cachePath });
    rmSync(join(claudeDir(), `${encoded(root)}-alpha`, 'sess-2.jsonl'));
    const codexPlain = join(logs, 'codex', '2026', '11', '22', 'rollout-2026-11-22T11-00-00-cx2.jsonl');
    const lines = codexLines('cx-2', false);
    lines.push({ timestamp: '2026-11-22T10:00:06.000Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: 4000, cached_input_tokens: 2000, output_tokens: 150 } }, rate_limits: null } });
    writeFileSync(codexPlain, jsonl(lines));
    const r = await collectUsage(store, { sources, cachePath });
    expect(r.tenants[0].written).toBe(true);
    const l = ledgerOf('alpha');
    expect(l.sessions.some((s) => s.key === 'claude-code:sess-2')).toBe(true);
    const cx2 = partsOf(l, 'codex:cx-2');
    expect(cx2).toHaveLength(1);
    expect(cx2[0].messages).toBe(3);
    expect(cx2[0].tokens.input).toBe(400 + 600 + 1000);
  });

  it('the ledger passes the JSON Schema from docs/', async () => {
    await collectUsage(new Store(root), { sources, cachePath });
    const schema = JSON.parse(readFileSync(join(__dirname, '..', 'docs', 'usage.schema.json'), 'utf8'));
    const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
    expect(validate(ledgerOf('alpha'))).toBe(true);
    expect(validate.errors ?? []).toEqual([]);
  });

  it('a continued session that begins with a copy of the earlier one is not counted twice, whatever happens to the logs', async () => {
    const store = new Store(root);
    const dir = join(claudeDir(), `${encoded(root)}-alpha`);
    const cwd = join(root, 'alpha');
    const collect = () => collectUsage(store, { sources: { claudeProjectsDir: claudeDir(), codexSessionsDir: null, opencodeDb: null }, cachePath });
    const spent = () => ledgerOf('alpha').sessions.flatMap((s) => s.parts).reduce((n, p) => n + totalTokens(p.tokens), 0);
    await collect();
    const before = spent();
    const copy = readFileSync(join(dir, 'sess-1.jsonl'), 'utf8');
    writeFileSync(join(dir, 'sess-9.jsonl'), copy);
    await collect();
    expect(spent()).toBe(before);
    const more = { type: 'assistant', cwd, timestamp: '2026-11-22T09:00:00.000Z', message: { id: 'm9', model: 'claude-opus-5-5', content: [], usage: usage(1000, 0, 0, 0) } };
    writeFileSync(join(dir, 'sess-9.jsonl'), copy + jsonl([more]));
    await collect();
    expect(spent()).toBe(before + 1000);
    // Claude Code cleans up old logs: the answers stay counted where they were.
    rmSync(join(dir, 'sess-1.jsonl'));
    writeFileSync(join(dir, 'sess-9.jsonl'), copy + jsonl([more, { ...more, message: { ...more.message, id: 'm10' } }]));
    await collect();
    expect(spent()).toBe(before + 2000);
    // Without the cache both logs are read again, in one run.
    writeFileSync(join(dir, 'sess-1.jsonl'), copy);
    rmSync(cachePath);
    await collect();
    expect(spent()).toBe(before + 2000);
  });

  it('Codex: after the counter starts again, the last answer is taken as it is', () => {
    const dir = join(logs, 'codex', 'reset');
    mkdirSync(dir, { recursive: true });
    const count = (at: string, input: number, output: number, last: [number, number]) => ({ timestamp: at, type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, output_tokens: output }, last_token_usage: { input_tokens: last[0], output_tokens: last[1] } } } });
    writeFileSync(join(dir, 'rollout-reset.jsonl'), jsonl([count('1', 1000, 100, [1000, 100]), count('2', 300, 20, [40, 7])]));
    const events = readCodexSession(codexLogs(dir)[0]!)?.events ?? [];
    expect(events.map((e) => (e.kind === 'usage' ? totalTokens(e.tokens) : 0))).toEqual([1100, 47]);
  });

  it('Claude Code: cache writes of an old log, without the split by time, are the short ones', async () => {
    const dir = join(claudeDir(), `${encoded(root)}-alpha`);
    const old = { input_tokens: 1, cache_creation_input_tokens: 500, cache_read_input_tokens: 0, output_tokens: 1 };
    writeFileSync(join(dir, 'sess-old.jsonl'), jsonl([{ type: 'assistant', cwd: join(root, 'alpha'), timestamp: '2026-11-20T10:00:00.000Z', message: { id: 'old', model: 'claude-opus-5-5', content: [], usage: old } }]));
    const trace = await readClaudeSession(claudeLogs(claudeDir(), root).find((l) => l.path.endsWith('sess-old.jsonl'))!);
    expect(trace?.events[0]).toMatchObject({ tokens: { cache_write_5m: 500, cache_write_1h: 0 } });
  });

  it('a forked Codex session keeps its own number', () => {
    const dir = join(logs, 'codex', 'fork');
    mkdirSync(dir, { recursive: true });
    const [meta, ...rest] = codexLines('cx-parent', true);
    writeFileSync(join(dir, 'rollout-fork.jsonl'), jsonl([{ ...meta, payload: { id: 'cx-fork', cwd: join(root, 'alpha'), forked_from_id: 'cx-parent' } }, meta, ...rest]));
    const log = codexLogs(dir)[0]!;
    expect(readCodexSession(log)?.session).toBe('cx-fork');
  });

  it('a card address in a text that an agent writes to a file is not work on that card', async () => {
    const dir = join(claudeDir(), `${encoded(root)}-alpha`);
    const call = (id: string, name: string, input: unknown) => ({ type: 'assistant', cwd: join(root, 'alpha'), timestamp: `2026-11-20T10:00:0${id}.000Z`, message: { id: `t${id}`, model: 'claude-opus-5-5', content: [{ type: 'tool_use', name, input }], usage: usage(1, 0, 0, 1) } });
    writeFileSync(join(dir, 'sess-7.jsonl'), jsonl([call('1', 'Write', { content: `${API}/alpha/cards/K-001` }), call('2', 'Bash', { command: `curl ${API}/alpha/cards/K-002/move` })]));
    const trace = await readClaudeSession(claudeLogs(claudeDir(), root).find((l) => l.path.endsWith('sess-7.jsonl'))!);
    expect(trace?.events.flatMap((e) => (e.kind === 'touch' ? [e.card] : []))).toEqual(['K-002']);
  });

  it('a damaged ledger is not overwritten, and the collector says so', async () => {
    writeFileSync(join(root, 'alpha', 'board', 'usage.json'), '{ broken');
    const r = await collectUsage(new Store(root), { sources, cachePath });
    expect(r.tenants[0].written).toBe(false);
    expect(r.tenants[0].error).toContain('is not valid JSON');
    expect(readFileSync(join(root, 'alpha', 'board', 'usage.json'), 'utf8')).toBe('{ broken');
  });
});

describe('the economics API', () => {
  let server: Server;
  let port: number;
  // The tests read many shapes; the API contract itself is checked by contract.test.ts.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = (method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> =>
    new Promise((resolve, reject) => {
      const data = body === undefined ? undefined : JSON.stringify(body);
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method,
          path,
          headers: { Host: `127.0.0.1:${port}`, ...(data === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }) },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }));
        },
      );
      req.on('error', reject);
      req.end(data);
    });

  beforeEach(async () => {
    // The published example prices, with Claude Code on a subscription: the test checks that a subscription pays 0.
    const config = JSON.parse(readFileSync(join(__dirname, '..', 'config', 'economics.example.json'), 'utf8'));
    const economicsConfig = join(base, 'economics.json');
    writeFileSync(economicsConfig, JSON.stringify({ ...config, billing_rules: [{ harness: 'claude-code', billing: 'subscription' }, { billing: 'auto' }] }));
    server = createServer(createApiHandler(new Store(root), { economicsConfig, usage: { sources, cachePath } }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it('collecting, the report by card, the estimate on a card', async () => {
    const before = await call('GET', '/api/tenants/alpha/economics');
    expect(before.status).toBe(200);
    expect(before.data.report.total.sessions).toBe(0);

    const collected = await call('POST', '/api/usage/collect', {});
    expect(collected.status).toBe(200);
    expect(collected.data.collected.tenants[0]).toMatchObject({ name: 'alpha', written: true });

    const { data } = await call('GET', '/api/tenants/alpha/economics');
    const k2 = data.report.cards.find((c: { id: string }) => c.id === 'K-002');
    expect(k2.actual.sessions).toBe(1);
    expect(k2.actual.paid_usd).toBe(0);
    expect(k2.actual.api_usd).toBeGreaterThan(0);
    expect(data.report.unattributed.sessions).toBe(1);

    const patched = await call('PATCH', '/api/tenants/alpha/cards/K-001', { patch: { estimate_tokens: 40_000_000 } });
    expect(patched.status).toBe(200);
    expect(patched.data.card.estimate_tokens).toBe(40_000_000);
    const after = await call('GET', '/api/tenants/alpha/economics');
    const k1 = after.data.report.cards.find((c: { id: string }) => c.id === 'K-001');
    expect(k1.forecast.length).toBe(after.data.report.config.agents.length);
    expect(k1.forecast.every((f: { basis: string }) => f.basis === 'manual')).toBe(true);

    // The server gives the card its forecast when the work starts.
    await call('PATCH', '/api/tenants/alpha/cards/K-001', { patch: { criteria: ['ok'] } });
    const moved = await call('POST', '/api/tenants/alpha/cards/K-001/move', { stage: 'build', before_id: null });
    expect(moved.data.card.forecast).toMatchObject({ basis: 'manual', tokens: { about: 40_000_000 } });

    const bad = await call('PATCH', '/api/tenants/alpha/cards/K-001', { patch: { estimate_tokens: 'a lot' } });
    expect(bad.status).toBe(422);
    expect(bad.data.error.code).toBe('invalid_estimate');
  });

  it('prices and agents have their own address; an unknown project is a 404', async () => {
    const { status, data } = await call('GET', '/api/economics');
    expect(status).toBe(200);
    expect(data.config.agents.length).toBeGreaterThan(0);
    expect(data.config).not.toHaveProperty('notes');
    expect((await call('GET', '/api/tenants/nope/economics')).status).toBe(404);
  });
});

// What went through a gateway to the models, for a board on a server: everything once, in the right project, and no names.
// The rows are those LiteLLM 1.114.2 wrote about the real Claude Code 2.1.358, Codex 0.180.0 and opencode 1.18.34, with a made-up provider behind it.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { firstHour, gatewayAt, placeAll, portionOf, printOf, readGateway, tryGateway } from '../server/usage/gateway';
import type { Gateway, Portion } from '../server/usage/gateway';
import { fingerprint } from '../server/usage/send';

const NOW = Date.parse('2026-12-24T17:40:00Z');
const row = (more: object = {}, meta: object = {}) => ({
  request_id: 'msg_1', startTime: '2026-12-24T09:37:36.575+00:00', status: 'success', spend: 0.0228, model: 'anthropic/claude-sonnet-4-5', model_group: 'claude-sonnet-4-5', custom_llm_provider: 'anthropic',
  cache_hit: 'False', session_id: 'a019a651-39f8-416c-a39f-3123316c50ae', request_tags: ['User-Agent: claude-cli', 'User-Agent: claude-cli/2.1.358 (external, sdk-cli)'],
  metadata: {
    user_agent: 'claude-cli/2.1.358 (external, sdk-cli)', user_api_key_user_email: 'Anna@example.com', user_api_key_team_alias: 'Shop team', user_api_key_alias: 'anna-key', used_client_oauth_token: false,
    usage_object: { prompt_tokens: 23100, completion_tokens: 50, cache_read_input_tokens: 20000, cache_creation_input_tokens: 3000, prompt_tokens_details: { cached_tokens: 20000, cache_creation_tokens: 3000, cache_creation_token_details: { ephemeral_1h_input_tokens: 2000, ephemeral_5m_input_tokens: 1000 } } },
    ...meta,
  },
  ...more,
});
const openai = { model: 'openai/gpt-5.3-codex', model_group: 'gpt-5.3-codex', custom_llm_provider: 'openai', spend: 0.00119, cache_hit: 'None' };
const openaiUsage = { usage_object: { prompt_tokens: 1000, completion_tokens: 50, prompt_tokens_details: { cached_tokens: 800 } } };
const portion = (more: object = {}, meta: object = {}): Portion => portionOf(row(more, meta)) as Portion;
const place = (portions: Portion[], more: Partial<Gateway> = {}, teams: Record<string, string> = {}) => placeAll(portions, { map: {}, rest: null, ...more }, ['shop', 'Интернет магазин', 'site'], teams);
const where = (portions: Portion[], more?: Partial<Gateway>, teams?: Record<string, string>) => place(portions, more, teams).sessions.flatMap((s) => s.hours.map((h) => h.project));

describe('a request', () => {
  it('has the same tokens as in the log of the agent, whoever the provider is', () => {
    const { tokens, model, harness, cost_usd, paid, hour } = portion();
    expect(tokens).toEqual({ input: 100, cache_write_5m: 1000, cache_write_1h: 2000, cache_read: 20000, output: 50 });
    expect([model, harness, cost_usd, paid, hour]).toEqual(['claude-sonnet-4-5', 'claude-code', 0.0228, 'api', '2026-12-24T09:00:00Z']);
    const codex = portion(openai, { ...openaiUsage, user_agent: 'codex_exec/0.180.0 (Windows 10.0.26300; x86_64) WindowsTerminal (codex_exec; 0.180.0)' });
    expect([codex.tokens, codex.model, codex.harness]).toEqual([{ input: 200, cache_write_5m: 0, cache_write_1h: 0, cache_read: 800, output: 50 }, 'gpt-5.3-codex', 'codex']);
    expect(portion({}, { user_agent: 'opencode/1.18.34 ai-sdk/provider-utils/4.0.23 runtime/bun/1.3.14' }).harness).toBe('opencode');
    expect(portion({}, { user_agent: 'python-httpx/0.28' }).harness).toBe('litellm');
    expect(portion({ model: 'mistralai/x', custom_llm_provider: 'openrouter' }).model).toBe('mistralai/x');
  });

  it('by subscription costs what the board counts, not what the gateway would take', () => {
    expect(portion({}, { used_client_oauth_token: true })).toMatchObject({ paid: 'subscription', cost_usd: null });
    expect(portion({ spend: 0 }).cost_usd).toBeNull(); // a model without a price there
  });

  it('that failed, or was answered from the cache of the gateway, is no spend', () => {
    expect(portionOf(row({ status: 'failure', prompt_tokens: 0, completion_tokens: 0 }, { usage_object: null }))).toBeNull();
    expect(portionOf(row({ cache_hit: 'True' }))).toBeNull();
    expect(portionOf({})).toBeNull();
  });

  it('names a card only as a card', () => {
    const card = (x: string) => portion({ request_tags: [`card:${x}`] }).card;
    expect(['K-012', 'K-000', 'pay for it'].map(card)).toEqual(['K-012', null, null]);
  });
});

describe('a project', () => {
  it('is named by the tag, by the person who connected it, by a team or a key called like it, or by the team on the board', () => {
    const lost = portion({}, { user_api_key_team_alias: 'marketing', user_api_key_alias: 'x' });
    expect(where([portion({ request_tags: ['project:site'] })], { map: { 'Shop team': 'shop' } })).toEqual(['site']);
    expect(where([lost], { map: { Marketing: 'site' }, rest: 'shop' })).toEqual(['site']);
    expect(where([portion({}, { user_api_key_team_alias: 'интернет-магазин' })])).toEqual(['Интернет магазин']);
    expect(where([portion({}, { user_api_key_team_alias: null, user_api_key_alias: 'Shop' })])).toEqual(['shop']);
    expect(where([portion()], {}, { 'shop team': 'shop' })).toEqual(['shop']);
    expect(where([lost], { rest: 'shop' })).toEqual(['shop']);
  });

  it('that is not known is said aloud, and only its tokens are sent, without a name', () => {
    const { sessions, homeless } = place([portion(), portion({ request_tags: ['project:secret'] })]);
    expect(sessions).toMatchObject([{ hours: [], paid: null, unplaced: [{ day: '2026-12-24', tokens: 2 * 23150 }] }]);
    expect(JSON.stringify(sessions)).not.toMatch(/secret|Shop team|anna-key/);
    expect([...homeless]).toEqual([['Shop team', { tokens: 2 * 23150, cost_usd: 0.0456 }]]);
    expect(where([portion()], { rest: 'no such project' })).toEqual([]);
  });
});

describe('what goes to the server', () => {
  it('has the fingerprint the computer gives the same session, so it is known there', () => {
    const keys = (agent: string, session: string | null) => place([portion({ session_id: session, request_tags: ['project:shop'] }, { user_agent: agent })]).sessions[0].key;
    expect(keys('claude-cli/2', 's1')).toBe(fingerprint('claude-code:s1'));
    expect(keys('codex_cli_rs/0.180.0', 's2')).toBe(fingerprint('codex:s2'));
    expect(keys('opencode/1', 'ses_3')).toBe(fingerprint('opencode:ses_3'));
    expect(keys('python-httpx/0.28', 's4')).toMatch(/^litellm:[0-9a-f]{32}$/);
    expect(keys('claude-cli/2', null)).toMatch(/^litellm:[0-9a-f]{32}$/);
  });

  it('is put together by the hour, and says no names', () => {
    const { sessions } = place([portion(), portion(), portion({ startTime: '2026-12-24T10:00:00Z' })], { rest: 'shop' });
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ harness: 'claude-code', paid: 'api', person: printOf('anna@example.com') });
    expect(sessions[0].hours.map((h) => [h.hour, h.messages, h.tokens, h.cost_usd])).toEqual([['2026-12-24T09:00:00Z', 2, [200, 2000, 4000, 40000, 100], 0.0456], ['2026-12-24T10:00:00Z', 1, [100, 1000, 2000, 20000, 50], 0.0228]]);
    expect(JSON.stringify(sessions)).not.toMatch(/anna|team|a019a651/i);
  });
});

describe('the gateway itself', () => {
  let folder: string;
  let server: Server;
  let rows: { request_id: string; startTime: string }[];
  let asked: string[];
  let most: number;
  let gateway: Gateway;
  const cache = () => join(folder, 'read.json');
  const read = (now = NOW) => readGateway(gateway, now, cache(), (path, data) => writeFileSync(path, JSON.stringify(data)));
  const requests = (list: readonly Portion[]) => list.reduce((n, p) => n + p.messages, 0);
  beforeEach(async () => {
    folder = mkdtempSync(join(tmpdir(), 'gateway-'));
    [rows, asked, most] = [[], [], 1000];
    server = createServer((req, res) => {
      const url = new URL(req.url ?? '', 'http://x');
      const said = (status: number, body: object) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (req.headers.authorization !== 'Bearer reader') return said(403, { error: 'no' });
      const q = (name: string) => url.searchParams.get(name) ?? '';
      const [from, to] = ['start_date', 'end_date'].map((x) => Date.parse(`${q(x).replace(' ', 'T')}Z`));
      asked.push(q('start_date'));
      const size = Math.min(Number(q('page_size')), most);
      const all = rows.filter((r) => Date.parse(r.startTime) >= from && Date.parse(r.startTime) <= to).sort((a, b) => (a.startTime < b.startTime ? -1 : 1));
      said(200, { data: all.slice((Number(q('page')) - 1) * size, Number(q('page')) * size), page_size: size });
    });
    await new Promise<void>((go) => server.listen(0, '127.0.0.1', go));
    gateway = { address: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, token: 'reader', since: firstHour(NOW), map: {}, rest: null };
  });
  afterEach(async () => {
    await new Promise((go) => server.close(go));
    rmSync(folder, { recursive: true, force: true });
  });

  it('is read to the last page, also when it gives fewer rows than it was asked for', async () => {
    most = 7;
    rows = Array.from({ length: 40 }, (_, i) => row({ request_id: `r${i}`, startTime: new Date(NOW - i * 3 * 3_600_000).toISOString() }));
    expect(requests(await read())).toBe(40);
  });

  it('is not read twice, and an answer that came late is not lost', async () => {
    rows = [row({ request_id: 'old', startTime: '2026-12-20T00:00:00Z' }), row({ request_id: 'new', startTime: '2026-12-24T17:30:00Z' })]; // midnight is the edge of two readings
    expect(requests(await read())).toBe(2);
    asked = [];
    rows.push(row({ request_id: 'late', startTime: '2026-12-24T16:59:00Z' }));
    expect(requests(await read(NOW + 60_000))).toBe(3);
    expect(asked).toEqual(['2026-12-24 14:00:00']);
    expect(requests(await read(NOW + 86_400_000))).toBe(3);
    expect(readFileSync(cache(), 'utf8')).not.toMatch(/example\.com/i);
  });

  it('goes on from the day where it broke off', async () => {
    rows = [row({ request_id: 'a', startTime: '2026-10-01T00:00:00Z' })];
    const { address } = gateway;
    gateway = { ...gateway, address: 'http://127.0.0.1:1' };
    await expect(read()).rejects.toThrow('No connection');
    expect(existsSync(cache())).toBe(false);
    gateway = { ...gateway, address };
    expect(requests(await read())).toBe(1);
  });

  it('says what is wrong with the key before anything is connected', async () => {
    await expect(tryGateway(gateway, NOW)).resolves.toBeUndefined();
    await expect(tryGateway({ ...gateway, token: 'other' }, NOW)).rejects.toThrow('proxy_admin_viewer');
  });

  it('gets its key over HTTPS or inside one own network, and nowhere else', () => {
    expect(['litellm.example.com/proxy/', 'http://litellm:4000', 'http://10.1.2.3:4000', 'http://gate.internal', 'http://localhost:4000'].map(gatewayAt)).toEqual(['https://litellm.example.com/proxy', 'http://litellm:4000', 'http://10.1.2.3:4000', 'http://gate.internal', 'http://localhost:4000']);
    for (const bad of ['http://litellm.example.com', 'http://8.8.8.8:4000', 'http://10.evil.example', 'ftp://litellm', 'http://']) expect(() => gatewayAt(bad), bad).toThrow();
  });
});

// The command `costs`, as a person types it: what it keeps between two connections, and what it shows without telling the server.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { costs } from '../server/usage/command';

const place = vi.hoisted(() => ({ logs: '' }));
// Neither the hourly task nor the logs of the person who runs the tests.
vi.mock('../server/usage/schedule.ts', () => ({ everyHour: () => null, notAnyMore: () => undefined, renew: () => false }));
vi.mock('../server/usage/sources.ts', async (real) => ({ ...(await real<typeof import('../server/usage/sources')>()), defaultSources: () => ({ claudeProjectsDir: place.logs, codexSessionsDir: null, opencodeDb: null }) }));

let [home, server, at]: [string, Server, string] = ['', createServer(), ''];
let asked: string[] = [];
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'costs-'));
  place.logs = join(home, 'claude');
  mkdirSync(place.logs);
  asked = [];
  server = createServer((req, res) => {
    asked.push(`${req.method} ${(req.url ?? '').split('?')[0]}`);
    const answer = req.url === '/costs/connect' ? { key: `key-${asked.length}`, organisation: 'Demo' } : req.url === '/costs/projects' ? { projects: ['shop', 'other'] } : { data: [], total: 0, total_pages: 1 };
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(answer));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  vi.stubEnv('KANBAN_HOME', home);
  vi.stubEnv('LITELLM_KEY', 'sk-trial');
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await new Promise((done) => server.close(done));
  rmSync(home, { recursive: true, force: true });
});
const kept = (file: string) => JSON.parse(readFileSync(join(home, 'config', file), 'utf8'));
const run = async (...argv: string[]): Promise<string> => {
  const said = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await costs([...argv, '--dry'], 'board');
  return said.mock.calls.flat().join('\n');
};

it('keeps with a new key what was said before about the gateway', async () => {
  await run(at, 'omo_g_one', '--litellm', at, '--map', 'back=shop', '--rest', 'other');
  const before = kept('gateway.json');
  expect(before.gateway).toMatchObject({ map: { back: 'shop' }, rest: 'other' });
  writeFileSync(join(home, 'config', 'gateway.json'), JSON.stringify({ ...before, gateway: { ...before.gateway, since: '2026-11-01T00:00:00.000Z' } }));
  await run(at, 'omo_g_two', '--litellm', at);
  const after = kept('gateway.json');
  expect(after.key).not.toBe(before.key);
  expect(after.gateway).toMatchObject({ map: { back: 'shop' }, rest: 'other', since: '2026-11-01T00:00:00.000Z' });
});

it('keeps with a new key where the local boards have moved', async () => {
  mkdirSync(join(home, 'config'));
  writeFileSync(join(home, 'config', 'costs.json'), JSON.stringify({ server: at, organisation: 'Demo', key: 'old', moved: { [home]: 'shop' } }));
  await run(at, 'one');
  expect(kept('costs.json')).toMatchObject({ key: 'key-1', moved: { [home]: 'shop' } });
});

it('shows the folders outside the projects, and sends nothing', async () => {
  await run(at, 'one');
  mkdirSync(join(place.logs, 'x'));
  writeFileSync(join(place.logs, 'x', 's.jsonl'), JSON.stringify({ type: 'assistant', cwd: join(home, 'letters'), timestamp: '2026-12-24T10:00:00.000Z', message: { id: '1', model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: 5 }, content: [] } }));
  asked = [];
  const said = vi.spyOn(console, 'log').mockImplementation(() => undefined);
  await costs(['--outside'], 'board');
  expect(said.mock.calls.flat().join('\n')).toContain(`${join(home, 'letters')}  tokens 15, sessions 1, Claude Code, last 2026-12-24`);
  expect(asked).toEqual(['GET /costs/projects']);
});

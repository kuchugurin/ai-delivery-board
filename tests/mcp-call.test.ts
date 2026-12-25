// The number a client gives to a call reaches the board: by it a server ties the spend an agent tells of to a card.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Caller } from '../server/desk';
import { converse } from '../server/mcp';

describe('the number of a call', () => {
  const callers: Caller[] = [];
  let at = '';
  const server = createServer((req, res) => void converse(req, res, 'shop', async (caller) => (callers.push(caller), { text: '{}', isError: false })));
  const call = async (meta?: unknown) => {
    const params = { name: 'take_card', arguments: { card: 'K-001' }, ...(meta === undefined ? {} : { _meta: meta }) };
    const res = await fetch(at, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params }) });
    expect(res.status).toBe(200);
    return callers.at(-1)?.call;
  };
  beforeAll(async () => {
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    at = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
  });
  beforeEach(() => void (callers.length = 0));
  afterAll(() => void server.close());

  it('comes from Claude Code with the call', async () => {
    expect(await call({ 'claudecode/toolUseId': 'toolu_01AbC' })).toBe('toolu_01AbC');
  });

  it('is nothing when nobody has given it, and never breaks a call', async () => {
    for (const meta of [undefined, {}, { 'claudecode/toolUseId': 5 }, { 'claudecode/toolUseId': '' }, { 'claudecode/toolUseId': { a: 1 } }]) expect(await call(meta) ?? null).toBeNull();
    expect((await call({ 'claudecode/toolUseId': 'x'.repeat(5000) }))?.length).toBeLessThanOrEqual(80);
  });
});

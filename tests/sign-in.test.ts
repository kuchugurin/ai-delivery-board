// Signing in by a device and by a password, over real HTTP. The "device" here is a key pair that signs as WebAuthn says.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { SignInMethods } from '../server/sign-in';
import { Store } from '../server/store';
import { http, signedIn } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;
let codes: string[];
let clock: number;
let said: string[];
const file = () => join(root, 'sign-in.json');

const start = async () => {
  const s = signedIn(() => clock);
  [token, codes] = [s.token, s.codes];
  const signIn = new SignInMethods(file(), { now: () => clock, say: (what) => said.push(what) });
  server = createServer(createApiHandler(new Store(root), { projectList: join(root, 'list.json'), sessions: s.sessions, signIn }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
};
const stop = () => new Promise<void>((r) => server.close(() => r()));
beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-sign-in-'));
  mkdirSync(join(root, 'shop'));
  clock = Date.now();
  said = [];
  await start();
});
afterEach(async () => {
  await stop();
  rmSync(root, { recursive: true, force: true });
});

const origin = () => `http://localhost:${port}`;
const page = (method: string, path: string, body?: unknown, more: Record<string, string> = {}) => http(port, method, path, body, { Host: `localhost:${port}`, Origin: origin(), ...more });
const mine = (method: string, path: string, body?: unknown) => page(method, path, body, { 'X-Kanban-Session': token });
const enter = (proof: unknown) => page('POST', '/api/session', proof);
const challenge = async () => (await page('POST', '/api/sign-in/challenge', {})).data.challenge as string;

const KINDS = {
  es256: () => generateKeyPairSync('ec', { namedCurve: 'P-256' }),
  rs256: () => generateKeyPairSync('rsa', { modulusLength: 2048 }),
  ed25519: () => generateKeyPairSync('ed25519'),
};
type Bend = { origin?: string; type?: string; site?: string; flags?: number; count?: number; challenge?: string };
function device(kind: keyof typeof KINDS = 'es256') {
  const { publicKey, privateKey } = KINDS[kind]();
  const id = randomBytes(16);
  const parts = async (type: string, bend: Bend, tail: Buffer, flags: number) => {
    const client = Buffer.from(JSON.stringify({ type: bend.type ?? type, challenge: bend.challenge ?? (await challenge()), origin: bend.origin ?? origin(), crossOrigin: false }));
    const count = Buffer.alloc(4);
    count.writeUInt32BE(bend.count ?? 0);
    const head = Buffer.concat([createHash('sha256').update(bend.site ?? 'localhost').digest(), Buffer.from([bend.flags ?? flags]), count, tail]);
    return { client, head };
  };
  return {
    id: id.toString('base64url'),
    async made(bend: Bend = {}) {
      const { client, head } = await parts('webauthn.create', bend, Buffer.concat([Buffer.alloc(16), Buffer.from([0, id.length]), id]), 0x45);
      return { id: id.toString('base64url'), client_data: client.toString('base64url'), authenticator_data: head.toString('base64url'), public_key: publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') };
    },
    async answer(bend: Bend = {}) {
      const { client, head } = await parts('webauthn.get', bend, Buffer.alloc(0), 0x05);
      const signature = sign(kind === 'ed25519' ? null : 'sha256', Buffer.concat([head, createHash('sha256').update(client).digest()]), privateKey);
      return { id: id.toString('base64url'), client_data: client.toString('base64url'), authenticator_data: head.toString('base64url'), signature: signature.toString('base64url') };
    },
  };
}

describe('this device', () => {
  it.each(['es256', 'rs256', 'ed25519'] as const)('%s: added by a signed-in human, then opens a session, also after a restart', async (kind) => {
    const d = device(kind);
    expect((await mine('POST', '/api/sign-in/devices', await d.made())).data.devices.map((x: { id: string }) => x.id)).toEqual([d.id]);
    const r = await enter({ device: await d.answer() });
    expect([r.status, (await page('GET', '/api/session', undefined, { 'X-Kanban-Session': r.data.token })).data]).toEqual([200, { signed_in: true }]);
    await stop();
    await start();
    expect((await enter({ device: await d.answer() })).status).toBe(200);
    expect(said).toEqual(['a device is added']);
    await mine('DELETE', `/api/sign-in/devices/${d.id}`);
    expect((await enter({ device: await d.answer() })).status).toBe(401);
  });

  it.each<[string, Bend]>([
    ['for a page of another local server', { origin: 'http://localhost:3000' }],
    ['for another site', { site: 'example.com' }],
    ['without a PIN, a finger or a face', { flags: 0x01 }],
    ['made for adding, not for signing in', { type: 'webauthn.create' }],
    ['to a question nobody asked', { challenge: 'AAAA' }],
  ])('an answer %s is refused', async (_what, bend) => {
    const d = device();
    expect((await mine('POST', '/api/sign-in/devices', await d.made(bend.type ? { type: 'webauthn.get' } : bend))).status).toBe(401);
    await mine('POST', '/api/sign-in/devices', await d.made());
    expect((await enter({ device: await d.answer(bend) })).data.error.code).toBe('device_refused');
  });

  it('an answer works once and for five minutes; a foreign signature, a count that goes back and rubbish are refused', async () => {
    const d = device();
    await mine('POST', '/api/sign-in/devices', await d.made({ count: 1 }));
    const answer = await d.answer({ count: 5 });
    expect((await enter({ device: answer })).status).toBe(200);
    expect((await enter({ device: answer })).status).toBe(401);
    expect((await enter({ device: await d.answer({ count: 5 }) })).status).toBe(401);
    const late = await d.answer({ count: 9 });
    clock += 6 * 60_000;
    expect((await enter({ device: late })).status).toBe(401);
    expect((await enter({ device: { ...(await device().answer({ count: 9 })), id: d.id } })).status).toBe(401);
    for (const rubbish of [null, 'x', {}, { id: d.id }, { id: d.id, client_data: 'e30', authenticator_data: 'AAAA', signature: 'AAAA' }]) expect((await enter({ device: rubbish })).status).toBe(401);
    expect((await enter({ device: await d.answer({ count: 9 }) })).status).toBe(200);
  });
});

describe('a password', () => {
  const GOOD = 'correct horse battery';

  it('is set by a signed-in human, opens a session, and is not in the file', async () => {
    expect((await mine('PUT', '/api/sign-in/password', { password: 'short' })).data.error.code).toBe('invalid_password');
    expect((await mine('PUT', '/api/sign-in/password', { password: GOOD })).data).toEqual({ password: true, devices: [] });
    expect(readFileSync(file(), 'utf8')).not.toContain(GOOD);
    await stop();
    await start();
    expect((await enter({ password: GOOD })).status).toBe(200);
    expect((await enter({ password: `${GOOD}!` })).data.error.code).toBe('wrong_password');
    await mine('DELETE', '/api/sign-in/password');
    expect((await enter({ password: GOOD })).status).toBe(401);
    expect(said).toEqual(['a password is set', 'the password is removed']);
  });

  it('guesses, also sent together, stop after five, and only the password waits', async () => {
    await mine('PUT', '/api/sign-in/password', { password: GOOD });
    const d = device();
    await mine('POST', '/api/sign-in/devices', await d.made());
    const guesses = await Promise.all(Array.from({ length: 8 }, () => enter({ password: 'wrong wrong wrong' })));
    expect(guesses.map((r) => r.status).sort()).toEqual([401, 401, 401, 401, 401, 429, 429, 429]);
    expect((await enter({ password: GOOD })).status).toBe(429);
    expect((await enter({ device: await d.answer() })).status).toBe(200);
    expect((await enter({ code: codes.at(-1) })).status).toBe(200);
    clock += 61_000;
    expect((await enter({ password: GOOD })).status).toBe(200);
  });
});

describe('a way that is no longer trusted', () => {
  const [OLD, NEW] = ['the old leaked password', 'a new and better one'];
  const isIn = async (session: string) => (await page('GET', '/api/session', undefined, { 'X-Kanban-Session': session })).data.signed_in as boolean;

  it('changing the password ends the sessions opened with it, but not the one that changes it, nor those opened otherwise', async () => {
    await mine('PUT', '/api/sign-in/password', { password: OLD });
    const [thief, me] = [(await enter({ password: OLD })).data.token, (await enter({ password: OLD })).data.token];
    await page('PUT', '/api/sign-in/password', { password: NEW }, { 'X-Kanban-Session': me });
    expect([await isIn(thief), await isIn(me), await isIn(token)]).toEqual([false, true, true]);
    await mine('DELETE', '/api/sign-in/password');
    expect([await isIn(me), await isIn(token)]).toEqual([false, true]);
  });

  it('a removed device takes its sessions along', async () => {
    const [lost, kept] = [device(), device()];
    for (const d of [lost, kept]) await mine('POST', '/api/sign-in/devices', await d.made());
    const [a, b] = [(await enter({ device: await lost.answer() })).data.token, (await enter({ device: await kept.answer() })).data.token];
    await mine('DELETE', `/api/sign-in/devices/${lost.id}`);
    expect([await isIn(a), await isIn(b)]).toEqual([false, true]);
  });

  it('a check or a change that is still running does not bring a removed password back', async () => {
    await mine('PUT', '/api/sign-in/password', { password: OLD });
    const slow = [enter({ password: OLD }), mine('PUT', '/api/sign-in/password', { password: NEW })];
    await new Promise((r) => setTimeout(r, 40));
    await mine('DELETE', '/api/sign-in/password');
    expect((await Promise.all(slow)).map((r) => r.status)).toEqual([401, 409]);
    expect((await page('GET', '/api/sign-in')).data.password).toBe(false);
  });
});

describe('who may change the ways', () => {
  it('not a script and not a page nobody signed in on', async () => {
    const d = await device().made();
    for (const [method, path, body] of [['PUT', '/api/sign-in/password', { password: 'long enough password' }], ['DELETE', '/api/sign-in/password', undefined], ['POST', '/api/sign-in/devices', d], ['DELETE', '/api/sign-in/devices/x', undefined]] as const) {
      expect((await page(method, path, body)).status, path).toBe(401);
      expect((await http(port, method, path, body, { 'X-Kanban-Session': token })).status, path).toBe(403);
      expect((await http(port, method, path, body, { Origin: 'http://localhost:3000', 'X-Kanban-Session': token })).status, path).toBe(403);
    }
    expect((await http(port, 'POST', '/api/session', { password: 'x' })).status).toBe(403);
    expect(existsSync(file())).toBe(false);
  });

  it('a script cannot lock the human out: whatever it sends, the device lets them in', async () => {
    const d = device();
    await mine('POST', '/api/sign-in/devices', await d.made());
    await mine('PUT', '/api/sign-in/password', { password: 'long enough password' });
    const answer = await d.answer();
    for (let i = 0; i < 15; i++) await Promise.all(Array.from({ length: 20 }, challenge));
    for (let i = 0; i < 6; i++) await enter({ password: 'wrong wrong wrong' });
    for (let i = 0; i < 6; i++) await enter({ code: 'WRONG' });
    expect([(await enter({ password: 'long enough password' })).status, (await enter({ code: codes.at(-1) })).status]).toEqual([429, 429]);
    expect((await enter({ device: answer })).status).toBe(200);
  });

  it('a file that cannot be written does not keep the human out, and leaves no pieces', async () => {
    const d = device();
    await mine('POST', '/api/sign-in/devices', await d.made({ count: 1 }));
    rmSync(file());
    mkdirSync(file()); // a folder in its place: nobody can replace it, root included
    writeFileSync(join(file(), 'x'), '');
    expect((await enter({ device: await d.answer({ count: 2 }) })).status).toBe(200);
    expect((await enter({ device: await d.answer({ count: 2 }) })).status).toBe(401);
    expect(readdirSync(root).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });

  it('a damaged file leaves the code as the only way', async () => {
    for (const bad of ['{ torn', '[]', '{"password": {"salt": "a", "hash": "b"}, "devices": []}', '{"password": 1, "devices": [null, {"id": "a", "key": "AAAA", "count": 0, "added_at": "x"}]}']) {
      await stop();
      writeFileSync(file(), bad);
      await start();
      expect((await page('GET', '/api/sign-in')).data).toEqual({ password: false, devices: [] });
      expect((await enter({ code: codes.at(-1) })).status).toBe(200);
    }
  });
});

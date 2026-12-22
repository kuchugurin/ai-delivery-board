// The Vite server around the board: it serves the page, not the folder it stands in.
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import type { ViteDevServer } from 'vite';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

let server: ViteDevServer;
let base: string;
const projects = mkdtempSync(join(tmpdir(), 'kanban-serving-'));

beforeAll(async () => {
  vi.stubEnv('KANBAN_PROJECTS_ROOT', projects);
  vi.spyOn(console, 'log').mockImplementation(() => undefined); // the sign-in code
  server = await createServer({ server: { port: 0, strictPort: false, ws: false }, optimizeDeps: { noDiscovery: true }, logLevel: 'silent' });
  await server.listen();
  base = `http://127.0.0.1:${(server.httpServer?.address() as AddressInfo).port}`;
}, 40_000);
afterAll(async () => {
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(projects, { recursive: true, force: true });
});

it('serves the page and its sources', async () => {
  expect((await fetch(`${base}/`)).status).toBe(200);
  expect((await fetch(`${base}/src/main.tsx`)).status).toBe(200);
});

it('the page cannot be shown inside the page of another site', async () => {
  const { headers } = await fetch(`${base}/`);
  expect([headers.get('x-frame-options'), headers.get('content-security-policy')]).toEqual(['DENY', "frame-ancestors 'none'"]);
});

it('a page from another port of this computer gets no permission to read', async () => {
  for (const path of ['/api/tenants', '/mcp/x', '/src/main.tsx']) {
    const answer = await fetch(base + path, { headers: { Origin: 'http://localhost:3000' } });
    expect(answer.headers.get('access-control-allow-origin')).toBe(null);
  }
});

it.each(['/config/economics.example.json', '/config/economics.example.json?raw', '/package.json', '/server/session.ts', `/@fs/${process.cwd().replace(/\\/g, '/')}/package.json?raw`])(
  'does not serve %s',
  async (path) => {
    expect((await fetch(base + path)).status).toBe(403);
  },
);

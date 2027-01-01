// The board from the npm package: where the projects are, the page without Vite, and the demo. The whole way of a newcomer, with the package
// installed, is in scripts/check-package.mjs.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { firstProject } from '../src/app/firstProject';
import { localIso, validateBoard } from '../src/domain/board';
import type { Board } from '../src/domain/board';
import { forecastsOf } from '../src/domain/outlook';
import { dayOfMilestone, hasTimeline, partsOf, standingOf, stretchesOf } from '../src/domain/timeline';
import { makeDemo } from '../server/demo';
import { Stop, projectsRoot } from '../server/main';
import { createPage } from '../server/page';

const place = realpathSync.native(mkdtempSync(join(tmpdir(), 'kanban-start-')));
const userHome = join(place, 'user');
const work = join(place, 'work');
const shop = join(work, 'shop');
mkdirSync(join(shop, '.git'), { recursive: true });
mkdirSync(userHome);
afterAll(() => rmSync(place, { recursive: true, force: true }));

describe('the folder with the projects', () => {
  const choose = (more: Partial<Parameters<typeof projectsRoot>[0]>) => projectsRoot({ cwd: work, userHome, ...more });

  it('the first start remembers the folder it was made in', () => {
    expect(choose({})).toEqual({ root: work, remember: true });
  });
  it('inside a project it is the folder above', () => {
    expect(choose({ cwd: shop })).toEqual({ root: work, remember: true });
  });
  it('later the remembered folder is opened from anywhere', () => {
    expect(choose({ cwd: userHome, saved: work })).toEqual({ root: work, remember: false });
  });
  it('a folder named in the command wins and is remembered', () => {
    expect(choose({ cwd: place, given: 'work', env: userHome, saved: shop })).toEqual({ root: work, remember: true });
  });
  it('the variable wins over the remembered folder and does not replace it', () => {
    expect(choose({ env: work, saved: shop })).toEqual({ root: work, remember: false });
  });
  it.each([userHome, parse(place).root])('%s is not taken for a folder with projects', (cwd) => {
    expect(() => choose({ cwd })).toThrow(Stop);
  });
  it('the home folder is taken if it is named', () => {
    expect(choose({ given: userHome }).root).toBe(userHome);
  });
  it('a folder that is not there is named in the answer', () => {
    expect(() => choose({ given: 'nowhere' })).toThrow(join(work, 'nowhere'));
  });
});

describe('the page without Vite', () => {
  let server: Server;
  let base: string;
  beforeAll(async () => {
    const dist = join(place, 'dist');
    mkdirSync(join(dist, 'assets'), { recursive: true });
    writeFileSync(join(dist, 'index.html'), '<title>Board</title>');
    writeFileSync(join(dist, 'assets', 'index-1.js'), 'export {};');
    writeFileSync(join(dist, 'notes.txt'), 'not a part of the page');
    writeFileSync(join(place, 'secret.html'), 'secret');
    server = createServer(createPage(dist));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());

  it('the page is asked for again every time, its parts are kept', async () => {
    const page = await fetch(`${base}/?project=shop`);
    expect([page.status, page.headers.get('cache-control'), page.headers.get('content-type')]).toEqual([200, 'no-cache', 'text/html; charset=utf-8']);
    expect((await fetch(`${base}/assets/index-1.js`)).headers.get('cache-control')).toMatch(/immutable/);
  });
  it('it cannot be shown inside the page of another site, and runs and loads nothing but its own files', async () => {
    const { headers } = await fetch(`${base}/`);
    const policy = headers.get('content-security-policy')?.split('; ') ?? [];
    expect(headers.get('x-frame-options')).toBe('DENY');
    expect(policy).toEqual(expect.arrayContaining(["frame-ancestors 'none'", "default-src 'none'", "script-src 'self'", "connect-src 'self'"]));
    expect(policy.join()).not.toMatch(/unsafe|https?:|\*/);
  });
  it.each(['/..%2fsecret.html', '/%2e%2e/secret.html', '/..\\secret.html', '/notes.txt', '/assets/', '/nothing'])('%s is not served', async (path) => {
    expect((await fetch(base + path)).status).toBe(404);
  });
  it('it is read only', async () => {
    expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405);
  });
});

describe('the project that opens the first time', () => {
  const tenant = (name: string, cards: number, listed = true) => ({ name, cards, listed, has_board: cards > 0, begun: cards > 0, broken: false });
  it('has the most cards of those in the picker', () => {
    expect(firstProject({ tenants: [tenant('billing', 2), tenant('shop', 13), tenant('hidden', 50, false)] })).toBe('shop');
  });
  it('is nothing when the picker is empty', () => {
    expect(firstProject({ tenants: [tenant('hidden', 50, false)] })).toBe(null);
  });
});

describe('the demo', () => {
  const root = join(place, 'demo');
  const today = localIso(new Date()).slice(0, 10);
  let demo: Record<string, Board>;
  beforeAll(() => {
    makeDemo(root);
    demo = Object.fromEntries(['shop', 'billing'].map((name) => [name, JSON.parse(readFileSync(join(root, name, 'board', 'tasks.json'), 'utf8')) as Board]));
  });

  it('is two sound boards, and only one of them has dates', () => {
    expect(Object.values(demo).flatMap(validateBoard)).toEqual([]);
    expect(Object.values(demo).map(hasTimeline)).toEqual([true, false]);
  });
  it('has a milestone behind, one that waits for the human, and one ahead with a day told for it', () => {
    const { milestones } = demo.shop.timeline!;
    const parts = partsOf(demo.shop);
    expect(milestones.map((m) => standingOf(m, parts.get(m.id)))).toEqual(['reached', 'handed_over', 'going']);
    expect(milestones.map((m) => dayOfMilestone(m) > today)).toEqual([false, true, true]);
    const ahead = forecastsOf(demo.shop, today).get(milestones[2].id);
    expect(ahead).toMatchObject({ why: null, late: false });
    expect(ahead!.likely! > today && ahead!.likely! < milestones[2].due).toBe(true);
  });
  it('has a bar for every card that work has begun on, and nothing in it is older than the card', () => {
    const { cards, archive } = demo.shop;
    for (const c of [...cards, ...archive]) {
      if (c.milestone && c.stage !== 'inbox') expect(stretchesOf(c).length, c.id).toBeGreaterThan(0);
      const times = [c.created_at, ...c.history.map((h) => h.at)];
      expect([...times].sort(), c.id).toEqual(times);
    }
  });
});

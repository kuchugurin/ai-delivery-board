// The timeline at the doors of the board: the address of the page, the tools of an agent, the lines of the log.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { appendActivity, readActivity, timelineFacts } from '../server/activity';
import { Store } from '../server/store';
import { localIso } from '../src/domain/board';
import { dayPlus } from '../src/domain/timeline';
import { digest } from '../src/kanban/digest';
import { asHuman, http, signedIn } from './helpers';

let root: string;
let server: Server;
let port: number;
let token: string;
const today = () => localIso(new Date()).slice(0, 10);
const inDays = (n: number) => dayPlus(today(), n);

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'kanban-timeline-'));
  mkdirSync(join(root, 'shop'));
  const auth = signedIn();
  token = auth.token;
  server = createServer(createApiHandler(new Store(root), { projectList: join(root, 'projects.json'), sessions: auth.sessions }));
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as { port: number }).port;
});

afterEach(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(root, { recursive: true, force: true });
});

const human = (method: string, path: string, body?: unknown) => http(port, method, `/api/tenants/shop${path}`, body, asHuman(port, token));
const script = (method: string, path: string, body?: unknown) => http(port, method, `/api/tenants/shop${path}`, body, { 'X-Agent-Name': 'script' });
const change = (body: unknown) => human('POST', '/timeline', body);
const log = () => readFileSync(join(root, 'shop', 'board', 'activity.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
let n = 0;
async function tool(name: string, args: Record<string, unknown> = {}) {
  const { data } = await http(port, 'POST', '/mcp/shop', { jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } }, { 'X-Agent-Name': 'Claude Code' });
  const text: string = data.result.content[0].text;
  return data.result.isError ? { refused: text } : JSON.parse(text);
}
const card = async (title: string, more: Record<string, unknown> = {}) => (await tool('create_card', { title, criteria: ['It works'], ...more })).created;

describe('the page', () => {
  it('adds a milestone and gets the whole board back with it', async () => {
    await card('Pay by card');
    const { status, data } = await change({ do: 'add', title: 'Pilot for our own', due: inDays(10), cards: ['K-001'] });
    expect(status).toBe(200);
    expect(data.milestone).toMatchObject({ id: 'M-1', title: 'Pilot for our own', due: inDays(10) });
    expect(data.board.timeline.milestones).toHaveLength(1);
    expect(data.board.cards[0].milestone).toBe('M-1');
    expect(data).toHaveProperty('meta');
    expect(data).not.toHaveProperty('card');
  });

  it('the log names the milestone and what was sent, and none of the words', async () => {
    await card('Pay by card');
    await change({ do: 'add', title: 'Pilot for our own', due: inDays(10) });
    await change({ do: 'shift', moves: [{ id: 'M-1', from: inDays(10), to: inDays(12) }], cause: 'regulator', reason: 'New rules of payment' });
    const [, added, moved] = log();
    expect(added).toMatchObject({ actor: 'human', action: 'timeline_add', card: null, milestone: 'M-1', fields: ['title', 'due'], refused: null });
    expect(moved).toMatchObject({ action: 'timeline_shift', milestone: 'M-1', fields: ['moves', 'cause', 'reason'] });
    expect(JSON.stringify([added, moved])).not.toMatch(/Pilot|payment/);
    expect((await human('GET', '/activity')).data.activity).toMatchObject({ total: 3, broken_at: null });
  });

  it('every card that an act puts into a milestone or takes out of it has its own line, as if it was changed by itself', async () => {
    for (const title of ['a', 'b', 'c', 'd']) await card(title);
    await change({ do: 'add', title: 'Pilot', due: inDays(10), cards: ['K-001', 'K-002'] });
    await change({ do: 'edit', id: 'M-1', add: ['K-003'], take: ['K-001'] });
    await human('POST', '/cards/K-002/shelve', { shelf: 'trash', reason: 'Not needed' });
    await change({ do: 'edit', id: 'M-1', title: 'Pilot for our own' });
    await change({ do: 'remove', id: 'M-1' });
    const lines = log().slice(4).map((e) => [e.action, e.card, e.milestone ?? null, e.fields.join(), e.from, e.to]);
    expect(lines).toEqual([
      ['timeline_add', null, 'M-1', 'title,due,cards', null, null],
      ['update', 'K-001', 'M-1', 'milestone', 'inbox', 'inbox'],
      ['update', 'K-002', 'M-1', 'milestone', 'inbox', 'inbox'],
      ['timeline_edit', null, 'M-1', 'add,take', null, null],
      ['update', 'K-001', 'M-1', 'milestone', 'inbox', 'inbox'],
      ['update', 'K-003', 'M-1', 'milestone', 'inbox', 'inbox'],
      ['shelve', 'K-002', null, '', 'inbox', 'trash'],
      ['timeline_edit', null, 'M-1', 'title', null, null],
      ['timeline_remove', null, 'M-1', '', null, null],
      ['update', 'K-003', 'M-1', 'milestone', 'inbox', 'inbox'],
      ['update', 'K-002', 'M-1', 'milestone', 'trash', 'trash'],
    ]);
    expect(log().every((e, i) => e.n === i + 1 && !('milestone' in e && e.refused))).toBe(true);
    expect((await human('GET', '/activity')).data.activity).toMatchObject({ total: 15, broken_at: null });
  });

  it('a card that comes back from the trash after its milestone was reached has left it, and the log says so', async () => {
    await card('a');
    await change({ do: 'add', title: 'Pilot', due: inDays(10), cards: ['K-001'] });
    await human('POST', '/cards/K-001/shelve', { shelf: 'trash', reason: 'Not needed' });
    await change({ do: 'reach', id: 'M-1' });
    expect((await human('POST', '/cards/K-001/restore', {})).data.card).not.toHaveProperty('milestone');
    expect(log().at(-1)).toMatchObject({ action: 'restore', card: 'K-001', fields: ['milestone'] });
  });

  it('a milestone with many cards does not push all that was done before it out of the log', () => {
    const dir = join(root, 'shop');
    mkdirSync(join(dir, 'board'));
    const line = (card: string | null, milestone?: string) => ({
      at: `${today()}T10:00:00+05:00`, actor: 'human' as const, agent: null, action: milestone && card === null ? 'timeline_add' : 'update', card, ...(milestone ? { milestone } : {}), from: null, to: null, fields: [], refused: null, board_version: 1,
    });
    const numbers = (limit: number) => readActivity(dir, limit).entries.map((e) => e.n);
    appendActivity(dir, line('K-001'), line('K-002'), line('K-003'), line(null, 'M-1'), ...[1, 2, 3, 4, 5].map((i) => line(`K-00${i}`, 'M-1')), line('K-004'));
    // Three of each kind, the newest first; where there is no milestone, the last ones as they always were.
    expect(numbers(3)).toEqual([10, 9, 8, 7, 4, 3]);
    expect(digest(readActivity(dir, 3).entries, 0).map((s) => s.card ?? s.milestone)).toEqual(['K-004', 'M-1', 'K-003']);
    expect([numbers(500).length, readActivity(dir, 3).total, readActivity(dir, 3).broken_at]).toEqual([10, 10, null]);
  });

  it('who came too late to a milestone that is gone sees the board without it', async () => {
    await change({ do: 'add', title: 'Pilot', due: inDays(10) });
    await change({ do: 'remove', id: 'M-1' });
    const late = await change({ do: 'edit', id: 'M-1', title: 'Launch' });
    expect([late.status, late.data.error.code, late.data.board.timeline.milestones, 'meta' in late.data]).toEqual([404, 'milestone_not_found', [], true]);
  });

  it('a date that has moved meanwhile is not moved again, and the answer shows the board as it is', async () => {
    await card('x');
    await change({ do: 'add', title: 'Pilot', due: inDays(10) });
    await change({ do: 'shift', moves: [{ id: 'M-1', from: inDays(10), to: inDays(12) }] });
    const late = await change({ do: 'shift', moves: [{ id: 'M-1', from: inDays(10), to: inDays(20) }] });
    expect([late.status, late.data.error.code]).toEqual([409, 'date_changed']);
    expect(late.data.board.timeline.milestones[0].due).toBe(inDays(12));
  });

  it('a write to another card does not stand in its way, and a version is checked when one is sent', async () => {
    await card('x');
    const { version } = (await human('GET', '/board')).data.board;
    await card('y');
    expect((await change({ do: 'add', title: 'Pilot', due: inDays(3) })).status).toBe(200);
    expect((await change({ do: 'add', title: 'Shop', due: inDays(5), base_version: version })).status).toBe(409);
  });

  it('what is not known is refused with 400 and leaves no line in the log', async () => {
    await card('x');
    for (const body of [{}, { do: 'dance' }, { do: 'reach', id: 'M-1', colour: 'red' }]) expect((await change(body)).status).toBe(400);
    expect(log()).toHaveLength(1);
  });

  it('a project without a board gets one with its first milestone', async () => {
    expect((await change({ do: 'add', title: 'Pilot', due: inDays(3) })).status).toBe(200);
    expect(JSON.parse(readFileSync(join(root, 'shop', 'board', 'tasks.json'), 'utf8')).timeline.next_milestone).toBe(2);
  });
});

describe('an agent', () => {
  it('changes nothing of the timeline, and the log keeps that it tried', async () => {
    await card('x');
    await change({ do: 'add', title: 'Pilot', due: inDays(3) });
    for (const body of [{ do: 'shift', moves: [{ id: 'M-1', from: inDays(3), to: inDays(9) }] }, { do: 'reach', id: 'M-1' }, { do: 'pause', reason: 'I am tired' }, { do: 'my own words' }]) {
      const { status, data } = await script('POST', '/timeline', body);
      expect([status, data.error.code]).toEqual([403, 'human_only']);
    }
    const tried = log().slice(2);
    expect(tried.map((e) => [e.action, e.milestone ?? null, e.refused])).toEqual([
      ['timeline_shift', 'M-1', 'human_only'],
      ['timeline_reach', 'M-1', 'human_only'],
      ['timeline_pause', null, 'human_only'],
      ['timeline', null, 'human_only'],
    ]);
    expect(JSON.stringify(tried)).not.toMatch(/tired|my own/);
  });

  it('hears nothing of milestones where there are none', async () => {
    await card('Pay by card');
    const words = JSON.stringify([await tool('start'), await tool('list_cards'), await tool('get_card', { card: 'K-001' }), await tool('create_card', { title: 'y' })]);
    expect(words).not.toMatch(/milestone|stopped/i);
  });

  it('sees the nearest ones at the start, and their cards first', async () => {
    for (const title of ['a', 'b', 'c', 'd']) await card(title);
    await change({ do: 'add', title: 'Shop', due: inDays(20), cards: ['K-002'] });
    await change({ do: 'add', title: 'Pilot', due: inDays(5), cards: ['K-003'] });
    await change({ do: 'add', title: 'Dropped', due: inDays(1), cards: ['K-004'] });
    await change({ do: 'cancel', id: 'M-3', reason: 'Nobody needs it' });
    const s = await tool('start');
    expect(s.milestones).toEqual([
      { id: 'M-2', title: 'Pilot', due: inDays(5), accepted: '0 of 1' },
      { id: 'M-1', title: 'Shop', due: inDays(20), accepted: '0 of 1' },
    ]);
    expect(s.how_to_work.at(-1)).toContain('milestones');
    expect(s.inbox_top.map((c: { id: string }) => c.id)).toEqual(['K-003', 'K-001', 'K-002']);
    expect(s.inbox_top[0].milestone).toBe('M-2');
    expect(s.inbox_total).toBe(4);
    expect((await tool('list_cards', { query: 'pilot' })).cards.map((c: { id: string }) => c.id)).toEqual(['K-003']);
    expect((await tool('list_cards', { query: 'M-3' })).cards[0]).toMatchObject({ id: 'K-004', stopped: 'its milestone is cancelled: Nobody needs it' });
    expect((await tool('get_card', { card: 'K-003' })).milestone).toEqual({ id: 'M-2', title: 'Pilot', due: inDays(5) });
  });

  it('names five of many, and says how many there are', async () => {
    await card('x');
    for (let i = 1; i <= 7; i++) await change({ do: 'add', title: `Stop ${i}`, due: inDays(i) });
    const s = await tool('start');
    expect([s.milestones.length, s.milestones_total]).toEqual([5, 7]);
  });

  it('puts a card into a milestone and does not take it out', async () => {
    await card('x');
    await change({ do: 'add', title: 'Pilot', due: inDays(5) });
    await change({ do: 'add', title: 'Shop', due: inDays(9) });
    expect((await tool('create_card', { title: 'y' })).advice).toContain('K-002 is a part of no milestone');
    expect((await tool('create_card', { title: 'z', milestone: 'M-2' })).created).toMatchObject({ id: 'K-003', milestone: 'M-2' });
    expect((await tool('update_card', { card: 'K-001', milestone: 'M-1' })).updated.milestone).toBe('M-1');
    for (const milestone of ['M-2', '']) expect((await tool('update_card', { card: 'K-001', milestone })).refused).toMatch(/^human_only/);
    expect((await tool('create_card', { title: 'w', milestone: 'M-7' })).refused).toMatch(/^invalid_milestone.*M-1 "Pilot"/);
  });

  it('begins nothing while the project stands still, and hands over what is begun', async () => {
    await card('begun');
    await card('waits');
    const { claim } = await tool('move_card', { card: 'K-001', stage: 'build' });
    await change({ do: 'pause', reason: 'We wait for the contract', from: today() });
    const s = await tool('start');
    expect(s.project_stopped).toContain('We wait for the contract');
    expect((await tool('take_card', { card: 'K-002' })).refused).toMatch(/^work_stopped/);
    expect((await tool('move_card', { card: 'K-002', stage: 'build' })).refused).toMatch(/^work_stopped/);
    expect((await tool('get_card', { card: 'K-002' })).next_stage.refused).toMatch(/^work_stopped/);
    await tool('update_card', { card: 'K-001', check: [1], results: [{ n: 1, got: 'It works' }], rev: (await tool('get_card', { card: 'K-001' })).rev, claim });
    expect((await tool('move_card', { card: 'K-001', stage: 'verify', own_decisions: [], claim })).moved.stage).toBe('verify');
    expect(log().filter((e) => e.refused === 'work_stopped').map((e) => e.action)).toEqual(['take', 'move']);
  });

  it('is not held up by the cards of a cancelled milestone', async () => {
    for (const title of ['a', 'b', 'c', 'd']) await card(title);
    for (const id of ['K-001', 'K-002', 'K-003']) await tool('move_card', { card: id, stage: 'build' });
    expect((await tool('move_card', { card: 'K-004', stage: 'build' })).refused).toMatch(/^wip_limit/);
    await change({ do: 'add', title: 'Dropped', due: inDays(5), cards: ['K-001'] });
    await change({ do: 'cancel', id: 'M-1', reason: 'Not now' });
    expect((await tool('start')).wip.build).toBe('2 of 3');
    expect((await tool('move_card', { card: 'K-004', stage: 'build' })).wip).toBe('3 of 3');
  });
});

describe('what the log takes from a body nobody has checked', () => {
  it.each([
    [null, { action: 'timeline', fields: [] }],
    ['shift', { action: 'timeline', fields: [] }],
    [{ do: ['shift'], id: 'M-1' }, { action: 'timeline', milestone: 'M-1', fields: [] }],
    [{ do: 'shift', moves: [null] }, { action: 'timeline_shift', fields: ['moves'] }],
    [{ do: 'shift', moves: [{ id: 'M-1; drop' }] }, { action: 'timeline_shift', fields: ['moves'] }],
    [{ do: 'edit', id: `M-${'9'.repeat(400)}`, title: undefined }, { action: 'timeline_edit', fields: [] }],
    [{ do: 'pause', moves: [{ id: 'M-2' }], reason: 'x' }, { action: 'timeline_pause', fields: ['moves', 'reason'] }],
  ])('%j', (sent, facts) => {
    expect(timelineFacts(sent)).toEqual(facts);
  });
});

describe('all the projects at once', () => {
  const ahead = async (who = asHuman(port, token)) => (await http(port, 'GET', '/api/dates', undefined, who)).data;
  const at = (project: string, path: string, body: unknown) => http(port, 'POST', `/api/tenants/${project}${path}`, body, asHuman(port, token));

  it('says what lies ahead in each of the list, the nearest first, and how much waits there', async () => {
    for (const project of ['app', 'hidden', 'empty', 'broken']) mkdirSync(join(root, project));
    await card('Pay by card');
    await change({ do: 'add', title: 'Pilot', due: inDays(20), cards: ['K-001'] });
    await change({ do: 'add', title: 'Beta', due: inDays(10) });
    for (const project of ['app', 'hidden']) {
      await at(project, '/cards', { card: { title: 'Work of its own', criteria: ['It works'], stage: 'inbox' } });
      await at(project, '/timeline', { do: 'add', title: `Of ${project}`, due: inDays(5) });
    }
    await at('empty', '/cards', { card: { title: 'No dates here', criteria: ['It works'], stage: 'inbox' } });
    mkdirSync(join(root, 'broken', 'board'));
    writeFileSync(join(root, 'broken', 'board', 'tasks.json'), '{');
    await http(port, 'PATCH', '/api/tenants/hidden', { listed: false }, asHuman(port, token));
    const { today: day, dates, unread } = await ahead();
    expect(day).toBe(today());
    expect(dates.map((x: { project: string; dates: { title: string }[] }) => [x.project, x.dates.map((d) => d.title)])).toEqual([['app', ['Of app']], ['shop', ['Beta', 'Pilot']]]);
    expect(dates[1]).toMatchObject({ waits: 0, lead: true, dates: [{ id: 'M-2', due: inDays(10), standing: 'empty', open: 0 }, { id: 'M-1', standing: 'not_begun', open: 1, forecast: { likely: null, why: 'young', late: false } }] });
    expect(unread).toEqual([{ name: 'broken', why: expect.any(String) }]);
    // Not a word of a card: this is for a row of a scale.
    expect(JSON.stringify(dates)).not.toMatch(/Pay by card|Work of its own/);
  });

  it('leaves out a project with nothing ahead: without milestones, with all of them over, or cancelled', async () => {
    await card('Pay by card');
    expect((await ahead()).dates).toEqual([]);
    await change({ do: 'add', title: 'Pilot', due: inDays(20) });
    expect((await ahead()).dates).toHaveLength(1);
    await change({ do: 'cancel_project', reason: 'Nobody needs it' });
    expect((await ahead()).dates).toEqual([]);
  });
});

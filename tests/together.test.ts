// Accepting several cards with one press: which work is calm enough for that, what stays, and that only a person does it.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
import { Refusal, acceptedAlong, askQuestion, createCard, emptyBoard, moveCard, updateCard, validateBoard } from '../src/domain/board';
import type { Board, Card, Criterion, Gate, NotAnother } from '../src/domain/board';
import { ALONE, acceptTogether, checkedOn, codeStands, whyAlone } from '../src/domain/together';
import type { PullLooks } from '../src/domain/together';
import { asHuman, http, signedIn } from './helpers';

const NOW = '2026-12-29T10:00:00+05:00';
const LATER = '2026-12-29T11:00:00+05:00';
const by = (who: string | null | undefined, more: Partial<Criterion> = {}): Criterion => ({ text: 'An order goes through', done: true, result: '40 of 40', ...(who === undefined ? {} : { checked_by: who }), ...more });
/** Claude Code does all the work here. */
const notAnother = (name: string): NotAnother | null => (name.startsWith('claude') ? 'same' : null);
const PERSON: Gate = { actor: 'human', notAnother: (name) => notAnother(name ?? '') };

function world(n = 3): { board: Board; ids: string[] } {
  const board = emptyBoard();
  const ids = Array.from({ length: n }, (_, i) => {
    const card = createCard(board, { title: `Task ${i + 1}`, section: 'Orders', criteria: ['x'] }, NOW);
    return Object.assign(card, { stage: 'verify', criteria: [by('codex')], history: [{ at: NOW, from: 'build', to: 'verify', own_decisions: [] }] }).id;
  });
  return { board, ids };
}
const cardOf = (board: Board, id: string) => board.cards.find((c) => c.id === id) as Card;
const refusal = (run: () => unknown): Refusal => {
  try {
    run();
  } catch (e) {
    if (e instanceof Refusal) return e;
    throw e;
  }
  throw new Error('It was not refused.');
};

describe('which work is accepted together', () => {
  const calm = (change: (card: Card, board: Board) => void = () => undefined, code: Parameters<typeof whyAlone>[3] = 'same') => {
    const { board, ids } = world(1);
    const card = cardOf(board, ids[0] as string);
    change(card, board);
    return whyAlone(board, card, checkedOn(board, card, notAnother), code);
  };
  const pinned = (board: Board) => (board.requirements = { next: 2, list: [{ id: 'R-1', text: 'The price stays', section: 'Orders', card: 'K-009', at: NOW, proof: {} }] });

  it('is work that another agent or a person has checked, whose code left the checks as they were', () => {
    expect(calm()).toBeNull();
    expect(calm((c) => (c.criteria = [by('codex'), by(null, { text: 'It looks right' })]))).toBeNull();
    expect(calm((c, b) => {
      pinned(b);
      c.requirements = [{ id: 'R-1', text: 'The price stays', state: 'holds', result: '12 of 12', checked_by: 'codex' }];
    })).toBeNull();
  });

  it('everything else stands alone, and one word says why', () => {
    const said = [
      calm((c, b) => askQuestion(b, c.id, { question: 'Which bank?', options: ['One', 'Two'] }, NOW)),
      calm((c) => (c.track = 'full')),
      calm((c) => (c.data_class = 'personal')),
      calm(undefined, 'changed'),
      calm(undefined, 'unready'),
      calm((_, b) => pinned(b)),
      calm((c) => (c.criteria = [by('codex', { before_return: true })])),
      calm((c) => (c.criteria = [by('codex'), by('claude-code', { text: 'It is fast' })])),
      calm((c) => (c.criteria = [by('')])),
      calm(undefined, 'unseen'),
    ];
    expect(said).toEqual([...ALONE]);
    // The weightiest one is said.
    expect(calm((c) => Object.assign(c, { track: 'full', criteria: [by('claude-code')] }), 'changed')).toBe('large');
    expect(calm((c) => (c.criteria = [by('claude-code')]), 'changed')).toBe('checks');
  });

  it('a mark nobody signed is not that of another agent, nor is the word of the author on what was accepted before', () => {
    expect(calm((c) => (c.criteria = [by(undefined)]))).toBe('nobody');
    expect(calm((c, b) => {
      pinned(b);
      c.requirements = [{ id: 'R-1', text: 'The price stays', state: 'holds', result: '12 of 12', test: 'price', checked_by: 'claude-code' }];
    })).toBe('itself');
  });

  it('of the code only what the board has seen counts', () => {
    const pull = (more: Partial<PullLooks> = {}): PullLooks => ({ state: 'open', checks: 'ok', review: null, ...more });
    const touched = { count: 2 };
    expect([codeStands([pull()]), codeStands([pull({ checks: null }), pull({ state: 'closed', checks: 'failed', touched })]), codeStands([], {}), codeStands([pull()], {})]).toEqual(['same', 'same', 'same', 'same']);
    expect([codeStands([pull({ touched, checks: 'failed' })]), codeStands([pull()], { touched }), codeStands([pull({ state: 'merged', touched })])]).toEqual(['changed', 'changed', 'changed']);
    expect([codeStands([pull({ checks: 'failed' })]), codeStands([pull({ checks: 'running' })]), codeStands([pull({ review: 'changes' })])]).toEqual(['unready', 'unready', 'unready']);
    expect([codeStands([]), codeStands([pull({ state: 'closed' })]), codeStands([pull({ touched: null })]), codeStands([pull({ state: 'merged' })]), codeStands([pull(), pull({ state: 'unknown' })])]).toEqual(Array(5).fill('unseen'));
  });
});

describe('one press', () => {
  it('accepts all of them, and each says in its history that it was not alone', () => {
    const { board, ids } = world();
    expect(acceptTogether(board, ids, LATER, PERSON)).toEqual({ accepted: ids, stayed: [] });
    for (const id of ids) {
      expect(cardOf(board, id).stage).toBe('release');
      expect(cardOf(board, id).history.at(-1)).toEqual({ at: LATER, from: 'verify', to: 'release', together: 3 });
      expect(acceptedAlong(cardOf(board, id))).toBe(2);
    }
    expect(board.journal.map((j) => j.card).sort()).toEqual(ids);
    expect(validateBoard(board)).toEqual([]);
  });

  it('is not for an agent', () => {
    const { board, ids } = world();
    const before = structuredClone(board);
    for (const gate of [{ actor: 'agent' } as const, { actor: 'agent', name: 'codex', notAnother: () => null } as const]) expect(refusal(() => acceptTogether(board, ids, NOW, gate))).toMatchObject({ code: 'human_only', status: 403 });
    expect(board).toEqual(before);
  });

  it('leaves what has changed, what is not calm and what does not wait any more, and says why', () => {
    const { board, ids } = world(6);
    const [a, changed, large, open, gone, b] = ids as [string, string, string, string, string, string];
    cardOf(board, large).track = 'full';
    cardOf(board, open).criteria = [by('codex'), { text: 'It is fast', done: false }];
    moveCard(board, gone, 'build', null, NOW, { ...PERSON, reason: 'Slow' });
    const said = acceptTogether(board, [...ids, 'K-999'], LATER, PERSON, { changed: (id) => id === changed });
    expect(said.accepted).toEqual([a, b]);
    expect(said.stayed.map(({ id, why }) => [id, why])).toEqual([[changed, 'changed'], [large, 'large'], [open, 'criteria_open'], [gone, 'gone'], ['K-999', 'gone']]);
    expect(said.stayed.every(({ words }) => words.length > 10)).toBe(true);
    expect([changed, large, open, gone].map((id) => cardOf(board, id).stage)).toEqual(['verify', 'verify', 'verify', 'build']);
    expect(cardOf(board, a).history.at(-1)?.together).toBe(2);
  });

  it('the one that is left of the group is accepted by itself, and with none it is a refusal', () => {
    const { board, ids } = world(2);
    const [a, b] = ids as [string, string];
    acceptTogether(board, ids, LATER, PERSON, { changed: (id) => id === b });
    expect(cardOf(board, a).history.at(-1)).toEqual({ at: LATER, from: 'verify', to: 'release' });
    expect(acceptedAlong(cardOf(board, a))).toBe(0);
    const before = structuredClone(board);
    expect(refusal(() => acceptTogether(board, [b], LATER, PERSON, { code: () => 'changed' }))).toMatchObject({ code: 'nothing_accepted', status: 409 });
    expect(board).toEqual(before);
  });

  it('leaves a card whose code is not the one the person has seen, and names the pull request', () => {
    const { board, ids: [a, b, c] } = world() as { board: Board; ids: [string, string, string] };
    const { accepted, stayed } = acceptTogether(board, [a, b, c], LATER, PERSON, { newCode: (id) => (id === b ? [44] : []) });
    expect([accepted, stayed]).toEqual([[a, c], [{ id: b, why: 'code_changed', words: 'There is code you have not seen yet: #44. Look at it and accept the card by itself.' }]]);
    expect(cardOf(board, a).history.at(-1)?.together).toBe(2);
  });

  it('asks each card for its own authors', () => {
    const { board, ids } = world(2);
    const [a, b] = ids as [string, string];
    // Codex has checked the first one and written the second.
    const gate: Gate = { actor: 'human', at: (id) => ({ actor: 'human', notAnother: () => (id === b ? 'same' : null) }) };
    expect(acceptTogether(board, ids, LATER, gate)).toMatchObject({ accepted: [a], stayed: [{ id: b, why: 'itself' }] });
  });

  it('what one of them pins is asked of later work and not of those beside it', () => {
    const { board, ids } = world(3);
    for (const id of ids.slice(0, 2)) cardOf(board, id).criteria = [by('codex', { text: `Pinned by ${id}`, pin: true })];
    acceptTogether(board, ids, LATER, PERSON);
    expect(board.requirements?.list.map((r) => [r.text, r.card, r.proof.other])).toEqual(ids.slice(0, 2).map((id) => [`Pinned by ${id}`, id, true]));
    expect(ids.map((id) => cardOf(board, id).requirements)).toEqual([undefined, undefined, undefined]);
    expect(ids.some((id) => cardOf(board, id).criteria.some((c) => c.pin))).toBe(false);
  });

  it('a card that turns out not to fit stays whole, and the others are accepted', () => {
    const { board, ids } = world(3);
    const [a, b, c] = ids as [string, string, string];
    cardOf(board, b).criteria = [by('codex', { pin: true })];
    // The section holds as many requirements as it may, and all of them hold in this work.
    const list = Array.from({ length: 30 }, (_, i) => ({ id: `R-${i + 1}`, text: `Holds ${i + 1}`, section: 'Orders', card: 'K-900', at: NOW, proof: {} }));
    board.requirements = { next: 31, list };
    for (const id of ids) cardOf(board, id).requirements = list.map(({ id: r, text }) => ({ id: r, text, state: 'holds', result: 'yes', checked_by: 'codex' }));
    const said = acceptTogether(board, ids, LATER, PERSON);
    expect(said).toMatchObject({ accepted: [a, c], stayed: [{ id: b, why: 'too_many_requirements' }] });
    expect(cardOf(board, b)).toMatchObject({ stage: 'verify', history: [{ to: 'verify' }], criteria: [{ pin: true }] });
    expect(cardOf(board, a).history.at(-1)?.together).toBe(2);
    expect(board.journal.map((j) => j.card).sort()).toEqual([a, c]);
  });

  it('takes a list of different cards and nothing else', () => {
    const { board, ids } = world();
    for (const bad of [undefined, 'K-001', [], [1], [ids[0], ids[0]], Array.from({ length: 51 }, (_, i) => `K-${100 + i}`)]) expect(refusal(() => acceptTogether(board, bad, NOW, PERSON))).toMatchObject({ code: 'invalid_cards', status: 400 });
  });
});

describe('over the API of a folder', () => {
  let root: string;
  let server: Server;
  let port: number;
  let token: string;
  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'kanban-together-'));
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
  const as = (name: string, method: string, path: string, body?: unknown) => http(port, method, `/api/tenants/shop${path}`, body, { 'X-Agent-Name': name });
  const log = () => readFileSync(join(root, 'shop', 'board', 'activity.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const mark = (result: string) => ({ patch: { criteria: [{ text: 'An order goes through', done: true, result }] } });

  /** Claude Code does the work and says that it holds; `checker` looks at it after that. */
  async function handed(checker: string | null) {
    const { id } = (await as('claude-code', 'POST', '/cards', { card: { title: 'Guest checkout', criteria: ['An order goes through'] } })).data.card;
    await as('claude-code', 'POST', `/cards/${id}/move`, { stage: 'build' });
    await as('claude-code', 'PATCH', `/cards/${id}`, mark('20 of 20'));
    expect((await as('claude-code', 'POST', `/cards/${id}/move`, { stage: 'verify', own_decisions: ['Guests are kept for a day'] })).status).toBe(200);
    if (checker !== null) expect((await as(checker, 'PATCH', `/cards/${id}`, mark('40 of 40'))).status).toBe(200);
    return id as string;
  }

  it('the board says who has checked the work that is ready, and nothing about the rest', async () => {
    const [other, itself, renamed] = [await handed('codex'), await handed(null), await handed('claude-reviewer')];
    await as('claude-code', 'POST', '/cards', { card: { title: 'New', criteria: ['x'] } });
    expect((await human('GET', '/board')).data.checked).toEqual({ [other]: 'other', [itself]: 'itself', [renamed]: 'itself' });
  });

  it('accepts those that are checked by another agent; the log, the report and the history of each say so', async () => {
    const [a, b, own] = [await handed('codex'), await handed('codex'), await handed(null)];
    const { status, data } = await human('POST', '/accept', { cards: [a, b, own] });
    expect([status, data.accepted, data.stayed.map((s: { id: string; why: string }) => [s.id, s.why])]).toEqual([200, [a, b], [[own, 'itself']]]);
    expect(data.checked).toEqual({ [own]: 'itself' });
    for (const id of [a, b]) {
      const card = data.board.cards.find((c: Card) => c.id === id);
      expect(card.history.at(-1)).toMatchObject({ from: 'verify', to: 'release', together: 2 });
      expect((await human('GET', `/cards/${id}/hand-overs`)).data.hand_overs).toMatchObject([{ outcome: 'accepted', outcome_at: card.history.at(-1).at, own_decisions: ['Guests are kept for a day'] }]);
    }
    expect(log().slice(-2).map((e) => [e.actor, e.action, e.card, e.from, e.to, e.refused, e.board_version])).toEqual([a, b].map((id) => ['human', 'move', id, 'verify', 'release', null, data.board.version]));
  });

  it('an agent is refused, and that is written down', async () => {
    const ids = [await handed('codex'), await handed('codex')];
    const { status, data } = await as('codex', 'POST', '/accept', { cards: ids });
    expect([status, data.error.code]).toEqual([403, 'human_only']);
    expect(log().at(-1)).toMatchObject({ actor: 'agent', action: 'move', card: null, refused: 'human_only' });
    expect((await human('GET', '/board')).data.board.cards.map((c: Card) => c.stage)).toEqual(['verify', 'verify']);
  });

  it('a press on an older board is refused with the fresh one, and so is a press that accepts nothing', async () => {
    const ids = [await handed('codex'), await handed('codex')];
    const { version } = (await human('GET', '/board')).data.board;
    await as('codex', 'PATCH', `/cards/${ids[0]}`, { patch: { state: 'Checked twice' } });
    const late = await human('POST', '/accept', { cards: ids, base_version: version });
    expect([late.status, late.data.error.code, late.data.board.version]).toEqual([409, 'stale_version', version + 1]);
    const own = await handed(null);
    const none = await human('POST', '/accept', { cards: [own] });
    expect([none.status, none.data.error.code]).toEqual([409, 'nothing_accepted']);
    expect(none.data.error.message).toContain(own);
    expect((await human('GET', '/board')).data.board.cards.every((c: Card) => c.stage === 'verify')).toBe(true);
  });
});

it('a board whose history says it wrongly is not read', () => {
  const { board, ids } = world(2);
  acceptTogether(board, ids, LATER, PERSON);
  for (const bad of [1, 0, '2', null]) {
    const wrong = structuredClone(board) as unknown as { cards: { history: { together: unknown }[] }[] };
    (wrong.cards[0] as { history: { together: unknown }[] }).history.at(-1)!.together = bad;
    expect(validateBoard(wrong as unknown as Board).join()).toContain('together');
  }
  // Nobody but the board writes it.
  expect(() => updateCard(board, ids[0] as string, { history: [] } as never, NOW, PERSON)).toThrow();
});

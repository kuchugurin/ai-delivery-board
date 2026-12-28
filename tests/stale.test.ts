// A person decides about one card while agents write to the others: what holds, what is refused, and in which words.
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiHandler } from '../server/api';
import { Store } from '../server/store';
import { ApiError, api } from '../src/api/client';
import { SESSION_KEY } from '../src/api/session';
import { askQuestion, createCard, emptyBoard, moveCard, shelveCard, updateCard } from '../src/domain/board';
import type { Board, Card, CardPatch } from '../src/domain/board';
import { setLangResolver } from '../src/i18n';
import { Known, insist, newsFor } from '../src/kanban/stale';
import { HUMAN, asHuman, http, signedIn } from './helpers';

const NOW = '2026-12-27T12:00:00+05:00';
const LATER = '2026-12-27T12:05:00+05:00';
const BACK = { ...HUMAN, reason: 'the total is wrong' };
const late = () => new ApiError('late', 409, 'stale_version', {});

/** A card that waits for its acceptance, another one beside it, and what agents write to them. */
function world() {
  const board = emptyBoard();
  const { id } = createCard(board, { title: 'Cart', criteria: [{ text: 'it loads', done: true }, { text: 'it pays', done: true }], stage: 'inbox' }, NOW, HUMAN);
  moveCard(board, id, 'verify', null, NOW, HUMAN);
  const other = createCard(board, { title: 'Refund', criteria: ['it returns the money'] }, NOW).id;
  const card = (): Card => structuredClone(board.cards.find((c) => c.id === id) as Card);
  const write = (patch: CardPatch, to = id) => void updateCard(board, to, patch, LATER, HUMAN);
  return { board, id, other, card, write };
}

beforeEach(() => setLangResolver(() => 'en'));
afterEach(() => setLangResolver(() => 'en'));

describe('what is new on a card since it was seen', () => {
  it('nothing, while agents write to other cards or write the same once more', () => {
    const { board, other, card, write } = world();
    const seen = card();
    write({ state: 'the bank has answered' }, other);
    expect(newsFor(seen, board)).toBeNull();
    write({ title: 'Cart', next: '' });
    expect(newsFor({ ...seen, updated_at: NOW }, board)).toBeNull();
  });

  it('is said by the names of the fields, and of the criteria by their numbers', () => {
    const { board, card, write } = world();
    const seen = card();
    write({ state: 'one payment has failed', criteria: [{ text: 'it loads', done: true }, { text: 'it pays', done: false, failed: true, result: 'no answer from the bank' }] });
    expect(newsFor(seen, board)).toEqual({ card: card(), words: 'The card has changed meanwhile: Criterion 2, State. Look at it and try again.' });
    setLangResolver(() => 'ru');
    expect(newsFor(seen, board)?.words).toBe('Карточку тем временем изменили: Критерий 2, Состояние. Посмотрите и повторите.');
    write({ criteria: seen.criteria.map((c) => ({ ...c, result: '5 of 5' })) });
    expect(newsFor(seen, board)?.words).toContain(': Критерии 1 и 2, Состояние. ');
    setLangResolver(() => 'en');
    expect(newsFor(seen, board)?.words).toContain(': Criteria 1 and 2, State. ');
    // One more or one less moves the numbers, so they would say nothing.
    write({ state: seen.state, criteria: [...seen.criteria, { text: 'it is fast', done: false }] });
    expect(newsFor(seen, board)?.words).toContain(': Acceptance criteria. ');
  });

  it('is also a question of an agent, and work that was taken back and handed over once more', () => {
    const { board, id, card } = world();
    const seen = card();
    askQuestion(board, id, { question: 'Do we keep the old cart?', options: ['Yes', 'No'] }, LATER);
    expect(newsFor(seen, board)?.words).toContain(': Question of an agent. ');
    const asked = card();
    moveCard(board, id, 'build', null, LATER, BACK);
    moveCard(board, id, 'verify', null, LATER, HUMAN);
    expect(newsFor(asked, board)?.words).toContain(': Stage. ');
  });

  it('a card in the trash has changed too; about one that is gone for good the board says it itself', () => {
    const { board, id, card } = world();
    const seen = card();
    shelveCard(board, id, 'trash', 'not needed', LATER, HUMAN);
    expect(newsFor(seen, board)?.words).toContain(': Stage. ');
    board.trash = [];
    expect(newsFor(seen, board)).toBeNull();
  });
});

describe('a decision that is only late', () => {
  it('goes again while it holds, and not for ever', async () => {
    const send = vi.fn().mockRejectedValueOnce(late()).mockRejectedValueOnce(late()).mockResolvedValue('done');
    await expect(insist(send, () => true)).resolves.toBe('done');
    expect(send).toHaveBeenCalledTimes(3);
    const never = vi.fn().mockRejectedValue(late());
    await expect(insist(never, () => true)).rejects.toThrow('late');
    expect(never).toHaveBeenCalledTimes(6);
  });

  it('stops at once when it does not hold any more, and at any other refusal', async () => {
    const send = vi.fn().mockRejectedValue(late());
    await expect(insist(send, () => false)).rejects.toThrow('late');
    expect(send).toHaveBeenCalledTimes(1);
    for (const e of [new ApiError('no', 422, 'criteria_unmet', {}), new Error('no')]) {
      const other = vi.fn().mockRejectedValue(e);
      await expect(insist(other, () => true)).rejects.toThrow('no');
      expect(other).toHaveBeenCalledTimes(1);
    }
  });
});

describe('what the person knows of the open card', () => {
  /** The page has read the board again, without a word. */
  const reread = (board: Board): Board => structuredClone(board);

  it('is what they opened, not what has come since', () => {
    const { board, id, card, write } = world();
    const known = new Known();
    known.open([id], reread(board));
    write({ state: 'rewritten' });
    known.open([id], reread(board));
    expect(newsFor(known.seen(card()) as Card, board)?.words).toContain(': State. ');
    // Closed and opened again, it is read as it is now.
    known.open([], board);
    known.open([id], reread(board));
    expect(newsFor(known.seen(card()) as Card, board)).toBeNull();
  });

  it('is known of each of two open cards, and the one that was opened over the other takes nothing from it', () => {
    const { board, id, other, card, write } = world();
    const known = new Known();
    known.open([id], reread(board));
    known.open([id, other], reread(board));
    write({ state: 'rewritten' });
    known.open([id], reread(board));
    expect(newsFor(known.seen(card()) as Card, board)?.words).toContain(': State. ');
    // Of the other one nothing is kept: it is read anew when it is opened again.
    known.open([id, other], reread(board));
    const beside = board.cards.find((c) => c.id === other) as Card;
    expect(newsFor(known.seen(beside) as Card, board)).toBeNull();
  });

  it('is told once', () => {
    const { board, id, card, write } = world();
    const known = new Known();
    known.open([id], reread(board));
    write({ state: 'rewritten' });
    expect(known.tell(known.seen(card()) as Card, board)).not.toBeNull();
    expect(known.tell(known.seen(card()) as Card, board)).toBeNull();
  });

  it('holds what they have written themselves, and that hides nothing of the others', () => {
    const { board, id, card, write } = world();
    const known = new Known();
    known.open([id], reread(board));
    write({ title: 'Cart and total' });
    known.wrote(id, ['title'], board);
    expect(newsFor(known.seen(card()) as Card, board)).toBeNull();
    write({ state: 'theirs' });
    write({ next: 'mine' });
    known.wrote(id, ['next'], board);
    expect(newsFor(known.seen(card()) as Card, board)?.words).toContain(': State. ');
  });

  it('matters for work that is accepted or sent back; another card, or one not handed over yet, is taken as it stands on the screen', () => {
    const { board, id, other, card, write } = world();
    const known = new Known();
    known.open([id], reread(board));
    const beside = board.cards.find((c) => c.id === other);
    expect(known.seen(beside)).toBe(beside);
    known.wrote(other, ['title'], board);
    moveCard(board, id, 'build', null, LATER, BACK);
    write({ state: 'at work' });
    const now = card();
    expect(known.seen(now)).toBe(now);
    expect(known.seen(undefined)).toBeUndefined();
  });
});

describe('Accept on the page of a real board', () => {
  let root: string;
  let server: Server;
  let page: Board;
  const agent = (id: string, patch: CardPatch) => http(port(), 'PATCH', `/api/tenants/alpha/cards/${id}`, { patch });
  const port = () => (server.address() as { port: number }).port;

  /** What the page does (decide in KanbanProvider.tsx). `null`: accepted. */
  async function accept(seen: Card): Promise<string | null> {
    try {
      page = (await insist(() => api.moveCard('alpha', page.version, seen.id, 'release', null), (e) => {
        page = e.payload.board ?? page;
        return newsFor(seen, page) === null;
      })).board;
      return null;
    } catch (e) {
      return newsFor(seen, page)?.words ?? String(e);
    }
  }

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'kanban-stale-'));
    mkdirSync(join(root, 'alpha'));
    const { sessions, token } = signedIn();
    server = createServer(createApiHandler(new Store(root), { projectList: join(root, 'projects.json'), sessions }));
    await new Promise<void>((go) => server.listen(0, '127.0.0.1', go));
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key === SESSION_KEY ? token : null) });
    const real = fetch;
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => real(`http://127.0.0.1:${port()}${path}`, { ...init, headers: { ...(init.headers as Record<string, string>), ...asHuman(port(), token) } }));
    page = emptyBoard();
    for (const title of ['Cart', 'Refund']) page = (await api.createCard('alpha', page.version, { title, criteria: [{ text: 'it works', done: true }] })).board;
    page = (await api.moveCard('alpha', page.version, 'K-001', 'verify', null)).board;
  });
  afterEach(async () => {
    vi.unstubAllGlobals();
    await new Promise<void>((go) => server.close(() => go()));
    rmSync(root, { recursive: true, force: true });
  });

  const cart = () => page.cards.find((c) => c.id === 'K-001') as Card;

  it('goes through while an agent writes to another card, and is written once', async () => {
    const seen = cart();
    for (const state of ['one', 'two', 'three']) expect((await agent('K-002', { state })).status).toBe(200);
    expect(await accept(seen)).toBeNull();
    expect([cart().stage, cart().history.map((h) => h.to)]).toEqual(['release', ['verify', 'release']]);
    expect(page.cards.find((c) => c.id === 'K-002')?.state).toBe('three');
  });

  it('is refused when an agent has written to this card, says what is new, and the next press accepts it', async () => {
    const seen = cart();
    expect((await agent('K-001', { state: 'one payment has failed' })).status).toBe(200);
    expect(await accept(seen)).toBe('The card has changed meanwhile: State. Look at it and try again.');
    expect(cart().stage).toBe('verify');
    expect(await accept(cart())).toBeNull();
    expect(cart().stage).toBe('release');
  });
});

// A board that is kept elsewhere: the page asks another network and hides what would be refused anyway. The local board may do everything.
import { afterEach, describe, expect, it } from 'vitest';
import { api, setNetwork } from '../src/api/client';
import { createCard, emptyBoard, HUMAN_GATE, moveRefusal, STAGES } from '../src/domain/board';
import type { Card, StageId } from '../src/domain/board';
import { EVERYTHING, mayChange, whyNot } from '../src/kanban/abilities';

const board = emptyBoard();
const card = createCard(board, { title: 'Work', criteria: ['Works'] }, '2026-12-24T10:00:00+05:00');
const at = (stage: StageId): Card => ({ ...card, stage, criteria: [{ text: 'Works', done: true }] });
const [member, viewer] = [{ write: true, lead: false, costs: true, folder: false, pulls: false, erases: false }, { write: false, lead: false, costs: false, folder: false, pulls: false, erases: false }];

describe('what a person may do with a board', () => {
  it('is everything on this computer: the rules alone decide', () => {
    for (const from of STAGES) {
      expect(mayChange(EVERYTHING, at(from.id))).toBe(true);
      for (const to of STAGES) if (to.id !== from.id) expect(whyNot(board, at(from.id), to.id, EVERYTHING)).toBe(moveRefusal(board, at(from.id), to.id, HUMAN_GATE, '2026-12-24')?.message ?? null);
    }
  });

  it('is less for a member: neither into accepted work nor out of it', () => {
    expect(whyNot(board, at('verify'), 'release', member)).toMatch(/^You cannot accept work in this project/);
    expect(whyNot(board, at('release'), 'verify', member)).toMatch(/^You cannot accept work in this project/);
    expect(whyNot(board, at('build'), 'verify', member)).toBe(whyNot(board, at('build'), 'verify', EVERYTHING));
    expect([mayChange(member, at('build')), mayChange(member, at('release')), mayChange(member, at('retro'))]).toEqual([true, false, false]);
  });

  it('is only to look for a viewer', () => {
    for (const { id } of STAGES) expect(mayChange(viewer, at(id))).toBe(false);
    expect(whyNot(board, at('inbox'), 'plan', viewer)).toMatch(/look at this board/);
  });
});

describe('another network', () => {
  afterEach(() => setNetwork(null));

  it('gets the same requests, all of them', async () => {
    const asked: unknown[] = [];
    setNetwork(<T>(...x: [string, string, unknown?]) => (asked.push(x), Promise.resolve({ board } as T)));
    await api.board('one');
    await api.moveCard('one', 7, 'K-001', 'plan', null);
    await api.deleteCard('one', 8, 'K-001');
    expect(asked).toEqual([
      ['GET', '/api/tenants/one/board', undefined],
      ['POST', '/api/tenants/one/cards/K-001/move', { base_version: 7, stage: 'plan', before_id: null, reason: undefined }],
      ['DELETE', '/api/tenants/one/cards/K-001?base_version=8', undefined],
    ]);
  });
});

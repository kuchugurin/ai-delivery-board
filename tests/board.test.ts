// The board rules without network or disk.
import { describe, expect, it } from 'vitest';
import {
  AGENT_GATE,
  Refusal,
  WIP_STAGES,
  createCard,
  deleteCard,
  emptyBoard,
  moveCard,
  setWip,
  updateCard,
  validateBoard,
} from '../src/domain/board';
import type { Board, StageId } from '../src/domain/board';
import { HUMAN } from './helpers';

const NOW = '2026-10-20T12:00:00+03:00';

function newBoard(wip: Partial<Board['wip']> = {}): Board {
  const b = emptyBoard();
  Object.assign(b.wip, wip);
  return b;
}

const add = (b: Board, title = 'Task', criteria: unknown[] = ['works'], extra: Record<string, unknown> = {}) =>
  createCard(b, { title, criteria, ...extra }, NOW);

const ids = (b: Board, stage: StageId) => b.cards.filter((c) => c.stage === stage).map((c) => c.id);

function refusalCode(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
}

describe('creating a card', () => {
  it('goes to Inbox with the next id and a link to docs/pdlc', () => {
    const b = newBoard();
    const c1 = add(b);
    const c2 = add(b, 'Second', []);
    expect([c1.id, c2.id]).toEqual(['K-001', 'K-002']);
    expect(c1.stage).toBe('inbox');
    expect(c1.docs).toBe('docs/pdlc/K-001/');
    expect([c1.track, c1.data_class, c1.date]).toEqual(['small', 'internal', '2026-10-20']);
    expect(validateBoard(b)).toEqual([]);
  });

  it('an id is not reused after deletion', () => {
    const b = newBoard();
    add(b);
    deleteCard(b, 'K-001', HUMAN);
    expect(add(b).id).toBe('K-002');
  });

  it('a new card is not created past Inbox', () => {
    expect(refusalCode(() => add(newBoard(), 'x', ['ok'], { stage: 'build' }))).toBe('create_in_inbox');
  });

  it.each([
    [{ title: '  ' }, 'title_required'],
    [{ title: 'x', track: 'huge' }, 'invalid_track'],
    [{ title: 'x', data_class: 'secret' }, 'invalid_data_class'],
    [{ title: 'x', date: '2026-02-30' }, 'invalid_date'],
    [{ title: 'x', criteria: 'one' }, 'invalid_criteria'],
    [{ title: 'x', color: 'red' }, 'unknown_field'],
  ])('checks the fields %j', (fields, code) => {
    expect(refusalCode(() => createCard(newBoard(), fields, NOW))).toBe(code);
  });

  it('empty criteria are dropped, strings are accepted', () => {
    const c = createCard(newBoard(), { title: 'x', criteria: ['  a ', '', { text: 'b', done: true }] }, NOW, HUMAN);
    expect(c.criteria).toEqual([
      { text: 'a', done: false },
      { text: 'b', done: true, checked_by: null },
    ]);
  });
});

describe('the Inbox gate: acceptance criteria', () => {
  it('without criteria a card stays in Inbox', () => {
    const b = newBoard();
    add(b, 'x', []);
    expect(refusalCode(() => moveCard(b, 'K-001', 'discovery', null, NOW))).toBe('criteria_required');
    expect(ids(b, 'inbox')).toEqual(['K-001']);
  });

  it('with criteria it moves on, and the move is written to its history', () => {
    const b = newBoard();
    add(b);
    moveCard(b, 'K-001', 'discovery', null, NOW);
    expect(b.cards[0].stage).toBe('discovery');
    expect(b.cards[0].history).toEqual([{ at: NOW, from: 'inbox', to: 'discovery' }]);
  });

  it('past Inbox the criteria cannot be emptied', () => {
    const b = newBoard();
    add(b);
    moveCard(b, 'K-001', 'design', null, NOW);
    expect(refusalCode(() => updateCard(b, 'K-001', { criteria: [] }, NOW))).toBe('criteria_required');
  });

  it('criteria and a move in one edit', () => {
    const b = newBoard();
    add(b, 'x', []);
    updateCard(b, 'K-001', { criteria: ['exists'], stage: 'discovery' }, NOW);
    expect(b.cards[0].stage).toBe('discovery');
  });
});

describe('the WIP limit of Plan and Build', () => {
  it.each(WIP_STAGES)('lets nothing over the limit into %s, neither by a move nor by an edit', (stage) => {
    const b = newBoard({ [stage]: 2 });
    for (let i = 0; i < 3; i++) add(b);
    moveCard(b, 'K-001', stage, null, NOW);
    moveCard(b, 'K-002', stage, null, NOW);
    expect(refusalCode(() => moveCard(b, 'K-003', stage, null, NOW))).toBe('wip_limit');
    expect(refusalCode(() => updateCard(b, 'K-003', { stage }, NOW))).toBe('wip_limit');
  });

  it('reordering inside a full stage is allowed', () => {
    const b = newBoard({ build: 2 });
    add(b);
    add(b);
    moveCard(b, 'K-001', 'build', null, NOW);
    moveCard(b, 'K-002', 'build', null, NOW);
    moveCard(b, 'K-002', 'build', 'K-001', NOW);
    expect(ids(b, 'build')).toEqual(['K-002', 'K-001']);
  });

  it('the other stages have no limit', () => {
    const b = newBoard({ plan: 1, build: 1 });
    for (let i = 0; i < 5; i++) add(b, 'Task', [{ text: 'works', done: false, result: 'Nobody has tried it yet' }]);
    for (const c of [...b.cards]) moveCard(b, c.id, 'verify', null, NOW, { ...AGENT_GATE, own_decisions: [] });
    expect(ids(b, 'verify')).toHaveLength(5);
  });

  it('a limit is checked when it is set', () => {
    const b = newBoard();
    setWip(b, 'plan', 5, HUMAN);
    expect(b.wip.plan).toBe(5);
    expect(refusalCode(() => setWip(b, 'design', 3, HUMAN))).toBe('not_wip_stage');
    expect(refusalCode(() => setWip(b, 'build', 0, HUMAN))).toBe('invalid_wip');
    expect(refusalCode(() => setWip(b, 'build', '3', HUMAN))).toBe('invalid_wip');
  });
});

describe('order within a stage', () => {
  it('moving before a card sets the place', () => {
    const b = newBoard();
    for (let i = 0; i < 3; i++) add(b);
    moveCard(b, 'K-003', 'inbox', 'K-001', NOW);
    expect(ids(b, 'inbox')).toEqual(['K-003', 'K-001', 'K-002']);
  });

  it('before_id must be in the target stage', () => {
    const b = newBoard();
    add(b);
    add(b);
    expect(refusalCode(() => moveCard(b, 'K-001', 'design', 'K-002', NOW))).toBe('before_not_in_stage');
  });

  it('an unknown card is a 404', () => {
    try {
      moveCard(newBoard(), 'K-404', 'inbox', null, NOW);
    } catch (e) {
      expect((e as Refusal).status).toBe(404);
      return;
    }
    throw new Error('expected a refusal');
  });
});

describe('checking the file', () => {
  it('finds structural damage', () => {
    expect(validateBoard([])).not.toEqual([]);
    const b = newBoard();
    add(b);
    (b.cards[0] as { stage: string }).stage = 'done';
    b.cards.push({ ...b.cards[0] });
    const problems = validateBoard(b).join(' ');
    expect(problems).toContain('stage');
    expect(problems).toContain('two places');
  });
});

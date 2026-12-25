// What the button over the board counts, and where a card goes when it is sent back. The buttons themselves only ask: the rules are in gates.test.ts.
import { describe, expect, it } from 'vitest';
import { STAGES, askQuestion, createCard, emptyBoard, moveCard } from '../src/domain/board';
import type { Card, Criterion, StageId } from '../src/domain/board';
import { returnStage, unmetOf, waitingFor } from '../src/kanban/waiting';

const NOW = '2026-12-26T10:00:00+05:00';
const all = { write: true, lead: true };
const met: Criterion = { text: 'The payment goes through', done: true };
const failed: Criterion = { text: 'The email comes', done: false, failed: true, result: '38 of 40' };
const open: Criterion = { text: 'The receipt is right', done: false };

function world() {
  const board = emptyBoard();
  const add = (stage: StageId, criteria: Criterion[]): Card => Object.assign(createCard(board, { title: `In ${stage}`, criteria: ['x'] }, NOW), { stage, criteria });
  const [ready, unmet, atWork] = [add('verify', [met]), add('verify', [met, open, failed]), add('build', [open])];
  add('release', [met]);
  askQuestion(board, atWork.id, { question: 'Which bank?', options: ['One', 'Two'] }, NOW);
  return { board, ready, unmet, atWork };
}

describe('what waits for the person', () => {
  it('is work in Verify, what can be accepted apart from what cannot, and the questions of agents in any stage', () => {
    const { board, ready, unmet, atWork } = world();
    const w = waitingFor(board.cards, all);
    expect([w.ready.map((c) => c.id), w.unmet.map((c) => c.id), w.questions.map((q) => [q.card.id, q.question.text]), w.total]).toEqual([[ready.id], [unmet.id], [[atWork.id, 'Which bank?']], 3]);
  });

  it('a member is not told of work that somebody else accepts, and a viewer of nothing', () => {
    const { board } = world();
    expect([waitingFor(board.cards, { write: true, lead: false }).total, waitingFor(board.cards, { write: false, lead: false }).total]).toEqual([1, 0]);
  });

  it('what does not hold is said before what nobody has checked', () => {
    expect(unmetOf({ criteria: [met, open, failed] }).map((c) => c.text)).toEqual(['The email comes', 'The receipt is right']);
  });
});

describe('sent back by the button', () => {
  const from = (...stages: StageId[]) => returnStage({ history: stages.map((s) => ({ at: NOW, from: s, to: 'verify' as const })) });

  it('a card goes to where it was last handed over from', () => {
    expect([from('build'), from('build', 'plan')]).toEqual(['build', 'plan']);
  });

  it('and to Build when it came from before the work or from after it: a return always leads to work', () => {
    expect([from(), from('inbox'), from('discovery'), from('release')]).toEqual(['build', 'build', 'build', 'build']);
  });

  it('is a return for the board, whatever stage it was: it asks for the reason', () => {
    for (const { id } of STAGES) expect(['plan', 'build']).toContain(from(id === 'verify' ? 'build' : id));
    const { board, ready } = world();
    expect(() => moveCard(board, ready.id, returnStage(ready), null, NOW, { actor: 'human' })).toThrow(/redone|reason/i);
  });
});

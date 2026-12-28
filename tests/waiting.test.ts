// What the button over the board counts, and where a card goes when it is sent back. The buttons themselves only ask: the rules are in gates.test.ts.
import { describe, expect, it } from 'vitest';
import { STAGES, askQuestion, createCard, emptyBoard, moveCard, shelveCard } from '../src/domain/board';
import type { Card, Criterion, StageId } from '../src/domain/board';
import { changeTimeline } from '../src/domain/timeline';
import type { TimelineChange } from '../src/domain/timeline';
import { newsIn, pullTrouble, pullWords, seenCode } from '../src/kanban/pulls';
import { changedOf, returnStage, unmetOf, waitingFor } from '../src/kanban/waiting';
import { HUMAN } from './helpers';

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
    const w = waitingFor(board, all);
    expect([w.ready.map((c) => c.id), w.unmet.map((c) => c.id), w.questions.map((q) => [q.card.id, q.question.text]), w.total]).toEqual([[ready.id], [unmet.id], [[atWork.id, 'Which bank?']], 3]);
  });

  it('a member is not told of work that somebody else accepts, and a viewer of nothing', () => {
    const { board } = world();
    expect([waitingFor(board, { write: true, lead: false }).total, waitingFor(board, { write: false, lead: false }).total]).toEqual([1, 0]);
  });

  it('an accepted card comes back when there is other code in its pull request, for the one who accepts', () => {
    const { board, ready } = world();
    const accepted = board.cards.find((c) => c.stage === 'release') as Card;
    const ref = { url: 'https://github.com/example/shop/pull/1', state: 'open', checks: 'ok', review: null, title: null, sha: 'a'.repeat(40) } as const;
    const pulls = { repo: 'example/shop', problem: null, cards: { [accepted.id]: [{ ...ref, number: 1, changed: true as const }, { ...ref, number: 2 }], [ready.id]: [{ ...ref, number: 3 }] } };
    const w = waitingFor(board, all, pulls);
    expect([w.changed.map((c) => c.id), w.total]).toEqual([[accepted.id], 4]);
    expect(changedOf(accepted, pulls).map((p) => p.number)).toEqual([1]);
    expect(waitingFor(board, { write: true, lead: false }, pulls).total).toBe(1);
    expect(pullTrouble(pulls.cards[accepted.id]![0]!)).toBe(true);
    expect(pullWords({ ...ref, number: 1, state: 'merged', changed: true })).toBe('merged · the code has changed after it was accepted');
    // Another branch is another code, a closed one is not accepted at all, and what came after the look is news.
    const now = [{ ...ref, number: 1, base: 'below' }, { ...ref, number: 2, state: 'closed' as const }];
    expect([seenCode(now), newsIn(now, { 1: ref.sha }).map((p) => p.number), newsIn(now, seenCode(now) ?? {})]).toEqual([{ 1: `${ref.sha}>below` }, [1], []]);
    expect(pullWords(now[0]!)).toBe('open · into below, not the main branch · checks passed');
    expect([seenCode(pulls.cards[accepted.id]), seenCode([{ ...ref, number: 4, sha: undefined }]), seenCode(undefined)]).toEqual([{ 1: ref.sha, 2: ref.sha }, undefined, undefined]);
  });

  it('a milestone whose cards are all accepted waits for the word of the one who leads, until they say it', () => {
    const { board, unmet, atWork } = world();
    const change = (c: TimelineChange) => changeTimeline(board, c, NOW, HUMAN);
    const accepted = board.cards.find((c) => c.stage === 'release') as Card;
    const waiting = (can = all) => waitingFor(board, can).milestones.map((m) => m.title);
    change({ do: 'add', title: 'Pilot', due: '2027-01-20', cards: [accepted.id] });
    change({ do: 'add', title: 'Shop', due: '2027-02-20', cards: [unmet.id, atWork.id] });
    change({ do: 'add', title: 'Not begun', due: '2027-01-10' });
    expect([waiting(), waitingFor(board, all).total]).toEqual([['Pilot'], 4]);
    expect([waiting({ write: true, lead: false }), waiting({ write: false, lead: false })]).toEqual([[], []]);
    // Out of sight is not out of the milestone.
    shelveCard(board, accepted.id, 'archive', null, NOW, HUMAN);
    expect(waiting()).toEqual(['Pilot']);
    change({ do: 'cancel_project', reason: 'The shop is sold' });
    expect(waiting()).toEqual([]);
    change({ do: 'restore_project' });
    change({ do: 'reach', id: 'M-1' });
    expect([waiting(), waitingFor(board, all).total]).toEqual([[], 3]);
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
    expect(() => moveCard(board, ready.id, returnStage(ready), null, NOW, { actor: 'human' })).toThrow(/^Say in one line what to redo/);
  });
});

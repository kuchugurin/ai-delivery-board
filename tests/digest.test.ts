// The activity log told as stories. The log itself is checked in session.test.ts; here is only how it reads.
import { describe, expect, it } from 'vitest';
import type { ActivityEntry } from '../server/activity';
import { chainOf, digest, refusalWords, refusalsIn, ruleHints, tally } from '../src/kanban/digest';

let n = 0;
const entry = (over: Partial<ActivityEntry>): ActivityEntry => ({
  n: ++n, prev: '', hash: '', at: '2026-12-22T10:00:00Z', actor: 'agent', agent: { name: 'Claude Code', model: 'claude-opus-5-6', session: 's' }, action: 'update', card: 'K-001', from: null, to: null, fields: [], refused: null, board_version: 1, ...over,
});
/** As the server sends them: newest first. */
const log = (...items: Array<Partial<ActivityEntry>>) => {
  n = 0;
  return items.map(entry).reverse();
};

describe('stories', () => {
  it('tells the day of a card in one story, in the order it happened', () => {
    const [story, ...rest] = digest(
      log({ action: 'take', at: '2026-12-22T09:00:00Z' }, { action: 'move', from: 'plan', to: 'build' }, {}, {}, { action: 'move', from: 'build', to: 'verify' }, { action: 'leave', at: '2026-12-22T11:00:00Z' }),
      0,
    );
    expect(rest).toEqual([]);
    expect(story.steps).toEqual([
      { action: 'take', to: null, times: 1 },
      { action: 'move', to: 'build', times: 1 },
      { action: 'update', to: null, times: 2 },
      { action: 'move', to: 'verify', times: 1 },
      { action: 'leave', to: null, times: 1 },
    ]);
    expect([story.since, story.until]).toEqual(['2026-12-22T09:00:00Z', '2026-12-22T11:00:00Z']);
  });
  it('keeps days, cards and people apart', () => {
    const stories = digest(log({ at: '2026-12-21T10:00:00Z' }, {}, { card: 'K-002' }, { actor: 'human', agent: null }), 0);
    expect(stories.map((s) => [s.day, s.card, s.human])).toEqual([
      ['2026-12-22', 'K-001', true],
      ['2026-12-22', 'K-002', false],
      ['2026-12-22', 'K-001', false],
      ['2026-12-21', 'K-001', false],
    ]);
  });
  it('does not show a refused step as done, and counts repeated refusals', () => {
    const [story] = digest(log({ action: 'move', from: 'build', to: 'release', refused: 'human_only' }, { action: 'move', from: 'build', to: 'release', refused: 'human_only' }), 0);
    expect(story.steps).toEqual([]);
    expect(story.refusals).toEqual([{ code: 'human_only', times: 2, actions: ['move'] }]);
  });
  it('says the same number of refusals on the button as in the line above it', () => {
    const entries = log({ refused: 'human_only' }, { refused: 'human_only' }, { refused: 'card_taken', agent: { name: 'Codex', model: 'gpt-6-astra', session: 'c' } }, {});
    expect(refusalsIn(digest(entries, 0))).toBe(3);
    expect(tally(entries, 0).refused).toBe(3);
  });
  it('tells a new order in the column from a move, and is silent about reading the journal', () => {
    const stories = digest(log({ action: 'ack', card: null }, { action: 'move', from: 'plan', to: 'plan' }), 0);
    expect(stories).toHaveLength(1);
    expect(stories[0].steps).toEqual([{ action: 'reorder', to: null, times: 1 }]);
  });
  it('sees a move in an edit that carried a new stage', () => {
    const entries = log({ from: 'build', to: 'verify', fields: ['state', 'stage'] }, { actor: 'human', agent: null, from: 'verify', to: 'release' }, { from: 'build', to: 'build' });
    expect(digest(entries, 0).map((s) => s.steps)).toEqual([[{ action: 'move', to: 'verify', times: 1 }, { action: 'update', to: null, times: 1 }], [{ action: 'move', to: 'release', times: 1 }]]);
    expect(tally(entries, 0)).toEqual({ byAgents: 1, handedOver: 1, asked: 0, accepted: 1, refused: 0 });
  });
  it('marks what happened after the last visit', () => {
    expect(digest(log({}, { card: 'K-002' }), 1).map((s) => [s.card, s.fresh])).toEqual([['K-002', true], ['K-001', false]]);
  });
});

it('counts what has happened after the last visit: each card once, a refusal is not work', () => {
  const entries = log(
    { card: 'K-009' },
    {},
    { action: 'move', from: 'build', to: 'verify' },
    { action: 'move', from: 'verify', to: 'release', refused: 'human_only' },
    { actor: 'human', agent: null, action: 'move', from: 'verify', to: 'release', card: 'K-002' },
    { actor: 'human', agent: null, action: 'move', from: 'build', to: 'verify', card: 'K-003' },
  );
  expect(tally(entries, 1)).toEqual({ byAgents: 1, handedOver: 1, asked: 0, accepted: 1, refused: 1 });
  expect(tally(entries, 6)).toEqual({ byAgents: 0, handedOver: 0, asked: 0, accepted: 0, refused: 0 });
});

it('says a refusal in words, and an unknown one by its code', () => {
  expect(refusalWords('human_only')).toBe('only a human decides this');
  expect(refusalWords('other_agent_required')).toBe('another agent has to check this criterion');
  expect(refusalWords('result_required')).toBe('it was not said what the check gave');
  expect(refusalWords('own_decisions_required')).toBe('it was not said what the agent decided by itself');
  expect(refusalWords('title_too_long')).toBe('too long or too many (title_too_long)');
  expect(refusalWords('brand_new')).toBe('the board did not accept it (brand_new)');
});

describe('what is said about the log', () => {
  it('it is called changed only where a line of its chain does not hold', () => {
    expect([{ broken_at: null }, { broken_at: 1 }, { broken_at: 12 }].map(chainOf)).toEqual(['whole', 'broken', 'broken']);
    expect(chainOf({})).toBe('none'); // a server keeps the log in its database and says nothing about a chain
  });
});

describe('where a rule that said no can be changed', () => {
  const terms = (code: string, ...actions: string[]) => ruleHints(code, actions).map((h) => h.term);

  it('says the place, or that the rule is always on', () => {
    expect(ruleHints('wip_limit', ['move'])[0]?.text).toBe('You can change it: the pencil in the header of Plan or Build.');
    for (const code of ['release_from_verify', 'own_decisions_required']) expect(ruleHints(code, ['move'])[0]?.text).toMatch(/^Always on/);
  });

  it('one code can stand for several rules: each is named once, by what was tried', () => {
    expect(terms('human_only', 'move', 'update')).toEqual(['Who accepts work', 'Edits of a card']);
    expect(terms('human_only', 'commit', 'push')).toEqual(['Commit and push']);
    expect(terms('human_only', 'delete', 'wip')).toEqual(['Only a human']);
  });

  it('a request that was simply wrong has no rule behind it', () => {
    for (const code of ['title_too_long', 'invalid_fixes', 'nothing_to_change', 'brand_new']) expect(ruleHints(code, ['update'])).toEqual([]);
  });
});

it('a question of an agent is news, and its answer is not another one', () => {
  const entries = log({ action: 'ask' }, { action: 'answer', actor: 'human', agent: null }, { action: 'ask', refused: 'invalid_options' });
  expect(tally(entries, 0)).toEqual({ byAgents: 1, handedOver: 0, asked: 1, accepted: 0, refused: 1 });
});

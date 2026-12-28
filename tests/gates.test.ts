// What an agent cannot do, and what a card must have on its way. These rules are the reason the board exists.
import { describe, expect, it } from 'vitest';
import { LIMITS, Refusal, acceptedOnWord, createCard, deleteCard, emptyBoard, metCount, moveCard, moveRefusal, ownDecisionsOf, reportAsked, restoreCard, setWip, shelveCard, updateCard, upgradeBoard, validateBoard } from '../src/domain/board';
import type { Board, Card, Gate, NotAnother, Report, StageId } from '../src/domain/board';
import { AGENT, HUMAN, REPORT } from './helpers';

const NOW = '2026-10-20T12:00:00+03:00';
const DONE = [{ text: 'works', done: true }];

const code = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  return 'allowed';
};

function card(stage: StageId, extra: Partial<Card> = {}): Board {
  const b = emptyBoard();
  const c = createCard(b, { title: 'x', criteria: DONE }, NOW, HUMAN);
  Object.assign(c, { stage }, extra);
  return b;
}

describe('a card goes back with a reason', () => {
  const why = (extra: object = {}) => ({ ...HUMAN, reason: 'The total is wrong', ...extra });
  it.each([['verify', 'build'], ['verify', 'inbox'], ['release', 'build'], ['retro', 'plan']] as const)('%s to %s', (from, to) => {
    expect(code(() => moveCard(card(from), 'K-001', to, null, NOW, HUMAN))).toBe('return_reason_required');
    expect(code(() => updateCard(card(from), 'K-001', { stage: to }, NOW, HUMAN))).toBe('return_reason_required');
    for (const run of [(b: Board) => moveCard(b, 'K-001', to, null, NOW, why()), (b: Board) => updateCard(b, 'K-001', { stage: to }, NOW, why())]) {
      const b = card(from);
      expect(run(b).history).toEqual([{ at: NOW, from, to, reason: 'The total is wrong' }]);
      // The agent learns it from the journal too.
      expect(b.journal[0]).toMatchObject({ reason: 'The total is wrong', text: expect.stringContaining('"The total is wrong"') });
      expect(validateBoard(b)).toEqual([]);
    }
  });

  it('an agent owes it as well, and nothing is changed by a refusal', () => {
    const b = card('verify');
    expect(code(() => updateCard(b, 'K-001', { stage: 'build', title: 'y' }, NOW, AGENT))).toBe('return_reason_required');
    expect(b).toEqual(card('verify'));
    expect(moveCard(b, 'K-001', 'build', null, NOW, { ...AGENT, reason: 'A check failed' }).history[0]?.reason).toBe('A check failed');
  });

  it('is one real line', () => {
    for (const [reason, refusal] of [['', 'return_reason_required'], [' \u200b - ', 'return_reason_required'], [7, 'return_reason_required'], ['a\nb', 'invalid_reason'], ['x'.repeat(201), 'reason_too_long']] as const) {
      expect(code(() => moveCard(card('verify'), 'K-001', 'build', null, NOW, why({ reason })))).toBe(refusal);
    }
  });

  it.each([['build', 'plan'], ['release', 'verify'], ['build', 'verify'], ['verify', 'release']] as const)('%s to %s needs none and keeps none', (from, to) => {
    expect(moveCard(card(from), 'K-001', to, null, NOW, why()).history).toEqual([{ at: NOW, from, to }]);
  });

  it('a return made before the rule stays valid', () => {
    const b = card('build', { history: [{ at: NOW, from: 'verify', to: 'build' }] });
    expect(validateBoard(b)).toEqual([]);
    Object.assign(b.cards[0]?.history[0] ?? {}, { reason: 7 });
    expect(validateBoard(b)).toHaveLength(1);
  });
});

describe('a hand-over says what the agent decided by itself', () => {
  const says = (own_decisions: unknown): Gate => ({ ...AGENT, own_decisions });
  const handed = (gate: Gate, from: StageId = 'build') => moveCard(card(from), 'K-001', 'verify', null, NOW, gate).history;

  it.each(['inbox', 'plan', 'build'] as const)('from %s: without the list the card stays where it is', (from) => {
    const b = card(from);
    expect(code(() => moveCard(b, 'K-001', 'verify', null, NOW, AGENT))).toBe('own_decisions_required');
    expect(code(() => updateCard(b, 'K-001', { stage: 'verify', state: 'done' }, NOW, AGENT))).toBe('own_decisions_required');
    expect(b).toEqual(card(from));
  });

  it('the list stays at the move, also when it is empty', () => {
    expect(handed(says(['  Search by \u00abname\u00bb  only ']))).toEqual([{ at: NOW, from: 'build', to: 'verify', own_decisions: ['Search by "name" only'] }]);
    expect(handed(says([]))).toEqual([{ at: NOW, from: 'build', to: 'verify', own_decisions: [] }]);
    expect(updateCard(card('build'), 'K-001', { stage: 'verify' }, NOW, says(['No export'])).history.at(-1)?.own_decisions).toEqual(['No export']);
  });

  it.each([
    ['not a list', 'nothing', 'invalid_own_decisions'],
    ['an empty line', ['No export', ' - '], 'invalid_own_decisions'],
    ['not a text', [7], 'invalid_own_decisions'],
    ['a long line', ['x'.repeat(LIMITS.ownDecision + 1)], 'own_decision_too_long'],
    ['a long list', Array.from({ length: LIMITS.ownDecisions + 1 }, (_, i) => `Choice ${i}`), 'too_many_own_decisions'],
  ])('refused: %s', (_, said, expected) => {
    expect(code(() => handed(says(said)))).toBe(expected);
  });

  it('a human is not asked, and other moves neither ask nor keep it', () => {
    expect(handed({ ...HUMAN, own_decisions: ['x'] })).toEqual([{ at: NOW, from: 'build', to: 'verify' }]);
    expect(moveCard(card('verify'), 'K-001', 'build', null, NOW, { ...says(['x']), reason: 'No test' }).history).toEqual([{ at: NOW, from: 'verify', to: 'build', reason: 'No test' }]);
  });

  it('after a return there is a second list, and the first one is not lost', () => {
    const b = card('build');
    moveCard(b, 'K-001', 'verify', null, NOW, says(['No export']));
    moveCard(b, 'K-001', 'build', null, NOW, { ...HUMAN, reason: 'Add the export' });
    moveCard(b, 'K-001', 'verify', null, NOW, says(['The export is CSV only']));
    expect(ownDecisionsOf(b.cards[0]).map((x) => x.list)).toEqual([['The export is CSV only'], ['No export']]);
    expect(validateBoard(b)).toEqual([]);
    Object.assign(b.cards[0].history[0], { own_decisions: 'No export' });
    expect(validateBoard(b)).toHaveLength(1);
  });
});

describe('a hand-over says what came out on every criterion', () => {
  const agent = (name = 'Codex', notAnother: NotAnother | null = 'same'): Gate => ({ ...AGENT, name, notAnother: () => notAnother, own_decisions: [] });
  const with_ = (criteria: Card['criteria'], stage: StageId = 'build') => card(stage, { criteria });
  const hand = (b: Board, gate: Gate = agent()) => moveCard(b, 'K-001', 'verify', null, NOW, gate);
  const refusal = (fn: () => unknown): string => {
    try {
      fn();
    } catch (e) {
      return e instanceof Refusal ? `${e.code}: ${e.message}` : String(e);
    }
    return 'allowed';
  };
  const works = { text: 'works', done: true, result: '40 of 40', checked_by: 'Codex' };

  it.each<[string, Card['criteria'][number]]>([
    ['open without a word', { text: 'prints', done: false }],
    ['failed without a word', { text: 'prints', done: false, failed: true, checked_by: 'Codex' }],
    ['left to a person without a word', { text: 'prints', done: false, check_by: 'human' }],
    ['left to another agent without a word', { text: 'prints', done: false, check_by: 'other_agent' }],
  ])('refused: %s', (_, silent) => {
    const b = with_([works, silent]);
    const was = structuredClone(b);
    expect(refusal(() => hand(b))).toMatch(/^criteria_unanswered: .*Nothing is said about: 2 "prints"\./);
    expect(code(() => updateCard(b, 'K-001', { stage: 'verify' }, NOW, agent()))).toBe('criteria_unanswered');
    expect(b).toEqual(was);
    // The words may come with the move itself.
    const { text, check_by } = silent;
    expect(updateCard(b, 'K-001', { stage: 'verify', criteria: [works, { text, check_by, done: false, result: 'No printer here' }] }, NOW, agent()).stage).toBe('verify');
  });

  it.each<[string, Card['criteria'][number]]>([
    ['checked', works],
    ['failed, and it says how', { text: 'works', done: false, failed: true, result: '38 of 40', checked_by: 'Codex' }],
    ['not checked, and it says why', { text: 'works', done: false, result: 'No access to the test environment', checked_by: 'Codex' }],
    ['for a person, and it says what to look at', { text: 'works', done: false, check_by: 'human', result: 'Is the page calm', checked_by: 'Codex' }],
    ['checked by a person, who may be silent', { text: 'works', done: true, checked_by: null }],
    ['checked before results were kept', { text: 'works', done: true }],
  ])('goes on as before: %s', (_, criterion) => {
    const b = with_([criterion]);
    hand(b);
    expect(b.cards[0].criteria).toEqual([criterion]);
  });

  it('a person is not asked, and other moves of an agent are not either', () => {
    const silent = [{ text: 'prints', done: false }];
    expect(hand(with_(silent), HUMAN).stage).toBe('verify');
    expect(moveCard(with_(silent, 'plan'), 'K-001', 'build', null, NOW, agent()).stage).toBe('build');
  });

  it('names all that is missing at once, and a long criterion by its beginning', () => {
    const b = card('build', { track: 'full', criteria: [{ text: 'x'.repeat(200), done: false }, works, { text: 'prints', done: false }] });
    const said = refusal(() => hand(b, { ...agent(), own_decisions: undefined }));
    expect(said).toContain(`1 "${'x'.repeat(59)}…", 3 "prints"`);
    expect(said).toContain('also needs solution, review, own_decisions.');
    expect(refusal(() => hand(with_([{ text: 'prints', done: false }])))).not.toContain('also needs');
  });

  describe('after a return', () => {
    const back = (criteria: Card['criteria'], from: StageId = 'verify') => {
      const b = with_(criteria, from);
      moveCard(b, 'K-001', 'build', null, NOW, { ...HUMAN, reason: 'The total is wrong' });
      expect(validateBoard(b)).toEqual([]);
      return b;
    };
    const say = (b: Board, criterion: object, gate: Gate = agent()) => updateCard(b, 'K-001', { criteria: [{ text: 'works', ...criterion }] }, NOW, gate).criteria[0];

    it.each(['verify', 'release', 'retro'] as const)('from %s: the marks stay with their words and say that they are old', (from) => {
      const open = { text: 'prints', done: false, result: 'No printer here', checked_by: 'Codex' };
      const failed = { text: 'opens', done: false, failed: true as const, result: '9 s', checked_by: 'Codex' };
      const b = back([works, open, failed], from);
      expect(b.cards[0].criteria).toEqual([{ ...works, before_return: true }, open, { ...failed, before_return: true }]);
      expect(refusal(() => hand(b))).toMatch(/^criteria_unanswered: .*check again: 1 "works", 3 "opens"\./);
    });

    it('the same with a return that comes as an edit, and taking back an acceptance is not a return', () => {
      const b = with_([works], 'verify');
      expect(updateCard(b, 'K-001', { stage: 'plan' }, NOW, { ...HUMAN, reason: 'Wrong plan' }).criteria).toEqual([{ ...works, before_return: true }]);
      expect(moveCard(with_([works], 'release'), 'K-001', 'verify', null, NOW, HUMAN).criteria).toEqual([works]);
      expect(moveCard(with_([works], 'build'), 'K-001', 'plan', null, NOW, HUMAN).criteria).toEqual([works]);
    });

    it('the same result got again is a new one, and it has to be said', () => {
      const b = back([works]);
      expect(say(b, { done: true })).toEqual({ ...works, before_return: true });
      expect(say(b, { done: true, result: '40 of 40', before_return: true })).toEqual({ ...works, before_return: true }); // the whole card sent the way it was read
      expect(code(() => say(b, { done: true, result: '' }))).toBe('result_required');
      expect(say(b, { done: true, result: '40 of 40' })).toEqual(works);
      expect(hand(b).stage).toBe('verify');
    });

    it('what did not hold is answered too, also when a person or another agent checks it', () => {
      for (const check_by of [undefined, 'human', 'other_agent'] as const) {
        const b = back([{ text: 'works', done: false, failed: true, result: '38 of 40', checked_by: null, ...(check_by ? { check_by } : {}) }]);
        expect(code(() => hand(b))).toBe('criteria_unanswered');
        expect(say(b, { done: false, failed: false, result: 'Fixed: the sum of order 12' }).before_return).toBeUndefined();
        expect(hand(b).stage).toBe('verify');
      }
    });

    it('a yes that the agent may not renew is not asked of it, and goes along as an old one', () => {
      for (const theirs of [{ text: 'works', done: true, checked_by: null }, { ...works, check_by: 'other_agent' as const, checked_by: 'Claude Code' }]) {
        const b = back([theirs]);
        expect(hand(b).criteria).toEqual([{ ...theirs, before_return: true }]);
        expect(code(() => moveCard(structuredClone(b), 'K-001', 'release', null, NOW, HUMAN))).toBe('allowed');
      }
      const b = back([{ ...works, check_by: 'other_agent', checked_by: 'Claude Code' }]);
      expect(code(() => say(b, { done: true, result: '40 of 40' }))).toBe('other_agent_required');
      expect(say(b, { done: true, result: '40 of 40' }, agent('Claude Code', null))).toEqual({ ...works, check_by: 'other_agent', checked_by: 'Claude Code' });
    });

    it('a stricter checker does not make old words new', () => {
      const b = back([works]);
      expect(say(b, { done: true, check_by: 'human' })).toEqual({ ...works, done: false, check_by: 'human', before_return: true });
      expect(code(() => hand(b))).toBe('criteria_unanswered');
    });

    it('an old mark counts for nothing while the card is in work', () => {
      const b = back([works, { text: 'prints', done: true, checked_by: null }]);
      expect(metCount(b.cards[0])).toBe(0);
      updateCard(b, 'K-001', { criteria: [works, { text: 'prints', done: true }] }, NOW, agent());
      expect(metCount(b.cards[0])).toBe(1);
      expect(metCount(hand(b))).toBe(2);
    });

    it('nobody writes the mark but the board', () => {
      expect(say(with_([{ text: 'works', done: false }]), { done: true, result: '40 of 40', before_return: true })).toEqual(works);
      expect(createCard(emptyBoard(), { title: 'x', criteria: [{ text: 'works', done: true, before_return: true }] }, NOW, HUMAN).criteria[0].before_return).toBeUndefined();
      expect(validateBoard(with_([{ ...works, before_return: false } as unknown as Card['criteria'][number]]))).toHaveLength(1);
    });
  });
});

describe('acceptance is a human act', () => {
  it.each([
    ['accept', () => moveCard(card('verify'), 'K-001', 'release', null, NOW, AGENT)],
    ['accept through an edit', () => updateCard(card('verify'), 'K-001', { stage: 'release' }, NOW, AGENT)],
    ['close', () => moveCard(card('release'), 'K-001', 'retro', null, NOW, AGENT)],
    ['reopen', () => moveCard(card('release'), 'K-001', 'build', null, NOW, AGENT)],
    ['archive', () => shelveCard(card('release'), 'K-001', 'archive', null, NOW, AGENT)],
    ['trash accepted work', () => shelveCard(card('release'), 'K-001', 'trash', 'no', NOW, AGENT)],
    ['delete', () => deleteCard(card('inbox'), 'K-001', AGENT)],
    ['raise a WIP limit', () => setWip(card('inbox'), 'build', 99, AGENT)],
    ['rewrite the accepted commit message', () => updateCard(card('release'), 'K-001', { record: 'x' }, NOW, AGENT)],
    ['lower the data class', () => updateCard(card('build', { data_class: 'personal' }), 'K-001', { data_class: 'public' }, NOW, AGENT)],
    ['take a lighter track', () => updateCard(card('build', { track: 'full' }), 'K-001', { track: 'small' }, NOW, AGENT)],
    ['change who says OK', () => updateCard(card('build', { ok_owner: 'Anna' }), 'K-001', { ok_owner: 'agent' }, NOW, AGENT)],
    ['rewrite a criterion during Build', () => updateCard(card('build'), 'K-001', { criteria: ['easier'] }, NOW, AGENT)],
  ])('an agent cannot %s', (_name, run) => {
    expect(code(run)).toBe('human_only');
  });

  it('no setting and no quoted word lets an agent accept', () => {
    // An older board could say `accept_by: 'word'`: its file opens, and the word opens nothing.
    const old = (stage: StageId) => upgradeBoard({ ...card(stage), accept_by: 'word' }) as Board;
    expect(old('verify')).not.toHaveProperty('accept_by');
    expect(validateBoard(old('verify'))).toEqual([]);
    const quoting = { ...AGENT, word: 'Accepted, thank you' };
    for (const [from, to] of [['verify', 'release'], ['build', 'release'], ['release', 'retro'], ['release', 'build'], ['retro', 'release']] as const) {
      expect(code(() => moveCard(old(from), 'K-001', to, null, NOW, quoting)), `${from} to ${to}`).toBe('human_only');
    }
    // Neither does a file with the setting put back by hand: nothing reads it.
    expect(code(() => moveCard(Object.assign(card('verify'), { accept_by: 'word' }), 'K-001', 'release', null, NOW, quoting))).toBe('human_only');
    expect(code(() => updateCard(old('verify'), 'K-001', { stage: 'release' }, NOW, quoting))).toBe('human_only');
    expect(moveCard(old('verify'), 'K-001', 'release', null, NOW, HUMAN).stage).toBe('release');
  });

  it('a card accepted on a quote before that still shows it, until a human accepts the card again', () => {
    const b = card('release', { history: [{ at: NOW, from: 'verify', to: 'release', word: 'Accepted' }] });
    expect(validateBoard(b)).toEqual([]);
    shelveCard(b, 'K-001', 'archive', null, NOW, HUMAN);
    expect(acceptedOnWord(restoreCard(b, 'K-001', NOW, HUMAN))).toBe('Accepted');
    moveCard(b, 'K-001', 'verify', null, NOW, HUMAN);
    expect(acceptedOnWord(moveCard(b, 'K-001', 'release', null, NOW, HUMAN))).toBe(null);
  });

  it('stepping back to Plan does not open the criteria to an agent', () => {
    // Also when the card came to the board in Build, and its history has only the move out of it.
    const b = card('build');
    moveCard(b, 'K-001', 'plan', null, NOW, AGENT);
    expect(code(() => updateCard(b, 'K-001', { criteria: ['easier'] }, NOW, AGENT))).toBe('human_only');
    expect(code(() => updateCard(card('plan'), 'K-001', { criteria: ['easier'] }, NOW, AGENT))).toBe('allowed');
    const c = card('plan');
    moveCard(c, 'K-001', 'build', null, NOW, AGENT);
    moveCard(c, 'K-001', 'plan', null, NOW, AGENT);
    expect(code(() => updateCard(c, 'K-001', { criteria: ['easier'] }, NOW, AGENT))).toBe('human_only');
    expect(code(() => updateCard(c, 'K-001', { criteria: ['easier'] }, NOW, HUMAN))).toBe('allowed');
  });

  it.each([
    ['title', { title: 'another' }],
    ['criteria', { criteria: [{ text: 'works', done: true }, { text: 'and this', done: true }] }],
    ['record', { record: 'x' }],
    ['task size', { track: 'full' }],
    ['data class', { data_class: 'personal' }],
    ['date', { date: '2026-01-01' }],
  ])('accepted work is closed to an agent: %s', (_name, patch) => {
    for (const stage of ['release', 'retro'] as const) expect(code(() => updateCard(card(stage), 'K-001', patch, NOW, AGENT))).toBe('human_only');
  });

  it('what lives after acceptance stays open: state, next, section, estimate, pull requests', () => {
    const patch = { state: 'on the site', next: 'watch the errors', section: 'Shop', estimate_tokens: 5, pull_requests: [7] };
    expect(updateCard(card('release'), 'K-001', patch, NOW, AGENT)).toMatchObject(patch);
  });

  it('a forgotten argument means an agent, so it closes the gate', () => {
    expect(code(() => moveCard(card('verify'), 'K-001', 'release', null, NOW))).toBe('human_only');
    expect(code(() => deleteCard(card('inbox'), 'K-001'))).toBe('human_only');
  });

  it('an agent can do its own work: move up to Verify, tick and add criteria, tighten, trash with a reason', () => {
    const b = card('design');
    for (const stage of ['plan', 'build', 'verify'] as const) moveCard(b, 'K-001', stage, null, NOW, { ...AGENT, own_decisions: [] });
    updateCard(b, 'K-001', { criteria: [...DONE, 'and is fast'], data_class: 'confidential', track: 'full', ok_owner: 'Anna' }, NOW, AGENT);
    expect(b.cards[0]).toMatchObject({ stage: 'verify', data_class: 'confidential', track: 'full', ok_owner: 'Anna' });
    shelveCard(b, 'K-001', 'trash', 'duplicate', NOW, AGENT);
    restoreCard(b, 'K-001', NOW, AGENT);
    expect(b.cards[0].stage).toBe('verify');
  });

  it('accepted work comes back only by a human hand, and is not checked twice', () => {
    const b = card('release', { track: 'full', criteria: [{ text: 'works', done: false }] });
    shelveCard(b, 'K-001', 'archive', null, NOW, HUMAN);
    expect(code(() => restoreCard(b, 'K-001', NOW, AGENT))).toBe('human_only');
    restoreCard(b, 'K-001', NOW, HUMAN);
    expect(b.cards[0].stage).toBe('release');
  });

  it('a criterion that was accepted stays on the card when a human changes or removes it', () => {
    const accepted = [{ text: 'opens in 2 seconds', done: true, result: '1.4 s' }, { text: 'works offline', done: true }, { text: 'prints', done: true, result: 'one page' }];
    const b = card('release', { criteria: accepted });
    const edit = (criteria: object[], at = NOW, stage: StageId = 'release') => updateCard(b, 'K-001', { criteria, ...(stage === 'release' ? {} : { stage }) }, at, { ...HUMAN, reason: 'Too slow' }).former_criteria;
    expect(edit([accepted[2], accepted[0], accepted[1]])).toBeUndefined(); // in another order
    const first = [{ text: 'opens in 2 seconds', result: '1.4 s', at: NOW }];
    expect(edit([{ text: 'opens in 5 seconds', done: true }, accepted[1], accepted[2]])).toEqual(first);
    // The result was read before the yes as well, and a second change adds to the first.
    const LATER = '2026-10-21T09:00:00+03:00';
    const both = [...first, { text: 'prints', result: 'one page', at: LATER }];
    expect(edit([{ text: 'opens in 5 seconds', done: true }, accepted[1], { ...accepted[2], result: 'two pages' }], LATER)).toEqual(both);
    const back = [...both, { text: 'prints', result: 'two pages', at: LATER }];
    expect(edit([{ text: 'opens in 5 seconds', done: true }, accepted[1]], LATER, 'build')).toEqual(back);
    expect(validateBoard(b)).toEqual([]);
  });

  it('also when the card is taken back first, and then changed: a new result is not a change there', () => {
    const b = card('verify', { criteria: [{ text: 'opens in 2 seconds', done: true, result: '1.4 s' }, { text: 'works offline', done: true }] });
    const edit = (...criteria: (object | string)[]) => updateCard(b, 'K-001', { criteria }, NOW, HUMAN).former_criteria;
    expect(edit({ text: 'opens in 2 seconds', done: true, result: '1.4 s' }, { text: 'works without a net', done: true })).toBeUndefined(); // nobody has accepted it yet
    moveCard(b, 'K-001', 'release', null, NOW, HUMAN);
    moveCard(b, 'K-001', 'build', null, NOW, { ...HUMAN, reason: 'Too slow' });
    updateCard(b, 'K-001', { criteria: [{ text: 'opens in 2 seconds', done: true, result: '0.9 s' }, { text: 'works without a net' }] }, NOW, AGENT);
    expect(b.cards[0]).not.toHaveProperty('former_criteria');
    expect(edit('opens fast')).toEqual([{ text: 'opens in 2 seconds', result: '0.9 s', at: NOW }, { text: 'works without a net', at: NOW }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('the former criteria are written by the board and by nobody else', () => {
    for (const gate of [HUMAN, AGENT]) expect(code(() => updateCard(card('release'), 'K-001', { former_criteria: [] }, NOW, gate))).toBe('unknown_field');
  });
});

describe('the way into Release holds for a human too', () => {
  it.each(['inbox', 'discovery', 'design', 'plan', 'build'] as const)('not from %s', (from) => {
    expect(code(() => moveCard(card(from), 'K-001', 'release', null, NOW, HUMAN))).toBe('release_from_verify');
    expect(code(() => moveCard(card(from), 'K-001', 'retro', null, NOW, HUMAN))).toBe('retro_from_release');
  });

  it('every criterion is checked', () => {
    const b = card('verify', { criteria: [...DONE, { text: 'is safe', done: false }] });
    expect(code(() => moveCard(b, 'K-001', 'release', null, NOW, HUMAN))).toBe('criteria_open');
    updateCard(b, 'K-001', { criteria: [...DONE, { text: 'is safe', done: true }], stage: 'release' }, NOW, HUMAN);
    expect(b.cards[0].stage).toBe('release');
  });
});

describe('the report of a hand-over', () => {
  const from = (stage: StageId, extra: Partial<Card>) => card(stage, extra);
  const hand = (b: Board, gate: Partial<Gate>) => {
    let said: Report | null = null;
    moveCard(b, 'K-001', 'verify', null, NOW, { ...AGENT, own_decisions: [], onHandOver: (r) => (said = r), ...gate });
    return said as Report | null;
  };

  it('nothing is asked before the hand-over: no stage waits for documents', () => {
    const b = from('plan', { track: 'full', data_class: 'personal' });
    expect(moveRefusal(b, b.cards[0], 'build', AGENT, NOW.slice(0, 10))).toBeNull();
  });

  it('a large card needs the solution and the review, sensitive data its risks, a small one nothing', () => {
    const asked = (extra: Partial<Card>) => reportAsked(from('build', extra).cards[0]);
    expect(asked({ track: 'full' })).toEqual(['solution', 'review']);
    expect(asked({ track: 'full', data_class: 'confidential' })).toEqual(['solution', 'review', 'risks']);
    expect(asked({ track: 'trivial', data_class: 'personal' })).toEqual(['risks']);
    expect(asked({ track: 'small', data_class: 'internal' })).toEqual([]);
    expect(hand(from('build', { track: 'small' }), {})).toEqual({ solution: null, review: null, risks: null });
  });

  it('one refusal names everything that is missing', () => {
    const b = from('build', { track: 'full', data_class: 'personal' });
    const refused = (gate: Partial<Gate>) => {
      try {
        hand(b, gate);
      } catch (e) {
        return `${(e as Refusal).code}: ${(e as Refusal).message}`;
      }
    };
    expect(refused({ own_decisions: undefined })).toMatch(/^report_required: .* solution, review, risks, own_decisions,/);
    expect(refused({ report: { ...REPORT, review: ' - ' } })).toMatch(/^report_required: .* with review,/);
    expect(refused({ report: { ...REPORT, risks: 'x'.repeat(601) } })).toMatch(/^report_too_long: risks/);
    expect(b.cards[0].stage).toBe('build');
    expect(b.cards[0].history).toEqual([]);
    expect(hand(b, { report: REPORT })).toEqual(REPORT);
    expect(b.cards[0].stage).toBe('verify');
    expect(validateBoard(b)).toEqual([]);
  });

  it('the size and the class count as they are after the same edit', () => {
    const b = from('build', { track: 'small' });
    expect(code(() => updateCard(b, 'K-001', { track: 'full', stage: 'verify' }, NOW, { ...AGENT, own_decisions: [] }))).toBe('report_required');
  });

  it('a human is not asked, and accepts a card that came without a report', () => {
    const b = from('build', { track: 'full', data_class: 'personal', criteria: DONE });
    moveCard(b, 'K-001', 'verify', null, NOW, HUMAN);
    moveCard(b, 'K-001', 'release', null, NOW, HUMAN);
    expect(b.cards[0].stage).toBe('release');
  });
});

describe('the result of a check', () => {
  const agent = (name: string | null, notAnother: NotAnother | null = 'same') => ({ ...AGENT, name, notAnother: () => notAnother });
  const open = (extra: object = {}) => card('verify', { criteria: [{ text: 'works', done: false, ...extra }] });
  const set = (b: Board, criterion: object, gate: Gate = agent('Codex')) => updateCard(b, 'K-001', { criteria: [{ text: 'works', ...criterion }] }, NOW, gate).criteria[0];

  it('an agent that checks a criterion says what it got; a human may leave it out', () => {
    expect(code(() => set(open(), { done: true }))).toBe('result_required');
    expect(code(() => set(open(), { done: true, result: ' ' }))).toBe('result_required');
    expect(set(open(), { done: true, result: '40 of 40' })).toEqual({ text: 'works', done: true, result: '40 of 40', checked_by: 'Codex' });
    expect(set(open(), { done: true, result: 'ok' }, agent(null)).checked_by).toBe('');
    expect(set(open(), { done: true }, HUMAN)).toEqual({ text: 'works', done: true, checked_by: null });
    expect(code(() => createCard(emptyBoard(), { title: 'x', criteria: DONE }, NOW))).toBe('result_required');
  });

  it('failed and not checked are different, and neither lets the card into Release', () => {
    const failed = open();
    expect(set(failed, { done: false, failed: true, result: '38 of 40' })).toEqual({ text: 'works', done: false, failed: true, result: '38 of 40', checked_by: 'Codex' });
    const unchecked = open();
    expect(set(unchecked, { done: false, result: 'No access to the test environment' }).failed).toBeUndefined();
    for (const b of [failed, unchecked]) {
      expect(validateBoard(b)).toEqual([]);
      expect(code(() => moveCard(b, 'K-001', 'release', null, NOW, HUMAN))).toBe('criteria_open');
    }
    // The words that said why it is open cannot say that it holds.
    expect(code(() => set(failed, { done: true, result: '38 of 40' }))).toBe('result_required');
    expect(set(failed, { done: true, result: '40 of 40' })).toEqual({ text: 'works', done: true, result: '40 of 40', checked_by: 'Codex' });
  });

  it('a client that knows only {text, done} keeps the results, and a new mark drops the old words', () => {
    const b = open({ failed: true, result: '38 of 40', check_by: 'human', checked_by: 'Codex' });
    expect(set(b, { done: false })).toEqual({ text: 'works', done: false, failed: true, result: '38 of 40', check_by: 'human', checked_by: 'Codex' });
    expect(set(b, { done: true }, HUMAN)).toEqual({ text: 'works', done: true, check_by: 'human', checked_by: null });
    expect(set(b, { done: false })).toEqual({ text: 'works', done: false, check_by: 'human' });
  });

  it('nobody writes who has checked: the board does', () => {
    expect(set(open(), { done: true, result: 'ok', checked_by: null }).checked_by).toBe('Codex');
  });

  it('for another agent: not the one that did the work; it may still say that it fails', () => {
    const b = open({ check_by: 'other_agent' });
    expect(code(() => set(b, { done: true, result: 'ok' }))).toBe('other_agent_required');
    expect(set(b, { done: false, failed: true, result: '38 of 40' }).failed).toBe(true);
    expect(set(b, { done: true, result: 'ok' }, agent('Claude Code', null)).checked_by).toBe('Claude Code');
    expect(set(open({ check_by: 'other_agent' }), { done: true }, HUMAN).done).toBe(true);
  });

  it('and it says why this one is not another, and what to do about it', () => {
    const why = (gate: Gate): string => {
      try {
        set(open({ check_by: 'other_agent' }), { done: true, result: 'ok' }, gate);
      } catch (e) {
        return (e as Refusal).message.split('"works".')[1];
      }
      return 'taken';
    };
    expect([agent('Codex', 'same'), agent(null, 'nameless'), agent('Codex', 'unknown'), { ...AGENT, name: 'Codex' }, agent('Codex', null)].map(why)).toEqual([
      '',
      ' The board does not know who you are: give your name in the X-Agent-Name header.',
      ' The board does not know who did the work: leave it to a person.',
      ' The board does not know who did the work: leave it to a person.', // a board that does not ask who did the work
      'taken',
    ]);
  });

  it('for a human: no agent, also another one', () => {
    expect(code(() => set(open({ check_by: 'human' }), { done: true, result: 'ok' }, agent('Claude Code', null)))).toBe('human_only');
  });

  it('an agent makes the checker stricter but not less strict, and a mark given before does not count for the new one', () => {
    const b = open();
    set(b, { done: true, result: 'ok' });
    // The words stay under the name of who said them, also when the page sends them along.
    expect(set(structuredClone(b), { done: true, result: 'ok', check_by: 'human' }, HUMAN)).toEqual({ text: 'works', done: false, result: 'ok', check_by: 'human', checked_by: 'Codex' });
    expect(set(b, { done: true, check_by: 'other_agent' })).toEqual({ text: 'works', done: false, result: 'ok', check_by: 'other_agent', checked_by: 'Codex' });
    // Another agent may get the very same, but has to say it.
    expect(code(() => set(structuredClone(b), { done: true }, agent('Claude Code', null)))).toBe('result_required');
    expect(set(structuredClone(b), { done: true, result: 'ok' }, agent('Claude Code', null)).checked_by).toBe('Claude Code');
    expect(set(b, { done: false, check_by: 'human' }).check_by).toBe('human');
    for (const check_by of ['other_agent', null]) expect(code(() => set(b, { done: false, check_by }))).toBe('human_only');
    expect(set(b, { done: false, check_by: null }, HUMAN).check_by).toBeUndefined();
    // What a human has checked stays checked.
    const own = open();
    set(own, { done: true }, HUMAN);
    expect(set(own, { done: true, check_by: 'human' }).done).toBe(true);
  });

  it('is one line, and the values are known ones', () => {
    expect(code(() => set(open(), { done: true, result: 'x'.repeat(301) }))).toBe('result_too_long');
    expect(code(() => set(open(), { done: false, check_by: 'nobody' }))).toBe('invalid_check_by');
    for (const extra of [{ failed: true, done: true }, { failed: false }, { result: 7 }, { check_by: 'nobody' }, { checked_by: 7 }]) {
      expect(validateBoard(open(extra))).toHaveLength(1);
    }
  });
});

describe('a card that repairs another', () => {
  it('names a card of the same board, not itself; null removes it', () => {
    const b = card('verify');
    const c = createCard(b, { title: 'y', fixes: 'K-001' }, NOW, AGENT);
    expect(c.fixes).toBe('K-001');
    expect(validateBoard(b)).toEqual([]);
    for (const fixes of ['K-999', 'K-002', 'seven', 7]) expect(code(() => updateCard(b, 'K-002', { fixes }, NOW, AGENT))).toBe('invalid_fixes');
    expect(updateCard(b, 'K-002', { fixes: null }, NOW, AGENT).fixes).toBeNull();
  });

  it('stays when the other one is deleted, and the card can still be edited', () => {
    const b = card('inbox');
    createCard(b, { title: 'y', fixes: 'K-001' }, NOW, AGENT);
    deleteCard(b, 'K-001', HUMAN);
    expect(updateCard(b, 'K-002', { title: 'z', fixes: 'K-001' }, NOW, HUMAN).title).toBe('z');
  });
});

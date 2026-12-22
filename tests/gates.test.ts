// What an agent cannot do, and what a card must have on its way. These rules are the reason the board exists.
import { describe, expect, it } from 'vitest';
import { ARTIFACTS, Refusal, acceptedOnWord, createCard, deleteCard, emptyBoard, moveCard, moveRefusal, restoreCard, setAcceptMode, setWip, shelveCard, updateCard, validateBoard } from '../src/domain/board';
import type { Board, Card, StageId } from '../src/domain/board';
import { AGENT, HUMAN } from './helpers';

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
  const c = createCard(b, { title: 'x', criteria: DONE }, NOW);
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

  it('on the word of a human an agent makes one move only, and the other rules still hold', () => {
    const word = { ...AGENT, word: 'Accepted, thank you' };
    const by = (stage: StageId, extra: Partial<Card> = {}) => Object.assign(card(stage, extra), { accept_by: 'word' as const });
    expect(code(() => setAcceptMode(card('inbox'), 'word', AGENT))).toBe('human_only');
    const b = by('verify');
    expect(acceptedOnWord(moveCard(b, 'K-001', 'release', null, NOW, word))).toBe('Accepted, thank you');
    expect(code(() => moveCard(by('verify'), 'K-001', 'release', null, NOW, AGENT))).toBe('word_required');
    expect(code(() => moveCard(by('verify'), 'K-001', 'release', null, NOW, { ...AGENT, word: 'x'.repeat(501) }))).toBe('word_too_long');
    expect(code(() => updateCard(by('verify'), 'K-001', { stage: 'release' }, NOW, AGENT))).toBe('word_required');
    for (const [from, to] of [['build', 'release'], ['release', 'retro'], ['release', 'build'], ['retro', 'release']] as const) {
      expect(code(() => moveCard(by(from), 'K-001', to, null, NOW, word))).toBe('human_only');
    }
    expect(code(() => moveCard(by('verify', { criteria: [{ text: 'works', done: false }] }), 'K-001', 'release', null, NOW, word))).toBe('criteria_open');
    expect(code(() => moveCard(by('verify', { track: 'full' }), 'K-001', 'release', null, NOW, { ...word, artifacts: [] }))).toBe('artifacts_required');
    expect(code(() => shelveCard(by('release'), 'K-001', 'archive', null, NOW, word))).toBe('human_only');
  });

  it('a quote must have words in it', () => {
    for (const word of ['', '   ', '\u200b', '...', '\u2060\u00ad']) {
      const b = Object.assign(card('verify'), { accept_by: 'word' as const });
      expect(code(() => moveCard(b, 'K-001', 'release', null, NOW, { ...AGENT, word }))).toBe('word_required');
    }
  });

  it('the quote stays with the card through the archive, and goes when a human accepts the card again by hand', () => {
    const b = Object.assign(card('verify'), { accept_by: 'word' as const });
    moveCard(b, 'K-001', 'release', null, NOW, { ...AGENT, word: 'Accepted' });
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

  it('a human who accepts by hand leaves no quote', () => {
    const b = Object.assign(card('verify'), { accept_by: 'word' as const });
    expect(acceptedOnWord(moveCard(b, 'K-001', 'release', null, NOW, { ...HUMAN, word: 'x' }))).toBe(null);
  });

  it('a forgotten argument means an agent, so it closes the gate', () => {
    expect(code(() => moveCard(card('verify'), 'K-001', 'release', null, NOW))).toBe('human_only');
    expect(code(() => deleteCard(card('inbox'), 'K-001'))).toBe('human_only');
  });

  it('an agent can do its own work: move up to Verify, tick and add criteria, tighten, trash with a reason', () => {
    const b = card('design');
    for (const stage of ['plan', 'build', 'verify'] as const) moveCard(b, 'K-001', stage, null, NOW, AGENT);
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
    restoreCard(b, 'K-001', NOW, { actor: 'human', artifacts: [] });
    expect(b.cards[0].stage).toBe('release');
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

describe('artifacts', () => {
  const need = (from: StageId, to: StageId, artifacts: string[], extra: Partial<Card>) => {
    const b = card(from, extra);
    return moveRefusal(b, b.cards[0], to, { actor: 'human', artifacts });
  };
  const all = ARTIFACTS.map((a) => a.file);

  it('full track: design and threat model before Build, everything before Release', () => {
    const full = { track: 'full' } as const;
    expect(need('design', 'plan', [], full)).toBeNull();
    expect(need('plan', 'build', [], full)?.message).toContain('design.md, threat-model.md');
    expect(need('plan', 'build', ['design.md', 'threat-model.md'], full)).toBeNull();
    expect(need('inbox', 'verify', [], full)?.code).toBe('artifacts_required'); // jumping over Build does not help
    expect(need('build', 'verify', [], full)).toBeNull(); // already past that gate
    expect(need('verify', 'release', ['verification.md', 'review.md'], full)?.message).toContain('design.md');
    expect(need('verify', 'release', all, full)).toBeNull();
  });

  it('sensitive data needs a threat model on any track; the rest needs nothing', () => {
    expect(need('plan', 'build', [], { track: 'trivial', data_class: 'personal' })?.message).toMatch(/: threat-model\.md\.$/);
    expect(need('plan', 'build', [], { track: 'small', data_class: 'internal' })).toBeNull();
    expect(need('verify', 'release', [], { track: 'small' })).toBeNull();
  });

  it('a card that became full on the way still owes them all at Release', () => {
    const b = card('build');
    updateCard(b, 'K-001', { track: 'full' }, NOW, AGENT);
    moveCard(b, 'K-001', 'verify', null, NOW, AGENT);
    expect(code(() => moveCard(b, 'K-001', 'release', null, NOW, { actor: 'human', artifacts: [] }))).toBe('artifacts_required');
  });
});

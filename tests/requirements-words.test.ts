// How the page speaks of pinned requirements: what showed one, what a card says of it, and what stands in the list "Waiting for you".
import { afterEach, describe, expect, it } from 'vitest';
import { createCard, emptyBoard, moveCard, updateCard } from '../src/domain/board';
import type { Board, Card, Gate } from '../src/domain/board';
import { turnRequirement } from '../src/domain/requirements';
import { linesOf } from '../src/domain/waiting';
import { setLangResolver } from '../src/i18n';
import { newsOf } from '../src/kanban/form';
import { groupsOf, wordOf } from '../src/kanban/queue/lines';
import { heldRows, proofWords, turnedWords } from '../src/kanban/requirements';
import { AGENT, HUMAN } from './helpers';

const on = (day: number) => `2026-12-${String(day).padStart(2, '0')}T12:00:00+03:00`;
const PRICE = 'The price in the email is the price on the site';
const CODEX: Gate = { ...AGENT, name: 'Codex', notAnother: () => 'same', own_decisions: [] };
const last = (b: Board): Card => b.cards.find((c) => c.id === 'K-002') as Card;

/** K-001 is accepted with a pinned criterion, and K-002 of the same section stands in Verify with this answer about it. */
function handed(state: string): Board {
  const b = emptyBoard();
  createCard(b, { title: 'Email', section: 'Orders', criteria: [PRICE] }, on(1), HUMAN);
  updateCard(b, 'K-001', { criteria: [{ text: PRICE, done: true, result: '12 of 12', pin: true }] }, on(1), HUMAN);
  moveCard(b, 'K-001', 'verify', null, on(1), HUMAN);
  moveCard(b, 'K-001', 'release', null, on(1), HUMAN);
  createCard(b, { title: 'Promo codes', section: 'Orders', criteria: ['The code works'] }, on(2), HUMAN);
  moveCard(b, 'K-002', 'build', null, on(2), HUMAN);
  updateCard(b, 'K-002', { criteria: [{ text: 'The code works', done: true, result: '5 of 5' }], requirements: [{ id: 'R-1', state: state as 'holds', result: 'Ran it', test: state === 'unchecked' ? undefined : 'price-mail' }] }, on(2), CODEX);
  moveCard(b, 'K-002', 'verify', null, on(3), CODEX);
  return b;
}

afterEach(() => setLangResolver(() => 'en'));

describe('what showed a requirement', () => {
  it('is a test, a person, another agent, or only the word of the one that did the work: never two of them alike', () => {
    const said = [{ test: 'price-mail', checked_by: 'Codex' }, { checked_by: null }, { checked_by: 'claude-code', other: true as const }, { checked_by: 'Codex' }, {}];
    expect(said.map((p) => proofWords(p, true))).toEqual(['test price-mail', 'checked by you', 'checked by Claude Code', 'by the word of the agent', 'nobody knows who checked']);
    expect(proofWords({ checked_by: null }, false)).toBe('checked by a person');
  });

  it('of work that is not accepted yet is compared with those who did it', () => {
    expect([['Codex'], ['claude-code'], []].map((authors) => proofWords({ checked_by: 'Codex' }, true, authors))).toEqual(['by the word of the agent', 'checked by Codex', 'by the word of the agent']);
  });

  it('is said in Russian too', () => {
    setLangResolver(() => 'ru');
    expect([proofWords({ test: 'price-mail' }, true), proofWords({ checked_by: null }, true), proofWords({ checked_by: 'Codex' }, true)]).toEqual(['тест price-mail', 'проверили вы', 'со слов агента']);
    expect([turnedWords({ now: 'x' }, true), turnedWords({ now: null }, true), turnedWords({ now: null, by: 'Анна' }, false)]).toEqual(['изменили вы', 'сняли вы', 'снято, Анна']);
  });
});

describe('the rows under the criteria', () => {
  it('say what the agent has found, and after new words that nobody has checked them', () => {
    const b = handed('broken');
    expect(heldRows(b, last(b), false, true)).toMatchObject([{ key: 'R-1', text: PRICE, state: 'broken', answer: { result: 'Ran it' }, turned: null, old: false }]);
    turnRequirement(b, 'R-1', { do: 'change', text: 'The price in the email has the discount in it', reason: 'The discount is the point', card: 'K-002' }, on(4), HUMAN);
    expect(heldRows(b, last(b), false, true)).toMatchObject([{ text: 'The price in the email has the discount in it', state: 'unchecked', answer: null, turned: { words: 'you changed it', reason: 'The discount is the point' } }]);
    // Accepted, it goes on saying what it broke and why that was let through.
    moveCard(b, 'K-002', 'release', null, on(4), HUMAN);
    expect(heldRows(b, last(b), true, true)).toMatchObject([
      { text: PRICE, state: 'broken', turned: { words: 'you changed it', reason: 'The discount is the point' }, requirement: null },
      { text: 'The price in the email has the discount in it', state: 'unchecked', turned: null },
    ]);
  });

  it('tell why a broken one was let through, from whichever card the words were changed', () => {
    const b = handed('broken');
    turnRequirement(b, 'R-1', { do: 'drop', reason: 'No emails any more', card: 'K-001' }, on(4), HUMAN);
    moveCard(b, 'K-002', 'release', null, on(4), HUMAN);
    expect(heldRows(b, last(b), true, true)).toMatchObject([{ state: 'broken', turned: { words: 'you dropped it', reason: 'No emails any more' } }]);
  });

  it('show an answer from before a return in Build, and do not count it when the work is handed over again', () => {
    const b = handed('holds');
    moveCard(b, 'K-002', 'build', null, on(4), { ...HUMAN, reason: 'The total is wrong' });
    expect(heldRows(b, last(b), false, true)).toMatchObject([{ state: 'holds', old: true }]);
    moveCard(b, 'K-002', 'verify', null, on(5), HUMAN);
    expect(heldRows(b, last(b), false, true)).toMatchObject([{ state: 'unchecked', old: true }]);
  });
});

describe('the list "Waiting for you"', () => {
  const lines = (b: Board) => linesOf('shop', b, { write: true, lead: true }, () => false, []);

  it('does not call work ready that breaks what was accepted before', () => {
    const [broken] = lines(handed('broken'));
    expect([broken?.waits, broken?.met, broken && wordOf(broken)]).toEqual(['unmet', [1, 1], 'breaks earlier work']);
    expect(groupsOf(lines(handed('broken'))).map((g) => g.waits)).toEqual(['unmet']);
    setLangResolver(() => 'ru');
    expect(broken && wordOf(broken)).toBe('ломает прежнее');
  });

  it('lets through what only was not checked: that is seen on the card', () => {
    expect(['holds', 'unchecked'].map((state) => lines(handed(state))[0]?.waits)).toEqual(['ready', 'ready']);
  });
});

it('a new answer is news of the card, and that it has become an old one is not', () => {
  const b = handed('holds');
  const was = structuredClone(last(b));
  updateCard(b, 'K-002', { requirements: [{ id: 'R-1', state: 'broken', result: '9 of 12' }] }, on(3), CODEX);
  expect(newsOf(was, last(b))).toEqual(['What was accepted before']);
  expect(newsOf(was, { ...was, requirements: was.requirements?.map((a) => ({ ...a, before_return: true as const })) })).toEqual([]);
});

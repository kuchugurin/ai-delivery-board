// The card form next to an agent that writes to the same card.
import { describe, expect, it } from 'vitest';
import { createCard, emptyBoard, updateCard } from '../src/domain/board';
import type { Card, CardPatch } from '../src/domain/board';
import { changed, follow, formOf, newForm, parseEstimate, parsePulls, patchOf } from '../src/kanban/form';
import type { FormState } from '../src/kanban/form';
import { marked, parseFixes } from '../src/kanban/form';
import { reuse, sameFields } from '../src/kanban/reuse';
import { HUMAN } from './helpers';

const NOW = '2026-10-20T12:00:00+03:00';

/** A card, and what an agent makes of it. */
function world() {
  const board = emptyBoard();
  const card = createCard(board, { title: 'Cart', criteria: ['it loads', 'it pays'], state: 'started' }, NOW);
  const opened = structuredClone(card);
  const agent = (patch: CardPatch): Card => structuredClone(updateCard(board, card.id, patch, NOW, HUMAN));
  return { opened, agent };
}

describe('the form of a card that an agent changes meanwhile', () => {
  it('sends only what the person changed', () => {
    const { opened, agent } = world();
    const was = formOf(opened);
    const now = formOf(agent({ state: 'the total is counted', next: 'the tests', stage: 'discovery', record: 'what was done' }));
    const next = follow({ ...was, title: 'Cart and total' }, was, now);
    expect(next.clashes).toEqual([]);
    expect(next.form).toEqual({ ...now, title: 'Cart and total' });
    expect(patchOf(next.form, now)).toEqual({ title: 'Cart and total' });
  });

  it('names a field that both have changed and keeps what was typed', () => {
    const { opened, agent } = world();
    const was = formOf(opened);
    const typed: FormState = { ...was, state: 'mine', criteria: [{ text: 'it loads', done: true }, { text: 'it pays', done: false }] };
    const now = formOf(agent({ state: 'theirs', criteria: [{ text: 'it loads', done: false }, { text: 'it pays', done: true }] }));
    const next = follow(typed, was, now);
    expect(next.clashes).toEqual(['criteria', 'state']);
    expect(next.form).toEqual(typed);
  });

  it('the same change made by both is no conflict', () => {
    const { opened, agent } = world();
    const was = formOf(opened);
    const now = formOf(agent({ state: 'ready' }));
    const next = follow({ ...was, state: 'ready' }, was, now);
    expect(next.clashes).toEqual([]);
    expect(patchOf(next.form, now)).toEqual({});
  });

  it('empty rows are no change, and a row filled in is', () => {
    const { opened } = world();
    const was = formOf(opened);
    expect(changed({ ...was, criteria: [...was.criteria, { text: ' ', done: false }] }, was)).toEqual([]);
    const typed = { ...was, criteria: [...was.criteria, { text: ' ', done: false }, { text: 'it is fast', done: false }] };
    expect(patchOf(typed, was).criteria?.map((c) => (typeof c === 'string' ? c : c.text))).toEqual(['it loads', 'it pays', 'it is fast']);
  });

  it('the estimate and the pull requests go as numbers, and emptied ones go as nothing', () => {
    const { opened } = world();
    const was = formOf({ ...opened, estimate_tokens: 40_000_000, pull_requests: [14] });
    expect(was).toMatchObject({ estimate: '40', pulls: '14' });
    expect(patchOf({ ...was, estimate: '2,5', pulls: '#14, 15' }, was)).toEqual({ estimate_tokens: 2_500_000, pull_requests: [14, 15] });
    expect(patchOf({ ...was, estimate: '', pulls: '' }, was)).toEqual({ estimate_tokens: null, pull_requests: [] });
  });

  it('a new card sends what is typed and what the place says', () => {
    expect(patchOf({ ...newForm({ section: 'Shop' }), title: 'x' }, newForm())).toEqual({ title: 'x', section: 'Shop' });
  });
});

it.each([['40', 40_000_000], [' 2,5 ', 2_500_000], ['', null], ['0', null], ['a lot', undefined], ['-1', undefined]])('an estimate typed as %j', (typed, tokens) => {
  expect(parseEstimate(typed)).toBe(tokens);
});
it.each([['14, #15 14', [14, 15]], ['', []], ['0', undefined], ['one', undefined]])('pull requests typed as %j', (typed, numbers) => {
  expect(parsePulls(typed)).toEqual(numbers);
});

describe('a board read again', () => {
  const board = () => ({ version: 1, cards: [{ id: 'K-001', tags: ['a'] }, { id: 'K-002', tags: [] as string[] }], wip: { build: 3 } });
  it('is the same object when nothing has changed', () => {
    const was = board();
    expect(reuse(was, board())).toBe(was);
  });
  it('keeps the cards that did not change, wherever they have moved', () => {
    const was = board();
    const now = { ...board(), version: 2, cards: [{ id: 'K-003', tags: [] }, { id: 'K-002', tags: ['b'] }, { id: 'K-001', tags: ['a'] }] };
    const seen = reuse<{ version: number; cards: unknown[]; wip: unknown }>(was, structuredClone(now));
    expect(seen).toEqual(now);
    expect([seen.cards[2] === was.cards[0], seen.cards[1] === was.cards[1], seen.wip === was.wip]).toEqual([true, false, true]);
  });
  it('a field that is gone or new is seen', () => {
    const was: Record<string, unknown> = { a: 1, b: 2 };
    expect(reuse(was, { a: 1 })).toEqual({ a: 1 });
    expect(reuse(was, { a: 1, b: 2, c: 3 })).toEqual({ a: 1, b: 2, c: 3 });
    expect(reuse<unknown>({ a: [1, 2] }, { a: [1] })).toEqual({ a: [1] });
    expect(reuse<unknown>({ a: [] }, { a: {} })).toEqual({ a: {} });
    expect(reuse<unknown>({ a: null }, { a: {} })).toEqual({ a: {} });
  });
});

it('a save may be sent again when the other write was about something else', () => {
  const { opened, agent } = world();
  const now = agent({ state: 'theirs' });
  expect([sameFields(opened, now, { title: 'x', criteria: [] }), sameFields(opened, now, { title: 'x', state: 'mine' })]).toEqual([true, false]);
  expect(sameFields(opened, now, { estimate_tokens: 5 })).toBe(true);
});

it('a new mark drops the words of the last one and keeps the ones typed just now', () => {
  const saved = { text: 'a', done: false, failed: true as const, result: '7 of 287', check_by: 'human' as const };
  expect(marked(saved, saved, 'done')).toEqual({ text: 'a', done: true, check_by: 'human' });
  expect(marked({ ...saved, result: '287 of 287' }, saved, 'done')).toEqual({ text: 'a', done: true, check_by: 'human', result: '287 of 287' });
  expect(marked({ text: 'a', done: true }, undefined, 'failed')).toEqual({ text: 'a', done: false, failed: true });
});

it('the number of the repaired card is read in any spelling', () => {
  expect(['K-012', 'k12', ' 12 ', '', 'the cart'].map(parseFixes)).toEqual(['K-012', 'K-012', 'K-012', null, 'the cart']);
});

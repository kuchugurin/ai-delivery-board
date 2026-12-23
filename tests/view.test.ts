// How the cards are looked at: filters, rows, colours, column widths. None of it may touch a board, only the view of it.
import { describe, expect, it } from 'vitest';
import type { Card } from '../src/domain/board';
import { ctbMoveBorder } from '../src/design-system/primitives/CtbTable/table-resize';
import { DEFAULT_VIEW, EMPTY_FILTER, MARKS, colourOf, conditionsOf, filterIsActive, finds, marksOf, matchesFilter, readView, toggled, valuesOf } from '../src/kanban/view';
import { parseWidths, trackOf } from '../src/kanban/widths';

const NOW = Date.parse('2026-12-22T12:00:00Z');
const card = (n: number, over: Partial<Card> = {}): Card => ({
  id: `K-${String(n).padStart(3, '0')}`, title: `Card ${n}`, track: 'small', data_class: 'internal', criteria: [{ text: 'It works', done: false }], docs: '', ok_owner: '', date: '2026-12-01',
  stage: 'inbox', state: '', next: '', section: '', record: '', source: null, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-01T10:00:00Z', history: [], ...over,
});

describe('the filter', () => {
  const f = EMPTY_FILTER;
  it('lets everything through while nothing is set', () => {
    expect(filterIsActive(f)).toBe(false);
    expect(matchesFilter(card(1), f)).toBe(true);
  });
  it('looks for words in the number, title, section, owner and criteria', () => {
    const c = card(7, { title: 'Pay later', section: 'Checkout', ok_owner: 'Anna', criteria: [{ text: 'Refund works', done: false }] });
    for (const query of ['k-007', 'PAY', 'check', ' anna ', 'refund']) expect(matchesFilter(c, { ...f, query }), query).toBe(true);
    expect(matchesFilter(c, { ...f, query: 'invoice' })).toBe(false);
  });
  it('finds the same cards for the tabs that know them by number, the ones off the board included', () => {
    const board = { cards: [card(1, { title: 'Pay later' })], archive: [card(2, { title: 'Pay now' })], trash: [card(3, { title: 'Refund' })] };
    const pay = finds(board, ' PAY ');
    expect(['K-001', 'K-002', 'K-003', null].map(pay)).toEqual([true, true, false, false]);
    // A deleted card is nowhere, and the log still speaks of it.
    expect(finds(board, 'k-009')('K-009')).toBe(true);
    expect([null, 'K-009'].map(finds(board, ' '))).toEqual([true, true]);
  });
  it('joins the conditions with "and"', () => {
    const both = { ...f, tracks: toggled(f.tracks, 'full'), section: 'Checkout' };
    expect(conditionsOf(both)).toBe(2);
    expect(matchesFilter(card(1, { track: 'full', section: 'Checkout' }), both)).toBe(true);
    expect(matchesFilter(card(1, { track: 'full' }), both)).toBe(false);
    expect(matchesFilter(card(1, { section: 'Checkout' }), both)).toBe(false);
  });
  it('tells cards without a section from any section', () => {
    expect(matchesFilter(card(1), { ...f, section: '' })).toBe(true);
    expect(matchesFilter(card(1, { section: 'Checkout' }), { ...f, section: '' })).toBe(false);
  });
  it('asks about the state of a card', () => {
    const only = (id: 'asked' | 'held' | 'recent' | 'no_criteria' | 'pull_trouble') => ({ ...f, only: new Set([id]) });
    const facts = { held: true, pullTrouble: true };
    expect(matchesFilter(card(1), only('held'), facts)).toBe(true);
    expect(matchesFilter(card(1), only('held'))).toBe(false);
    expect(matchesFilter(card(1), only('pull_trouble'), facts)).toBe(true);
    expect(matchesFilter(card(1), only('pull_trouble'))).toBe(false);
    const question = { id: 1, text: 'Which one?', options: ['This', 'That'], at: '2026-12-22T10:00:00Z', asked_by: 'Codex' };
    expect(matchesFilter(card(1, { questions: [question] }), only('asked'))).toBe(true);
    expect(matchesFilter(card(1, { questions: [{ ...question, closed_at: question.at, answer: 'This', answered_by: null }] }), only('asked'))).toBe(false);
    expect(matchesFilter(card(1), only('asked'))).toBe(false);
    expect(matchesFilter(card(1, { criteria: [] }), only('no_criteria'))).toBe(true);
    expect(matchesFilter(card(1), only('no_criteria'))).toBe(false);
    expect(matchesFilter(card(1, { updated_at: '2026-12-16T12:00:00Z' }), only('recent'), undefined, NOW)).toBe(true);
    expect(matchesFilter(card(1, { updated_at: '2026-12-14T12:00:00Z' }), only('recent'), undefined, NOW)).toBe(false);
    expect(matchesFilter(card(1, { updated_at: 'nonsense' }), only('recent'), undefined, NOW)).toBe(false);
  });
});

describe('rows and colours', () => {
  it('orders sections by open work, the nameless last, and keeps the known order of tracks', () => {
    const cards = [card(1), card(2, { section: 'Done', stage: 'release' }), card(3, { section: 'Done', stage: 'release' }), card(4, { section: 'Busy' }), card(5, { track: 'full', section: 'Busy' })];
    expect(valuesOf(cards, 'section')).toEqual(['Busy', 'Done', '']);
    expect(valuesOf(cards, 'track')).toEqual(['small', 'full']);
  });
  it('gives a section the same colour whatever the filter shows', () => {
    const all = [card(1, { section: 'A' }), card(2, { section: 'B' }), card(3, { section: 'B' })];
    expect([...marksOf({ cards: all, archive: [] }, 'section')]).toEqual([['A', 1], ['B', 2]]);
    // An accepted card that went to the archive does not repaint the rest.
    expect([...marksOf({ cards: all.slice(1), archive: all.slice(0, 1) }, 'section')]).toEqual([['A', 1], ['B', 2]]);
  });
  it('never invents an eighth colour: the smallest sections stay without one', () => {
    const cards = Array.from({ length: 9 }, (_, i) => i).flatMap((i) => Array.from({ length: 9 - i }, (_x, k) => card(i * 10 + k + 1, { section: `S${i}` })));
    const marks = marksOf({ cards, archive: [] }, 'section');
    expect(marks.size).toBe(MARKS);
    expect(marks.has('S8')).toBe(false);
    expect(new Set(marks.values()).size).toBe(MARKS);
  });
  it('colours by section where there are sections, by task size where there are none, and not at all when asked', () => {
    expect(colourOf(DEFAULT_VIEW, [card(1, { section: 'A' })])).toBe('section');
    expect(colourOf(DEFAULT_VIEW, [card(1)])).toBe('track');
    expect(colourOf({ ...DEFAULT_VIEW, coloured: false }, [card(1, { section: 'A' })])).toBe('none');
  });
  it('switched off and on again, the colours go by the same field', () => {
    const off = { ...DEFAULT_VIEW, colour: 'data_class' as const, coloured: false };
    expect([colourOf(off, []), colourOf({ ...off, coloured: true }, [])]).toEqual(['none', 'data_class']);
    expect(readView(JSON.stringify(off))).toEqual(off);
  });
  it('reads only a view it knows, and one that an earlier page kept', () => {
    expect(readView('{"group":"track","colour":"none"}')).toEqual({ ...DEFAULT_VIEW, group: 'track', coloured: false });
    expect(readView('{"group":"none","colour":"track"}')).toEqual({ ...DEFAULT_VIEW, colour: 'track' });
    expect(readView('{"facts":["date","moon","track"]}').facts).toEqual(['track', 'date']);
    // Everything taken off the cards is a choice too.
    expect(readView('{"facts":[]}').facts).toEqual([]);
    for (const bad of [null, '', 'x', '[]', '{"group":"moon","colour":7}']) expect(readView(bad), String(bad)).toEqual(DEFAULT_VIEW);
  });
});

describe('column widths', () => {
  it('moves a border and keeps the width of the table', () => {
    expect(ctbMoveBorder([100, 200, 300], 0, 30)).toEqual([130, 170, 300]);
    expect(ctbMoveBorder([100, 200, 300], 1, -50)).toEqual([100, 150, 350]);
  });
  it('stops at the narrowest width and does not push a column that is narrower already', () => {
    expect(ctbMoveBorder([100, 200], 0, 500)).toEqual([256, 44]);
    expect(ctbMoveBorder([100, 200], 0, -500)).toEqual([44, 256]);
    expect(ctbMoveBorder([30, 200], 0, -10)).toEqual([30, 200]);
    expect(ctbMoveBorder([100, 200], 1, 10)).toEqual([100, 200]);
  });
  it('keeps only sound widths and turns them into shares, so the table fits any window', () => {
    expect(parseWidths('{"id":80,"title":"x","date":-5}')).toEqual({ id: 80 });
    for (const bad of [null, '', '[]', '{}', '7']) expect(parseWidths(bad), String(bad)).toBeNull();
    expect(trackOf('id', 76, undefined, { id: 80 })).toBe('minmax(0, 80fr)');
    expect(trackOf('menu', 48, undefined, { id: 80 })).toBe('48px');
    expect(trackOf('title', null, 3, null)).toBe('minmax(0, 3fr)');
  });
});

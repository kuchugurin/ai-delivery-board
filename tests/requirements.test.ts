// What was accepted once and has to go on holding: how a criterion is pinned, who answers for it later, what holds the acceptance, and what a human does
// when the business wants something else.
import { describe, expect, it } from 'vitest';
import { LIMITS, Refusal, brokenBy, createCard, emptyBoard, moveCard, moveRefusal, mustHold, shelveCard, updateCard, validateBoard } from '../src/domain/board';
import type { Board, Card, Gate } from '../src/domain/board';
import { hasRequirements, standingsOf, turnRequirement, turnsOf } from '../src/domain/requirements';
import { handedOver } from '../src/domain/waiting';
import { AGENT, HUMAN } from './helpers';

const on = (day: number) => `2026-12-${String(day).padStart(2, '0')}T12:00:00+03:00`;
const ORDER = 'An order goes through';
const EMAIL = 'The email is not stored';
const agent = (name = 'Codex', more: Partial<Gate> = {}): Gate => ({ ...AGENT, name, notAnother: () => 'same', own_decisions: [], ...more });
const refusal = (fn: () => unknown): Refusal | null => {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e;
    throw e;
  }
  return null;
};
const code = (fn: () => unknown): string => refusal(fn)?.code ?? 'allowed';

/** A card whose own criterion the agent has met, in Build. */
function work(b: Board, title: string, day: number, section = 'Orders'): Card {
  const c = createCard(b, { title, section, criteria: [`${title}: done`] }, on(day), HUMAN);
  moveCard(b, c.id, 'build', null, on(day), HUMAN);
  return updateCard(b, c.id, { criteria: [{ text: `${title}: done`, done: true, result: '3 of 3' }] }, on(day), agent());
}
const say = (b: Board, id: string, state: string, day: number, more: object = {}, gate = agent()) => updateCard(b, id, { requirements: [{ id: 'R-1', state, result: 'Seen', ...more }] }, on(day), gate);
const accept = (b: Board, id: string, day: number, gate = HUMAN) => moveCard(b, id, 'release', null, on(day), gate);

/** K-001 is accepted, and its first criterion is pinned. */
function pinned(): Board {
  const b = emptyBoard();
  createCard(b, { title: 'Guest checkout', section: 'Orders', criteria: [ORDER, EMAIL] }, on(1), HUMAN);
  moveCard(b, 'K-001', 'build', null, on(1), HUMAN);
  updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, result: '20 of 20', test: 'guest-order' }, { text: EMAIL, done: true, result: 'Looked into the table' }] }, on(1), agent());
  moveCard(b, 'K-001', 'verify', null, on(1), agent());
  updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, pin: true }, { text: EMAIL, done: true }] }, on(2), HUMAN);
  accept(b, 'K-001', 2);
  return b;
}

describe('a criterion is pinned', () => {
  it('it is a mark until the work is accepted, and a requirement from then on', () => {
    const b = pinned();
    expect(b.requirements).toEqual({ next: 2, list: [{ id: 'R-1', text: ORDER, section: 'Orders', card: 'K-001', at: on(2), proof: { result: '20 of 20', test: 'guest-order', checked_by: 'Codex' } }] });
    expect(b.cards[0].criteria).toEqual([{ text: ORDER, done: true, result: '20 of 20', test: 'guest-order', checked_by: 'Codex' }, { text: EMAIL, done: true, result: 'Looked into the table', checked_by: 'Codex' }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('nothing is there before it: not on the board, not on a card', () => {
    const b = emptyBoard();
    work(b, 'First', 1);
    moveCard(b, 'K-001', 'verify', null, on(1), agent());
    expect(updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, pin: true }] }, on(1), HUMAN).criteria[0].pin).toBe(true);
    expect([hasRequirements(b), 'requirements' in b]).toEqual([false, false]);
    updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, pin: false }] }, on(1), HUMAN);
    accept(b, 'K-001', 2);
    expect([hasRequirements(b), 'requirements' in b, 'requirements' in b.cards[0], 'pin' in b.cards[0].criteria[0]]).toEqual([false, false, false, false]);
  });

  it('only a human does it; an agent that repeats the list leaves the mark as it is', () => {
    const b = emptyBoard();
    work(b, 'First', 1);
    expect(code(() => updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, pin: true }] }, on(1), agent()))).toBe('human_only');
    updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, pin: true }] }, on(1), HUMAN);
    expect(code(() => updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, pin: false }] }, on(1), agent()))).toBe('human_only');
    expect(updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, result: '4 of 4' }] }, on(1), agent()).criteria[0]).toMatchObject({ pin: true, result: '4 of 4' });
  });

  it('an agent does not get rid of the pin by other words, also before the work has begun', () => {
    const b = emptyBoard();
    createCard(b, { title: 'Later', criteria: [{ text: ORDER, done: false, pin: true }, { text: EMAIL, done: false }] }, on(1), HUMAN);
    const to = (...texts: string[]) => () => updateCard(b, 'K-001', { criteria: texts.map((text) => ({ text, done: false })) }, on(1), agent());
    expect([code(to(EMAIL)), code(to(`${ORDER}.`, EMAIL))]).toEqual(['human_only', 'human_only']);
    expect(to(ORDER, 'The rest is still being planned')().criteria.map((c) => c.pin === true)).toEqual([true, false]);
    updateCard(b, 'K-001', { criteria: [{ text: `${ORDER}.`, done: false }] }, on(1), HUMAN);
    expect(b.cards[0].criteria[0]).not.toHaveProperty('pin');
  });

  it('an agent does not move what is pinned into another section, where nobody would answer for it', () => {
    const b = emptyBoard();
    createCard(b, { title: 'Later', section: 'Orders', criteria: [{ text: ORDER, done: false, pin: true }] }, on(1), HUMAN);
    createCard(b, { title: 'Free', section: 'Orders', criteria: [{ text: EMAIL, done: false }] }, on(1), HUMAN);
    const move = (id: string, who = agent()) => () => updateCard(b, id, { section: 'Misc' }, on(2), who);
    expect([code(move('K-001')), code(move('K-002')), code(move('K-001', HUMAN))]).toEqual(['human_only', 'allowed', 'allowed']);
  });

  it('on accepted work it is a requirement at once, and the same words are not taken twice', () => {
    const b = pinned();
    const pin = (day: number) => updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, pin: true }, { text: EMAIL, done: true, pin: true }] }, on(day), HUMAN);
    expect(pin(3).criteria.some((c) => 'pin' in c)).toBe(false);
    pin(4);
    expect(b.requirements?.list.map((r) => [r.id, r.text, r.at])).toEqual([['R-1', ORDER, on(2)], ['R-2', EMAIL, on(3)]]);
  });

  it('it says when another agent than the author had checked it', () => {
    const b = emptyBoard();
    work(b, 'First', 1);
    moveCard(b, 'K-001', 'verify', null, on(1), agent());
    updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, pin: true }] }, on(1), HUMAN);
    accept(b, 'K-001', 2, { ...HUMAN, notAnother: (name) => (name === 'Codex' ? null : 'same') });
    expect(b.requirements?.list[0].proof).toEqual({ result: '3 of 3', checked_by: 'Codex', other: true });
  });

  it('the name of a test belongs to the result it gave', () => {
    const b = emptyBoard();
    work(b, 'First', 1);
    const mark = (more: object, gate = agent()) => updateCard(b, 'K-001', { criteria: [{ text: 'First: done', done: true, ...more }] }, on(1), gate).criteria[0].test;
    expect(mark({ result: '5 of 5', test: 'first' })).toBe('first');
    expect(mark({}, HUMAN)).toBe('first');
    expect(mark({ result: '6 of 6' })).toBeUndefined();
  });

  it('nobody puts a test to the mark of somebody else', () => {
    const b = emptyBoard();
    createCard(b, { title: 'First', criteria: [{ text: 'It is clear', check_by: 'human' }] }, on(1), HUMAN);
    updateCard(b, 'K-001', { criteria: [{ text: 'It is clear', done: true, result: 'Read it' }] }, on(1), HUMAN);
    expect(code(() => updateCard(b, 'K-001', { criteria: [{ text: 'It is clear', done: true, test: 'made-up' }] }, on(1), agent()))).toBe('human_only');
    // To a mark that anybody may give it comes with a new name under the mark.
    createCard(b, { title: 'Second', criteria: [{ text: 'It adds up' }] }, on(1), HUMAN);
    updateCard(b, 'K-002', { criteria: [{ text: 'It adds up', done: true, result: '3 of 3' }] }, on(1), HUMAN);
    expect(updateCard(b, 'K-002', { criteria: [{ text: 'It adds up', done: true, test: 'sums' }] }, on(1), agent()).criteria).toEqual([{ text: 'It adds up', done: true, result: '3 of 3', test: 'sums', checked_by: 'Codex' }]);
  });

  it('a mark from before the rework is worth the word of whoever gave it, and two equal criteria are one requirement', () => {
    const b = emptyBoard();
    createCard(b, { title: 'First', criteria: [ORDER, ORDER] }, on(1), HUMAN);
    moveCard(b, 'K-001', 'build', null, on(1), HUMAN);
    const done = { text: ORDER, done: true, result: '20 of 20', test: 'guest-order' };
    updateCard(b, 'K-001', { criteria: [done, done] }, on(1), agent());
    moveCard(b, 'K-001', 'verify', null, on(1), agent());
    moveCard(b, 'K-001', 'build', null, on(2), { ...HUMAN, reason: 'The total is wrong' });
    moveCard(b, 'K-001', 'verify', null, on(2), HUMAN);
    updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, pin: true }, { text: ORDER, done: true, pin: true }] }, on(2), HUMAN);
    accept(b, 'K-001', 2, { ...HUMAN, notAnother: () => null });
    expect(b.requirements).toMatchObject({ next: 2, list: [{ id: 'R-1' }] });
    expect(b.requirements?.list[0].proof).toEqual({ result: '20 of 20', checked_by: 'Codex' });
  });

  it(`one section holds up to ${LIMITS.requirements}`, () => {
    const b = pinned();
    b.requirements = { next: 100, list: Array.from({ length: LIMITS.requirements }, (_, i) => ({ ...b.requirements!.list[0], id: `R-${i + 1}`, text: `Rule ${i}`, card: 'K-009' })) };
    const before = JSON.stringify(b);
    const pin = () => updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, pin: true }, { text: EMAIL, done: true }] }, on(3), HUMAN);
    expect(code(pin)).toBe('too_many_requirements');
    expect(JSON.parse(before).requirements).toEqual(b.requirements);
    turnRequirement(b, 'R-1', { do: 'drop', reason: 'Not sold any more' }, on(3), HUMAN);
    expect(code(pin)).toBe('allowed');
  });
});

describe('whoever works in the section answers for it', () => {
  it('an agent does not hand the work over in silence, and learns everything that is missing at once', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    const silent = refusal(() => moveCard(b, 'K-002', 'verify', null, on(3), { ...AGENT, name: 'Codex' }));
    expect(silent?.code).toBe('requirements_unanswered');
    expect(silent?.message).toContain(`R-1 "${ORDER}"`);
    expect(silent?.message).toContain('own_decisions');
    expect(code(() => updateCard(b, 'K-002', { stage: 'verify' }, on(3), agent()))).toBe('requirements_unanswered');
    updateCard(b, 'K-002', { criteria: [{ text: 'Promo codes: done', done: false }] }, on(3), HUMAN);
    const both = refusal(() => moveCard(b, 'K-002', 'verify', null, on(3), agent()));
    expect([both?.code, both?.message.includes('R-1')]).toEqual(['criteria_unanswered', true]);
    updateCard(b, 'K-002', { criteria: [{ text: 'Promo codes: done', done: true, result: '3 of 3' }] }, on(3), agent());
    say(b, 'K-002', 'holds', 3, { test: 'guest-order' });
    expect(moveCard(b, 'K-002', 'verify', null, on(3), agent()).requirements).toEqual([{ id: 'R-1', text: ORDER, state: 'holds', result: 'Seen', test: 'guest-order', checked_by: 'Codex' }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('nobody else is asked: another section, the card it came from, a human', () => {
    const b = pinned();
    work(b, 'Invoices', 3, 'Billing');
    expect(code(() => moveCard(b, 'K-002', 'verify', null, on(3), agent()))).toBe('allowed');
    expect(mustHold(b, b.cards.find((c) => c.id === 'K-001')!)).toEqual([]);
    work(b, 'Promo codes', 3);
    expect(code(() => moveCard(b, 'K-003', 'verify', null, on(3), HUMAN))).toBe('allowed');
  });

  it.each([
    ['nothing got', [{ id: 'R-1', state: 'holds', result: ' - ' }], 'result_required'],
    ['no reason for not checking', [{ id: 'R-1', state: 'unchecked' }], 'result_required'],
    ['an unknown one', [{ id: 'R-9', state: 'holds', result: 'Seen' }], 'no_such_requirement'],
    ['an unknown state', [{ id: 'R-1', state: 'fine', result: 'Seen' }], 'invalid_requirements'],
    ['the same twice', [{ id: 'R-1', state: 'holds', result: 'Seen' }, { id: 'R-1', state: 'broken', result: 'Seen' }], 'invalid_requirements'],
    ['no list', 'R-1 holds', 'invalid_requirements'],
  ])('an answer is refused: %s', (_what, requirements, want) => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    const before = JSON.stringify(b);
    expect(code(() => updateCard(b, 'K-002', { requirements }, on(3), agent()))).toBe(want);
    expect(JSON.stringify(b)).toBe(before);
  });

  it('a new answer takes the place of the former one, and one that is not checked names no test', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    say(b, 'K-002', 'holds', 3, { test: 'guest-order' });
    expect(say(b, 'K-002', 'unchecked', 3, { result: 'No test shop here', test: 'guest-order' }).requirements).toEqual([{ id: 'R-1', text: ORDER, state: 'unchecked', result: 'No test shop here', checked_by: 'Codex' }]);
  });

  it('after a return it is checked again', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    say(b, 'K-002', 'holds', 3);
    moveCard(b, 'K-002', 'verify', null, on(3), agent());
    const back = moveCard(b, 'K-002', 'build', null, on(4), { ...HUMAN, reason: 'The total is wrong' });
    expect(back.requirements?.[0].before_return).toBe(true);
    updateCard(b, 'K-002', { criteria: [{ text: 'Promo codes: done', done: true, result: '4 of 4' }] }, on(4), agent());
    expect(code(() => moveCard(b, 'K-002', 'verify', null, on(4), agent()))).toBe('requirements_unanswered');
    expect(say(b, 'K-002', 'holds', 4).requirements?.[0]).not.toHaveProperty('before_return');
    expect(code(() => moveCard(b, 'K-002', 'verify', null, on(4), agent()))).toBe('allowed');
  });

  it('an agent does not walk out of it into another section once the work has begun', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    expect(code(() => updateCard(b, 'K-002', { section: 'Billing' }, on(3), agent()))).toBe('human_only');
    expect(code(() => updateCard(b, 'K-002', { section: 'Billing' }, on(3), HUMAN))).toBe('allowed');
    work(b, 'Invoices', 3, 'Billing');
    expect(code(() => updateCard(b, 'K-003', { section: 'Reports' }, on(3), agent()))).toBe('allowed');
  });

  it('an old answer that is only sent back as it was read stays an old one', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    say(b, 'K-002', 'holds', 3);
    moveCard(b, 'K-002', 'verify', null, on(3), agent());
    moveCard(b, 'K-002', 'build', null, on(4), { ...HUMAN, reason: 'The total is wrong' });
    const read = b.cards.find((c) => c.id === 'K-002')?.requirements;
    expect(updateCard(b, 'K-002', { requirements: read }, on(4), agent()).requirements).toEqual(read);
    expect(read?.[0]?.before_return).toBe(true);
    expect(say(b, 'K-002', 'holds', 4).requirements?.[0]).not.toHaveProperty('before_return');
  });

  it('a requirement does not come into a section that is full, or has the same words', () => {
    const b = pinned();
    const other = createCard(b, { title: 'Other', section: 'Checkout', criteria: [ORDER] }, on(3), HUMAN);
    updateCard(b, other.id, { criteria: [{ text: ORDER, done: true, pin: true }] }, on(3), HUMAN);
    for (const stage of ['verify', 'release']) moveCard(b, other.id, stage, null, on(3), HUMAN);
    expect(code(() => updateCard(b, 'K-001', { section: 'Checkout' }, on(4), HUMAN))).toBe('same_requirement');
    turnRequirement(b, 'R-2', { do: 'change', text: 'Another thing', reason: 'Not that' }, on(4), HUMAN);
    const [first] = b.requirements!.list;
    for (let i = 3; i < 2 + LIMITS.requirements; i++) b.requirements!.list.push({ ...structuredClone(first!), id: `R-${i}`, text: `Thing ${i}`, section: 'Checkout', card: other.id });
    b.requirements!.next = 2 + LIMITS.requirements;
    expect(code(() => updateCard(b, 'K-001', { section: 'Checkout' }, on(4), HUMAN))).toBe('too_many_requirements');
    expect(first?.section).toBe('Orders');
    b.requirements!.list.pop();
    updateCard(b, 'K-001', { section: 'Checkout' }, on(4), HUMAN);
    expect(first?.section).toBe('Checkout');
  });

  it('a requirement goes where a human moves its card', () => {
    const b = pinned();
    updateCard(b, 'K-001', { section: 'Checkout' }, on(3), HUMAN);
    expect(b.requirements?.list[0].section).toBe('Checkout');
  });
});

describe('the acceptance', () => {
  /** K-002 in Verify, with this said of R-1. */
  const handed = (state: string, more: object = {}): Board => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    say(b, 'K-002', state, 3, more);
    moveCard(b, 'K-002', 'verify', null, on(3), agent());
    return b;
  };
  const of = (b: Board, id: string) => b.cards.find((c) => c.id === id)!;

  it('is refused while the work breaks what was accepted before, by every way in', () => {
    const b = handed('broken', { result: '18 of 20' });
    expect(moveRefusal(b, of(b, 'K-002'), 'release', HUMAN, '2026-12-04')?.code).toBe('requirement_broken');
    expect(code(() => accept(b, 'K-002', 4))).toBe('requirement_broken');
    expect(code(() => updateCard(b, 'K-002', { stage: 'release' }, on(4), HUMAN))).toBe('requirement_broken');
    expect(brokenBy(b, of(b, 'K-002')).map((x) => x.requirement.id)).toEqual(['R-1']);
    expect([handedOver(of(b, 'K-002'), true), handedOver(of(b, 'K-002'))]).toEqual(['unmet', 'ready']);
    // A human who has looked by themselves says so, and that counts.
    say(b, 'K-002', 'holds', 4, { result: 'Went through it myself' }, HUMAN);
    expect(accept(b, 'K-002', 4).requirements).toEqual([{ id: 'R-1', text: ORDER, state: 'holds', result: 'Went through it myself', checked_by: null }]);
  });

  it('goes on when the business wants something else, and the card keeps what it broke', () => {
    const b = handed('broken', { result: '18 of 20' });
    const turned = turnRequirement(b, 'R-1', { do: 'change', was: ORDER, text: 'An order of up to 50 goods goes through', reason: 'Large orders go by phone', card: 'K-002' }, on(4), HUMAN);
    expect(turned).toMatchObject({ text: 'An order of up to 50 goods goes through', changes: [{ at: on(4), reason: 'Large orders go by phone', was: ORDER, card: 'K-002' }] });
    expect(mustHold(b, of(b, 'K-002'))).toMatchObject([{ answer: null, state: 'unchecked' }]);
    expect(accept(b, 'K-002', 4).requirements).toEqual([
      { id: 'R-1', text: ORDER, state: 'broken', result: '18 of 20', checked_by: 'Codex' },
      { id: 'R-1', text: 'An order of up to 50 goods goes through', state: 'unchecked' },
    ]);
    expect(standingsOf(b)).toMatchObject([{ section: 'Orders', list: [{ state: 'changed', shown: { card: 'K-001' } }] }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('goes on when the requirement is dropped', () => {
    const b = handed('broken');
    turnRequirement(b, 'R-1', { do: 'drop', reason: 'Guests are not served any more', card: 'K-002' }, on(4), HUMAN);
    expect(accept(b, 'K-002', 4).requirements).toMatchObject([{ id: 'R-1', state: 'broken' }]);
    expect(standingsOf(b)).toEqual([]);
    expect(turnsOf(b)).toEqual([{ id: 'R-1', was: ORDER, now: null, at: on(4), reason: 'Guests are not served any more', card: 'K-002' }]);
  });

  it('is not held by what nobody has checked, but does not hide it', () => {
    const b = handed('unchecked', { result: 'No test shop here' });
    accept(b, 'K-002', 4);
    expect(standingsOf(b)[0].list).toMatchObject([{ state: 'missed', missed: 'K-002', shown: { card: 'K-001', proof: { test: 'guest-order' } } }]);
    work(b, 'Gift cards', 5);
    say(b, 'K-003', 'holds', 5, { result: '21 of 21', test: 'guest-order' });
    moveCard(b, 'K-003', 'verify', null, on(5), agent());
    accept(b, 'K-003', 6, { ...HUMAN, notAnother: () => null });
    expect(standingsOf(b)[0].list).toMatchObject([{ state: 'holds', missed: null, shown: { card: 'K-003', at: on(6), proof: { result: '21 of 21', test: 'guest-order', other: true } } }]);
    // Work that is taken back takes its proof along; work off the board leaves it.
    shelveCard(b, 'K-003', 'archive', null, on(7), HUMAN);
    expect(standingsOf(b)[0].list[0].shown.card).toBe('K-003');
    b.archive = [];
    expect(standingsOf(b)[0].list[0]).toMatchObject({ state: 'missed', shown: { card: 'K-001' } });
  });

  it('takes an old answer for no answer: a human who has repaired it by themselves is not held by what was broken before', () => {
    const b = handed('broken');
    moveCard(b, 'K-002', 'build', null, on(4), { ...HUMAN, reason: 'The total is wrong' });
    moveCard(b, 'K-002', 'verify', null, on(5), HUMAN);
    expect(mustHold(b, of(b, 'K-002'))).toMatchObject([{ state: 'unchecked', answer: { state: 'broken', before_return: true } }]);
    accept(b, 'K-002', 5);
    expect(standingsOf(b)[0].list).toMatchObject([{ state: 'missed', missed: 'K-002', shown: { card: 'K-001' } }]);
  });

  it('is refused in any other section too: what the work has broken goes with it', () => {
    const b = handed('broken');
    expect(code(() => updateCard(b, 'K-002', { section: 'Promo', stage: 'release' }, on(4), HUMAN))).toBe('requirement_broken');
    updateCard(b, 'K-002', { section: 'Promo' }, on(4), HUMAN);
    expect(code(() => accept(b, 'K-002', 4))).toBe('requirement_broken');
    expect(mustHold(b, of(b, 'K-002'))).toMatchObject([{ requirement: { id: 'R-1' }, state: 'broken' }]);
    // The other way round: the card it was accepted with is moved, and takes the requirement along.
    const c = handed('broken');
    updateCard(c, 'K-001', { section: 'Checkout' }, on(4), HUMAN);
    expect(code(() => accept(c, 'K-002', 4))).toBe('requirement_broken');
    turnRequirement(c, 'R-1', { do: 'drop', reason: 'Not needed' }, on(4), HUMAN);
    expect(accept(c, 'K-002', 4).stage).toBe('release');
  });

  it('writes down what nobody has said, and nothing changes it later', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    moveCard(b, 'K-002', 'verify', null, on(3), HUMAN);
    const was = structuredClone(accept(b, 'K-002', 4).requirements);
    expect(was).toEqual([{ id: 'R-1', text: ORDER, state: 'unchecked' }]);
    turnRequirement(b, 'R-1', { do: 'change', text: 'An order of one item goes through', reason: 'A new contract' }, on(5), HUMAN);
    expect(of(b, 'K-002').requirements).toEqual(was);
    for (const gate of [HUMAN, agent()]) expect(code(() => say(b, 'K-002', 'holds', 5, {}, gate))).toBe('card_accepted');
  });
});

describe('where a requirement stands', () => {
  const now = (b: Board) => standingsOf(b)[0]?.list.map((s) => [s.state, s.shown.card, s.missed]);
  const again = (b: Board, day: number, criteria: object[]) => {
    moveCard(b, 'K-001', 'build', null, on(day), { ...HUMAN, reason: 'It does not work any more' });
    updateCard(b, 'K-001', { criteria }, on(day), HUMAN);
  };

  it('follows the card it was accepted with: taken back, it shows nothing, and accepted anew, it shows it again', () => {
    const b = pinned();
    again(b, 3, [{ text: ORDER, done: false, failed: true, result: '3 of 20' }, { text: EMAIL, done: true }]);
    expect(now(b)).toEqual([['reopened', 'K-001', null]]);
    updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, result: '25 of 25', test: 'guest-order' }, { text: EMAIL, done: true, result: 'Looked again' }] }, on(4), HUMAN);
    for (const stage of ['verify', 'release']) moveCard(b, 'K-001', stage, null, on(4), HUMAN);
    expect(standingsOf(b)[0]?.list).toMatchObject([{ state: 'holds', shown: { card: 'K-001', at: on(4), proof: { result: '25 of 25', test: 'guest-order', checked_by: null } } }]);
  });

  it('counts the own criteria of accepted work: whoever has shown it later has shown it, whatever was not checked before', () => {
    const b = pinned();
    work(b, 'Promo codes', 3);
    say(b, 'K-002', 'unchecked', 3);
    for (const stage of ['verify', 'release']) moveCard(b, 'K-002', stage, null, on(3), { ...HUMAN });
    expect(now(b)).toEqual([['missed', 'K-001', 'K-002']]);
    const third = createCard(b, { title: 'New checkout', section: 'Orders', criteria: [ORDER] }, on(5), HUMAN);
    expect(mustHold(b, third)).toEqual([]);
    updateCard(b, third.id, { criteria: [{ text: ORDER, done: true, result: '30 of 30', test: 'guest-order' }] }, on(5), HUMAN);
    for (const stage of ['verify', 'release']) moveCard(b, third.id, stage, null, on(5), HUMAN);
    expect(now(b)).toEqual([['holds', third.id, null]]);
  });
});

describe('a human changes or drops a requirement', () => {
  it.each([
    ['an agent', { do: 'drop', reason: 'In the way' }, agent(), 'human_only', 403],
    ['no reason', { do: 'drop' }, HUMAN, 'reason_required', 422],
    ['no words', { do: 'change', text: ' - ', reason: 'A new contract' }, HUMAN, 'text_required', 422],
    ['the same words', { do: 'change', text: ORDER, reason: 'A new contract' }, HUMAN, 'nothing_to_change', 422],
    ['other words than on the screen', { do: 'drop', was: EMAIL, reason: 'A new contract' }, HUMAN, 'requirement_changed', 409],
    ['a card that is not there', { do: 'drop', reason: 'A new contract', card: 'K-099' }, HUMAN, 'card_not_found', 404],
    ['an unknown act', { do: 'forget', reason: 'A new contract' }, HUMAN, 'invalid_body', 400],
    ['an unknown field', { do: 'drop', reason: 'A new contract', by: 'Anna' }, HUMAN, 'unknown_field', 400],
  ])('not this way: %s', (_what, turn, gate, want, status) => {
    const b = pinned();
    const before = JSON.stringify(b);
    const said = refusal(() => turnRequirement(b, 'R-1', turn, on(3), gate));
    expect([said?.code, said?.status]).toEqual([want, status]);
    expect(JSON.stringify(b)).toBe(before);
  });

  it('one that is dropped is not changed any more, and its criterion can be pinned anew', () => {
    const b = pinned();
    turnRequirement(b, 'R-1', { do: 'drop', reason: 'By mistake' }, on(3), HUMAN);
    expect(code(() => turnRequirement(b, 'R-1', { do: 'drop', reason: 'Again' }, on(3), HUMAN))).toBe('requirement_changed');
    expect(code(() => turnRequirement(b, 'R-7', { do: 'drop', reason: 'x1' }, on(3), HUMAN))).toBe('requirement_not_found');
    updateCard(b, 'K-001', { criteria: [{ text: ORDER, done: true, pin: true }, { text: EMAIL, done: true }] }, on(4), HUMAN);
    expect(b.requirements?.list.map((r) => [r.id, r.dropped === undefined])).toEqual([['R-1', false], ['R-2', true]]);
  });

  it('what was done stands in order, the newest first', () => {
    const b = pinned();
    turnRequirement(b, 'R-1', { do: 'change', text: 'Second', reason: 'One' }, on(3), HUMAN);
    turnRequirement(b, 'R-1', { do: 'change', text: 'Third', reason: 'Two' }, on(4), HUMAN);
    turnRequirement(b, 'R-1', { do: 'drop', reason: 'Three' }, on(5), HUMAN);
    expect(turnsOf(b).map((x) => [x.was, x.now, x.reason])).toEqual([['Third', null, 'Three'], ['Second', 'Third', 'Two'], [ORDER, 'Second', 'One']]);
  });
});

describe('a file with requirements', () => {
  it.each([
    ['no list', (b: Board) => Object.assign(b, { requirements: [] }), 'requirements must be'],
    ['the same number twice', (b: Board) => b.requirements!.list.push(b.requirements!.list[0]), 'is there twice'],
    ['a number that is still to come', (b: Board) => Object.assign(b.requirements!, { next: 1 }), 'is not below requirements.next'],
    ['no proof', (b: Board) => Object.assign(b.requirements!.list[0], { proof: null }), 'requirements.list[0] must be'],
    ['an answer without a state', (b: Board) => Object.assign(b.cards[0], { requirements: [{ id: 'R-1', text: ORDER }] }), '.requirements must be a list'],
  ])('is not opened: %s', (_what, spoil, want) => {
    const b = pinned();
    spoil(b);
    expect(validateBoard(b).join()).toContain(want);
  });
});

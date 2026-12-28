// The timeline: milestones and their days, what an agent may do with them, a pause of the project, and the forecast on a board.
import { beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, MILESTONE_ID_RE, STAGE_IDS, createCard, deleteCard, emptyBoard, importCards, moveCard, restoreCard, shelveCard, takeRefusal, updateCard, validateBoard, wipCount } from '../src/domain/board';
import type { Board, Card, Gate, Milestone } from '../src/domain/board';
import { forecastsOf } from '../src/domain/outlook';
import { acceptedOn, changeTimeline, dayPlus, daysTo, hasTimeline, importPlan, inOrder, milestonesForAgents, movesAlong, movesByPause, partsOf, standingOf, stretchesOf } from '../src/domain/timeline';
import type { TimelineChange } from '../src/domain/timeline';
import { AGENT, HUMAN } from './helpers';

const DAY = '2027-03-01';
const at = (day: string, time = '12:00'): string => `${day}T${time}:00+05:00`;
const NOW = at(DAY);
const CODEX: Gate = { ...AGENT, name: 'Codex', own_decisions: [] };

let b: Board;
beforeEach(() => (b = emptyBoard()));

const code = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    return (e as { code: string }).code;
  }
  return 'done';
};
const act = (change: TimelineChange, now = NOW, gate: Gate = HUMAN) => changeTimeline(b, change, now, gate);
const add = (title: string, due: string, more: Partial<Extract<TimelineChange, { do: 'add' }>> = {}) => act({ do: 'add', title, due, ...more }) as Milestone;
const milestone = (id: string): Milestone => b.timeline?.milestones.find((m) => m.id === id) as Milestone;
const dues = () => b.timeline?.milestones.map((m) => m.due);
/** Move the first one, and the others along with it, from the dates they have now. */
const shift = (to: Record<string, string>, more: { cause?: string; reason?: string; day?: string } = {}, now = NOW, gate: Gate = HUMAN) =>
  act({ do: 'shift', moves: Object.entries(to).map(([id, day]) => ({ id, from: milestone(id)?.due ?? DAY, to: day })), ...more }, now, gate);
const card = (id: string): Card => [...b.cards, ...b.archive, ...b.trash].find((c) => c.id === id) as Card;
/** A card that a human has brought to this stage. */
function make(stage: 'inbox' | 'build' | 'verify' | 'release' = 'inbox', now = NOW, more: Record<string, unknown> = {}): string {
  const { id } = createCard(b, { title: 'Work', criteria: [{ text: 'works', done: true }], ...more }, now, HUMAN);
  if (stage !== 'inbox') moveCard(b, id, 'build', null, now, HUMAN);
  if (stage === 'verify' || stage === 'release') moveCard(b, id, 'verify', null, now, HUMAN);
  if (stage === 'release') moveCard(b, id, 'release', null, now, HUMAN);
  return id;
}

describe('a milestone', () => {
  it('has a name and a day, and the cards that name it', () => {
    const [one, two] = [make(), make('release')];
    const m = add(' Pilot  in two cities ', '2027-03-14', { cards: [one, two] });
    expect(m).toEqual({ id: 'M-1', title: 'Pilot in two cities', due: '2027-03-14', created_at: NOW, shifts: [] });
    expect([card(one).milestone, card(two).milestone]).toEqual(['M-1', 'M-1']);
    expect(partsOf(b).get('M-1')).toEqual({ open: [card(one)], accepted: [card(two)] });
    expect(validateBoard(b)).toEqual([]);
  });

  it('is the human\'s: an agent is told what it can do instead', () => {
    for (const change of [{ do: 'add', title: 'Pilot', due: '2027-03-14' }, { do: 'pause', reason: 'Because' }, { do: 'cancel_project', reason: 'Because' }] as TimelineChange[]) {
      expect(code(() => act(change, NOW, CODEX))).toBe('human_only');
    }
    expect(b.timeline).toBeUndefined();
    expect(() => act({ do: 'reach', id: 'M-1' }, NOW, CODEX)).toThrow(/ask_human/);
  });

  it.each([
    ['nothing', undefined, 'invalid_body'],
    ['another act', { do: 'explode' }, 'invalid_body'],
    ['a field it does not know', { do: 'add', title: 'Pilot', due: '2027-03-14', color: 'red' }, 'unknown_field'],
    ['no name', { do: 'add', title: ' ', due: '2027-03-14' }, 'title_required'],
    ['a name of dots', { do: 'add', title: '...', due: '2027-03-14' }, 'title_required'],
    ['a long name', { do: 'add', title: 'x'.repeat(LIMITS.milestone + 1), due: '2027-03-14' }, 'title_too_long'],
    ['a day that is no day', { do: 'add', title: 'Pilot', due: '2027-02-30' }, 'invalid_date'],
    ['a day that has passed', { do: 'add', title: 'Pilot', due: '2027-02-28' }, 'date_passed'],
    ['a slip in the year', { do: 'add', title: 'Pilot', due: '2207-03-14' }, 'date_out_of_range'],
    ['a slip in the year the other way', { do: 'pause', reason: 'Holidays', from: '0202-03-14' }, 'date_out_of_range'],
    ['a card that is not there', { do: 'add', title: 'Pilot', due: '2027-03-14', cards: ['K-404'] }, 'card_not_found'],
    ['cards that are not a list', { do: 'add', title: 'Pilot', due: '2027-03-14', cards: 'K-001' }, 'invalid_list'],
    ['a pin that is neither on nor off', { do: 'add', title: 'Pilot', due: '2027-03-14', pinned: 'yes' }, 'invalid_body'],
    ['a day of its own for what is reached', { do: 'reach', id: 'M-1', on: DAY }, 'unknown_field'],
  ])('is refused with %s', (_, sent, expected) => {
    expect(code(() => changeTimeline(b, sent, NOW, HUMAN))).toBe(expected);
  });

  it('may be due today: the day itself still counts', () => {
    expect(add('Pilot', DAY).due).toBe(DAY);
  });

  it('keeps its number for itself: a removed one is not given to another', () => {
    add('One', '2027-03-14');
    act({ do: 'remove', id: 'M-1' });
    expect(add('Two', '2027-03-14').id).toBe('M-2');
    expect(validateBoard(b)).toEqual([]);
  });

  it('only so many go on at once, and those that are over do not count', () => {
    for (let i = 1; i <= LIMITS.milestones; i++) add(`Point ${i}`, '2027-03-14');
    expect(code(() => add('One more', '2027-03-14'))).toBe('too_many_milestones');
    act({ do: 'reach', id: 'M-1' });
    act({ do: 'cancel', id: 'M-2', reason: 'Not needed' });
    expect([add('One more', '2027-03-14').id, add('And one more', '2027-03-14').id]).toEqual(['M-51', 'M-52']);
    for (const id of ['M-1', 'M-2']) expect(code(() => act({ do: 'reopen', id }))).toBe('too_many_milestones');
    expect([milestone('M-1').reached, milestone('M-2').cancelled].map((x) => x?.at)).toEqual([NOW, NOW]);
    act({ do: 'reach', id: 'M-3' });
    for (let n = b.timeline!.milestones.length; n < LIMITS.milestonesKept; n++) act({ do: 'cancel', id: add('Again', '2027-03-14').id, reason: 'No' });
    expect(() => add('Too many in all', '2027-03-14')).toThrow(new RegExp(`${LIMITS.milestonesKept}`));
    expect(validateBoard(b)).toEqual([]);
  });

  it('does not take the number some card names already: a merge of the file may have lost that milestone', () => {
    const [lost, more] = [make(), make()];
    card(lost).milestone = 'M-1';
    card(more).milestone = 'M-2';
    shelveCard(b, more, 'trash', 'Later', NOW, HUMAN);
    expect(add('Something else', '2027-03-14').id).toBe('M-3');
    expect(partsOf(b).get('M-3')).toEqual({ open: [], accepted: [] });
    expect([add('Next', '2027-03-14').id, card(lost).milestone]).toEqual(['M-4', 'M-1']);
    expect(['M-1', 'M-999999999', 'M-0', 'M-01', 'M-1000000000', 'M-1;'].map((id) => MILESTONE_ID_RE.test(id))).toEqual([true, true, false, false, false, false]);
  });

  it('changes its name and its cards', () => {
    const [one, two] = [make(), make()];
    add('Pilot', '2027-03-14', { cards: [one] });
    act({ do: 'edit', id: 'M-1', title: 'First orders', add: [two], take: [one] }, at(DAY, '13:00'));
    expect(milestone('M-1').title).toBe('First orders');
    expect([card(one).milestone, card(two).milestone]).toEqual([undefined, 'M-1']);
    expect(card(one).updated_at).toBe(at(DAY, '13:00'));
    expect(code(() => act({ do: 'edit', id: 'M-9', title: 'Nobody' }))).toBe('milestone_not_found');
    // Not a name at all, and one that cannot even be written out: a refusal, not a crash.
    for (const id of [undefined, 9, { toString: 1 }] as unknown as string[]) expect(code(() => act({ do: 'edit', id, title: 'Nobody' }))).toBe('milestone_not_found');
  });

  it('is not there for a project that does not use it', () => {
    make();
    expect(hasTimeline(b)).toBe(false);
    expect('timeline' in b).toBe(false);
    add('Pilot', '2027-03-14');
    expect(hasTimeline(b)).toBe(true);
    act({ do: 'remove', id: 'M-1' });
    expect(hasTimeline(b)).toBe(false);
    b = emptyBoard();
    act({ do: 'pause', reason: 'A slip' });
    act({ do: 'resume' });
    act({ do: 'cancel_project', reason: 'A slip' });
    act({ do: 'restore_project' });
    expect('timeline' in b).toBe(false);
  });
});

describe('a card and its milestone', () => {
  beforeEach(() => {
    add('Pilot', '2027-03-14');
    add('Launch', '2027-04-20');
  });

  it('an agent puts a card into a milestone, when it makes the card or later', () => {
    const { id } = createCard(b, { title: 'New', milestone: 'M-1' }, NOW, CODEX);
    expect(card(id).milestone).toBe('M-1');
    const free = make();
    updateCard(b, free, { milestone: 'M-2' }, NOW, CODEX);
    expect(card(free).milestone).toBe('M-2');
    const accepted = make('release');
    updateCard(b, accepted, { milestone: 'M-1' }, NOW, CODEX);
    expect(card(accepted).milestone).toBe('M-1');
  });

  it('and does not take it out or carry it over: that would be moving a date by the back door', () => {
    const id = make('inbox', NOW, { milestone: 'M-1' });
    for (const milestone of ['M-2', null, '']) expect(code(() => updateCard(b, id, { milestone }, NOW, CODEX))).toBe('human_only');
    updateCard(b, id, { milestone: 'M-1', state: 'Goes on' }, NOW, CODEX);
    updateCard(b, id, { milestone: 'M-2' }, NOW, HUMAN);
    expect(card(id).milestone).toBe('M-2');
    updateCard(b, id, { milestone: null }, NOW, HUMAN);
    expect(card(id).milestone).toBeNull();
    expect(validateBoard(b)).toEqual([]);
  });

  it('nobody adds to one that is over, or to one that is not there', () => {
    const id = make();
    act({ do: 'reach', id: 'M-1' });
    act({ do: 'cancel', id: 'M-2', reason: 'Not needed' });
    for (const gate of [HUMAN, CODEX]) {
      expect(code(() => updateCard(b, id, { milestone: 'M-1' }, NOW, gate))).toBe('milestone_closed');
      expect(code(() => createCard(b, { title: 'New', milestone: 'M-2' }, NOW, gate))).toBe('milestone_closed');
      expect(code(() => updateCard(b, id, { milestone: 'M-7' }, NOW, gate))).toBe('invalid_milestone');
      expect(code(() => updateCard(b, id, { milestone: 'Pilot' }, NOW, gate))).toBe('invalid_milestone');
    }
  });

  it('a card stays in a milestone that is over while something else is changed on it', () => {
    const id = make('release', NOW, { milestone: 'M-1' });
    act({ do: 'reach', id: 'M-1' });
    updateCard(b, id, { state: 'Done', milestone: 'M-1' }, NOW, HUMAN);
    expect(card(id)).toMatchObject({ state: 'Done', milestone: 'M-1' });
  });

  it('a repair starts where the broken card belongs, while that goes on', () => {
    const broken = make('release', NOW, { milestone: 'M-1' });
    expect(createCard(b, { title: 'Repair', fixes: broken }, NOW, CODEX).milestone).toBe('M-1');
    expect(createCard(b, { title: 'Repair', fixes: broken, milestone: 'M-2' }, NOW, CODEX).milestone).toBe('M-2');
    expect('milestone' in createCard(b, { title: 'Repair', fixes: broken, milestone: null }, NOW, CODEX)).toBe(false);
    for (const { id } of partsOf(b).get('M-1')?.open ?? []) deleteCard(b, id, HUMAN);
    act({ do: 'reach', id: 'M-1' });
    expect('milestone' in createCard(b, { title: 'Repair', fixes: broken }, NOW, CODEX)).toBe(false);
  });

  it('cards from a file come without one, or with one that goes on', () => {
    const [first, second] = importCards(b, [{ title: 'One' }, { title: 'Two', milestone: 'M-2' }], NOW, HUMAN);
    expect([first.milestone, second.milestone]).toEqual([undefined, 'M-2']);
  });

  it('a tie to a milestone that is not there is no tie: a merge in git may lose one', () => {
    const id = make();
    card(id).milestone = 'M-9';
    expect(validateBoard(b)).toEqual([]);
    expect([...partsOf(b).keys()]).toEqual(['M-1', 'M-2']);
    updateCard(b, id, { state: 'Goes on' }, NOW, CODEX);
    updateCard(b, id, { milestone: 'M-1' }, NOW, CODEX);
    expect(card(id).milestone).toBe('M-1');
  });

  it('a card back from the trash does not add to what is reached', () => {
    const [one, two] = [make('inbox', NOW, { milestone: 'M-1' }), make('inbox', NOW, { milestone: 'M-2' })];
    for (const id of [one, two]) shelveCard(b, id, 'trash', 'Later', NOW, HUMAN);
    act({ do: 'reach', id: 'M-1' });
    for (const id of [one, two]) restoreCard(b, id, NOW, HUMAN);
    expect([card(one).milestone, card(two).milestone]).toEqual([undefined, 'M-2']);
  });
});

describe('a plan from a file', () => {
  const plan = (milestones: unknown, cards: unknown, gate: Gate = HUMAN) => importPlan(b, { cards, milestones }, NOW, gate);
  const criteria = [{ text: 'works', done: false }];

  it('brings its milestones and the cards that come into them, and leaves those of the board as they were', () => {
    const own = add('Ours', '2027-04-01', { pinned: true, cards: [make()] });
    const before = structuredClone(b);
    const made = plan(
      [{ title: 'Later', due: '2027-05-01' }, { title: 'Today', due: DAY }],
      [{ title: 'One', milestone: 1 }, { title: 'Two', milestone: own.id }, { title: 'Three' }, { title: 'Four', milestone: 0, stage: 'build', criteria }],
    );
    expect(made.map((c) => [c.id, c.milestone, c.stage])).toEqual([['K-002', 'M-3', 'inbox'], ['K-003', 'M-1', 'inbox'], ['K-004', undefined, 'inbox'], ['K-005', 'M-2', 'build']]);
    expect(b.timeline?.milestones.slice(1)).toEqual([
      { id: 'M-2', title: 'Later', due: '2027-05-01', created_at: NOW, shifts: [] },
      { id: 'M-3', title: 'Today', due: DAY, created_at: NOW, shifts: [] },
    ]);
    expect(milestone(own.id)).toEqual(before.timeline?.milestones[0]);
    expect(b.cards.find((c) => c.id === 'K-001')).toEqual(before.cards[0]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('a pinned date is held against the work that came with it', () => {
    plan([{ title: 'Promised', due: '2027-05-01', pinned: true }, { title: 'Loose', due: '2027-05-02', pinned: false }], [{ title: 'One', milestone: 0 }, { title: 'Two', milestone: 0 }, { title: 'Three', milestone: 1 }]);
    expect(milestone('M-1').pinned).toEqual({ at: NOW, first: '2027-05-01', cards: 2 });
    expect('pinned' in milestone('M-2')).toBe(false);
  });

  it('can be dates alone or cards alone, and nothing is no plan', () => {
    expect(plan([{ title: 'Alpha', due: '2027-05-01' }], [])).toEqual([]);
    expect(dues()).toEqual(['2027-05-01']);
    for (const none of [undefined, []]) expect(plan(none, [{ title: 'One' }]).map((c) => c.id), String(none)).toHaveLength(1);
    for (const none of [undefined, []]) expect(code(() => plan(none, [])), String(none)).toBe('invalid_import');
  });

  it('is refused by the rules of a milestone and says which one', () => {
    const one = { title: 'Alpha', due: '2027-05-01' };
    const cards = [{ title: 'One' }];
    for (const [sent, why] of [
      ['x', 'invalid_list'], [['x'], 'invalid_list'], [{ ...one }, 'invalid_list'],
      [[{ ...one, due: '2027-02-28' }], 'date_passed'], [[{ ...one, due: '2027-02-30' }], 'invalid_date'], [[{ ...one, due: '2047-02-28' }], 'date_out_of_range'],
      [[{ due: one.due }], 'title_required'], [[{ ...one, title: ' - ' }], 'title_required'], [[{ ...one, title: 'x'.repeat(LIMITS.milestone + 1) }], 'title_too_long'],
      // A file does not say that a milestone is over, and does not choose its number.
      [[{ ...one, reached: DAY }], 'unknown_field'], [[{ ...one, cancelled: 'x' }], 'unknown_field'], [[{ ...one, id: 'M-9' }], 'unknown_field'], [[{ ...one, do: 'remove' }], 'unknown_field'], [[{ ...one, pinned: 'yes' }], 'invalid_body'],
      [Array.from({ length: LIMITS.milestones + 1 }, () => one), 'too_many_milestones'],
    ] as const) {
      b = emptyBoard();
      expect(code(() => plan(sent, cards)), JSON.stringify(sent).slice(0, 80)).toBe(why);
    }
    b = emptyBoard();
    expect(() => plan([one, { ...one, title: 'Beta', due: '2027-02-28' }], cards)).toThrow('"Beta": This day has passed');
  });

  it('a card names a milestone of the file by its place, and there is no other place', () => {
    for (const place of [1, -1, 0.5]) expect(code(() => plan([{ title: 'Alpha', due: '2027-05-01' }], [{ title: 'One', milestone: place }])), String(place)).toBe('invalid_milestone');
    b = emptyBoard();
    expect(code(() => plan([], [{ title: 'One', milestone: 0 }]))).toBe('invalid_milestone');
  });

  it('a repair comes where the broken card is, unless the file says it is in none', () => {
    const first = add('Alpha', '2027-05-01');
    const broken = make('build', NOW, { milestone: first.id });
    expect(plan([], [{ title: 'By itself', fixes: broken }, { title: 'Said', fixes: broken, milestone: null }]).map((c) => c.milestone)).toEqual([first.id, undefined]);
  });

  it('is brought by a human only', () => {
    for (const gate of [AGENT, CODEX]) {
      expect(code(() => plan([{ title: 'Alpha', due: '2027-05-01' }], [{ title: 'One' }], gate))).toBe('human_only');
      expect(code(() => plan([{ title: 'Alpha', due: '2027-05-01' }], [], gate))).toBe('human_only');
    }
  });
});

describe('the day of a milestone', () => {
  it('moves freely while nobody counts on it, and the board writes down from where to where', () => {
    add('Pilot', '2027-03-14');
    shift({ 'M-1': '2027-03-20' }, {}, at('2027-03-02'));
    shift({ 'M-1': '2027-03-18' }, {}, at('2027-03-05'));
    expect(milestone('M-1')).toMatchObject({ due: '2027-03-18', shifts: [{ from: '2027-03-14', to: '2027-03-20' }, { from: '2027-03-20', to: '2027-03-18' }] });
  });

  it('tried on several times in one day is one change, and none at all when it came back', () => {
    add('Pilot', '2027-03-14');
    add('Launch', '2027-04-20');
    for (const n of [6, 11, 8]) shift({ 'M-1': dayPlus('2027-03-14', n), 'M-2': dayPlus('2027-04-20', n) });
    expect(milestone('M-1').shifts).toEqual([{ at: NOW, from: '2027-03-14', to: '2027-03-22' }]);
    expect(milestone('M-2').shifts).toEqual([{ at: NOW, from: '2027-04-20', to: '2027-04-28', with: 'M-1' }]);
    shift({ 'M-1': '2027-03-14', 'M-2': '2027-04-20' });
    expect(dues()).toEqual(['2027-03-14', '2027-04-20']);
    expect(b.timeline?.milestones.flatMap((m) => m.shifts)).toEqual([]);
  });

  it('a change with a cause is never merged with another one', () => {
    add('Pilot', '2027-03-14');
    shift({ 'M-1': '2027-03-20' }, { cause: 'outside', reason: 'Snow' });
    shift({ 'M-1': '2027-03-22' });
    shift({ 'M-1': '2027-03-24' });
    expect(milestone('M-1').shifts).toEqual([
      { at: NOW, from: '2027-03-14', to: '2027-03-20', cause: 'outside', reason: 'Snow' },
      { at: NOW, from: '2027-03-20', to: '2027-03-24' },
    ]);
  });

  it('once pinned it remembers what it was, and moves only with a cause', () => {
    const id = make();
    add('Report to the bank', '2027-03-14', { pinned: true, cards: [id] });
    expect(milestone('M-1').pinned).toEqual({ at: NOW, first: '2027-03-14', cards: 1 });
    expect(code(() => shift({ 'M-1': '2027-04-04' }))).toBe('cause_required');
    expect(code(() => shift({ 'M-1': '2027-04-04' }, { cause: 'pause' }))).toBe('invalid_cause');
    shift({ 'M-1': '2027-04-04' }, { cause: 'regulator', reason: 'A new form of the report' });
    expect(milestone('M-1')).toMatchObject({
      due: '2027-04-04',
      pinned: { first: '2027-03-14', cards: 1 },
      shifts: [{ at: NOW, from: '2027-03-14', to: '2027-04-04', cause: 'regulator', reason: 'A new form of the report' }],
    });
    act({ do: 'edit', id: 'M-1', pinned: true }, at('2027-03-09'));
    expect(milestone('M-1').pinned?.at).toBe(NOW);
    act({ do: 'edit', id: 'M-1', pinned: false });
    expect(milestone('M-1').pinned).toBeUndefined();
  });

  it('something else says nothing by itself: what happened and when has to come with it', () => {
    add('Pilot', '2027-03-20', { pinned: true });
    add('Launch', '2027-04-20');
    const to = { 'M-1': '2027-03-27', 'M-2': '2027-04-27' };
    expect(code(() => shift(to, { cause: 'other' }))).toBe('reason_required');
    expect(code(() => shift(to, { cause: 'other', reason: '  ' }))).toBe('reason_required');
    expect(code(() => shift(to, { cause: 'other', reason: 'The office was flooded' }))).toBe('day_required');
    expect(code(() => shift(to, { cause: 'other', reason: 'The office was flooded', day: '2027-03-02' }))).toBe('day_ahead');
    expect(code(() => shift(to, { cause: 'other', reason: 'The office was flooded', day: 'on Monday' }))).toBe('invalid_date');
    expect(dues()).toEqual(['2027-03-20', '2027-04-20']);
    shift(to, { cause: 'other', reason: 'The office was flooded', day: DAY });
    // The words stay with the one that was moved.
    expect(milestone('M-1').shifts).toEqual([{ at: NOW, from: '2027-03-20', to: '2027-03-27', cause: 'other', reason: 'The office was flooded', day: DAY }]);
    expect(milestone('M-2').shifts).toEqual([{ at: NOW, from: '2027-04-20', to: '2027-04-27', cause: 'other', with: 'M-1' }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('why it moved can be said afterwards, once, and those that went along get the same cause', () => {
    add('Pilot', '2027-03-20');
    add('Launch', '2027-04-20');
    expect(code(() => act({ do: 'explain', id: 'M-1', cause: 'client' }))).toBe('nothing_to_explain');
    shift({ 'M-1': '2027-03-27', 'M-2': '2027-04-27' });
    expect(code(() => act({ do: 'explain', id: 'M-1', cause: '' }))).toBe('cause_required');
    expect(code(() => act({ do: 'explain', id: 'M-1', cause: 'pause' }))).toBe('invalid_cause');
    expect(code(() => act({ do: 'explain', id: 'M-1', cause: 'other', reason: 'Flood' }))).toBe('day_required');
    // It went along: the one it followed is the one to ask about.
    expect(code(() => act({ do: 'explain', id: 'M-2', cause: 'client' }))).toBe('nothing_to_explain');
    act({ do: 'explain', id: 'M-1', cause: 'client', reason: 'After the holidays' }, at('2027-03-02'));
    expect(milestone('M-1').shifts).toEqual([{ at: NOW, from: '2027-03-20', to: '2027-03-27', cause: 'client', reason: 'After the holidays' }]);
    expect(milestone('M-2').shifts).toEqual([{ at: NOW, from: '2027-04-20', to: '2027-04-27', with: 'M-1', cause: 'client' }]);
    expect(code(() => act({ do: 'explain', id: 'M-1', cause: 'others' }))).toBe('nothing_to_explain');
    expect(dues()).toEqual(['2027-03-27', '2027-04-27']);
    // It is said: another try of the same day is another line.
    shift({ 'M-1': '2027-03-20' });
    expect(milestone('M-1').shifts).toHaveLength(2);
  });

  it('the board proposes all that stand after it, by as many days, and nothing for an earlier day', () => {
    add('Pilot', '2027-03-14');
    add('Before it', '2027-03-10');
    add('Launch', '2027-04-20');
    add('Certificate', '2027-04-01');
    add('Signed already', '2027-04-02');
    act({ do: 'reach', id: 'M-5' });
    expect(movesAlong(b, milestone('M-1'), '2027-04-04')).toEqual([
      { id: 'M-4', from: '2027-04-01', to: '2027-04-22' },
      { id: 'M-3', from: '2027-04-20', to: '2027-05-11' },
    ]);
    expect(movesAlong(b, milestone('M-1'), '2027-03-12')).toEqual([]);
    expect(movesByPause(b, '2027-03-14', '2027-03-16').map((m) => [m.id, m.to])).toEqual([['M-1', '2027-03-17'], ['M-4', '2027-04-04'], ['M-3', '2027-04-23']]);
  });

  it('exactly those the human has ticked go along, and the pinned ones among them need the cause too', () => {
    add('Pilot', '2027-03-14');
    add('Certificate', '2027-04-01');
    add('Report', '2027-04-30', { pinned: true });
    shift({ 'M-1': '2027-04-04', 'M-2': '2027-04-22' });
    expect(dues()).toEqual(['2027-04-04', '2027-04-22', '2027-04-30']);
    expect(milestone('M-2').shifts).toEqual([{ at: NOW, from: '2027-04-01', to: '2027-04-22', with: 'M-1' }]);
    expect(code(() => shift({ 'M-1': '2027-04-10', 'M-3': '2027-05-06' }))).toBe('cause_required');
    shift({ 'M-1': '2027-04-10', 'M-3': '2027-05-06' }, { cause: 'others', reason: 'The bank answers slowly' });
    expect(milestone('M-3').shifts).toEqual([{ at: NOW, from: '2027-04-30', to: '2027-05-06', cause: 'others', with: 'M-1' }]);
  });

  it('a date that has become another one meanwhile is not moved, and nothing with it', () => {
    add('Pilot', '2027-03-14');
    add('Launch', '2027-04-01');
    shift({ 'M-1': '2027-03-28' });
    // Another person still sees the 14th and drags it to the 21st: by the count that would have been a week forward, by the dates in force a week back.
    const old = [{ id: 'M-2', from: '2027-04-01', to: '2027-04-08' }, { id: 'M-1', from: '2027-03-14', to: '2027-03-21' }];
    expect(code(() => act({ do: 'shift', moves: old }))).toBe('date_changed');
    expect(dues()).toEqual(['2027-03-28', '2027-04-01']);
    expect(milestone('M-2').shifts).toEqual([]);
  });

  it.each([
    ['the same day', { to: '2027-03-14' }, 'same_date'],
    ['a day that has passed', { to: '2027-02-01' }, 'date_passed'],
    ['a day in another century', { to: '2127-03-14' }, 'date_out_of_range'],
    ['a milestone that is not there', { id: 'M-9' }, 'milestone_not_found'],
    ['a cause it does not know', { cause: 'weather' }, 'invalid_cause'],
    ['a long story', { reason: 'x'.repeat(LIMITS.reason + 1) }, 'reason_too_long'],
    ['a story that is no text', { reason: 5 }, 'invalid_reason'],
  ])('does not move with %s', (_, { id = 'M-1', to = '2027-03-20', ...more }: { id?: string; to?: string; cause?: string; reason?: unknown }, expected) => {
    add('Pilot', '2027-03-14');
    expect(code(() => changeTimeline(b, { do: 'shift', moves: [{ id, from: '2027-03-14', to }], ...more }, NOW, HUMAN))).toBe(expected);
    expect(milestone('M-1')).toMatchObject({ due: '2027-03-14', shifts: [] });
  });

  it('nor with a list that is none, or that names one twice', () => {
    add('Pilot', '2027-03-14');
    const move = { id: 'M-1', from: '2027-03-14', to: '2027-03-20' };
    expect([undefined, [], 'M-1', [null], [move, move]].map((moves) => code(() => changeTimeline(b, { do: 'shift', moves }, NOW, HUMAN)))).toEqual(['invalid_body', 'invalid_body', 'invalid_list', 'invalid_list', 'invalid_list']);
  });

  it('what is over does not move, alone or with others', () => {
    add('Pilot', '2027-03-14');
    add('Launch', '2027-04-20');
    act({ do: 'cancel', id: 'M-2', reason: 'No' });
    expect(code(() => shift({ 'M-2': '2027-05-01' }))).toBe('milestone_closed');
    expect(code(() => shift({ 'M-1': '2027-05-01', 'M-2': '2027-06-01' }))).toBe('milestone_closed');
    expect(dues()).toEqual(['2027-03-14', '2027-04-20']);
  });
});

describe('the days a card is planned for', () => {
  const plan = (id: string, from?: string, to?: string, now = NOW, gate: Gate = HUMAN) => act({ do: 'plan', cards: [{ id, from, to }] }, now, gate);

  it('are drawn by the human, in a milestone or not, and taken away again', () => {
    const [one, two] = [make(), make()];
    const before = card(one).updated_at;
    act({ do: 'plan', cards: [{ id: one, from: DAY, to: '2027-03-05' }, { id: two, from: '2027-03-06', to: '2027-03-06' }] }, at(DAY, '13:00'));
    expect([card(one).planned, card(two).planned]).toEqual([{ from: DAY, to: '2027-03-05' }, { from: '2027-03-06', to: '2027-03-06' }]);
    // It is not a change of the work, and a board without milestones has no timeline because of it.
    expect([card(one).updated_at, b.timeline]).toEqual([before, undefined]);
    expect(validateBoard(b)).toEqual([]);
    plan(one);
    expect('planned' in card(one)).toBe(false);
    expect(code(() => plan(two, '2027-03-07', '2027-03-08', NOW, CODEX))).toBe('human_only');
    expect(code(() => updateCard(b, two, { planned: { from: DAY, to: DAY } }, NOW, CODEX))).toBe('unknown_field');
  });

  it('are not in the past, unless the work has begun or only the end is moved', () => {
    const [idle, begun, done] = [make(), make('build'), make('release')];
    expect(code(() => plan(idle, '2027-02-28', '2027-03-05'))).toBe('date_passed');
    expect(code(() => plan(idle, '2027-03-05', '2027-03-04'))).toBe('invalid_date');
    expect(code(() => plan(idle, '2027-03-05'))).toBe('invalid_date');
    expect(code(() => plan(idle, '2027-03-05', '2047-03-05'))).toBe('date_out_of_range');
    expect(code(() => plan(done, '2027-03-05', '2027-03-06'))).toBe('card_accepted');
    expect(code(() => plan('K-999', '2027-03-05', '2027-03-06'))).toBe('card_not_found');
    expect(code(() => act({ do: 'plan', cards: [] }))).toBe('invalid_list');
    expect(code(() => act({ do: 'plan', cards: [{ id: idle }, { id: idle }] }))).toBe('invalid_list');
    plan(begun, '2027-02-20', '2027-03-05');
    plan(idle, DAY, '2027-03-03');
    plan(idle, DAY, '2027-03-09', at('2027-03-04')); // it stood there already
    expect(code(() => plan(idle, '2027-03-02', '2027-03-09', at('2027-03-04')))).toBe('date_passed');
    expect(code(() => plan(idle, DAY, '2027-03-03', at('2027-03-04')))).toBe('date_passed');
    expect(card(idle).planned).toEqual({ from: DAY, to: '2027-03-09' });
  });

  it('go with the date of their milestone while the work has not begun, and never into the past', () => {
    const [idle, soon, begun, other] = [make(), make(), make('build'), make()];
    add('Pilot', '2027-03-20', { cards: [idle, soon, begun] });
    act({ do: 'plan', cards: [{ id: idle, from: '2027-03-10', to: '2027-03-12' }, { id: soon, from: '2027-03-02', to: '2027-03-04' }, { id: begun, from: DAY, to: '2027-03-08' }, { id: other, from: '2027-03-10', to: '2027-03-12' }] });
    const days = () => [idle, soon, begun, other].map((id) => `${card(id).planned?.from.slice(5)} ${card(id).planned?.to.slice(5)}`);
    shift({ 'M-1': '2027-03-27' });
    expect(days()).toEqual(['03-17 03-19', '03-09 03-11', '03-01 03-08', '03-10 03-12']);
    shift({ 'M-1': '2027-03-15' });
    expect(days()).toEqual(['03-05 03-07', '03-01 03-03', '03-01 03-08', '03-10 03-12']);
    // A pause that is known beforehand moves them too.
    act({ do: 'pause', reason: 'Holidays', from: '2027-03-08', to: '2027-03-14', moves: [{ id: 'M-1', from: '2027-03-15', to: '2027-03-22' }] });
    expect(days()).toEqual(['03-12 03-14', '03-08 03-10', '03-01 03-08', '03-10 03-12']);
  });

  it('say nothing to the forecast', () => {
    const id = make();
    add('Pilot', '2027-03-20', { cards: [id] });
    const before = forecastsOf(b, DAY);
    plan(id, '2027-03-02', '2027-03-25');
    expect(forecastsOf(b, DAY)).toEqual(before);
  });
});

describe('the end of a milestone', () => {
  it('is reached when the human says so, and not before all its cards are accepted', () => {
    const [one, two] = [make('release', at('2027-02-26')), make('verify')];
    add('Pilot', '2027-03-14', { cards: [one, two] });
    expect(() => act({ do: 'reach', id: 'M-1' })).toThrow(new RegExp(`Not accepted yet: ${two}`));
    moveCard(b, two, 'release', null, NOW, HUMAN);
    expect(standingOf(milestone('M-1'), partsOf(b).get('M-1'))).toBe('accepted');
    expect(milestone('M-1').reached).toBeUndefined();
    // Said two days later, it was reached the day the last card was accepted.
    act({ do: 'reach', id: 'M-1' }, at('2027-03-03'));
    expect(milestone('M-1').reached).toEqual({ at: at('2027-03-03'), on: DAY });
  });

  it('is never reached tomorrow: the last card may have been accepted where the next day has begun', () => {
    add('Pilot', '2027-03-14', { cards: [make('release', '2027-03-02T06:00:00+09:00')] });
    act({ do: 'reach', id: 'M-1' });
    expect(milestone('M-1').reached?.on).toBe(DAY);
    // From now on it stands on that day and not on the one it was due.
    expect(inOrder([add('Launch', '2027-03-02'), milestone('M-1')]).map((m) => m.id)).toEqual(['M-1', 'M-2']);
  });

  it('counts what is in the archive and not what is in the trash', () => {
    const [kept, dropped] = [make('release', at('2027-02-26')), make()];
    add('Pilot', '2027-03-14', { cards: [kept, dropped] });
    shelveCard(b, kept, 'archive', null, NOW, HUMAN);
    shelveCard(b, dropped, 'trash', 'Not needed', NOW, HUMAN);
    const parts = partsOf(b).get('M-1');
    expect([parts?.open.length, parts?.accepted.length, acceptedOn(parts as never)]).toEqual([0, 1, '2027-02-26']);
    act({ do: 'reach', id: 'M-1' });
  });

  it('stays reached when one of its cards is taken back, and can be reopened by the human', () => {
    const id = make('release');
    add('Pilot', '2027-03-14', { cards: [id] });
    act({ do: 'reach', id: 'M-1' });
    moveCard(b, id, 'build', null, NOW, { ...HUMAN, reason: 'A defect' });
    expect(standingOf(milestone('M-1'), partsOf(b).get('M-1'))).toBe('reached');
    expect(code(() => act({ do: 'edit', id: 'M-1', add: [make()] }))).toBe('milestone_closed');
    act({ do: 'reopen', id: 'M-1' });
    expect(standingOf(milestone('M-1'), partsOf(b).get('M-1'))).toBe('going');
    expect(code(() => act({ do: 'reopen', id: 'M-1' }))).toBe('not_closed');
  });

  it('is cancelled with a reason; its cards stay where they are, agents do not start them, and it comes back as it was', () => {
    const [done, begun, fresh] = [make('release'), make('build'), make()];
    add('Pilot', '2027-03-14', { cards: [done, begun, fresh] });
    const before = structuredClone(b.cards);
    expect(code(() => act({ do: 'cancel', id: 'M-1', reason: ' ' }))).toBe('reason_required');
    act({ do: 'cancel', id: 'M-1', reason: 'The customer withdrew' });
    expect(milestone('M-1').cancelled).toEqual({ at: NOW, reason: 'The customer withdrew' });
    expect(b.cards).toEqual(before);
    expect(() => moveCard(b, fresh, 'build', null, NOW, CODEX)).toThrow(/M-1 "Pilot" is cancelled: "The customer withdrew"/);
    expect(takeRefusal(b, card(fresh), DAY)?.code).toBe('work_stopped');
    expect(takeRefusal(b, card(begun), DAY)).toBeNull();
    expect(validateBoard(b)).toEqual([]);
    act({ do: 'reopen', id: 'M-1' });
    expect(takeRefusal(b, card(fresh), DAY)).toBeNull();
    expect(partsOf(b).get('M-1')?.open).toHaveLength(2);
  });

  it('a cancelled one does not hold the places of the WIP limit', () => {
    b.wip.build = 2;
    add('Pilot', '2027-03-14', { cards: [make('build'), make('build')] });
    const other = make();
    expect(code(() => moveCard(b, other, 'build', null, NOW, CODEX))).toBe('wip_limit');
    act({ do: 'cancel', id: 'M-1', reason: 'No' });
    expect(wipCount(b, 'build')).toBe(0);
    moveCard(b, other, 'build', null, NOW, CODEX);
    expect(wipCount(b, 'build')).toBe(1);
  });

  it('is removed without a trace only while nothing was accepted in it', () => {
    const [open, dropped] = [make(), make()];
    add('Slip of the pen', '2027-03-14', { cards: [open, dropped] });
    shelveCard(b, dropped, 'trash', 'No', NOW, HUMAN);
    act({ do: 'remove', id: 'M-1' });
    expect([card(open).milestone, card(dropped).milestone, b.timeline?.milestones]).toEqual([undefined, undefined, []]);
    add('Pilot', '2027-03-14', { cards: [make('release')] });
    expect(() => act({ do: 'remove', id: 'M-2' })).toThrow(/Cancel it instead/);
    act({ do: 'reach', id: 'M-2' });
    expect(() => act({ do: 'remove', id: 'M-2' })).toThrow(/Reopen it first/); // to cancel it would be refused too
    act({ do: 'reopen', id: 'M-2' });
    act({ do: 'cancel', id: 'M-2', reason: 'Not needed' });
    expect(code(() => act({ do: 'remove', id: 'M-2' }))).toBe('milestone_has_work');
    expect(validateBoard(b)).toEqual([]);
  });
});

describe('a project that stands still', () => {
  const start = (id: string, now: string, to = 'build') => code(() => moveCard(b, id, to, null, now, CODEX));

  it('agents start nothing on a pause; what is begun may be handed over; a human is not stopped', () => {
    const [fresh, begun, mine] = [make(), make('build'), make()];
    act({ do: 'pause', reason: 'Waiting for the contract' });
    for (const stage of ['discovery', 'design', 'plan', 'build', 'verify']) expect(start(fresh, NOW, stage)).toBe('work_stopped');
    expect(() => moveCard(b, fresh, 'build', null, NOW, CODEX)).toThrow(/until a person resumes it: "Waiting for the contract"/);
    expect(takeRefusal(b, card(fresh), DAY)?.code).toBe('work_stopped');
    expect(takeRefusal(b, card(begun), DAY)).toBeNull();
    expect(start(begun, NOW, 'verify')).toBe('done');
    for (const stage of ['plan', 'verify']) expect(code(() => updateCard(b, fresh, { stage }, NOW, CODEX))).toBe('work_stopped');
    updateCard(b, fresh, { state: 'Waits' }, NOW, CODEX);
    moveCard(b, mine, 'build', null, NOW, HUMAN);
  });

  it('nor does an agent bring a card back into Build past the pause', () => {
    const [begun, waiting] = [make('build'), make()];
    for (const id of [begun, waiting]) shelveCard(b, id, 'trash', 'By mistake', NOW, CODEX);
    act({ do: 'pause', reason: 'No money' });
    expect(code(() => restoreCard(b, begun, NOW, CODEX))).toBe('work_stopped');
    expect(b.trash.map((c) => c.id)).toContain(begun);
    restoreCard(b, waiting, NOW, CODEX);
    restoreCard(b, begun, NOW, HUMAN);
  });

  it('a pause with an end begins and ends by itself', () => {
    const id = make();
    act({ do: 'pause', reason: 'Holidays', from: '2027-03-08', to: '2027-03-10' });
    expect([DAY, '2027-03-07', '2027-03-08', '2027-03-10', '2027-03-11'].map((day) => takeRefusal(b, card(id), day)?.code ?? 'free')).toEqual(['free', 'free', 'work_stopped', 'work_stopped', 'free']);
  });

  it('goes on from the day the human says so, and the dates they tick move by its length', () => {
    add('Pilot', '2027-03-14');
    add('Report', '2027-04-30', { pinned: true });
    act({ do: 'pause', reason: 'No money' });
    expect(code(() => act({ do: 'pause', reason: 'Again' }))).toBe('pause_overlaps');
    const [first] = movesByPause(b, DAY, '2027-03-10');
    act({ do: 'resume', moves: [first] }, at('2027-03-11'));
    expect(b.timeline?.pauses).toEqual([{ at: NOW, from: DAY, to: '2027-03-10', reason: 'No money' }]);
    expect(milestone('M-1')).toMatchObject({ due: '2027-03-24', shifts: [{ from: '2027-03-14', to: '2027-03-24', cause: 'pause', reason: 'No money' }] });
    expect(milestone('M-2').due).toBe('2027-04-30');
    expect(start(make(), at('2027-03-11'))).toBe('done');
  });

  it('taken back on the first day, before it began or after it was over, it was never there', () => {
    act({ do: 'pause', reason: 'A slip' });
    act({ do: 'resume' });
    act({ do: 'pause', reason: 'Holidays', from: '2027-05-01', to: '2027-05-09' });
    act({ do: 'resume', from: '2027-05-01' });
    act({ do: 'pause', reason: 'We were ill', from: '2027-02-01', to: '2027-02-05' });
    act({ do: 'resume', from: '2027-02-01' });
    expect(b.timeline).toBeUndefined();
    expect(code(() => act({ do: 'resume' }))).toBe('not_paused');
  });

  it('known beforehand, it moves the ticked dates at once, and nothing when one of them cannot be moved', () => {
    add('Pilot', '2027-03-14');
    add('Launch', '2027-04-20');
    const holidays = { do: 'pause', reason: 'Holidays', from: '2027-03-08', to: '2027-03-10' } as const;
    const moves = movesByPause(b, holidays.from, holidays.to);
    expect(code(() => act({ ...holidays, moves: [moves[0], { ...moves[1], from: '2027-04-19' }] }))).toBe('date_changed');
    expect([dues(), b.timeline?.pauses]).toEqual([['2027-03-14', '2027-04-20'], []]);
    act({ ...holidays, moves });
    expect(dues()).toEqual(['2027-03-17', '2027-04-23']);
    expect(code(() => act({ do: 'pause', reason: 'No', from: '2027-04-08', to: '2027-04-07' }))).toBe('invalid_date');
  });

  it('a cancelled one keeps everything and can be brought back', () => {
    const [fresh, done] = [make(), make('release')];
    expect(code(() => act({ do: 'cancel_project', reason: '' }))).toBe('reason_required');
    act({ do: 'cancel_project', reason: 'The customer withdrew' });
    expect(() => moveCard(b, fresh, 'build', null, NOW, CODEX)).toThrow(/cancelled: "The customer withdrew"/);
    expect([b.cards.length, card(done).stage]).toEqual([2, 'release']);
    expect(code(() => act({ do: 'cancel_project', reason: 'Again' }))).toBe('already_cancelled');
    act({ do: 'restore_project' });
    expect(start(fresh, NOW)).toBe('done');
    expect(code(() => act({ do: 'restore_project' }))).toBe('not_cancelled');
  });
});

describe('whatever an agent does', () => {
  // A door left open is found by trying all of them, many times over.
  const random = (seed: number) => () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };

  it.each([1, 2, 3, 4])('no date moves, no milestone ends or begins, no card leaves its milestone or enters one that is over, no stopped work begins (%i)', (seed) => {
    const next = random(seed);
    const pick = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
    b.wip = { plan: 99, build: 99 };
    for (const title of ['Goes on', 'Goes on too', 'Reached', 'Cancelled']) add(title, '2027-03-14');
    for (const id of ['M-1', 'M-2', 'M-4', null, null]) for (const stage of ['inbox', 'build', 'verify', 'release'] as const) make(stage, NOW, id ? { milestone: id } : {});
    act({ do: 'reach', id: 'M-3' });
    act({ do: 'cancel', id: 'M-4', reason: 'No' });
    if (seed % 2 === 0) act({ do: 'pause', reason: 'No money' });
    const timeline = JSON.stringify(b.timeline);
    const all = () => new Map([...b.cards, ...b.archive, ...b.trash].map((c) => [c.id, { milestone: c.milestone ?? null, stage: 'shelf' in c ? 'shelf' : c.stage }]));
    const stopped = (milestone: string | null) => seed % 2 === 0 || milestone === 'M-4';

    for (let i = 0; i < 600; i++) {
      const before = all();
      const id = pick([...before.keys()]);
      const milestone = pick(['M-1', 'M-2', 'M-3', 'M-4', 'M-9', null, '']);
      const stage = pick(STAGE_IDS);
      const change = { id: pick(['M-1', 'M-3', 'M-4']), title: 'x', due: '2027-05-01', reason: 'x', moves: [{ id: 'M-1', from: '2027-03-14', to: '2027-05-01' }] };
      const work = structuredClone(b);
      const tried = code(() =>
        pick([
          () => createCard(work, { title: 'New', milestone, criteria: [{ text: 'works', done: false }] }, NOW, CODEX),
          () => createCard(work, { title: 'Repair', fixes: id }, NOW, CODEX),
          () => updateCard(work, id, { milestone, ...(next() < 0.3 ? { stage } : {}) }, NOW, CODEX),
          () => moveCard(work, id, stage, null, NOW, CODEX),
          () => shelveCard(work, id, pick(['archive', 'trash']), 'x', NOW, CODEX),
          () => restoreCard(work, id, NOW, CODEX),
          () => deleteCard(work, id, CODEX),
          () => changeTimeline(work, { do: pick(['add', 'edit', 'shift', 'reach', 'reopen', 'cancel', 'remove', 'pause', 'resume', 'cancel_project', 'restore_project']), ...change }, NOW, CODEX),
        ])(),
      );
      if (tried !== 'done') continue;
      b = work;
      expect(JSON.stringify(b.timeline)).toBe(timeline);
      expect(validateBoard(b)).toEqual([]);
      for (const [key, is] of all()) {
        const was = before.get(key);
        if (was?.milestone && was.milestone !== 'M-3') expect(is.milestone).toBe(was.milestone);
        if (is.milestone !== (was?.milestone ?? null)) expect(['M-1', 'M-2', null]).toContain(is.milestone);
        if (is.stage !== was?.stage && (['discovery', 'design', 'plan', 'build'].includes(is.stage) || (was?.stage === 'inbox' && is.stage === 'verify'))) expect(stopped(is.milestone)).toBe(false);
      }
    }
  });
});

describe('the file', () => {
  it.each([
    ['a milestone is there twice', (x: Board) => x.timeline?.milestones.push(structuredClone(x.timeline.milestones[0])), /is there twice/],
    ['a number that is still to be given', (x: Board) => ((x.timeline as { next_milestone: number }).next_milestone = 1), /not below next_milestone/],
    ['a date that is no date', (x: Board) => ((x.timeline as NonNullable<Board['timeline']>).milestones[0].due = 'soon'), /milestones\[0\] must be/],
    ['a pause that ends before it begins', (x: Board) => x.timeline?.pauses.push({ at: NOW, from: '2027-03-09', to: '2027-03-08', reason: 'x' }), /pauses must be/],
    ['no list of pauses', (x: Board) => delete (x.timeline as { pauses?: unknown }).pauses, /timeline must be/],
  ])('says what is wrong when %s', (_, spoil, says) => {
    make('inbox', NOW);
    add('Pilot', '2027-03-14');
    expect(validateBoard(b)).toEqual([]);
    spoil(b);
    expect(validateBoard(b).join('\n')).toMatch(says);
  });

  it('opens with what a newer board may write: a cause and a field this one does not know, a date corrected by hand', () => {
    add('Pilot', '2027-03-14');
    const m = milestone('M-1') as Milestone & { colour?: string };
    m.shifts.push({ at: NOW, from: DAY, to: '2027-03-10', cause: 'budget' });
    m.colour = 'red';
    m.due = '2027-03-19';
    expect(validateBoard(b)).toEqual([]);
    shift({ 'M-1': '2027-03-25' });
    expect(milestone('M-1')).toMatchObject({ due: '2027-03-25', colour: 'red', shifts: [{ cause: 'budget' }, { from: '2027-03-19' }] });
  });
});

describe('what the board has seen', () => {
  it('a bar is the time in the stages, without Inbox and up to the acceptance', () => {
    const { id } = createCard(b, { title: 'Work', criteria: [{ text: 'works', done: true }] }, at('2027-02-01'), HUMAN);
    const go = (to: string, day: string, reason?: string) => moveCard(b, id, to, null, at(day), { ...HUMAN, reason });
    go('build', '2027-02-02');
    go('verify', '2027-02-04');
    go('build', '2027-02-05', 'Not in the second city');
    go('inbox', '2027-02-06');
    go('build', '2027-02-10');
    expect(stretchesOf(card(id)).map((s) => [s.stage, s.from.slice(0, 10), s.to?.slice(0, 10) ?? null])).toEqual([
      ['build', '2027-02-02', '2027-02-04'],
      ['verify', '2027-02-04', '2027-02-05'],
      ['build', '2027-02-05', '2027-02-06'],
      ['build', '2027-02-10', null],
    ]);
    go('verify', '2027-02-11');
    go('release', '2027-02-12');
    expect(stretchesOf(card(id)).at(-1)).toEqual({ stage: 'verify', from: at('2027-02-11'), to: at('2027-02-12') });
  });

  it('a moment nobody can read, in a file that was edited by hand, is passed over', () => {
    const [work, done] = [make('verify'), make('release', at('2027-02-10'))];
    add('Pilot', '2027-03-14', { cards: [work, done] });
    for (const spoilt of ['18.12.2026', '18 December', '', '2027-02-30T10:00:00+05:00']) {
      card(work).history[0].at = card(done).history.at(-1)!.at = milestone('M-1').created_at = spoilt;
      expect(validateBoard(b)).toEqual([]);
      expect(stretchesOf(card(work)).map((s) => s.stage), spoilt).toEqual(['verify']);
      expect(acceptedOn(partsOf(b).get('M-1')!), spoilt).toBeNull();
      expect(forecastsOf(b, DAY).get('M-1')?.why, spoilt).toBe('handed_over');
    }
  });

  it('says where the work of a milestone stands', () => {
    const says = () => standingOf(milestone('M-1'), partsOf(b).get('M-1'));
    add('Pilot', '2027-03-14');
    expect(says()).toBe('empty');
    const id = make('inbox', NOW, { milestone: 'M-1' });
    expect(says()).toBe('not_begun');
    moveCard(b, id, 'build', null, NOW, HUMAN);
    expect(says()).toBe('going');
    moveCard(b, id, 'verify', null, NOW, HUMAN);
    expect(says()).toBe('handed_over');
  });

  it('tells agents the milestones that go on, the nearest first', () => {
    add('Launch', '2027-04-20');
    add('Pilot', '2027-03-14', { cards: [make(), make('release')] });
    add('Contract', '2027-03-02');
    act({ do: 'reach', id: 'M-3' });
    expect(milestonesForAgents(b)).toEqual([
      { id: 'M-2', title: 'Pilot', due: '2027-03-14', accepted: '1 of 2' },
      { id: 'M-1', title: 'Launch', due: '2027-04-20', accepted: '0 of 0' },
    ]);
  });

  it('counts days over the end of a month, of a leap February and of a year', () => {
    expect([dayPlus('2028-02-28', 1), dayPlus('2027-02-28', 1), dayPlus('2027-01-01', -1), daysTo('2026-12-31', '2027-03-01'), daysTo('2027-03-01', '2026-12-31')]).toEqual(['2028-02-29', '2027-03-01', '2026-12-31', 60, -60]);
  });
});

describe('the forecast of a board', () => {
  /** One card accepted on each of these days. */
  const accept = (days: readonly number[], more: Record<string, unknown> = {}) => {
    b.wip = { plan: 99, build: 99 };
    for (const n of days) make('release', at(dayPlus(DAY, -n)), more);
  };
  const daily = Array.from({ length: 21 }, (_, i) => i + 1);
  const forecast = (id: string, day = DAY) => forecastsOf(b, day).get(id);

  it('goes by the cards accepted before there were milestones, and then by those of milestones', () => {
    accept([...daily, 30]);
    add('Pilot', '2027-03-14', { cards: [make(), make(), make()] });
    expect(forecast('M-1')).toEqual({ likely: '2027-03-04', safe: '2027-03-04', why: null, late: false });
    // Nine cards a day outside of any milestone bring the pilot no nearer.
    accept([0], {});
    const later = '2027-03-11';
    for (let day = 0; day < 10; day++) for (let i = 0; i < 9; i++) make('release', at(dayPlus(DAY, day)));
    expect(forecast('M-1', later)?.likely).toBe(forecast('M-1', later)?.safe === null ? null : dayPlus(later, daysTo(later, forecast('M-1', later)?.likely as string)));
    expect(daysTo(later, forecast('M-1', later)?.likely as string)).toBeGreaterThan(3);
  });

  it('puts the milestones one after another, and those of one day together', () => {
    accept([...daily, 30]);
    add('Second', '2027-03-20', { cards: [make(), make()] });
    add('First', '2027-03-14', { cards: [make()] });
    add('With the second', '2027-03-20', { cards: [make()] });
    expect(['M-2', 'M-1', 'M-3'].map((id) => forecast(id)?.likely)).toEqual(['2027-03-02', '2027-03-05', '2027-03-05']);
  });

  it('leaves the days of a pause out, those behind and those ahead', () => {
    accept([...daily.map((n) => n + 14), 60]);
    act({ do: 'pause', reason: 'Holidays', from: dayPlus(DAY, -14), to: dayPlus(DAY, -1) });
    add('Pilot', '2027-03-14', { cards: [make(), make(), make()] });
    expect(forecast('M-1')?.likely).toBe('2027-03-04');
    act({ do: 'pause', reason: 'A trip', from: '2027-03-03', to: '2027-03-08' });
    expect(forecast('M-1')?.likely).toBe('2027-03-10');
  });

  it('says why there is no day', () => {
    accept([...daily, 30]);
    add('Empty', '2027-03-10');
    add('Handed over', '2027-03-11', { cards: [make('verify')] });
    add('Too far', '2027-12-11', { cards: Array.from({ length: 70 }, () => make()) });
    expect(['M-1', 'M-2', 'M-3'].map((id) => forecast(id)?.why)).toEqual(['nothing_open', 'handed_over', 'far']);
    expect(forecast('M-1', '2027-03-11')?.late).toBe(true);
    // All accepted and only the word of the human is missing: that is not being late, whatever the day is.
    add('Accepted', '2027-03-02', { cards: [make('release')] });
    expect(forecast('M-4', '2027-03-20')).toEqual({ likely: null, safe: null, why: 'nothing_open', late: false });
    act({ do: 'pause', reason: 'No money' });
    expect(forecast('M-3')).toEqual({ likely: null, safe: null, why: 'paused', late: false });
    expect(forecastsOf(emptyBoard(), DAY).size).toBe(0);
  });

  it('a pause ahead without a last day: nobody can say, and nothing is red because of it', () => {
    accept([...daily, 30]);
    const cards = (n: number) => Array.from({ length: n }, () => make());
    add('Before the pause', '2027-03-04', { cards: cards(2) });
    add('Behind it', '2027-03-21', { cards: cards(5) });
    act({ do: 'pause', reason: 'No money', from: '2027-03-07' });
    expect(forecast('M-1')).toEqual({ likely: '2027-03-03', safe: '2027-03-03', why: null, late: false });
    expect(forecast('M-2')).toEqual({ likely: null, safe: null, why: 'paused', late: false });
    // The day has passed, or there is too little time before the pause already: that has nothing to do with the pause.
    add('Too much', '2027-03-05', { cards: cards(30) });
    expect(forecast('M-3')).toEqual({ likely: null, safe: null, why: 'paused', late: true });
    act({ do: 'shift', moves: [{ id: 'M-3', from: '2027-03-05', to: '2027-12-01' }] });
    expect(forecast('M-3')?.late).toBe(false);
    expect([forecast('M-2', '2027-03-06')?.late, forecast('M-1', '2027-03-06')?.late]).toEqual([false, true]);
  });

  it('a card that was accepted and sent back is work that is left, and does not make the pace', () => {
    const days = [2, 5, 9, 13];
    accept(days);
    accept([...days, 30]);
    const back = b.cards.filter((_, i) => i < days.length).map((c) => c.id);
    add('Pilot', '2027-03-21', { cards: b.cards.map((c) => c.id) });
    for (const id of back) moveCard(b, id, 'build', null, NOW, { ...HUMAN, reason: 'Not what was asked for' });
    const returned = forecast('M-1');
    const never = emptyBoard();
    never.cards = structuredClone(b.cards);
    never.timeline = structuredClone(b.timeline);
    for (const c of never.cards) if (back.includes(c.id)) c.history = [];
    expect(returned?.likely).not.toBeNull();
    expect(returned).toEqual(forecastsOf(never, DAY).get('M-1'));
  });

  it('the very first accepted card is sent back: the board does not get younger by that', () => {
    accept([30, 12, 10, 8, 5, 3, 1]);
    add('Pilot', '2027-03-21', { cards: [make(), make()] });
    const before = forecast('M-1');
    expect(before?.likely).not.toBeNull();
    moveCard(b, 'K-001', 'build', null, NOW, { ...HUMAN, reason: 'Not what was asked for' });
    expect(forecast('M-1')).toEqual(before);
    shelveCard(b, 'K-001', 'trash', 'Not needed', NOW, HUMAN);
    expect(forecast('M-1')).toEqual(before);
  });

  it('calls a milestone late when its day has passed, or when twice the pace would not make it', () => {
    accept([...daily, 30]);
    const cards = (n: number) => Array.from({ length: n }, () => make());
    add('Pilot', '2027-03-06', { cards: cards(12) });
    expect(forecast('M-1')?.late).toBe(false);
    act({ do: 'edit', id: 'M-1', add: cards(1) });
    expect(forecast('M-1')?.late).toBe(true);
  });
});

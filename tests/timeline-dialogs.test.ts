// What the windows of the timeline propose, ask and send. What they build is given to the rules themselves, as the server does it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, createCard, emptyBoard, moveCard, pauseOn, shelveCard, validateBoard } from '../src/domain/board';
import type { Board, Milestone, Pause } from '../src/domain/board';
import { changeTimeline, dayPlus, partsOf } from '../src/domain/timeline';
import type { TimelineChange } from '../src/domain/timeline';
import type { Why } from '../src/kanban/timeline/dialogs';
import { setLangResolver } from '../src/i18n';
import {
  NO_PICKS,
  addOf,
  asksCause,
  cardsIn,
  dayTrouble,
  daysStood,
  editOf,
  explainOf,
  firstOf,
  freeOf,
  goneWords,
  groupsOf,
  howMany,
  isThere,
  isTicked,
  isWhole,
  movesOfShift,
  pauseDays,
  pauseOf,
  picked,
  placesOf,
  plannedPauses,
  refusalOf,
  resumeOf,
  rowsOfPause,
  rowsOfResume,
  rowsOfShift,
  sendsByEnter,
  shiftOf,
  tickedAnew,
  tickedOf,
  ticks,
  withMoves,
  wordsOf,
} from '../src/kanban/timeline/dialogs';
import { HUMAN } from './helpers';

const DAY = '2027-03-01';
const at = (day: string): string => `${day}T12:00:00+05:00`;
const NOW = at(DAY);

let b: Board;
beforeEach(() => (b = emptyBoard()));
afterEach(() => setLangResolver(() => 'en'));

const act = (change: TimelineChange, now = NOW) => changeTimeline(b, change, now, HUMAN);
const add = (title: string, due: string, more: Partial<Extract<TimelineChange, { do: 'add' }>> = {}) => act({ do: 'add', title, due, ...more }) as Milestone;
const milestone = (id: string) => b.timeline?.milestones.find((m) => m.id === id) as Milestone;
const dues = () => b.timeline?.milestones.map((m) => m.due);
const pauseToday = (today = DAY) => pauseOn(b, today) as Pause;
function card(title: string, stage: 'inbox' | 'release' = 'inbox', more: Record<string, unknown> = {}): string {
  const { id } = createCard(b, { title, criteria: [{ text: 'works', done: true }], ...more }, NOW, HUMAN);
  if (stage === 'release') for (const to of ['build', 'verify', 'release'] as const) moveCard(b, id, to, null, NOW, HUMAN);
  return id;
}
/** Pilot, then the shop somebody counts on, then the application; one of the past does not count. */
function four() {
  add('Pilot', '2027-03-10');
  add('Shop', '2027-03-20', { pinned: true });
  add('Application', '2027-04-01');
  add('Old plan', '2027-03-25');
  act({ do: 'cancel', id: 'M-4', reason: 'Not needed' });
}

describe('the rules before anything is sent', () => {
  it('are asked on a copy, and the board stays as it is', () => {
    four();
    const before = structuredClone(b);
    expect(refusalOf(b, { do: 'shift', moves: [{ id: 'M-1', from: '2027-03-10', to: '2027-03-12' }] }, NOW)).toBeNull();
    expect(refusalOf(b, { do: 'cancel_project', reason: 'Sold' }, NOW)).toBeNull();
    expect(b).toEqual(before);
  });

  it('nobody is told off for what is not filled in yet, and a slip is named at once', () => {
    four();
    const say = (change: TimelineChange) => wordsOf(refusalOf(b, change, NOW));
    expect([say({ do: 'shift', moves: [] }), say({ do: 'cancel', id: 'M-1', reason: ' ' }), say({ do: 'add', title: '', due: '2027-05-01' }), say({ do: 'pause', reason: '' })]).toEqual([null, null, null, null]);
    expect(say({ do: 'shift', moves: [{ id: 'M-2', from: '2027-03-20', to: '2027-03-22' }] })).toBeNull();
    expect(say({ do: 'cancel', id: 'M-1', reason: 'x'.repeat(LIMITS.reason + 1) })).toMatch(/200/);
    expect(say({ do: 'cancel', id: 'M-4', reason: 'Twice' })).toMatch(/cancelled/);
  });

  it('a card that is not known here is for the server to say', () => {
    expect(refusalOf(b, { do: 'add', title: 'Pilot', due: '2027-03-10', cards: ['K-404'] }, NOW)).toBeNull();
  });

  it('a year is typed digit by digit, and until it is whole nothing is wrong', () => {
    expect(['', '0002-03-10', '0202-03-10', '2027-03-10'].map(isWhole)).toEqual([false, false, false, true]);
    expect(['', '0002-03-10', '0202-03-10', '2027-03-10', DAY].map((d) => dayTrouble(d, NOW))).toEqual([null, null, null, null, null]);
    expect(dayTrouble('2027-02-28', NOW)).toMatch(/passed/);
    expect(dayTrouble('2072-03-10', NOW)).toMatch(/year/);
  });
});

describe('Enter', () => {
  it('sends a window from its fields, its ticks and the parts of a date, and not from the search for a card', () => {
    const from = { title: [null, 'text'], tick: [null, 'checkbox'], cause: [null, 'radio'], date: ['spinbutton', null], search: [null, 'search'], button: [null, null], calendar: ['button', null] } as const;
    expect(Object.entries(from).filter(([, [role, type]]) => sendsByEnter(role, type)).map(([name]) => name)).toEqual(['title', 'tick', 'cause', 'date']);
  });
});

describe('after a refusal, on the board as it has become', () => {
  beforeEach(four);
  const shift: TimelineChange = { do: 'shift', moves: [{ id: 'M-1', from: '2027-03-10', to: '2027-03-15' }, { id: 'M-3', from: '2027-04-01', to: '2027-04-06' }] };

  it('a milestone that is gone is named: the server knows only that there is none', () => {
    const shown = structuredClone(b);
    expect(goneWords(shown, b, shift)).toBeNull();
    act({ do: 'remove', id: 'M-3' });
    expect(goneWords(shown, b, shift)).toBe('Not there any more: "Application". Nothing was moved: look again.');
    expect(goneWords(shown, b, { do: 'remove', id: 'M-3' })).toBeNull();
    setLangResolver(() => 'ru');
    expect(goneWords(shown, b, shift)).toBe('Уже нет: "Application". Ничего не сдвинуто: посмотрите ещё раз.');
  });

  it('a window stays only on a board that has what it is about', () => {
    expect([isThere(b, { kind: 'shift', id: 'M-1' }, DAY), isThere(b, { kind: 'edit', id: 'M-9' }, DAY)]).toEqual([true, false]);
    expect([isThere(b, { kind: 'new' }, DAY), isThere(b, { kind: 'pause' }, DAY), isThere(b, { kind: 'resume' }, DAY)]).toEqual([true, true, false]);
    act({ do: 'pause', reason: 'The bank' });
    expect(isThere(b, { kind: 'resume' }, DAY)).toBe(true);
  });
});

describe('another date', () => {
  beforeEach(four);

  it('proposes all that stand after it, by as many days; a date somebody counts on is not ticked at first', () => {
    const rows = rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW);
    expect(rows).toEqual([
      { id: 'M-2', from: '2027-03-20', to: '2027-03-25', title: 'Shop', pinned: true },
      { id: 'M-3', from: '2027-04-01', to: '2027-04-06', title: 'Application', pinned: false },
    ]);
    expect(rows.map((r) => isTicked(r, NO_PICKS))).toEqual([false, true]);
    expect(tickedOf(rows, NO_PICKS)).toEqual([{ id: 'M-3', from: '2027-04-01', to: '2027-04-06' }]);
  });

  it('proposes nothing for an earlier date, for the same one and for the last milestone', () => {
    expect([rowsOfShift(b, milestone('M-1'), '2027-03-05', NOW), rowsOfShift(b, milestone('M-1'), '2027-03-10', NOW), rowsOfShift(b, milestone('M-3'), '2027-05-01', NOW)]).toEqual([[], [], []]);
  });

  it('does not propose what the rules would refuse: it would stop the whole command', () => {
    milestone('M-3').shifts = Array.from({ length: LIMITS.shifts }, () => ({ at: NOW, from: '2027-03-31', to: '2027-04-01' }));
    milestone('M-2').due = dayPlus(DAY, LIMITS.yearsAhead * 366);
    expect(rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW)).toEqual([]);
  });

  it('a tick stays when the date is changed once more', () => {
    const picks = picked(picked(NO_PICKS, rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW), true), rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW).slice(1), false);
    expect(tickedOf(rowsOfShift(b, milestone('M-1'), '2027-03-17', NOW), picks)).toEqual([{ id: 'M-2', from: '2027-03-20', to: '2027-03-27' }]);
  });

  it('the milestone itself is the first of the moves, from the date that was on the screen', () => {
    const along = tickedOf(rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW), NO_PICKS);
    expect(movesOfShift(milestone('M-1'), '2027-03-15', along)).toEqual([{ id: 'M-1', from: '2027-03-10', to: '2027-03-15' }, ...along]);
    expect(movesOfShift(milestone('M-1'), '2027-03-10', along)).toEqual([]);
  });

  it('asks why only when a date somebody counts on is among those that move', () => {
    const rows = rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW);
    const asks = (id: string, to: string, picks = NO_PICKS) => asksCause(b, movesOfShift(milestone(id), to, tickedOf(rowsOfShift(b, milestone(id), to, NOW), picks)), NOW);
    expect(asks('M-1', '2027-03-15')).toBe(false);
    expect(asks('M-1', '2027-03-15', picked(NO_PICKS, rows, true))).toBe(true);
    expect([asks('M-2', '2027-03-22'), asks('M-2', '2027-03-18'), asks('M-2', '2027-03-20')]).toEqual([true, true, false]);
  });

  it('sends a cause only while it is asked, and the rules take what is sent', () => {
    const moves = movesOfShift(milestone('M-1'), '2027-03-15', tickedOf(rowsOfShift(b, milestone('M-1'), '2027-03-15', NOW), new Map([['M-2', true]])));
    expect(shiftOf(moves, null)).toEqual({ do: 'shift', moves });
    expect(shiftOf(moves, { cause: null, reason: ' ', day: DAY })).toEqual({ do: 'shift', moves });
    // The day is asked with "something else" only.
    const change = shiftOf(moves, { cause: 'outside', reason: 'The bank answers in April', day: DAY });
    expect(change).toEqual({ do: 'shift', moves, cause: 'outside', reason: 'The bank answers in April' });
    act(change);
    expect(dues()).toEqual(['2027-03-15', '2027-03-25', '2027-04-06', '2027-03-25']);
    expect(milestone('M-3').shifts).toEqual([{ at: NOW, from: '2027-04-01', to: '2027-04-06', cause: 'outside', with: 'M-1' }]);
    expect(validateBoard(b)).toEqual([]);
  });

  it('"something else" needs its words and its day, and the button waits for them', () => {
    const [moves, say] = [movesOfShift(milestone('M-2'), '2027-03-22', []), (why: Why) => refusalOf(b, shiftOf(moves, why), NOW)?.code ?? null];
    expect([say({ cause: null, reason: '', day: DAY }), say({ cause: 'other', reason: '', day: DAY }), say({ cause: 'other', reason: 'The stand broke', day: '' }), say({ cause: 'other', reason: 'The stand broke', day: DAY })]).toEqual(['cause_required', 'reason_required', 'day_required', null]);
    act(shiftOf(moves, { cause: 'other', reason: 'The stand broke', day: DAY }));
    expect(milestone('M-2').shifts.at(-1)).toMatchObject({ cause: 'other', reason: 'The stand broke', day: DAY });
  });

  it('why a date has moved can be said after it is written', () => {
    act(shiftOf(movesOfShift(milestone('M-1'), '2027-03-15', []), null));
    act(explainOf('M-1', { cause: 'client', reason: '', day: DAY }));
    expect(milestone('M-1').shifts.at(-1)).toMatchObject({ cause: 'client', to: '2027-03-15' });
  });

  it('the forecast is asked about the dates that are chosen', () => {
    const then = withMoves(b, [{ id: 'M-1', from: '2027-03-10', to: '2027-03-15' }]);
    expect(then.timeline?.milestones.map((m) => m.due)).toEqual(['2027-03-15', '2027-03-20', '2027-04-01', '2027-03-25']);
    expect(dues()?.[0]).toBe('2027-03-10');
  });
});

describe('a milestone', () => {
  it('a new one is sent with what was filled in and nothing else', () => {
    const id = card('Work');
    expect(addOf({ title: 'Pilot', pinned: false, cards: new Set() }, '2027-03-10')).toEqual({ do: 'add', title: 'Pilot', due: '2027-03-10' });
    const change = addOf({ title: 'Pilot', pinned: true, cards: new Set([id]) }, '2027-03-10');
    expect(change).toEqual({ do: 'add', title: 'Pilot', due: '2027-03-10', pinned: true, cards: [id] });
    act(change);
    expect(milestone('M-1').pinned).toEqual({ at: NOW, first: '2027-03-10', cards: 1 });
  });

  it('of an old one only what has been changed', () => {
    const [one, two, three] = [card('One'), card('Two'), card('Three')];
    const m = add('Pilot', '2027-03-10', { cards: [one, two] });
    const was = cardsIn(b, m.id);
    const form = { title: 'Pilot', pinned: false, cards: was };
    expect([...was]).toEqual([one, two]);
    expect([editOf(m, was, form), editOf(m, was, { ...form, title: ' Pilot ' })]).toEqual([null, null]);
    expect(editOf(m, was, { ...form, pinned: true })).toEqual({ do: 'edit', id: 'M-1', pinned: true });
    const change = editOf(m, was, { ...form, title: 'First city', cards: new Set([two, three]) });
    expect(change).toEqual({ do: 'edit', id: 'M-1', title: 'First city', add: [three], take: [one] });
    act(change as TimelineChange);
    expect(partsOf(b).get('M-1')?.open.map((c) => c.id)).toEqual([two, three]);
  });

  it('somebody else has changed it under the window: only what the person has touched is sent, and nothing of the other one is undone', () => {
    const [one, two, three, four] = [card('One'), card('Two'), card('Three'), card('Four')];
    const m = add('Pilot', '2027-03-10', { cards: [one, two] });
    const was = cardsIn(b, m.id);
    const ticked = new Set([two, three]);
    act({ do: 'edit', id: m.id, title: 'Contract with the bank', pinned: true, add: [four], take: [two] });
    const now = cardsIn(b, m.id);
    const cards = tickedAnew(ticked, was, now);
    expect([...cards].sort()).toEqual([three, four]);
    const fresh = milestone(m.id);
    expect(editOf(fresh, now, { title: fresh.title, pinned: true, cards })).toEqual({ do: 'edit', id: m.id, add: [three], take: [one] });
    expect([...tickedAnew(was, was, now)].sort()).toEqual([...now].sort());
  });

  it('a closed one can have another name', () => {
    const m = add('Pilot', '2027-03-10');
    act({ do: 'reach', id: m.id });
    expect(refusalOf(b, editOf(m, new Set(), { title: 'First city', pinned: false, cards: new Set() }) as TimelineChange, NOW)).toBeNull();
  });
});

describe('what has to be done by a day', () => {
  it('those of this milestone, those of none, those of the others; the accepted ones are not asked about', () => {
    const [own, loose, other] = [card('Own'), card('Loose'), card('Of another one')];
    add('Pilot', '2027-03-10', { cards: [own, card('Done', 'release')] });
    add('Shop', '2027-03-20', { cards: [other] });
    expect(placesOf(b, 'M-1').map((g) => [g.id, g.lines.map((l) => [l.id, l.elsewhere])])).toEqual([['own', [[own, null]]], ['loose', [[loose, null]]], ['others', [[other, 'Shop']]]]);
    expect(placesOf(b, 'M-1', 'loose').map((g) => g.id)).toEqual(['loose']);
  });
});

describe('the cards to choose from', () => {
  it('go by sections, those of this milestone first, and the accepted ones after all', () => {
    const [pay, site, more] = [card('Pay by card', 'inbox', { section: 'Payments' }), card('First page', 'inbox', { section: 'Site' }), card('Plain work')];
    const [paid, old] = [card('Receipts', 'release', { section: 'Payments' }), card('Old page', 'release')];
    moveCard(b, old, 'retro', null, NOW, HUMAN);
    shelveCard(b, old, 'archive', null, NOW, HUMAN);
    add('Pilot', '2027-03-10', { cards: [site, old] });
    add('Shop', '2027-03-20', { cards: [pay] });
    const seen = (own: string | null, query = '') => groupsOf(b, own, query).map((g) => [g.title, ...g.lines.map((l) => (l.elsewhere === null ? l.id : `${l.id} in ${l.elsewhere}`))]);
    expect(b.archive.map((c) => c.id)).toEqual([old]);
    expect(seen('M-1')[0]).toEqual(['Site', site]);
    expect(seen('M-1').at(-1)).toEqual(['Accepted', old, paid]);
    expect(seen('M-1').flat()).toContain(`${pay} in Shop`);
    expect(seen(null).flat()).toContain(`${site} in Pilot`);
    expect(seen(null).flat()).toContain(more);
    expect(seen(null, 'receipts')).toEqual([['Accepted', paid]]);
    expect(seen(null, 'nothing like it')).toEqual([]);
  });

  it('a long list is cut, and says how much is left to the search', () => {
    const ids = ['One', 'Two', 'Three'].map((x) => card(x, 'inbox', { section: 'Site' }));
    card('Four', 'inbox', { section: 'Texts' });
    const all = groupsOf(b, null);
    expect(firstOf(all, 200)).toEqual({ shown: all, more: 0 });
    const { shown, more } = firstOf(all, 2);
    expect([shown.map((g) => g.title), shown.flatMap((g) => g.lines.map((l) => l.id)), more]).toEqual([['Site'], ids.slice(0, 2), 2]);
  });

  it('a card in the trash is not there', () => {
    shelveCard(b, card('Work'), 'trash', 'Twice', NOW, HUMAN);
    expect(b.trash).toHaveLength(1);
    expect(groupsOf(b, null)).toEqual([]);
  });

  it('the tick of a section does not take cards from other milestones', () => {
    const [one, two] = [card('One', 'inbox', { section: 'Site' }), card('Two', 'inbox', { section: 'Site' })];
    add('Pilot', '2027-03-10', { cards: [one] });
    const [group] = groupsOf(b, null);
    expect(freeOf(group)).toEqual([two]);
    expect([...ticks(new Set(['K-900']), freeOf(group), true)]).toEqual(['K-900', two]);
    expect([...ticks(new Set(['K-900', one, two]), freeOf(group), false)]).toEqual(['K-900', one]);
  });
});

describe('a pause', () => {
  beforeEach(four);

  it('moves dates only when its last day is known, by its length', () => {
    expect([rowsOfPause(b, DAY, '', NOW), rowsOfPause(b, '', DAY, NOW), rowsOfPause(b, '2027-03-05', '2027-03-04', NOW)]).toEqual([[], [], []]);
    const rows = rowsOfPause(b, '2027-03-15', '2027-03-24', NOW);
    expect(rows.map((r) => [r.id, r.to, isTicked(r, NO_PICKS)])).toEqual([
      ['M-2', '2027-03-30', false],
      ['M-3', '2027-04-11', true],
    ]);
    const change = pauseOf('The bank', '2027-03-15', '2027-03-24', tickedOf(rows, NO_PICKS), DAY);
    expect(change).toEqual({ do: 'pause', reason: 'The bank', from: '2027-03-15', to: '2027-03-24', moves: [{ id: 'M-3', from: '2027-04-01', to: '2027-04-11' }] });
    expect(refusalOf(b, change, NOW)).toBeNull();
    expect(pauseOf('The bank', DAY, '', [], DAY)).toEqual({ do: 'pause', reason: 'The bank' });
  });

  it('without a last day the dates move when the project goes on, by the days it stood', () => {
    act(pauseOf('The bank', DAY, '', [], DAY));
    const later = at('2027-03-08');
    const rows = rowsOfResume(b, pauseToday('2027-03-08'), later);
    expect(daysStood(pauseToday('2027-03-08'), '2027-03-08')).toBe(7);
    expect(rows.map((r) => [r.id, r.to, isTicked(r, NO_PICKS)])).toEqual([
      ['M-1', '2027-03-17', true],
      ['M-2', '2027-03-27', false],
      ['M-3', '2027-04-08', true],
    ]);
    act(resumeOf(pauseToday('2027-03-08'), tickedOf(rows, NO_PICKS), '2027-03-08'), later);
    expect(dues()).toEqual(['2027-03-17', '2027-03-20', '2027-04-08', '2027-03-25']);
    expect(b.timeline?.pauses).toEqual([{ at: NOW, from: DAY, to: '2027-03-07', reason: 'The bank' }]);
  });

  it('one that began today has moved nothing', () => {
    act(pauseOf('The bank', DAY, '', [], DAY));
    expect([daysStood(pauseToday(), DAY), rowsOfResume(b, pauseToday(), NOW)]).toEqual([0, []]);
    expect(resumeOf(pauseToday(), [], DAY)).toEqual({ do: 'resume' });
  });

  it('that ends before its last day gives back the days that are left, and does not count twice', () => {
    const [to, later] = ['2027-03-10', at('2027-03-05')];
    act(pauseOf('The bank', DAY, to, tickedOf(rowsOfPause(b, DAY, to, NOW), NO_PICKS), DAY));
    expect(dues()).toEqual(['2027-03-20', '2027-03-20', '2027-04-11', '2027-03-25']);
    // It stood for four days of ten. The shop was left where it was, and nobody asks about it again.
    const rows = rowsOfResume(b, pauseToday('2027-03-05'), later);
    expect(rows.map((r) => [r.id, r.from, r.to])).toEqual([
      ['M-1', '2027-03-20', '2027-03-14'],
      ['M-3', '2027-04-11', '2027-04-05'],
    ]);
    act(resumeOf(pauseToday('2027-03-05'), tickedOf(rows, NO_PICKS), '2027-03-05'), later);
    expect(dues()).toEqual(['2027-03-14', '2027-03-20', '2027-04-05', '2027-03-25']);
    expect(validateBoard(b)).toEqual([]);
  });

  it('one that has not begun is taken back with all its days, and leaves nothing in the history', () => {
    const [from, to] = ['2027-03-15', '2027-03-24'];
    act(pauseOf('Holidays', from, to, tickedOf(rowsOfPause(b, from, to, NOW), NO_PICKS), DAY));
    expect([dues()?.[2], pauseOn(b, DAY)]).toEqual(['2027-04-11', null]);
    const [pause] = plannedPauses(b, DAY);
    const rows = rowsOfResume(b, pause, NOW);
    expect(rows.map((r) => [r.id, r.to])).toEqual([['M-3', '2027-04-01']]);
    const change = resumeOf(pause, tickedOf(rows, NO_PICKS), DAY);
    expect(change).toEqual({ do: 'resume', from, moves: [{ id: 'M-3', from: '2027-04-11', to: '2027-04-01' }] });
    act(change);
    expect([dues()?.[2], b.timeline?.pauses]).toEqual(['2027-04-01', []]);
  });

  it('is named by its days', () => {
    const pause = (from: string, to?: string) => ({ at: NOW, from, reason: 'The bank', ...(to === undefined ? {} : { to }) });
    expect([pauseDays(pause('2027-02-15'), DAY), pauseDays(pause('2027-03-15'), DAY), pauseDays(pause('2027-03-15', '2027-03-24'), DAY), pauseDays(pause(DAY, DAY), DAY)]).toEqual([
      'since 15 February',
      'from 15 March',
      'from 15 March to 24 March',
      'on 1 March',
    ]);
    setLangResolver(() => 'ru');
    expect([pauseDays(pause('2027-02-15'), DAY), pauseDays(pause('2027-03-15', '2027-03-24'), DAY), pauseDays(pause(DAY, DAY), DAY)]).toEqual(['с 15 февраля', 'с 15 марта по 24 марта', '1 марта']);
  });

  it('a date moved by hand since then is left alone', () => {
    const later = at('2027-03-05');
    act(pauseOf('The bank', DAY, '2027-03-10', tickedOf(rowsOfPause(b, DAY, '2027-03-10', NOW), NO_PICKS), DAY));
    act({ do: 'shift', moves: [{ id: 'M-1', from: '2027-03-20', to: '2027-03-28' }] }, at('2027-03-03'));
    expect(rowsOfResume(b, pauseToday('2027-03-05'), later).map((r) => r.id)).toEqual(['M-3']);
  });

  it('with a last day but nothing moved beforehand is like any other', () => {
    act(pauseOf('The bank', DAY, '2027-03-10', [], DAY));
    expect(rowsOfResume(b, pauseToday('2027-03-05'), at('2027-03-05')).map((r) => [r.id, r.to])).toEqual([
      ['M-1', '2027-03-14'],
      ['M-2', '2027-03-24'],
      ['M-3', '2027-04-05'],
    ]);
  });
});

it('a button says how many will move', () => {
  expect([1, 2].map(howMany)).toEqual(['1 milestone', '2 milestones']);
  setLangResolver(() => 'ru');
  expect([1, 3, 5].map(howMany)).toEqual(['1 точку', '3 точки', '5 точек']);
});

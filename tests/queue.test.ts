// The page "Waiting for you" without its drawing: the lines and their words, what opens after a decision, and what is said to the agent.
import { describe, expect, it } from 'vitest';
import { ackJournal, answerQuestion, askQuestion, createCard, emptyBoard, moveCard, shelveCard, updateCard, withdrawQuestion } from '../src/domain/board';
import type { Card, Criterion, Gate, JournalEntry } from '../src/domain/board';
import { changeTimeline } from '../src/domain/timeline';
import { handedBy, handedOver, inOrderOfWaiting, linesOf, lineKey, mostUrgent, sameTime, unheardIn } from '../src/domain/waiting';
import type { Logged, Unheard, WaitingLine } from '../src/domain/waiting';
import { setLangResolver } from '../src/i18n';
import { aloneSaid, apartFor, asHeard, decidedWord, decisionOn, groupHere, groupsOf, holds, isOne, isUntold, nextAfter, rowWord, rowsOf, sectionsOf, settledRow, stillWaits, waited, wordOf } from '../src/kanban/queue/lines';
import type { Apart, Decided, SetApart } from '../src/kanban/queue/lines';
import { apartIn, keep, keptOf, setApart } from '../src/kanban/queue/kept';
import { acceptedBy, answerWords, hears } from '../src/kanban/story';
import { tabTitle } from '../src/kanban/tabNumber';
import { AGENT, HUMAN, REPORT } from './helpers';

const at = (minute: number): string => `2026-12-27T10:${String(minute).padStart(2, '0')}:00+05:00`;
const NOW = at(0);
const all = { write: true, lead: true };
const met: Criterion = { text: 'The payment goes through', done: true };
const failed: Criterion = { text: 'The email comes', done: false, failed: true, result: '38 of 40' };
const open: Criterion = { text: 'The receipt is right', done: false };
const forHuman: Criterion = { text: 'It looks good', done: false, check_by: 'human' };

const line = (id: string, more: Partial<WaitingLine> = {}): WaitingLine => ({ project: 'shop', waits: 'ready', id, title: `Card ${id}`, since: NOW, agent: 'codex', yours: true, person: null, met: [1, 1], question: null, ...more });
const decided = (l: WaitingLine, more: Partial<Decided> = {}): Decided => ({ line: l, what: 'accepted', words: null, told: false, next: null, at: 1000, ...more });

describe('the lines of a board', () => {
  const board = emptyBoard();
  const add = (title: string, criteria: Criterion[], minute: number): Card => {
    const card = Object.assign(createCard(board, { title, criteria: ['x'] }, NOW), { criteria });
    moveCard(board, card.id, 'verify', null, at(minute), HUMAN);
    return card;
  };
  const [late, early] = [add('Late', [met], 9), add('Early', [met], 3)];
  const [look, broken] = [add('Look', [met, forHuman], 1), add('Broken', [met, open, failed], 2)];
  const release = add('Accepted', [met], 4);
  moveCard(board, release.id, 'release', null, at(5), HUMAN);
  changeTimeline(board, { do: 'add', title: 'Beta', due: '2027-01-15', cards: [release.id] }, at(6), HUMAN);
  const asked = createCard(board, { title: 'In work', criteria: ['x'] }, NOW);
  askQuestion(board, asked.id, { question: 'Which bank?', options: ['One', 'Two'] }, at(8), AGENT);
  const log: Logged[] = [
    { card: early.id, from: 'build', to: 'verify', refused: 'human_only', actor: 'agent', agent: { name: 'refused' } },
    { card: early.id, from: 'trash', to: 'verify', refused: null, actor: 'human', agent: null },
    { card: early.id, from: 'build', to: 'verify', refused: null, actor: 'agent', agent: { name: 'claude-code' } },
    { card: late.id, from: 'build', to: 'verify', refused: null, actor: 'agent', agent: { name: null } },
    { card: look.id, from: 'build', to: 'verify', refused: null, actor: 'human', agent: null },
  ];
  const lines = linesOf('shop', board, all, (c) => c.id === release.id, log);

  it('go from what stops an agent to what takes the most from the person, and inside by how long they wait', () => {
    expect(lines.map((l) => [l.waits, l.title, l.since])).toEqual([
      ['question', 'Which bank?', at(8)], ['ready', 'Early', at(3)], ['ready', 'Late', at(9)], ['check', 'Look', at(1)], ['unmet', 'Broken', at(2)], ['code', 'Accepted', null], ['milestone', 'Beta', null],
    ]);
    expect(groupsOf(lines).map((g) => [g.waits, g.lines.length])).toEqual([['question', 1], ['ready', 2], ['check', 1], ['unmet', 1], ['code', 1], ['milestone', 1]]);
    expect(groupsOf(lines.slice(1, 3)).map((g) => g.waits)).toEqual(['ready']);
  });

  it('of one card and one moment stand as they were asked', () => {
    const [second, first] = [2, 1].map((question) => line('K-4', { waits: 'question', question })) as [WaitingLine, WaitingLine];
    expect(inOrderOfWaiting([second, first])).toEqual([first, second]);
  });

  it('say who handed the work over, and not who has moved the card since', () => {
    // An agent without a name is another thing than a person.
    expect([early, late, look, broken].map((c) => handedBy(c.id, log))).toEqual(['claude-code', '', null, null]);
    expect(lines.find((l) => l.id === early.id)?.agent).toBe('claude-code');
  });

  it('are fewer for a member, and none for a viewer', () => {
    expect(linesOf('shop', board, { write: true, lead: false }, () => true, log).map((l) => l.waits)).toEqual(['question']);
    expect(linesOf('shop', board, { write: false, lead: false }, () => true, log)).toEqual([]);
  });

  it('say in one word what is asked of the person', () => {
    expect(lines.map(wordOf)).toEqual(['a question', '1 of 1', '1 of 1', 'for you to check', '1 of 3', 'new code', 'is that all?']);
  });

  it('do not have a card that is off the board, and nobody asks about a cancelled project', () => {
    const other = structuredClone(board);
    shelveCard(other, asked.id, 'trash', 'Not needed', at(20), HUMAN);
    changeTimeline(other, { do: 'cancel_project', reason: 'No money' }, at(21), HUMAN);
    expect(linesOf('shop', other, all, () => false, log).map((l) => l.waits)).toEqual(['ready', 'ready', 'check', 'unmet']);
  });
});

describe('work that was handed over', () => {
  it('waits for the person only when all that is left is for a person', () => {
    expect(handedOver({ criteria: [met] })).toBe('ready');
    expect(handedOver({ criteria: [met, forHuman] })).toBe('check');
    for (const criteria of [[met, forHuman, open], [met, { ...forHuman, failed: true as const }], [failed], []]) expect(handedOver({ criteria })).toBe('unmet');
  });
});

describe('the few that cannot wait', () => {
  it('are the questions, then whatever has waited longest, and last what nobody knows the time of', () => {
    const lines = [line('K-1', { since: at(5) }), line('K-2', { waits: 'code', since: null }), line('K-3', { waits: 'unmet', since: at(1) }), line('K-4', { waits: 'question', since: at(9), question: 1 })];
    expect(mostUrgent(lines, 3).map((l) => l.id)).toEqual(['K-4', 'K-3', 'K-1']);
    expect(mostUrgent(lines, 9).at(-1)?.id).toBe('K-2');
  });

  it('compares moments and not letters: two organisations may have two time zones', () => {
    expect([sameTime('2026-12-27T10:00:00+05:00', '2026-12-27T05:00:00Z'), sameTime(at(1), at(2)), sameTime(null, undefined)]).toEqual([true, false, false]);
    expect(mostUrgent([line('K-1', { since: '2026-12-27T10:00:00+05:00' }), line('K-2', { since: '2026-12-27T09:00:00+03:00' })], 1)[0]?.id).toBe('K-1');
  });
});

describe('what can be accepted together', () => {
  const calm = (id: string, more: Partial<WaitingLine> = {}) => line(id, { alone: null, ...more });
  const none: SetApart = new Map();
  const lines = [
    line('K-9', { waits: 'question', question: 1 }), calm('K-1', { since: at(4) }), line('K-2', { alone: 'large' }), calm('K-3', { since: at(1), agent: 'claude-code' }), calm('K-4', { project: 'app' }), line('K-5', { waits: 'check' }),
  ];
  const ids = (all: ReadonlyArray<{ readonly id: string; readonly members?: readonly WaitingLine[] }>) => all.map((r) => r.members?.map((l) => l.id) ?? r.id);

  it('is one line for a project, and stands before what is accepted one by one', () => {
    const rows = rowsOf(lines, none);
    // One calm card of another project has nobody to be accepted with.
    expect(ids(rows)).toEqual(['K-9', ['K-1', 'K-3'], 'K-2', 'K-4', 'K-5']);
    expect(rows[1]).toMatchObject({ project: 'shop', since: at(1), agent: null, met: null, title: 'Checked by another agent' });
    expect(rows.map(isOne)).toEqual([true, false, true, true, true]);
    expect(sectionsOf(rows).map((s) => [s.id, s.title, s.count])).toEqual([['question', 'Questions to you', 1], ['together', 'Can be accepted together', 2], ['ready', 'Accept one by one', 2], ['check', 'For you to check', 1]]);
  });

  it('is nothing on a server that has not said who checked the work: the list is as it was', () => {
    const old = [line('K-1'), line('K-2')];
    expect(rowsOf(old, none)).toEqual(old);
    expect(sectionsOf(old).map((s) => [s.title, s.count])).toEqual([['Can be accepted', 2]]);
    expect(old.map((l) => rowWord(l, none))).toEqual([{ word: '1 of 1', tone: 'ready' }, { word: '1 of 1', tone: 'ready' }]);
  });

  it('says of every other card in one word why it is accepted by itself', () => {
    const word = (l: WaitingLine, apart = none) => rowWord(l, apart).word;
    expect(rowsOf(lines, none).map((r) => word(r))).toEqual(['a question', 'no remarks', 'large', '1 of 1', 'for you to check']);
    const [mine, changed]: Apart[] = [{ why: 'you', words: null, since: NOW }, { why: 'changed', words: 'State', since: NOW }];
    const apart = new Map([['shop/K-1', mine as Apart], ['shop/K-2', changed as Apart]]);
    expect([word(calm('K-1'), apart), word(line('K-2', { alone: 'large' }), apart)]).toEqual(['set aside by you', 'changed']);
    // Handed over anew, it is other work.
    expect(word(calm('K-1', { since: at(9) }), apart)).toBe('1 of 1');
  });

  it('is offered on the board itself when there are two or more, and leads to its own line of the list', () => {
    const group = groupHere(lines, none);
    expect(group?.members?.map((l) => l.id)).toEqual(['K-1', 'K-3']);
    // The list is opened by the key, on a server through the address, and one card more or less does not change it.
    const later = rowsOf([...lines, calm('K-6')], none);
    expect(later.filter((r) => group !== null && lineKey(r) === lineKey(group)).map((r) => r.members?.length)).toEqual([3]);
    expect([groupHere([calm('K-1')], none), groupHere([calm('K-1'), line('K-2', { alone: 'large' })], none), groupHere([], none)]).toEqual([null, null, null]);
    // What the person has set aside is not offered again.
    expect(groupHere([calm('K-1'), calm('K-2')], new Map<string, Apart>([['shop/K-2', { why: 'you', words: null, since: NOW }]]))).toBeNull();
  });

  it('does not take back what the person has set aside, until it is handed over anew', () => {
    const three = [calm('K-1'), calm('K-2'), calm('K-3')];
    const apart = new Map<string, Apart>([['shop/K-2', { why: 'you', words: null, since: NOW }]]);
    expect(ids(rowsOf(three, apart))).toEqual([['K-1', 'K-3'], 'K-2']);
    expect(ids(rowsOf([calm('K-1'), calm('K-2', { since: at(9) })], apart))).toEqual([['K-1', 'K-2']]);
    setApart('shop', apart);
    setApart('shop', new Map([['shop/K-3', { why: 'changed', words: 'State', since: NOW }]]));
    expect([[...apartIn('shop').keys()], apartIn('app').size]).toEqual([['shop/K-2', 'shop/K-3'], 0]);
  });

  it('says by the buttons what the line there does not say by itself', () => {
    expect([aloneSaid('large', null), aloneSaid('itself', null), aloneSaid('changed', 'State')]).toEqual(['A large task', 'No other agent has checked this work', 'Changed while you were reading: State']);
    expect([aloneSaid(null, null), aloneSaid('you', null), aloneSaid('checks', null), aloneSaid('earlier', null), aloneSaid('changed', null)]).toEqual([null, null, null, null, null]);
    expect([apartFor('checks'), apartFor('changed'), apartFor('invalid_move')]).toEqual(['checks', 'changed', 'changed']);
  });

  it('opens after one of its cards what is left of it, and after the last two the one that is left', () => {
    const rows = rowsOf([calm('K-1'), calm('K-2'), calm('K-3'), line('K-4', { alone: 'large' })], none);
    expect(nextAfter(rows, calm('K-2'))?.members?.map((l) => l.id)).toEqual(['K-1', 'K-3']);
    expect(nextAfter(rowsOf([calm('K-1'), calm('K-2')], none), calm('K-2'))?.id).toBe('K-1');
    expect(nextAfter(rows, rows[0] as WaitingLine)?.id).toBe('K-4');
  });

  it('is one line among what is decided, and none of its cards waits any more', () => {
    const cards = [calm('K-1'), calm('K-2')];
    const done = decided(settledRow(cards), { cards, stayed: [{ line: calm('K-3'), words: 'x' }] });
    expect([done.line.title, decidedWord(done), isOne(done.line), isUntold(done)]).toEqual(['2 tasks together', 'accepted', false, false]);
    expect(stillWaits([...cards, calm('K-3')], [done], 1000).map((l) => l.id)).toEqual(['K-3']);
    // Opened from there, a card is told about as if it were accepted by itself.
    expect(decisionOn([done], calm('K-2'))).toMatchObject({ line: { id: 'K-2' }, what: 'accepted', cards: undefined });
    expect([decisionOn([done], done.line) === done, decisionOn([done], calm('K-3'))]).toEqual([true, null]);
    expect(settledRow([calm('K-1')])).toEqual(calm('K-1'));
    setLangResolver(() => 'ru');
    try {
      expect([decidedWord(done), decidedWord(decided(calm('K-1'))), settledRow(cards).title]).toEqual(['приняты', 'принята', '2 задачи вместе']);
    } finally {
      setLangResolver(() => 'en');
    }
  });
});

describe('who has accepted a card', () => {
  const day = (when: string) => when.slice(0, 10);
  const accepted = (together?: number) => ({ stage: 'release' as const, history: [{ at: NOW, from: 'verify' as const, to: 'release' as const, ...(together === undefined ? {} : { together }) }] });

  it('is told together with how many it was accepted with', () => {
    expect([acceptedBy(accepted(6), null, day, true), acceptedBy(accepted(2), null, day, true)]).toEqual(['You · 2026-12-27 · together with 5 other cards', 'You · 2026-12-27 · together with 1 other card']);
    // Nobody but the person works here, and that they accepted one card goes without saying; on a server nobody guesses who it was.
    expect([acceptedBy(accepted(), null, day, true), acceptedBy(accepted(6), null, day, false), acceptedBy({ ...accepted(6), stage: 'build' }, null, day, true)]).toEqual([null, null, null]);
    setLangResolver(() => 'ru');
    try {
      expect([2, 6].map((n) => acceptedBy(accepted(n), null, day, true))).toEqual(['Вы · 2026-12-27 · вместе с 1 другой задачей', 'Вы · 2026-12-27 · вместе с 5 другими задачами']);
    } finally {
      setLangResolver(() => 'en');
    }
  });
});

describe('after a decision', () => {
  const lines = [line('K-1'), line('K-2'), line('K-2', { waits: 'question', question: 1 }), line('K-3', { project: 'app' })];

  it('the next one under it opens, and after the last the first that is left', () => {
    const next = (l: WaitingLine | undefined) => nextAfter(lines, l as WaitingLine);
    expect([next(lines[0]), next(lines[1]), next(lines[3])].map((l) => l && lineKey(l))).toEqual(['shop/K-2', 'shop/K-2/1', 'shop/K-1']);
    expect(nextAfter([lines[0] as WaitingLine], lines[0] as WaitingLine)).toBeNull();
    // It was decided by somebody else at the same moment and is not in the list any more.
    expect(nextAfter(lines, line('K-9'))?.id).toBe('K-1');
  });

  it('a list that was asked for before does not bring it back, and a later one does when it waits again', () => {
    const over = [decided(lines[1] as WaitingLine)];
    const keys = (asOf: number) => stillWaits(lines, over, asOf).map(lineKey);
    // The question on the same card is another line.
    expect(keys(999)).toEqual(['shop/K-1', 'shop/K-2/1', 'app/K-3']);
    expect(keys(1000)).toEqual(['shop/K-1', 'shop/K-2/1', 'app/K-3']);
    expect(keys(1001)).toEqual(lines.map(lineKey));
  });

  it('what was decided is kept beside the page: an answer that comes when it is closed is there the next time, and every list has its own', () => {
    const [returned, accepted] = [decided(line('K-1'), { what: 'returned', words: 'x' }), decided(line('K-2'))];
    expect(keptOf('shop')).toEqual([]);
    keep('shop', (was) => [returned, ...was]);
    keep('shop', (was) => [accepted, ...was]);
    expect([keptOf('shop'), keptOf('app')]).toEqual([[accepted, returned], []]);
    expect(keptOf('shop').filter(isUntold)).toEqual([returned]);
    expect([keptOf('shop') === keptOf('shop'), keptOf('app') === keptOf('app')]).toEqual([true, true]); // nothing new, and nothing is drawn anew
  });

  it('the line says what was decided, and until the words are taken along, that the agent does not know', () => {
    const word = (more: Partial<Decided>) => decidedWord(decided(line('K-1'), more));
    expect([word({}), word({ what: 'returned', words: 'x' }), word({ what: 'returned', words: 'x', told: true }), word({ what: 'answered', words: 'x' }), word({ what: 'answered', words: 'x', told: true })]).toEqual(['accepted', 'tell the agent', 'sent back', 'tell the agent', 'answered']);
  });
});

describe('what no agent has heard of yet', () => {
  /** A board and its log, written together as the server does it. `lag`: the log is written a moment after the card. */
  function world(lag = 0) {
    const board = emptyBoard();
    const log: (Logged & { at: string; action: string })[] = [];
    let minute = 0;
    const { id } = createCard(board, { title: 'Cart', criteria: [met] }, at(0), HUMAN);
    const card = (): Card => [...board.cards, ...board.trash].find((c) => c.id === id) as Card;
    const did = (gate: Gate, action: string, run: (now: string) => unknown): string => {
      const now = at((minute += 1));
      const from = card().stage;
      run(now);
      log.unshift({ card: id, from, to: card().stage, refused: null, actor: gate.actor, agent: gate.actor === 'agent' ? { name: 'codex' } : null, action, at: new Date(Date.parse(now) + lag).toISOString() });
      return now;
    };
    const move = (gate: Gate, stage: string) => did(gate, 'move', (now) => moveCard(board, id, stage, null, now, { ...gate, reason: 'the total is wrong', own_decisions: [], report: REPORT }));
    const edit = (gate: Gate) => did(gate, 'update', (now) => updateCard(board, id, { section: `Cart ${now}` }, now, gate));
    const ask = () => did(AGENT, 'ask', (now) => askQuestion(board, id, { question: 'Which bank?', options: ['One', 'Two'] }, now, AGENT));
    const answer = (n: number, gate: Gate = HUMAN) => did(gate, 'answer', (now) => answerQuestion(board, id, n, 'One', now, gate));
    const unheard = (of: typeof log = log) => unheardIn('shop', board, of);
    return { board, log, id, card, did, move, edit, ask, answer, unheard };
  }

  it('is work that came back, until an agent reads the journal or writes to the card', () => {
    const w = world();
    w.move(AGENT, 'verify');
    expect(w.unheard()).toEqual([]);
    const back = w.move(HUMAN, 'build');
    const news = [{ project: 'shop', id: w.id, question: null, at: back }];
    expect(w.unheard()).toEqual(news);
    // What a person writes is no sign of it, and neither is what was refused, or written to another card.
    w.edit(HUMAN);
    const other = { ...(w.log[0] as (typeof w.log)[number]), actor: 'agent', agent: { name: 'codex' } };
    expect([w.unheard(), w.unheard([{ ...other, refused: 'card_taken' }, ...w.log]), w.unheard([{ ...other, card: 'K-999' }, ...w.log])]).toEqual([news, news, news]);
    expect(w.unheard([other, ...w.log])).toEqual([]);
    const read = w.board.journal.find((j) => j.at === back);
    ackJournal(w.board, w.board.journal.map((j) => j.id));
    expect(w.unheard()).toEqual([]);
    // Another line about the card, and the same news about another one, do not make it unread.
    w.move(HUMAN, 'plan');
    w.board.journal.push({ ...(read as JournalEntry), card: 'K-999' });
    expect(w.unheard()).toEqual([]);
  });

  it('is every return by itself: after another hand-over the first one is over, and the second is other news', () => {
    const w = world();
    w.move(AGENT, 'verify');
    const first = w.move(HUMAN, 'build');
    w.move(AGENT, 'verify');
    expect(w.unheard()).toEqual([]);
    const second = w.move(HUMAN, 'build');
    expect(w.unheard().map((u) => u.at)).toEqual([second]);
    expect(second).not.toBe(first);
    // Moved further by hand, it is still the same return.
    w.move(HUMAN, 'plan');
    expect(w.unheard().map((u) => u.at)).toEqual([second]);
  });

  it('is nothing on a card that was put back by hand, accepted, or thrown away', () => {
    const w = world();
    w.move(AGENT, 'verify');
    w.move(HUMAN, 'build');
    w.move(HUMAN, 'verify');
    expect(w.unheard()).toEqual([]);
    w.move(HUMAN, 'build');
    expect(w.unheard()).toHaveLength(1);
    w.move(HUMAN, 'verify');
    w.move(HUMAN, 'release');
    expect(w.unheard()).toEqual([]);
    w.move(HUMAN, 'build'); // accepted work comes back too
    expect(w.unheard()).toHaveLength(1);
    w.did(HUMAN, 'shelve', (now) => shelveCard(w.board, w.id, 'trash', 'Not needed', now, HUMAN));
    expect(w.unheard()).toEqual([]);
  });

  it('is an answer, each by itself, while somebody goes on with the card', () => {
    const w = world();
    for (const n of [1, 2, 3]) expect(w.ask() && w.card().questions).toHaveLength(n);
    const first = w.answer(1);
    expect(w.unheard()).toEqual([{ project: 'shop', id: w.id, question: 1, at: first }]);
    w.edit(AGENT);
    expect(w.unheard()).toEqual([]);
    const second = w.answer(2);
    expect(w.unheard()).toEqual([{ project: 'shop', id: w.id, question: 2, at: second }]);
    // The agent wrote down itself what the person had said in the chat, or took its question back: there is nothing to tell it.
    w.answer(3, AGENT);
    w.ask();
    w.did(AGENT, 'withdraw', (now) => withdrawQuestion(w.board, w.id, 4, 'Found it', now, AGENT));
    expect(w.unheard([])).toEqual([]);

    // Accepted with a question still open, or asked by the agent that brings it out: whoever has asked waits, and the answer has to reach them.
    const r = world();
    r.move(AGENT, 'verify');
    r.ask();
    r.ask();
    r.answer(1);
    r.move(HUMAN, 'release');
    expect(r.unheard()).toEqual([]);
    const late = r.answer(2);
    expect(r.unheard()).toEqual([{ project: 'shop', id: r.id, question: 2, at: late }]);
    r.edit(AGENT);
    r.ask();
    const asked = r.answer(3);
    // Further on, to Retro and back: it is the same acceptance, and the answer still holds.
    for (const stage of ['retro', 'release']) {
      r.move(HUMAN, stage);
      expect(r.unheard()).toEqual([{ project: 'shop', id: r.id, question: 3, at: asked }]);
    }
    // Sent back and accepted anew, it is an answer of before that.
    for (const stage of ['build', 'verify', 'release']) r.move(HUMAN, stage);
    expect(r.unheard()).toEqual([]);

    // Answered in Verify, and the card is accepted: nobody goes on with it.
    const v = world();
    v.move(AGENT, 'verify');
    v.ask();
    v.answer(1);
    expect(v.unheard().map((u) => u.question)).toEqual([1]);
    v.move(HUMAN, 'release');
    expect(v.unheard()).toEqual([]);
  });

  it('where the log does not reach back to it, the card says by itself whether it was written to since', () => {
    const w = world();
    w.move(AGENT, 'verify');
    w.move(HUMAN, 'build');
    expect([w.unheard([]), w.unheard(w.log.slice(1))].map((u) => u.length)).toEqual([1, 1]);
    w.edit(HUMAN);
    expect([w.unheard([]), w.unheard(w.log.slice(0, 1))]).toEqual([[], []]); // nobody can say by whom
    expect(w.unheard()).toHaveLength(1);
  });

  it('the log is written a moment after the card, and in another zone', () => {
    const w = world(900);
    w.move(AGENT, 'verify');
    w.move(HUMAN, 'build');
    w.edit(HUMAN);
    expect(w.unheard()).toHaveLength(1);
    w.edit(AGENT);
    expect(w.unheard()).toEqual([]);
  });

  it('by it the page knows what is still to be said, and a list of an earlier time does not know of a decision', () => {
    const returned = decided(line('K-1'), { what: 'returned', words: 'x', saved: at(0) });
    const news: Unheard = { project: 'shop', id: 'K-1', question: null, at: '2026-12-27T05:00:00Z' }; // the same moment
    const words = (d: Decided, unheard: readonly Unheard[] | null, asOf = 1001) => asHeard([d], unheard, asOf).map((x) => x.words);
    expect([words(returned, [news]), words(returned, null), words(returned, [], 1000)]).toEqual([['x'], ['x'], ['x']]);
    // Heard; another return of the same card; a question on it; the same card of another project.
    for (const other of [[], [{ ...news, at: at(1) }], [{ ...news, question: 1 }], [{ ...news, project: 'app' }]]) expect(words(returned, other)).toEqual([null]);
    // What the person has said already stays as it is, with its words, and so does what has none.
    const [told, accepted] = [{ ...returned, told: true }, decided(line('K-1'))];
    expect(asHeard([told, accepted], [], 1001)).toEqual([told, accepted]);
  });

  it('and whether the card is still as the decision has left it', () => {
    const w = world();
    w.move(AGENT, 'verify');
    const back = w.move(HUMAN, 'build');
    const returned = { line: line(w.id), saved: back };
    expect([holds(returned, w.card()), holds({ line: line(w.id) }, w.card()), holds(returned, undefined)]).toEqual([true, false, false]);
    // An agent that goes on with it changes nothing about that; a new hand-over does.
    w.ask();
    const answered = { line: line(w.id, { question: 1 }), saved: w.answer(1) };
    expect([holds(returned, w.card()), holds(answered, w.card()), holds({ ...answered, saved: back }, w.card()), holds({ ...returned, saved: answered.saved }, w.card())]).toEqual([true, true, false, false]);
    w.move(AGENT, 'verify');
    expect([holds(returned, w.card()), holds(answered, w.card())]).toEqual([false, true]);
  });
});

describe('the words', () => {
  it('for the chat name the card, the project and the answer', () => {
    expect(answerWords('shop', 'K-012', ' 30 days ')).toBe('The answer on card K-012, project "shop": 30 days. Read the card and go on.');
    expect(answerWords('shop', 'K-012', 'Why not both?')).toContain('Why not both? Read');
  });

  it('say who has to tell the agent: it hears its own person', () => {
    expect(hears('codex')).toBe('Codex will know it when you say so in the chat.');
    expect(hears('codex', 'Anna')).toBe('Codex will know it when Anna says so in the chat.');
    expect(hears('', null)).toBe('The agent will know it when it is told in the chat.');
  });

  it('for the time are one number, also at the borders', () => {
    const now = Date.parse(at(0));
    const ago = (minutes: number) => waited(new Date(now - minutes * 60_000).toISOString(), now);
    expect([0, 4, 5, 59, 60, 119, 24 * 60 - 1, 24 * 60, 3 * 24 * 60].map(ago)).toEqual(['a few minutes', 'a few minutes', '5 minutes', '55 minutes', '1 hour', '1 hour', '23 hours', '1 day', '3 days']);
    // The clock of this computer is behind that of the server.
    expect(ago(-3)).toBe('a few minutes');
  });

  it('on the tab of the browser are the number, and nothing but the name when nothing waits', () => {
    expect([tabTitle(0), tabTitle(8)]).toEqual(['OnMyOK', '(8) OnMyOK']);
  });

  it('are in Russian too', () => {
    setLangResolver(() => 'ru');
    try {
      expect([21 * 24 * 60, 23].map((minutes) => waited(new Date(Date.now() - minutes * 60_000).toISOString()))).toEqual(['21 день', '20 минут']);
      expect(wordOf(line('K-1', { met: [4, 5] }))).toBe('4 из 5');
      expect(hears('claude-code', 'Анна Ли')).toBe('Claude Code узнает об этом, когда Анна Ли напишет ему в чат.');
    } finally {
      setLangResolver(() => 'en');
    }
  });
});

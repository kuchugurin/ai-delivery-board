// The upgrade of older schemas, the archive and the trash, the journal of human moves, the task record.
// The language is Russian here: the journal test checks the Russian wording of a line.
import { describe, expect, it } from 'vitest';
import {
  Refusal,
  ackJournal,
  createCard,
  deleteCard,
  emptyBoard,
  moveCard,
  restoreCard,
  sectionsOf,
  shelveCard,
  updateCard,
  upgradeBoard,
  validateBoard,
} from '../src/domain/board';
import type { Board } from '../src/domain/board';
import { setLangResolver } from '../src/i18n';
import { HUMAN } from './helpers';
import { checkAddressesOf, commitMessageOf, recordBlocks, recordInline } from '../src/domain/record';

setLangResolver(() => 'ru');

const NOW = '2026-10-20T12:00:00+03:00';
const LATER = '2026-10-20T13:30:00+03:00';

function code(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    if (e instanceof Refusal) return e.code;
    throw e;
  }
  throw new Error('expected a refusal');
}

/** Through Verify with the criteria checked, by a human: the only way into Release. */
function accept(b: Board, id: string): void {
  updateCard(b, id, { stage: 'verify', criteria: [{ text: 'works', done: true }] }, NOW, HUMAN);
  moveCard(b, id, 'release', null, NOW, HUMAN);
}

const add = (b: Board, title = 'Task', criteria: unknown[] = ['works']) => createCard(b, { title, criteria }, NOW);

describe('older schemas', () => {
  it('a schema 2 file is read as it is, with the number of the current schema', () => {
    const b = emptyBoard();
    add(b);
    const old = { ...b, schema: 2 };
    expect(upgradeBoard(old)).toEqual({ ...old, schema: 3 });
    expect(validateBoard(old)).toHaveLength(1);
    expect(validateBoard({ ...b, schema: 4 })).toHaveLength(1);
  });

  it('a schema 1 file is read without losses and passes the check', () => {
    const v1 = {
      schema: 1,
      version: 10,
      next_number: 4,
      wip: { plan: 3, build: 3 },
      cards: [
        {
          id: 'K-001',
          title: 'Add a link to the board',
          track: 'small',
          data_class: 'internal',
          criteria: [{ text: 'The link is in the header', done: true }],
          docs: 'docs/pdlc/K-001/',
          ok_owner: 'Anna',
          date: '2026-10-20',
          stage: 'release',
          created_at: NOW,
          updated_at: NOW,
          history: [{ at: NOW, from: 'inbox', to: 'build' }],
        },
      ],
    };
    const up = upgradeBoard(v1) as Board;
    expect(validateBoard(up)).toEqual([]);
    expect(up.schema).toBe(3);
    expect(up.version).toBe(10);
    expect(up.cards[0]).toMatchObject({ title: 'Add a link to the board', state: '', record: '', source: null });
    expect([up.archive, up.trash, up.journal]).toEqual([[], [], []]);
  });
});

describe('archive and trash', () => {
  it('only accepted work goes to the archive; the trash needs a reason', () => {
    const b = emptyBoard();
    add(b);
    expect(code(() => shelveCard(b, 'K-001', 'archive', null, NOW, HUMAN))).toBe('archive_only_accepted');
    expect(code(() => shelveCard(b, 'K-001', 'trash', '  ', NOW))).toBe('reason_required');
    expect(code(() => shelveCard(b, 'K-001', 'trash', 'two\nlines', NOW))).toBe('invalid_reason');
    const s = shelveCard(b, 'K-001', 'trash', 'duplicate of "K-002"', NOW);
    expect(s.shelf).toEqual({ at: NOW, from: 'inbox', reason: 'duplicate of "K-002"' });
    expect(b.cards).toEqual([]);
    expect(b.trash.map((c) => c.id)).toEqual(['K-001']);
    expect(validateBoard(b)).toEqual([]);
  });

  it('accepted work goes to the archive and returns to the end of its stage', () => {
    const b = emptyBoard();
    add(b);
    add(b);
    accept(b, 'K-001');
    shelveCard(b, 'K-001', 'archive', null, NOW, HUMAN);
    accept(b, 'K-002');
    expect(code(() => moveCard(b, 'K-001', 'verify', null, NOW))).toBe('card_shelved');
    restoreCard(b, 'K-001', LATER, HUMAN);
    expect(b.cards.filter((c) => c.stage === 'release').map((c) => c.id)).toEqual(['K-002', 'K-001']);
    expect(b.cards.find((c) => c.id === 'K-001')?.history.map((h) => `${h.from}>${h.to}`)).toEqual([
      'inbox>verify',
      'verify>release',
      'release>archive',
      'archive>release',
    ]);
    expect(b.archive).toEqual([]);
  });

  it('a return obeys the WIP limit', () => {
    const b = emptyBoard();
    b.wip.build = 1;
    add(b);
    add(b);
    moveCard(b, 'K-001', 'build', null, NOW);
    shelveCard(b, 'K-001', 'trash', 'not now', NOW);
    moveCard(b, 'K-002', 'build', null, NOW);
    expect(code(() => restoreCard(b, 'K-001', NOW))).toBe('wip_limit');
  });

  it('deleting for good works from the board and the trash, but not from the archive', () => {
    const b = emptyBoard();
    add(b);
    add(b);
    shelveCard(b, 'K-001', 'trash', 'not needed', NOW);
    deleteCard(b, 'K-001', HUMAN);
    expect(b.trash).toEqual([]);
    accept(b, 'K-002');
    shelveCard(b, 'K-002', 'archive', null, NOW, HUMAN);
    expect(code(() => deleteCard(b, 'K-002', HUMAN))).toBe('card_shelved');
  });

  it('a card in two places at once means a broken file', () => {
    const b = emptyBoard();
    add(b);
    b.trash.push({ ...b.cards[0], shelf: { at: NOW, from: 'inbox', reason: 'x' } });
    expect(validateBoard(b).join(' ')).toContain('two places');
  });
});

describe('the journal holds the word of a human', () => {
  it('a move by a human writes a line, a move by an agent does not; an empty move writes nothing', () => {
    const b = emptyBoard();
    add(b, 'First');
    add(b, 'Second');
    moveCard(b, 'K-001', 'discovery', null, NOW);
    expect(b.journal).toEqual([]);
    moveCard(b, 'K-002', 'discovery', 'K-001', NOW, HUMAN);
    expect(b.journal).toHaveLength(1);
    expect(b.journal[0]).toMatchObject({ id: 'J-1', card: 'K-002', kind: 'move', from: 'inbox', to: 'discovery', before: 'K-001' });
    expect(b.journal[0].text).toBe('20.10.2026 12:00 - K-002 (Second): Inbox → Discovery, перед K-001 (First)');
    moveCard(b, 'K-002', 'discovery', 'K-001', NOW, HUMAN);
    expect(b.journal).toHaveLength(1);
    shelveCard(b, 'K-001', 'trash', 'duplicate', LATER, HUMAN);
    expect(b.journal[0].text).toBe('20.10.2026 13:30 - K-001 (First): Discovery → корзина: "duplicate"');
    expect(validateBoard(b)).toEqual([]);
  });

  it('an agent acknowledges the lines it has used; an unknown id is refused', () => {
    const b = emptyBoard();
    add(b);
    moveCard(b, 'K-001', 'design', null, NOW, HUMAN);
    updateCard(b, 'K-001', { stage: 'plan' }, NOW, HUMAN);
    expect(b.journal.map((j) => j.id)).toEqual(['J-2', 'J-1']);
    expect(code(() => ackJournal(b, ['J-9']))).toBe('journal_not_found');
    expect(ackJournal(b, ['J-1'])).toBe(1);
    expect(b.journal.map((j) => j.id)).toEqual(['J-2']);
    add(b);
    moveCard(b, 'K-002', 'design', null, NOW, HUMAN);
    expect(b.journal[0].id).toBe('J-3'); // ids are not reused
  });
});

describe('record fields', () => {
  it('state, next, section and record; the source is set only at creation', () => {
    const b = emptyBoard();
    const c = createCard(
      b,
      { title: 'x', state: ' built ', next: 'check it', section: 'Billing', record: '**What it is.** Text\r\n\r\n', source: { system: 'tracker', ref: 'T-242' } },
      NOW,
    );
    expect(c).toMatchObject({ state: 'built', next: 'check it', section: 'Billing', record: '**What it is.** Text', source: { system: 'tracker', ref: 'T-242' } });
    expect(code(() => updateCard(b, c.id, { source: null }, NOW))).toBe('source_immutable');
  });

  it('a new section is a short topic; a long name that is already on the board stays valid', () => {
    const b = emptyBoard();
    const long = 'Checkout, as decided on the call with the bank (2026-10-04)';
    createCard(b, { title: 'x', section: 'Checkout' }, NOW);
    for (const attempt of [() => createCard(b, { title: 'y', section: long }, NOW), () => updateCard(b, 'K-001', { section: long }, NOW), () => updateCard(b, 'K-001', { section: long }, NOW, HUMAN)]) {
      expect(attempt).toThrow(expect.objectContaining({ code: 'section_too_long', message: expect.stringContaining('Уже есть на доске: Checkout.') }));
    }
    b.cards[0].section = long; // this is how it came from another board
    updateCard(b, 'K-001', { section: long, state: 'edited' }, NOW);
    createCard(b, { title: 'z', section: long }, NOW);
    expect(sectionsOf(b.cards)).toEqual([[long, 2]]);
  });

  it('a card imported past Inbox without criteria can be edited, but it goes no further', () => {
    const b = emptyBoard();
    add(b, 'x', []);
    b.cards[0].stage = 'build'; // this is how it came from another board
    updateCard(b, 'K-001', { state: 'in progress' }, NOW);
    expect(code(() => moveCard(b, 'K-001', 'verify', null, NOW))).toBe('criteria_required');
  });

  it('a record is parsed into sections; the commit message is the last commit block', () => {
    const record = '**What it is.** Import\n\n1. Open the board\n   → the card is there\n\n- [x] done\n\n```commit\nfeat: K-001 import\n```';
    expect(recordBlocks(record).map((x) => x.kind)).toEqual(['heading', 'paragraph', 'steps', 'checks', 'code']);
    expect(commitMessageOf(record)).toBe('feat: K-001 import');
    expect(commitMessageOf('no block')).toBeNull();
  });

  it('an http or https address in a record is a link; punctuation at the end of the phrase is not part of it', () => {
    const where = recordBlocks('**How to check** · Staging · http://127.0.0.1:3000/catalog\n1. Open it\n   → it is there')[0];
    expect(where).toMatchObject({ kind: 'heading', where: 'Staging · http://127.0.0.1:3000/catalog' });
    expect(recordInline('Staging · http://127.0.0.1:3000/catalog')).toEqual([
      { kind: 'text', text: 'Staging · ' },
      { kind: 'link', text: 'http://127.0.0.1:3000/catalog' },
    ]);
    expect(recordInline('see https://example.com/a?b=1#c. And also (https://example.org/p).')).toEqual([
      { kind: 'text', text: 'see ' },
      { kind: 'link', text: 'https://example.com/a?b=1#c' },
      { kind: 'text', text: '. And also (' },
      { kind: 'link', text: 'https://example.org/p' },
      { kind: 'text', text: ').' },
    ]);
  });

  it('a link of Markdown keeps its words and leads to its address, which stays in sight', () => {
    const [cart, pay] = ['http://127.0.0.1:3000/cart', 'https://example.com/pay'];
    expect(recordInline(`[${cart}](${cart})`)).toEqual([{ kind: 'link', text: cart }]);
    expect(recordInline(`Open [the cart of K-012](${cart}), then [pay](${pay}).`)).toEqual([
      { kind: 'text', text: 'Open the cart of ' },
      { kind: 'task', text: 'K-012', project: null, id: 'K-012' },
      { kind: 'text', text: ' ' },
      { kind: 'link', text: cart },
      { kind: 'text', text: ', then pay ' },
      { kind: 'link', text: pay },
      { kind: 'text', text: '.' },
    ]);
    // The words say one address and the link has another: it is the real one that is shown.
    expect(recordInline(`[${cart}](${pay})`)).toEqual([{ kind: 'link', text: pay }]);
    for (const text of ['[x](javascript:alert(1))', '[x] (y)', 'a[0](b)']) expect(recordInline(text)).toEqual([{ kind: 'text', text }]);
  });

  it('addresses to check for the card face: from every "Как проверить" (the Russian heading), then from next and state; no repeats', () => {
    const record = [
      '**Как проверить** · the "Staging" environment · http://127.0.0.1:3000/cart',
      '1. Open it',
      '',
      '**What it is.** The second step; the address in the text, https://example.com, is not one to check',
      '',
      '**Как проверить** · the "Demo" environment · http://127.0.0.1:3000/catalog, the "Orders" tab',
      '1. Open it',
      '',
      '**Как проверить** · the "Demo" environment',
      '1. No address',
    ].join('\n');
    expect(checkAddressesOf({ record })).toEqual(['http://127.0.0.1:3000/cart', 'http://127.0.0.1:3000/catalog']);
    expect(
      checkAddressesOf({ record, next: 'to be looked at: http://localhost:5173/ as admin', state: 'done, http://127.0.0.1:3000/catalog' }),
    ).toEqual(['http://127.0.0.1:3000/cart', 'http://127.0.0.1:3000/catalog', 'http://localhost:5173/']);
    expect(checkAddressesOf({ record: '**Как проверить** · the "Staging" environment\n1. Open it' })).toEqual([]);
    expect(checkAddressesOf({ record: null })).toEqual([]);
  });

  it('another scheme does not become a link; an address in code or bold stays code or bold', () => {
    expect(recordInline('javascript:alert(1) and file:///C:/x').every((p) => p.kind === 'text')).toBe(true);
    expect(recordInline('`http://127.0.0.1:3000/x` and **http://example.org**')).toEqual([
      { kind: 'code', text: 'http://127.0.0.1:3000/x' },
      { kind: 'text', text: ' and ' },
      { kind: 'strong', text: 'http://example.org' },
    ]);
  });
});

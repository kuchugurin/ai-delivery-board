// Cards as a table of Excel, both ways: the workbook of docs/excel, a table taken away from a board, and a table somebody made by hand.
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { blankTables, cardsOf, cardsTable, returnsTable } from '../src/cards-file/cards';
import { already, isAcceptedIn, planOf } from '../src/cards-file/plan';
import { readBook } from '../src/cards-file/read';
import { createCard, emptyBoard, importCards, moveCard, shelveCard } from '../src/domain/board';
import type { Board } from '../src/domain/board';
import { crc32, xlsxOfTables } from '../src/export/xlsx';
import { setLangResolver } from '../src/i18n';
import { AGENT, HUMAN } from './helpers';

const NOW = '2026-12-20T12:00:00+05:00';
const bytes = (path: string) => new Uint8Array(readFileSync(path));
const template = (lang: 'en' | 'ru') => readBook(bytes(`docs/excel/ai-delivery-board-${lang}.xlsx`));
const rowsOf = (cards: readonly { row: number }[]) => new Set(cards.map((c) => c.row));
afterEach(() => setLangResolver(() => 'en'));

/** A workbook as Excel itself writes it: shared texts, attributes in another order, texts of several pieces. */
function bookOf(sheet: string, shared: string[], more = ''): Uint8Array<ArrayBuffer> {
  const parts: [string, string][] = [
    ['xl/workbook.xml', `<x:workbook xmlns:x="m" xmlns:r="r"><x:workbookPr ${more}/><x:sheets><x:sheet name="Hidden" sheetId="1" state="hidden" r:id="rId7"/><x:sheet name="My &amp; plan" sheetId="2" r:id="rId1"/></x:sheets></x:workbook>`],
    ['xl/_rels/workbook.xml.rels', '<Relationships><Relationship Target="/xl/worksheets/a.xml" Id="rId1"/><Relationship Target="worksheets/a.xml" Id="rId7"/></Relationships>'],
    ['xl/sharedStrings.xml', `<sst>${shared.map((s) => `<si>${s}</si>`).join('')}</sst>`],
    ['xl/styles.xml', '<styleSheet><numFmts><numFmt formatCode="dd\\.mm\\.yyyy" numFmtId="170"/><numFmt numFmtId="171" formatCode="&quot;day&quot; 0"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>'],
    ['xl/worksheets/a.xml', sheet],
  ];
  const [bodies, list]: [Buffer[], Buffer[]] = [[], []];
  let at = 0;
  for (const [path, xml] of parts) {
    const [name, data] = [Buffer.from(path), Buffer.from(xml)];
    const body = deflateRawSync(data);
    const about = Buffer.alloc(26);
    [20, 0x0800, 8, 0, 0x21].forEach((x, i) => about.writeUInt16LE(x, i * 2));
    [crc32(data), body.length, data.length].forEach((x, i) => about.writeUInt32LE(x, 10 + i * 4));
    about.writeUInt16LE(name.length, 22);
    bodies.push(Buffer.from([0x50, 0x4b, 3, 4]), about, name, body);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    list.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), about, tail, name);
    at += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(parts.length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...bodies, ...list, end]));
}

describe('the workbook of docs/excel', () => {
  it.each(['en', 'ru'] as const)('%s: every task with its section, and no totals', async (lang) => {
    const { cards } = cardsOf(await template(lang), 'plan');
    expect(cards).toHaveLength(36);
    expect(new Set(cards.map((c) => c.fields.section)).size).toBe(5);
    expect(cards.filter(isAcceptedIn)).toHaveLength(21);
    const [first] = cards;
    expect(first).toMatchObject({ row: 5, number: '1', stage: 'retro', fields: { track: 'small', data_class: 'personal', date: '2026-10-05', source: { system: 'plan', ref: '1' } } });
    expect(first?.fields.criteria).toHaveLength(1);
    // What the card has no place for is in its record; what the workbook counts itself is not.
    expect(first?.fields.record).toContain('Claude Opus 5.6');
    expect(first?.fields.record).not.toMatch(/46\d\d\d|K-001/);
    expect(first?.fields.next).toBeUndefined();
  });
  it('both languages say the same', async () => {
    const [en, ru] = [cardsOf(await template('en'), 'x').cards, cardsOf(await template('ru'), 'x').cards];
    const facts = (list: typeof en) => list.map((c) => [c.row, c.number, c.stage, c.fixes, c.fields.track, c.fields.data_class, c.fields.date]);
    expect(facts(en)).toEqual(facts(ru));
  });
  it('comes to an empty board: what is not accepted, where it stands, as far as the rules let it', async () => {
    const { cards } = cardsOf(await template('en'), 'plan');
    const board = emptyBoard();
    const open = cards.filter((c) => !isAcceptedIn(c));
    const plan = planOf(board, cards, rowsOf(open), NOW);
    expect(plan.send).toHaveLength(15);
    const made = importCards(board, plan.send, NOW, HUMAN);
    expect(made.map((c) => [c.id, c.stage])).toEqual([...plan.steps.values()].map((s) => [s.id, s.stage]));
    // Four are in Build by the file, and the limit of the board is three.
    expect(open.filter((c) => c.stage === 'build')).toHaveLength(4);
    expect(board.cards.filter((c) => c.stage === 'build')).toHaveLength(3);
    expect([...plan.steps.values()].filter((s) => s.why !== null).map((s) => s.stage)).toEqual(expect.arrayContaining(['inbox']));
    // The same file again: all of it is here.
    expect([...already(board, cards).values()]).toEqual(made.map((c) => c.id));
  });
});

const boardOf = (): Board => {
  const b = emptyBoard();
  createCard(b, { title: '=1+1 is a title', criteria: [{ text: 'It opens', done: true, result: '3 of 3' }, 'It <closes> & "stays"'], section: 'Shop', ok_owner: 'Anna', state: 'Going', next: 'Ask', record: '**What it is.** x\n\n- one\n- two', estimate_tokens: 4_000_000, source: { system: 'jira', ref: 'AB-1: x' }, data_class: 'personal' }, NOW, HUMAN);
  createCard(b, { title: 'It broke', criteria: ['Does not break'], fixes: 'K-001', track: 'full' }, NOW, HUMAN);
  createCard(b, { title: 'An idea' }, NOW, HUMAN);
  moveCard(b, 'K-002', 'verify', null, '2026-12-21T12:00:00+05:00', HUMAN);
  moveCard(b, 'K-002', 'build', null, '2026-12-22T12:00:00+05:00', { ...HUMAN, reason: 'Still breaks' });
  return b;
};

describe('a table taken away from a board', () => {
  it.each(['en', 'ru'] as const)('%s: comes to another board as it was, without the marks of the checks', async (lang) => {
    setLangResolver(() => lang);
    const was = boardOf();
    const { cards } = cardsOf(await readBook(await xlsxOfTables([cardsTable(was.cards), returnsTable(was.cards)])), 'shop cards');
    const b = emptyBoard();
    createCard(b, { title: 'Its own' }, NOW, HUMAN);
    importCards(b, planOf(b, cards, rowsOf(cards), NOW).send, NOW, HUMAN);
    // The order of the table is the order of the board: by stages.
    const by = (title: string) => b.cards.find((c) => c.title === title);
    expect(by('=1+1 is a title')).toMatchObject({
      stage: 'inbox', section: 'Shop', ok_owner: 'Anna', state: 'Going', next: 'Ask', estimate_tokens: 4_000_000, source: { system: 'jira', ref: 'AB-1: x' }, data_class: 'personal', track: 'small', date: '2026-12-20',
      criteria: [{ text: 'It opens', done: false }, { text: 'It <closes> & "stays"', done: false }],
    });
    expect(by('=1+1 is a title')?.record).toMatch(/^\*\*What it is\.\*\* x\n\n- one\n- two\n\n\*\*.+\*\*\n- 3 of 3$/);
    expect(by('It broke')).toMatchObject({ stage: 'build', track: 'full', source: { system: 'shop cards', ref: 'K-002' }, fixes: by('=1+1 is a title')?.id });
    expect(by('An idea')).toMatchObject({ stage: 'inbox', criteria: [] });
  });
  it('is known on its own board, also when the title has changed since', async () => {
    const b = boardOf();
    const { cards } = cardsOf(await readBook(await xlsxOfTables([cardsTable(b.cards)])), 'x');
    (b.cards.find((c) => c.id === 'K-003') as { title: string }).title = 'A better name';
    shelveCard(b, 'K-001', 'trash', 'no need', NOW, HUMAN);
    expect([...already(b, cards).values()].sort()).toEqual(['K-001', 'K-002', 'K-003']);
  });
  it('says when a card came to its stage and why it came back', () => {
    const b = boardOf();
    const [table, back] = [cardsTable(b.cards), returnsTable(b.cards)];
    const row = table.rows.find((r) => r[0] === 'K-002') ?? [];
    const at = (id: string) => row[table.columns.findIndex((c) => c.id === id)];
    expect([at('at_inbox'), at('at_plan'), at('at_build'), at('at_verify')]).toEqual(['2026-12-20', null, '2026-12-22', null]);
    expect(back.rows).toEqual([['K-002', 'It broke', '2026-12-22', 'Verify', 'Build', 'Still breaks']]);
  });
  it('a long record comes whole', async () => {
    const b = emptyBoard();
    const record = Array.from({ length: 4000 }, (_, i) => `line ${i}`).join('\n');
    createCard(b, { title: 'Long', record }, NOW, HUMAN);
    expect(record.length).toBeGreaterThan(32_767);
    const { cards } = cardsOf(await readBook(await xlsxOfTables([cardsTable(b.cards)])), 'x');
    expect(cards[0]?.fields.record).toBe(record);
  });
});

describe('a table made by hand', () => {
  const S = ['<t>Status</t>', '<r><t>Ta</t></r><r><rPr/><t xml:space="preserve">sk </t></r><rPh><t>no</t></rPh>', '<t>Deadline</t>', '<t>Build</t>', '<t>Fix &#1072; &lt;b&gt;_x000D_\nnow</t>', '<t>On hold</t>', '<t>Second</t>', '<t>Criteria</t>', '<t>- fast\n2. [x] cheap\n\n10 users</t>'];
  const sheet = `<worksheet><sheetData>
    <row r="2"><c r="A2" t="s"><v>0</v></c><c t="s" r="B2"><v>1</v></c><c r="C2" t="s"><v>2</v></c><c r="AA2" t="s"><v>7</v></c></row>
    <row r="3" spans="1:3"><c r="A3" t="s"><v>3</v></c><c r="B3" t="s"><v>4</v></c><c r="C3" s="1"><v>46381.5</v></c><c r="AA3" t="s"><v>8</v></c></row>
    <row r="4"/>
    <row r="5"><c r="A5" t="s"><v>5</v></c><c r="B5" t="s"><v>6</v></c><c r="C5" s="2"><f>1+1</f><v>2</v></c></row></sheetData></worksheet>`;

  it('is read by the names of its columns, and nothing typed is lost', async () => {
    const { sheet: name, cards } = cardsOf(await readBook(bookOf(sheet, S)), 'tasks');
    expect(name).toBe('My & plan'); // the hidden sheet is not read
    expect(cards).toMatchObject([
      { row: 3, stage: 'build', fields: { title: 'Fix \u0430 <b> now', criteria: [{ text: 'fast' }, { text: 'cheap' }, { text: '10 users' }], record: '**From the file.**\n- Deadline: 2026-12-25' } },
      { row: 5, stage: 'inbox', fields: { title: 'Second', record: '**From the file.**\n- Stage: On hold' } },
    ]);
    expect(cards[0]?.fields.source).toBeUndefined(); // no numbers in the file, nothing to point at
  });
  it('days of a book that counts from 1904', async () => {
    const { cards } = cardsOf(await readBook(bookOf(sheet, S, 'date1904="1"')), 'tasks');
    expect(cards[0]?.fields.record).toContain('2030-12-26');
  });
  it('the empty table is a table with nothing in it, and filled in it is read', async () => {
    const [blank, about] = blankTables();
    if (!blank || !about) throw new Error('two sheets');
    await expect(xlsxOfTables([blank, about]).then(readBook).then((x) => cardsOf(x, 'x'))).rejects.toThrow('no tasks');
    const filled = { ...blank, rows: [blank.columns.map((c) => ({ title: 'New', criteria: 'a\nb', check: 'Open it', stage: 'Design', track: 'Large', data: 'Public', owner: 'Igor' })[c.id] ?? null)] };
    const { cards } = cardsOf(await readBook(await xlsxOfTables([filled, about])), 'x');
    expect(cards).toMatchObject([{ stage: 'design', fields: { title: 'New', track: 'full', data_class: 'public', ok_owner: 'Igor', record: '**How to check.** Open it' } }]);
  });
  it('says in words what is wrong with a file', async () => {
    await expect(readBook(new TextEncoder().encode('a;b'))).rejects.toThrow('.xlsx');
    await expect(readBook(new Uint8Array(30))).rejects.toThrow('.xlsx');
    expect(() => cardsOf([{ name: 'x', rows: [] }], 'x')).toThrow('What to do');
  });
});

describe('what the rules say', () => {
  const file = (over: object[]) => over.map((x, i) => ({ row: i + 2, number: String(i + 1), stage: 'inbox' as const, fixes: '', fields: { title: `T${i + 1}`, criteria: [{ text: 'ok', done: false }] }, ...x }));

  it('before anything is written: what is refused, what stays in Inbox, and the numbers', () => {
    const b = emptyBoard();
    const cards = file([
      { stage: 'plan', fields: { title: 'No criteria', criteria: [] } },
      { fields: { title: 'x'.repeat(201) } },
      { stage: 'retro' },
      { fixes: '3' },
      { fixes: '9', fields: { title: 'T5', record: 'r' } },
    ]);
    const { steps, send } = planOf(b, cards, rowsOf(cards), NOW);
    expect([...steps.values()].map((s) => [s.id, s.stage])).toEqual([['K-001', 'inbox'], [null, 'inbox'], ['K-002', 'inbox'], ['K-003', 'inbox'], ['K-004', 'inbox']]);
    expect(steps.get(2)?.why).toMatch(/^Comes to Inbox\. .*criteri/i);
    expect(steps.get(3)?.why).toContain('200');
    expect(steps.get(4)?.why).toContain('a person accepts it');
    expect(send.map((x) => x.fixes)).toEqual([undefined, undefined, 1, undefined]);
    expect(send[3]?.record).toBe('r\n\nFixes No. 9 of the file.');
    expect(b.cards).toEqual([]);
    // Somebody has added a card meanwhile: the numbers are others, and the card still points at the one it fixes.
    createCard(b, { title: 'Meanwhile' }, NOW, HUMAN);
    expect(importCards(b, send, NOW, HUMAN).map((c) => [c.id, c.fixes])).toEqual([['K-002', undefined], ['K-003', undefined], ['K-004', 'K-003'], ['K-005', undefined]]);
    expect(() => importCards(b, [{ title: 'Points ahead', fixes: 1 }, { title: 'x' }], NOW, HUMAN)).toThrow('fixes');
  });
  it('a file accepts nothing, and an agent brings no files', () => {
    const b = emptyBoard();
    const card = { title: 'x', criteria: [{ text: 'ok', done: true }] };
    expect(() => importCards(b, [{ ...card, stage: 'release' }], NOW, HUMAN)).toThrow('"x": A file cannot accept work.');
    expect(() => importCards(b, [card], NOW, AGENT)).toThrow('Only a person');
    for (const wrong of [[], 'x', undefined, Array.from({ length: 301 }, () => card)]) expect(() => importCards(b, wrong, NOW, HUMAN)).toThrow('From 1 to 300');
    expect(() => importCards(b, [7], NOW, HUMAN)).toThrow('title');
  });
});

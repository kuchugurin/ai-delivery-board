// Cards as a table of Excel, both ways: the workbook of docs/excel, a table taken away from a board, and a table somebody made by hand.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { blankTables, cardsOf, cardsTable, returnsTable } from '../src/cards-file/cards';
import type { ChosenSheets } from '../src/cards-file/cards';
import { dayIn, milestonesTable, namesIn, namesOf } from '../src/cards-file/milestones';
import type { FileMilestones } from '../src/cards-file/milestones';
import { already, alreadyDated, isAcceptedIn, mistakeWords, planOf } from '../src/cards-file/plan';
import { readBook } from '../src/cards-file/read';
import { LIMITS, createCard, emptyBoard, importCards, moveCard, shelveCard } from '../src/domain/board';
import type { Board, Milestone } from '../src/domain/board';
import { changeTimeline, importPlan } from '../src/domain/timeline';
import { crc32, xlsxOfTables } from '../src/export/xlsx';
import { setLangResolver } from '../src/i18n';
// @ts-expect-error a script without types
import { xlsxParts } from '../scripts/xlsx-text.mjs';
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
    ['xl/styles.xml', '<styleSheet><numFmts><numFmt formatCode="dd\\.mm\\.yyyy" numFmtId="170"/><numFmt numFmtId="171" formatCode="&quot;day&quot; 0"/><numFmt numFmtId="172" formatCode="[$-419]mmm\\ yy;@"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/><xf numFmtId="171"/><xf numFmtId="172"/><xf numFmtId="17"/></cellXfs></styleSheet>'],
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
    const { cards, milestones } = cardsOf(await template(lang), 'plan');
    expect(milestones).toBeNull();
    expect(cards).toHaveLength(36);
    expect(new Set(cards.map((c) => c.fields.section)).size).toBe(5);
    expect(cards.filter(isAcceptedIn)).toHaveLength(21);
    const [first] = cards;
    expect(first).toMatchObject({ row: 5, number: '1', stage: 'retro', fields: { track: 'small', data_class: 'personal', date: '2026-10-05', source: { system: 'plan', ref: `${lang === 'en' ? 'Tasks' : 'Задачи'}, 1` } } });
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
    expect(by('It broke')).toMatchObject({ stage: 'build', track: 'full', source: { system: 'shop cards', ref: `${lang === 'en' ? 'Tasks' : 'Задачи'}, K-002` }, fixes: by('=1+1 is a title')?.id });
    expect(by('An idea')).toMatchObject({ stage: 'inbox', criteria: [] });
  });
  it('is known on its own board, also when the title has changed since', async () => {
    const b = boardOf();
    const { cards } = cardsOf(await readBook(await xlsxOfTables([cardsTable(b.cards)])), 'x');
    (b.cards.find((c) => c.id === 'K-003') as { title: string }).title = 'A better name';
    shelveCard(b, 'K-001', 'trash', 'no need', NOW, HUMAN);
    expect([...already(b, cards).values()].sort()).toEqual(['K-001', 'K-002', 'K-003']);
  });
  it('another board that began on the same day has the same numbers, and its cards are new here', async () => {
    const other = emptyBoard();
    for (const title of ['Paint the wall', 'It broke', 'Hang the lamp', 'Buy a chair']) createCard(other, { title }, '2026-12-20T12:00:07+05:00', HUMAN);
    const b = boardOf();
    const { cards } = cardsOf(await readBook(await xlsxOfTables([cardsTable(other.cards)])), 'x');
    expect(cards.map((c) => [c.number, c.fields.date, c.made])).toEqual(['K-001', 'K-002', 'K-003', 'K-004'].map((id) => [id, '2026-12-20', '2026-12-20T12:00:07']));
    // By its name, and not by its number.
    expect([...already(b, cards)]).toEqual([[3, 'K-002']]);
  });
  it('on its own board every card is known by its number, however many titles were put right in Excel', async () => {
    const b = boardOf();
    const old = createCard(b, { title: 'From a file', date: '2026-10-05' }, NOW, HUMAN);
    const { cards } = cardsOf(await readBook(await xlsxOfTables([cardsTable(b.cards)])), 'x');
    const renamed = cards.map((c) => ({ ...c, fields: { ...c.fields, title: `${c.fields.title}, once more` } }));
    expect([...already(b, renamed).values()].sort()).toEqual(['K-001', 'K-002', 'K-003', old.id]);
    // A card can be older than the board, and a table can be older than 0.13.0: then the day is all there is.
    expect(renamed.map((c) => c.made)).toContain(undefined);
    expect(already(b, renamed.map(({ made: _, ...c }) => c)).size).toBe(4);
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

describe('a plan with dates', () => {
  const add = (b: Board, title: string, due: string, more: object = {}) => changeTimeline(b, { do: 'add', title, due, ...more }, NOW, HUMAN) as Milestone;
  const act = (b: Board, change: object) => changeTimeline(b, change, NOW, HUMAN);
  /** As the window does it: what is offered is ticked, or what is said. */
  const bring = (b: Board, file: ReturnType<typeof cardsOf>, on: { cards?: number[]; dates?: number[] } = {}) => {
    const dated = file.milestones && { file: file.milestones, chosen: new Set(on.dates ?? file.milestones.list.map((m) => m.row)) };
    return planOf(b, file.cards, on.cards ? new Set(on.cards) : rowsOf(file.cards), NOW, dated);
  };
  const load = (b: Board, plan: ReturnType<typeof planOf>) => importPlan(b, { cards: plan.send, milestones: plan.dates }, NOW, HUMAN);
  const words = (file: ReturnType<typeof cardsOf>, plan: ReturnType<typeof planOf>) => plan.mistakes.map((m) => mistakeWords(file, m));
  /** The empty table with these rows. */
  async function filled(cards: readonly (readonly [title: string, milestone?: string, more?: Record<string, string>])[], dates: readonly (readonly [string, string])[]) {
    const [tasks, milestones, about] = blankTables();
    if (!tasks || !milestones || !about) throw new Error('three sheets');
    const rows = cards.map(([title, milestone, more = {}]) => tasks.columns.map((c) => ({ title, milestone, ...more })[c.id] ?? null));
    return cardsOf(await readBook(await xlsxOfTables([{ ...tasks, rows }, { ...milestones, rows: dates.map((d) => [...d]) }, about])), 'plan');
  }

  /** The first sheet of the book as it is written in the file. */
  async function firstSheet(tables: Parameters<typeof xlsxOfTables>[0]): Promise<string> {
    const dir = mkdtempSync(join(tmpdir(), 'kanban-plan-'));
    try {
      writeFileSync(join(dir, 'x.xlsx'), await xlsxOfTables(tables));
      return (xlsxParts(join(dir, 'x.xlsx')) as Map<string, string>).get('xl/worksheets/sheet1.xml') ?? '';
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each(['en', 'ru'] as const)('%s: taken away from a board, it comes to an empty project with its dates and its ties', async (lang) => {
    setLangResolver(() => lang);
    const was = emptyBoard();
    const [later, sooner] = [add(was, 'Site works', '2027-03-01', { pinned: true }), add(was, 'Beta & "friends"', '2027-01-15')];
    const [over, reached] = [add(was, 'Given up', '2027-01-10'), add(was, 'Alpha', '2027-01-05')];
    for (const [title, milestone] of [['One', sooner.id], ['Two', later.id], ['Three', undefined], ['Four', sooner.id], ['Five', over.id]] as const) createCard(was, { title, criteria: [{ text: 'ok', done: false }], ...(milestone ? { milestone } : {}) }, NOW, HUMAN);
    createCard(was, { title: 'Repair, by itself', fixes: 'K-001', milestone: null }, NOW, HUMAN);
    act(was, { do: 'cancel', id: over.id, reason: 'Too dear' });
    act(was, { do: 'reach', id: reached.id });
    const milestones = was.timeline?.milestones ?? [];
    const file = cardsOf(await readBook(await xlsxOfTables([cardsTable(was.cards, milestones), milestonesTable(milestones), returnsTable(was.cards)])), 'shop');
    expect(file.milestones?.list.map((m) => [m.title, m.due, m.pinned, m.over])).toEqual([['Alpha', '2027-01-05', false, 'reached'], ['Given up', '2027-01-10', false, 'cancelled'], ['Beta & "friends"', '2027-01-15', false, null], ['Site works', '2027-03-01', true, null]]);

    const b = emptyBoard();
    const plan = bring(b, file, { dates: [4, 5] });
    expect(words(file, plan)).toEqual([]);
    load(b, plan);
    expect(b.timeline?.milestones).toMatchObject([{ id: 'M-1', title: 'Beta & "friends"', due: '2027-01-15' }, { id: 'M-2', title: 'Site works', due: '2027-03-01', pinned: { first: '2027-03-01', cards: 1 } }]);
    const tie = (title: string) => b.cards.find((c) => c.title === title)?.milestone ?? null;
    expect(['One', 'Two', 'Three', 'Four', 'Five', 'Repair, by itself'].map(tie)).toEqual(['M-1', 'M-2', null, 'M-1', null, null]);
    // The milestone that did not come is not lost: the card says it.
    expect(b.cards.find((c) => c.title === 'Five')?.record).toContain('Given up');
    expect(b.cards.find((c) => c.title === 'One')?.record).toBe('');
  });

  it('on the board it came from nothing moves: the date of the file is not taken', async () => {
    const b = emptyBoard();
    const [first, second] = [add(b, 'Alpha', '2027-01-15'), add(b, 'Beta', '2027-02-15')];
    createCard(b, { title: 'One', milestone: first.id }, NOW, HUMAN);
    const file = cardsOf(await readBook(await xlsxOfTables([cardsTable(b.cards, [first, second]), milestonesTable([first, second])])), 'shop');
    act(b, { do: 'shift', moves: [{ id: first.id, from: '2027-01-15', to: '2027-01-29' }] });
    act(b, { do: 'reach', id: second.id });
    const before = structuredClone(b);
    expect([...alreadyDated(b, file.milestones?.list ?? [])].map(([row, m]) => [row, m.milestone.id])).toEqual([[2, first.id], [3, second.id]]);
    // Ticked or not, one that goes on is not sent; one that is over can come once more, as a new one.
    const plan = bring(b, file);
    expect([plan.dates, plan.send.map((c) => c.milestone), plan.mistakes]).toEqual([[{ title: 'Beta', due: '2027-02-15' }], [first.id], []]);
    expect(plan.steps.get(2)).toMatchObject({ milestone: 'Alpha' });
    expect(b).toEqual(before);
    load(b, plan);
    expect(b.timeline?.milestones).toEqual([...(before.timeline?.milestones ?? []), { id: 'M-3', title: 'Beta', due: '2027-02-15', created_at: NOW, shifts: [] }]);
  });

  it('the empty table has a sheet for the dates and a column of the card, and filled in it is read', async () => {
    const [tasks, dates] = blankTables();
    expect([dates?.title, dates?.columns.map((c) => c.title), dates?.rows, tasks?.columns.map((c) => c.title).includes('Milestone')]).toEqual(['Milestones', ['What will be ready', 'By what day'], [], true]);
    const file = await filled([['One', 'alpha '], ['Two'], ['Three', 'On the board']], [['Alpha', '2027-01-15'], ['Beta', '1.02.2027']]);
    const b = emptyBoard();
    const own = add(b, 'On the board', '2027-01-01');
    const plan = bring(b, file);
    expect(plan.dates).toEqual([{ title: 'Alpha', due: '2027-01-15' }, { title: 'Beta', due: '2027-02-01' }]);
    expect(plan.send.map((c) => c.milestone)).toEqual([0, undefined, own.id]);
    expect([...plan.steps.values()].map((s) => [s.milestone, s.why])).toEqual([['Alpha', null], [undefined, null], ['On the board', null]]);
    // The sheet for the dates is there and empty: a name that is nowhere is a slip and not a note.
    const forgotten = await filled([['One', 'Alpha']], []);
    expect(words(forgotten, bring(emptyBoard(), forgotten))).toEqual(['Sheet "Tasks", row 2, "Milestone": "Alpha" is neither on the sheet "Milestones" nor among the open milestones of the board.']);
  });

  it('in the empty table the milestone of a task is chosen from the sheet of the dates, or typed', async () => {
    const xml = await firstSheet(blankTables());
    const column = /<c r="([A-Z]+)1"[^>]*>(?:(?!<\/c>).)*>Milestone</.exec(xml)?.[1];
    expect(column).toBeDefined();
    expect(xml).toContain(`showErrorMessage="0" sqref="${column}2:${column}2000"><formula1>'Milestones'!$A$2:$A$500</formula1>`);
    // A sheet that is not in the book is not pointed at: Excel would not open such a file.
    const alone = await firstSheet(blankTables().slice(0, 1));
    expect(alone).toContain('dataValidation');
    expect(alone).not.toContain('Milestones');
  });

  it('of two with one name on the board, the one that goes on is meant', () => {
    const b = emptyBoard();
    const [first, second] = [add(b, 'Beta', '2027-01-15'), add(b, 'beta ', '2027-02-15')];
    const row = { row: 2, title: 'BETA', also: [], typed: '', due: null, pinned: false, over: null };
    act(b, { do: 'reach', id: second.id });
    expect(alreadyDated(b, [row]).get(2)?.milestone.id).toBe(first.id);
    act(b, { do: 'reopen', id: second.id });
    act(b, { do: 'reach', id: first.id });
    expect(alreadyDated(b, [row]).get(2)?.milestone.id).toBe(second.id);
  });

  it('the sheet of dates is somebody\'s own: words above the table, other columns, other names, too many of them', async () => {
    const day = (i: number) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10);
    const sheet = (rows: readonly (readonly string[])[]) => ({ name: 'Plan', rows: rows.map((r, i) => ({ n: i + 1, level: 0, cells: new Map(r.map((text, k) => [k, { text, counted: false }])) })) });
    const file = cardsOf([sheet([['Our plan for the winter'], [], ['Who', 'Deadline', 'Checkpoint'], ['Anna', day(20), ' The   shop\n is open '], ['', '', ''], ['Igor', '', 'No day']])], 'x');
    expect(file.milestones).toMatchObject({ sheet: 'Plan', heads: { title: 'Checkpoint', due: 'Deadline' }, list: [{ row: 4, title: 'The shop is open', due: day(20) }, { row: 6, title: 'No day', due: null }] });
    // Names without days are not milestones; a table of names and days is a table of tasks.
    expect(() => cardsOf([sheet([['Milestone', 'Who'], ['x', 'y']])], 'x')).toThrow('There is no table');
    expect(cardsOf([sheet([['Name', 'Deadline'], ['x', day(20)]])], 'x')).toMatchObject({ milestones: null, cards: [{ fields: { title: 'x' } }] });
    const many = (n: number) => sheet([['Milestone', 'Date'], ...Array.from({ length: n }, (_, i) => [`M ${i}`, day(i)])]);
    expect(cardsOf([many(LIMITS.milestonesKept)], 'x').milestones?.list).toHaveLength(LIMITS.milestonesKept);
    expect(() => cardsOf([many(LIMITS.milestonesKept + 1)], 'x')).toThrow('"Plan"');
  });

  /** A book as the reader gives it. */
  type Sheet = [name: string, ...rows: string[][]];
  const books = (...sheets: Sheet[]) =>
    sheets.map(([name, ...rows]) => ({ name, rows: rows.map((r, i) => ({ n: i + 1, level: 0, cells: new Map(r.flatMap((text, k) => (text === '' ? [] : [[k, { text, counted: false }] as const]))) })) }));
  const seenAs = (chosen: ChosenSheets, ...sheets: Sheet[]) => {
    const { sheet, cards, milestones, unread } = cardsOf(books(...sheets), 'x', chosen);
    return { tasks: [sheet, cards.length], dates: milestones && [milestones.sheet, milestones.list.length], unread };
  };
  const seen = (...sheets: Sheet[]) => seenAs({}, ...sheets);
  const choiceOf = (...sheets: Sheet[]) => cardsOf(books(...sheets), 'x').choice;

  it('a sheet of tasks is no sheet of dates, also when it has a milestone and a day for each', () => {
    const month = (name: string, ...tasks: string[]): Sheet => [name, ['Task', 'Status', 'Milestone', 'Due'], ...tasks.map((x) => [x, 'Inbox', 'Beta', '2027-01-15'])];
    const months = [month('January', 'One', 'Two'), month('February', 'Three', 'Four', 'Five')];
    expect(seen(...months)).toEqual({ tasks: ['January', 2], dates: null, unread: ['Sheets that are not read: "February".'] });
    // One that names a milestone again and again is not offered as a list of them either, unless it is called so: then it is a mistake, and the rows say so.
    expect(choiceOf(...months)).toEqual({ tasks: ['January', 'February'], dates: [] });
    expect(choiceOf(...months, ['Milestones', ['Name', 'Due'], ['Beta', '2027-01-15'], ['Beta', '2027-01-15']])).toEqual({ tasks: ['January', 'February', 'Milestones'], dates: ['Milestones'] });
    // What was sent back repeats the tasks of the first sheet, and we have written it ourselves: nothing is said of it. Of anything else it is.
    const sentBack = (why: string): Sheet => ['Sent back', ['Task', 'Date', why], ['One', '2026-12-01', 'Broken']];
    expect(seen(['Tasks', ['Task', 'Status'], ['One', 'Inbox']], sentBack('Why it was sent back'), ['People', ['Name'], ['Anna']]).unread).toEqual(['Sheets that are not read: "People".']);
    expect(seen(['Tasks', ['Task', 'Status'], ['One', 'Inbox']], sentBack('Reason')).unread).toEqual(['Sheets that are not read: "Sent back".']);
    // An archive of any length is not in the way.
    expect(seen(month('Now', 'One'), month('Archive', ...Array.from({ length: LIMITS.milestonesKept + 1 }, (_, i) => `Old ${i}`)))).toMatchObject({ tasks: ['Now', 1], dates: null });
  });

  it('the column of the milestone makes no other sheet the table of tasks: of equal ones it is the first, as before', () => {
    const sheet = (name: string, ...heads: string[]): Sheet => [name, ['Task', ...heads], [`Of ${name}`, ...heads.map((x) => `${x} of ${name}`)]];
    expect(seen(sheet('A', 'Status', 'Milestone'), sheet('B', 'Status', 'Section')).tasks).toEqual(['B', 1]);
    expect(seen(sheet('A', 'Status'), sheet('B', 'Status', 'Milestone')).tasks).toEqual(['A', 1]);
    expect(seen(sheet('A', 'Status'), sheet('B', 'Status')).tasks).toEqual(['A', 1]);
    // On one sheet it does say which row is the heading.
    expect(cardsOf(books(['Plan', ['Title', 'Of the winter'], ['Task', 'Milestone'], ['One', 'Beta']]), 'x').cards.map((c) => [c.fields.title, c.milestone?.name])).toEqual([['One', 'Beta']]);
  });

  it('the names of other programs are known where no sheet has ours', () => {
    const issues = () => [['Issue key', 'Summary', 'Status', 'Due date', 'Milestone'], ['A-1', 'One', 'To Do', '2027-01-07', 'Beta'], ['A-2', 'Two', 'To Do', '2027-01-08', 'Launch']];
    const dates: Sheet = ['Milestones', ['Milestone', 'Due date'], ['Beta', '2027-01-17'], ['Launch', '2027-02-11']];
    expect(seen(['Issues', ...issues()], dates)).toEqual({ tasks: ['Issues', 2], dates: ['Milestones', 2], unread: [] });
    setLangResolver(() => 'ru');
    expect(seen(['Работы', ['№', 'Наименование работ', 'Веха'], ['1', 'Раз', 'Бета']], ['Вехи', ['Веха', 'Срок выполнения'], ['Бета', '2027-01-17']])).toEqual({ tasks: ['Работы', 1], dates: ['Вехи', 1], unread: [] });
    // With one of ours in the file they are what they were: columns of its own.
    const file = cardsOf(books(['Plan', ['Summary', 'Title'], ['Short', 'Whole']]), 'x');
    expect(file.cards.map((c) => [c.fields.title, c.fields.record])).toEqual([['Whole', expect.stringContaining('- Summary: Short')]]);
    expect(seen(['Estimate', ['Наименование', 'Status', 'Date', 'Source'], ['Paper', '', '', '']], ['Tasks', ['Task'], ['One']])).toMatchObject({ tasks: ['Tasks', 1], unread: ['Не прочитаны листы: "Estimate".'] });
  });

  it('of the names of other programs the surest is the task, wherever it stands', () => {
    const titles = (...heads: string[]) => cardsOf(books(['List', heads, heads.map((x) => `of ${x}`)]), 'x').cards.map((c) => c.fields.title);
    expect(titles('Activity', 'Summary', 'Task name')).toEqual(['of Task name']);
    expect(titles('Наименование', 'Вид работ', 'Наименование работ')).toEqual(['of Наименование работ']);
    expect(titles('Мероприятие', 'Наименование')).toEqual(['of Мероприятие']);
    expect(titles('Наименование', 'Ответственный')).toEqual(['of Наименование']);
  });

  it('a list of what belongs to milestones is one of tasks, whatever the sheet is called', () => {
    const contract: Sheet = ['Вехи', ['Веха', 'Задача', 'Кто', 'Срок'], ['Проект', 'Обследовать', 'Анна', '2027-01-10'], ['Проект', 'Начертить', 'Пётр', '2027-01-20'], ['Монтаж', 'Проложить', 'Анна', '2027-02-10']];
    expect(seen(contract)).toEqual({ tasks: ['Вехи', 3], dates: null, unread: [] });
    const foreign: Sheet = ['График вех', ['Веха', 'Наименование работ', 'Срок'], ['Проект', 'Обследовать', '2027-01-10'], ['Проект', 'Начертить', '2027-01-20'], ['Монтаж', 'Проложить', '2027-02-10']];
    expect(seen(foreign)).toEqual({ tasks: ['График вех', 3], dates: null, unread: [] });
    // Its number can stand there and not its name.
    expect(seen(['График', ['Веха', 'Наименование', 'Срок'], ['КТ1', 'Обследовать', '2027-01-10'], ['КТ1', 'Начертить', '2027-01-20'], ['КТ2', 'Проложить', '2027-02-10']])).toEqual({ tasks: ['График', 3], dates: null, unread: [] });
    // On a sheet that is called so a task beside a milestone that stands there once is what it is about, unless a person says otherwise.
    const each: Sheet = ['Milestones', ['Milestone', 'Task', 'Due'], ['Beta', 'One', '2027-01-15'], ['Launch', 'Two', '2027-02-15']];
    expect(seen(each)).toEqual({ tasks: ['', 0], dates: ['Milestones', 2], unread: ['A milestone has a name and a day. Not read: "Task".'] });
    expect([choiceOf(each), seenAs({ tasks: 'Milestones' }, each)]).toEqual([{ tasks: ['Milestones'], dates: ['Milestones'] }, { tasks: ['Milestones', 2], dates: null, unread: [] }]);
    expect(seen(each, ['Tasks', ['Task', 'Milestone'], ['Three', 'Beta']])).toMatchObject({ tasks: ['Tasks', 1], dates: ['Milestones', 2] });
    // On another one it is asked, and until then these are tasks.
    const once: Sheet = ['График', ['Веха', 'Срок', 'Мероприятия'], ['Проект', '2027-01-20', 'Обследовать, начертить'], ['Монтаж', '2027-02-10', 'Проложить']];
    expect([seen(once), choiceOf(once)]).toEqual([{ tasks: ['График', 2], dates: null, unread: [] }, { tasks: ['График'], dates: ['График'] }]);
    expect(seenAs({ dates: 'График' }, once)).toMatchObject({ tasks: ['', 0], dates: ['График', 2] });
    // Nothing is asked where the milestones have a sheet of their own, or where what stands beside a task is a plain name or another task.
    const nothing = { tasks: [], dates: [] };
    expect(choiceOf(once, ['Вехи', ['Веха', 'Срок'], ['Проект', '2027-01-20']])).toEqual(nothing);
    for (const beside of ['Название', 'Работа']) expect([beside, choiceOf(['План', ['Задача', beside, 'Срок'], ['Раз', 'Два', '2027-01-20']])]).toEqual([beside, nothing]);
    const works: Sheet = ['Работы', ['Наименование работ', 'Веха'], ['Обследовать', 'Проект'], ['Проложить', 'Монтаж']];
    expect(seen(works, once)).toEqual({ tasks: ['Работы', 2], dates: null, unread: ['Sheets that are not read: "График".'] });
    expect(seenAs({ dates: 'График' }, works, once)).toEqual({ tasks: ['Работы', 2], dates: ['График', 2], unread: ['A milestone has a name and a day. Not read: "Мероприятия".'] });
    expect(seen(['Works by milestones', ['Activity', 'Due'], ['Lay the cable', '2027-01-10']])).toEqual({ tasks: ['Works by milestones', 1], dates: null, unread: [] });
  });

  it('a sheet of milestones is known by a word in its name, and then any name of a task is the name of one', () => {
    const works: Sheet = ['Работы', ['Наименование работ', 'Исполнитель'], ['Обследовать', 'Анна'], ['Начертить', 'Пётр']];
    const dates = (name: string, ...heads: string[]): Sheet => [name, ['№', ...heads], ['1', 'Проект согласован', '2027-01-20'], ['2', 'Объект сдан', '2027-04-01']];
    for (const name of ['Вехи', 'План вех', 'Контрольные точки проекта', 'Вехи выполнения работ', 'Project milestones', 'Milestones of the work']) {
      const both = [works, dates(name, 'Наименование', 'Дата')];
      expect([name, seen(...both), choiceOf(...both)]).toEqual([name, { tasks: ['Работы', 2], dates: [name, 2], unread: [] }, { tasks: [], dates: [] }]);
    }
    expect(seen(works, dates('Milestones', 'Task name', 'Finish')).dates).toEqual(['Milestones', 2]);
    // "Работы по вехам" are works, and "Точки" can be shops: such a sheet is named and left, and a person can choose it.
    for (const name of ['Работы по вехам', 'Точки']) {
      const both = [works, dates(name, 'Наименование', 'Дата')];
      expect([name, seen(...both), choiceOf(...both)]).toEqual([name, { tasks: ['Работы', 2], dates: null, unread: [`Sheets that are not read: "${name}".`] }, { tasks: ['Работы', name], dates: [name] }]);
      expect(seenAs({ dates: name }, ...both)).toEqual({ tasks: ['Работы', 2], dates: [name, 2], unread: [] });
    }
    // Also when the tasks name what stands there: it can be a task of the same name.
    const bugs: Sheet = ['Замечания', ['Задача', 'Веха', 'Статус'], ['Не видно кнопку', 'Запуск', 'Inbox']];
    const list: Sheet = ['Задачи', ['Название', 'Срок'], ['Каталог', '2027-02-01'], ['Запуск', '2027-03-20']];
    for (const book of [[list, bugs], [bugs, list]]) expect([seen(...book).dates, choiceOf(...book).dates]).toEqual([null, ['Задачи']]);
    expect(seenAs({ dates: 'Задачи' }, list, bugs)).toMatchObject({ tasks: ['Замечания', 1], dates: ['Задачи', 2] });
  });

  it('of the sheets that can be tasks our own name goes first, then the most columns of a card, then the first', () => {
    const list = (name: string, ...heads: string[]): Sheet => [name, heads, heads.map((x) => `${x} of ${name}`)];
    const tasksOf = (...sheets: Sheet[]) => seen(...sheets).tasks[0];
    // As it always was.
    expect(tasksOf(list('Risks', 'Name', 'Status'), list('January', 'Task', 'Who'))).toBe('Risks');
    expect(tasksOf(list('January', 'Task', 'Deadline'), list('February', 'Task', 'Deadline'))).toBe('January');
    // An estimate with a surer name does not push them out.
    expect(tasksOf(list('Смета', '№', 'Наименование работ', 'Статус', 'Раздел'), list('Задачи', 'Название', 'Ответственный'))).toBe('Задачи');
    // Of the names of other programs "Наименование" comes last: it can be of anything.
    expect(tasksOf(list('Смета', '№', 'Наименование', 'Статус', 'Раздел'), list('Январь', 'Наименование работ'))).toBe('Январь');
    expect(tasksOf(list('Works', 'Activity'), list('Plan', 'Activity', 'Status'))).toBe('Plan');
    // Any list is one of tasks where nothing else is, and it stands there before a person presses anything.
    const [team, dates]: Sheet[] = [['Team', ['Name', 'Phone'], ['Anna', '1'], ['Igor', '2']], ['Milestones', ['Milestone', 'Due'], ['Beta', '2027-01-15']]];
    expect(seen(team as Sheet, dates as Sheet)).toEqual({ tasks: ['Team', 2], dates: ['Milestones', 1], unread: [] });
    const schedule: Sheet = ['Schedule', ['Activity', 'Finish'], ['Survey', '2027-01-10']];
    expect([seen(team as Sheet, schedule).tasks, choiceOf(team as Sheet, schedule)]).toEqual([['Team', 2], { tasks: ['Team', 'Schedule'], dates: ['Schedule'] }]);
    // One that nobody has filled in goes after any that is.
    expect(seen(['Tasks', ['Task', 'Status']], ['Ideas', ['Name'], ['A shop']]).tasks).toEqual(['Ideas', 1]);
    expect(seen(['Tasks', ['Task', 'Status']], ['Milestones', ['Title', 'Status'], ['Beta', 'Build']]).tasks).toEqual(['Milestones', 1]);
    // A sheet that is called milestones and has no days is the last to be the tasks, unless they have a column of their own.
    const short: Sheet = ['Milestones', ['Title', 'Status', 'Section'], ['Beta', 'Build', 'Shop']];
    expect(seen(['Sheet1', ['Task', 'Milestone', 'Due'], ['One', 'Beta', '2027-01-10']], short)).toEqual({ tasks: ['Sheet1', 1], dates: null, unread: ['No milestones were read from the sheet "Milestones", a column is missing: "By what day".'] });
    expect(tasksOf(['Вехи', ['Веха', 'Задача', 'Срок', 'Статус'], ['Проект', 'Обследовать', '2027-01-10'], ['Проект', 'Начертить', '2027-01-20']], list('Риски', 'Название'))).toBe('Вехи');
  });

  it('a column of "yes" and "no" names no milestone: it says which task is one, as in other programs', () => {
    const project: Sheet = ['Task_Table1', ['Task Name', 'Finish', 'Milestone'], ['Email', '2027-01-05', 'No'], ['Beta', '2027-01-14', 'Yes']];
    const file = cardsOf(books(project), 'x');
    expect([file.milestones, file.cards.map((c) => [c.fields.title, c.milestone, c.fields.record])]).toEqual([null, [
      ['Email', undefined, '**From the file.**\n- Finish: 2027-01-05\n- Milestone: No'],
      ['Beta', undefined, '**From the file.**\n- Finish: 2027-01-14\n- Milestone: Yes'],
    ]]);
    // On a sheet that is called so these rows are milestones.
    expect(seen(['Tasks', ['Task'], ['One']], ['Milestones', ['Task Name', 'Milestone', 'Finish'], ['Beta', 'Yes', '2027-01-14']])).toEqual({ tasks: ['Tasks', 1], dates: ['Milestones', 1], unread: [] });
  });

  it('a heading of two rows, a day under "Plan", and money under it', () => {
    const tasks: Sheet = ['Tasks', ['Task', 'Milestone'], ['One', 'Beta']];
    const two = cardsOf(books(tasks, ['Milestones', ['Milestone', 'Due', ''], ['', 'Plan', 'Fact'], ['Beta', '2027-01-15', ''], ['Launch', '2027-02-15', '']]), 'x');
    expect([two.milestones?.list.map((m) => [m.row, m.title, m.due]), two.unread]).toEqual([[[3, 'Beta', '2027-01-15'], [4, 'Launch', '2027-02-15']], []]);
    // What is filled in under the second row is named by it.
    expect(seen(tasks, ['Milestones', ['Milestone', 'Due', ''], ['', 'Plan', 'Fact'], ['Beta', '2027-01-15', '2027-01-20']]).unread).toEqual(['A milestone has a name and a day. Not read: "Fact".']);
    expect(seen(tasks, ['Schedule', ['Milestone', 'Plan', 'Fact'], ['Beta', '2027-01-15', '2027-01-20']])).toMatchObject({ dates: ['Schedule', 1], unread: ['A milestone has a name and a day. Not read: "Fact".'] });
    expect(seen(tasks, ['Budget', ['Milestone', 'Plan', 'Fact'], ['Beta', '1200000', '900000']])).toEqual({ tasks: ['Tasks', 1], dates: null, unread: ['Sheets that are not read: "Budget".'] });
  });

  it('a number of a milestone and its name are one name, and the tasks may call it by the number', () => {
    const tasks: Sheet = ['Задачи', ['Задача', 'Веха'], ['Чертёж', 'КТ1'], ['Кабель', 'КТ2'], ['Щит', 'КТ2. Монтаж закончен']];
    const file = cardsOf(books(tasks, ['Вехи', ['Веха', 'Наименование', 'Срок'], ['КТ1', 'Проект согласован', '2027-01-20'], ['КТ2', 'Монтаж закончен', '2027-02-20'], ['КТ3', '', '2027-03-20']]), 'x');
    expect([file.milestones?.list.map((m) => m.title), file.unread]).toEqual([['КТ1. Проект согласован', 'КТ2. Монтаж закончен', 'КТ3'], []]);
    const b = emptyBoard();
    const plan = bring(b, file);
    expect([plan.mistakes, plan.send.map((c) => c.milestone)]).toEqual([[], [0, 1, 1]]);
    load(b, plan);
    // Without its tick it is still on the sheet, and the card says so.
    const less = bring(emptyBoard(), file, { dates: [2] });
    expect([less.mistakes, less.send.map((c) => c.milestone), less.steps.get(3)?.why]).toEqual([[], [0, undefined, undefined], 'Without the milestone "КТ2": it is not added.']);
    // The same file again: the milestones are here, and a new task finds its own by the number.
    const again = cardsOf(books([...tasks, ['Пуск', 'КТ1']], ['Вехи', ['Веха', 'Наименование', 'Срок'], ['КТ1', 'Проект согласован', '2027-01-25']]), 'x');
    expect(bring(b, again, { cards: [5] })).toMatchObject({ dates: [], mistakes: [], send: [{ title: 'Пуск', milestone: 'M-1' }] });
    // A word is a name already, and what stands beside it is said to be left.
    expect(cardsOf(books(['Вехи', ['Веха', 'Наименование', 'Срок'], ['Проект', 'Согласован', '2027-01-20']]), 'x')).toMatchObject({ milestones: { list: [{ title: 'Проект' }] }, unread: ['A milestone has a name and a day. Not read: "Наименование".'] });
  });

  it('a milestone can be called by its number, by its name, or by both', () => {
    const plan = (heads: string[], ...rows: string[][]): Sheet => ['Вехи', heads, ...rows];
    const tasks = (...names: string[]): Sheet => ['Задачи', ['Задача', 'Веха'], ...names.map((x, i) => [`Т${i}`, x])];
    const got = (...book: Sheet[]) => {
      const file = cardsOf(books(...book), 'x');
      const { mistakes, send } = bring(emptyBoard(), file);
      expect(file.unread).toEqual([]);
      return [file.milestones?.list.map((m) => m.title), mistakes.map((x) => x.row), send.map((c) => c.milestone)];
    };
    // A number of a row is no part of the name, and one with a letter is.
    expect(got(tasks('1', 'Монтаж'), plan(['№', 'Веха', 'Срок'], ['1', 'Проект', '2027-01-20'], ['2', 'Монтаж', '2027-02-20']))).toEqual([['Проект', 'Монтаж'], [], [0, 1]]);
    expect(got(tasks('КТ 1', 'Монтаж', 'КТ 2. Монтаж'), plan(['Код', 'Название', 'Срок'], ['КТ 1', 'Проект', '2027-01-20'], ['КТ 2', 'Монтаж', '2027-02-20']))).toEqual([['КТ 1. Проект', 'КТ 2. Монтаж'], [], [0, 1, 1]]);
    expect(got(tasks('2', 'Проект'), plan(['Веха', 'Название', 'Срок'], ['1', 'Проект', '2027-01-20'], ['2', 'Монтаж', '2027-02-20']))).toEqual([['Проект', 'Монтаж'], [], [1, 0]]);
    // A name that two of them have says of neither which it is, and a whole name goes before a number.
    expect(got(tasks('Проект', 'М2'), plan(['Код', 'Название', 'Срок'], ['М1', 'Проект', '2027-01-20'], ['М2', 'Проект', '2027-02-20']))).toEqual([['М1. Проект', 'М2. Проект'], [2], [undefined, 1]]);
    expect(got(tasks('2'), plan(['№', 'Веха', 'Срок'], ['2', 'Проект', '2027-01-20'], ['3', '2', '2027-02-20']))).toEqual([['Проект', '2'], [], [1]]);
    expect(got(tasks('1. Проект', 'КТ2. Монтаж'), plan(['№', 'Веха', 'Срок'], ['1', 'Проект', '2027-01-20'], ['2', 'КТ2. Монтаж', '2027-02-20']))).toEqual([['Проект', 'КТ2. Монтаж'], [], [0, 1]]);
    // Typed in one cell they are still two.
    expect(got(tasks('КТ1', 'Монтаж', '3'), plan(['Веха', 'Срок'], ['КТ1. Проект', '2027-01-20'], ['КТ2. Монтаж', '2027-02-20'], ['3. Пуск', '2027-03-20']))).toEqual([['КТ1. Проект', 'КТ2. Монтаж', '3. Пуск'], [], [0, 1, 2]]);
    // A word before a dot is no number.
    expect(got(tasks('Бета'), plan(['Веха', 'Срок'], ['Склад. Бета', '2027-01-20']))).toEqual([['Склад. Бета'], [2], [undefined]]);
    // It can stand in the name already.
    expect(got(tasks('КТ1'), plan(['Код', 'Название', 'Срок'], ['КТ1', 'КТ1 - Проект', '2027-01-20']))).toEqual([['КТ1 - Проект'], [], [0]]);
    // One number for two is no number, and neither is a word or the long key of another program. Such a column is named as one that is not read, and the numbers of the rows are not.
    for (const codes of [['М1', 'М1'], ['шифр', 'М2'], ['6f9619ff-8b86-d011-b42d-00cf4fc964ff', 'М2']]) {
      const file = cardsOf(books(plan(['№', 'Код', 'Название', 'Срок'], ['1', codes[0] ?? '', 'Проект', '2027-01-20'], ['1', codes[1] ?? '', 'Монтаж', '2027-02-20'])), 'x');
      expect([codes, file.milestones?.list.map((m) => [m.title, m.also]), file.unread]).toEqual([codes, [['Проект', []], ['Монтаж', []]], ['A milestone has a name and a day. Not read: "Код".']]);
    }
    // A name without room for the number stays as it is.
    const long = 'x'.repeat(LIMITS.milestone);
    expect(got(tasks('М1'), plan(['Код', 'Название', 'Срок'], ['М1', long, '2027-01-20']))).toEqual([[long], [], [0]]);
  });

  it('a plan that has got new numbers does not bring its milestones once more', () => {
    const file = (tasks: string[][], ...dates: string[][]) => cardsOf(books(['Задачи', ['Задача', 'Веха'], ...tasks], ['Вехи', ['Код', 'Веха', 'Срок'], ...dates]), 'x');
    const known = (b: Board, x: ReturnType<typeof cardsOf>) => [...alreadyDated(b, x.milestones?.list ?? [])].map(([row, { milestone, isSame }]) => [row, milestone.id, isSame]);
    const b = emptyBoard();
    load(b, bring(b, file([['Договор', 'КТ1'], ['Экраны', 'КТ2']], ['КТ1', 'Проект', '2027-01-20'], ['КТ2', 'Бета', '2027-03-05'])));
    // Something has come in between: what is here is known by its name, and the tasks go to it by its new number.
    const next = file([['Смета', 'КТ2'], ['Каталог', 'КТ3'], ['Касса', 'Бета']], ['КТ1', 'Проект', '2027-01-20'], ['КТ2', 'Смета утверждена', '2027-02-12'], ['КТ3', 'Бета', '2027-03-12']);
    expect(known(b, next)).toEqual([[2, 'M-1', true], [4, 'M-2', false]]);
    const plan = bring(b, next, { dates: [3] });
    expect([plan.mistakes, plan.dates.map((m) => m.title), plan.send.map((c) => c.milestone)]).toEqual([[], ['КТ2. Смета утверждена'], [0, 'M-2', 'M-2']]);
    // Whoever ticks it wants another one.
    expect([bring(b, next)].map((x) => [x.dates.map((m) => m.title), x.send.map((c) => c.milestone)])).toEqual([[['КТ2. Смета утверждена', 'КТ3. Бета'], [0, 1, 1]]]);
    // The numbers can be gone, too, and one that is over is known as well.
    expect(known(b, file([], ['', 'Проект', '2027-01-20'], ['', 'Бета', '2027-03-05']))).toEqual([[2, 'M-1', false], [3, 'M-2', false]]);
    act(b, { do: 'cancel', id: 'M-1', reason: 'Too dear' });
    expect(known(b, file([], ['КТ4', 'Проект', '2027-01-20']))).toEqual([[2, 'M-1', false]]);
    add(b, 'КТ5. Проект', '2027-05-05');
    expect(known(b, file([], ['КТ4', 'Проект', '2027-01-20']))).toEqual([[2, 'M-3', false]]);
    // A name that stands twice says of neither which it is, in the file or on the board, and a stage is no place in a list.
    expect(known(b, file([], ['КТ7', 'Бета', '2027-01-20'], ['КТ8', 'Бета', '2027-02-20']))).toEqual([]);
    add(b, 'Бета', '2027-06-05');
    expect(known(b, file([], ['КТ7', 'Бета', '2027-01-20']))).toEqual([]);
    for (const title of ['Этап 1. Сдача', 'КТ 7. Ярмарка', '3. Склад']) add(b, title, '2027-06-05');
    expect(known(b, file([], ['Этап 2', 'Сдача', '2027-07-20'], ['КТ 8', 'Ярмарка', '2027-06-05'], ['5.1', 'Склад', '2027-06-05']))).toEqual([[3, 'M-6', false], [4, 'M-7', false]]);
  });

  it('tasks that come alone may call a milestone of the board by its number or by its name', () => {
    const b = emptyBoard();
    for (const title of ['КТ1. Проект', 'КТ2. Бета', 'КТ2. Запуск', 'Этап 1. Сдача']) add(b, title, '2027-01-15');
    const into = (names: string[], ...more: Sheet[]) => {
      const file = cardsOf(books(['Задачи', ['Задача', 'Веха'], ...names.map((x, i) => [`Т${i}`, x])], ...more), 'x');
      const plan = bring(b, file);
      return [plan.send.map((c) => c.milestone), plan.mistakes.map((x) => x.row)];
    };
    // Two have the number 2, and the second stage is not the first.
    expect(into(['КТ1. Проект', 'КТ1', 'Проект', 'КТ7. Проект', 'Этап 1', 'КТ2', 'Этап 2. Сдача'])).toEqual([['M-1', 'M-1', 'M-1', 'M-1', 'M-4', undefined, undefined], []]);
    // A file with milestones has numbers of its own.
    expect(into(['КТ1. Проект', 'КТ1', 'А1'], ['Вехи', ['Код', 'Веха', 'Срок'], ['А1', 'Склад', '2027-02-20']])).toEqual([['M-1', undefined, 0], [3]]);
  });

  it('nothing but "1" under a milestone is its number when there is such a one', () => {
    const plan: Sheet = ['Вехи', ['№', 'Веха', 'Срок'], ['1', 'Проект', '2027-01-20'], ['2', 'Бета', '2027-02-20']];
    const into = (signs: string[], ...more: Sheet[]) => {
      const { send, mistakes } = bring(emptyBoard(), cardsOf(books(['Задачи', ['Задача', 'Веха'], ...signs.map((x, i) => [`Т${i}`, x])], ...more), 'x'));
      expect(mistakes).toEqual([]);
      return send.map((c) => [c.milestone, c.record]);
    };
    expect(into(['1', '', '1'], plan)).toEqual([[0, undefined], [undefined, undefined], [0, undefined]]);
    // With a "no" beside it, or without such a number, it says which of the tasks is a milestone.
    expect(into(['1', '0'], plan)).toEqual([[undefined, '**From the file.**\n- Веха: 1'], [undefined, '**From the file.**\n- Веха: 0']]);
    expect(into(['да', 'да'], plan)).toEqual([[undefined, '**From the file.**\n- Веха: да'], [undefined, '**From the file.**\n- Веха: да']]);
    expect(into(['1'])).toEqual([[undefined, '**From the file.**\n- Веха: 1']]);
    expect(into(['1'], ['Вехи', ['№', 'Веха', 'Срок'], ['2', 'Проект', '2027-01-20']])).toEqual([[undefined, '**From the file.**\n- Веха: 1']]);
  });

  it('rows without a task are named, and a heading is none of them', () => {
    const file = cardsOf(books(['Tasks', ['No.', 'Task', 'Owner', 'Section', 'Milestone'], ['', '', 'Name', '', ''], ['1', '', 'Anna', '', ''], ['2', 'One', 'Boris', '', ''], ['', '', '', 'Shop', ''], ['', '', '', '', 'Beta'], ['3', '', 'Vera', 'Shop', ''], ['4', 'Two', '', '', ''], ['5', '', '', '', '']]), 'x');
    expect([file.cards.map((c) => c.row), file.unread]).toEqual([[4, 8], ['Rows without a task are left out: 3, 7.']]);
    // What is only counted there is a total.
    const cell = (text: string) => ({ text: text.replace('=', ''), counted: text.startsWith('=') });
    const rows = [['Task', 'Hours'], ['One', '3'], ['', '=3']];
    expect(cardsOf([{ name: 'Tasks', rows: rows.map((r, i) => ({ n: i + 1, level: 0, cells: new Map(r.flatMap((x, k) => (x === '' ? [] : [[k, cell(x)] as const]))) })) }], 'x').unread).toEqual([]);
  });

  it('a list of names and days alone can be either, and a day that is still to come is not when a task was made', () => {
    const list = (...heads: string[]): Sheet => ['Key dates', heads, ['Beta', '2027-03-05', 'x'].slice(0, heads.length), ['Alpha', '2026-12-01', 'y'].slice(0, heads.length)];
    const file = cardsOf(books(list('Name', 'Date')), 'x');
    expect([file.cards.length, file.milestones, file.choice]).toEqual([2, null, { tasks: ['Key dates'], dates: ['Key dates'] }]);
    const { send } = bring(emptyBoard(), file);
    expect(send).toEqual([{ title: 'Beta', criteria: [], record: 'The date in the file: 2027-03-05.' }, { title: 'Alpha', criteria: [], date: '2026-12-01' }]);
    expect(cardsOf(books(list('Name', 'Date')), 'x', { dates: 'Key dates' })).toMatchObject({ cards: [], milestones: { list: [{ due: '2027-03-05' }, { due: '2026-12-01' }] } });
    // Whatever says more of a task makes it one.
    expect([choiceOf(list('Name', 'Date', 'Description')), choiceOf(list('Name', 'Date', 'Status')), choiceOf(list('Task', 'Date')), choiceOf(list('Task name', 'Date'))]).toEqual([{ tasks: ['Key dates'], dates: ['Key dates'] }, ...[1, 2, 3].map(() => ({ tasks: [], dates: [] }))]);
  });

  it('every sheet of a file can number its tasks from 1, and none of them is taken for another', () => {
    const month = (name: string, ...tasks: string[]): Sheet => [name, ['№', 'Задача', 'Срок'], ...tasks.map((x, i) => [`${i + 1}`, x, '2027-01-15'])];
    const [january, february]: Sheet[] = [month('Январь', 'Каталог', 'Оплата'), month('Февраль', 'Витрина', 'Касса')];
    const read = (chosen: ChosenSheets, ...sheets: Sheet[]) => cardsOf(books(...sheets), 'план', chosen).cards;
    const b = emptyBoard();
    importCards(b, planOf(b, read({}, january as Sheet), new Set([2, 3]), NOW).send, NOW, HUMAN);
    expect(b.cards.map((c) => c.source?.ref)).toEqual(['Январь, 1', 'Январь, 2']);
    // Now there are two: the first is known, also with another title, and the second is new, also when it stands before the first.
    const renamed = month('Январь', 'Каталог товаров', 'Оплата картой');
    expect([...already(b, read({}, renamed, february as Sheet))]).toEqual([[2, 'K-001'], [3, 'K-002']]);
    const second = read({ tasks: 'Февраль' }, renamed, february as Sheet);
    expect([second, read({}, february as Sheet, renamed)].map((cards) => already(b, cards).size)).toEqual([0, 0]);
    importCards(b, planOf(b, second, new Set([2, 3]), NOW).send, NOW, HUMAN);
    expect(b.cards.map((c) => c.source?.ref)).toEqual(['Январь, 1', 'Январь, 2', 'Февраль, 1', 'Февраль, 2']);
    // Wherever it stands later, and whatever stands before it.
    const march = month('Март', 'Склад', 'Доставка');
    expect([...already(b, read({ tasks: 'Февраль' }, month('Февраль', 'Окно', 'Чек'), march)).values()]).toEqual(['K-003', 'K-004']);
    expect(already(b, read({ tasks: 'Март' }, renamed, february as Sheet, march)).size).toBe(0);
    // Before 0.13.0 the sheet was not named: such cards are those of the first one.
    const old = emptyBoard();
    for (const ref of ['1', '2']) createCard(old, { title: `Old ${ref}`, source: { system: 'план', ref } }, NOW, HUMAN);
    expect([...already(old, read({}, renamed, february as Sheet))]).toEqual([[2, 'K-001'], [3, 'K-002']]);
    expect(already(old, read({ tasks: 'Февраль' }, renamed, february as Sheet)).size).toBe(0);
    // Whatever says where it came from has no number of ours.
    expect(already(old, read({}, ['Январь', ['№', 'Задача', 'Источник'], ['1', 'Каталог', 'план: 7']])).size).toBe(0);
    // The longest name of a sheet leaves room for the number.
    const key = '6f9619ff-8b86-d011-b42d-00cf4fc964ff';
    const long = read({}, ['Планирование закупок и поставок', ['ID', 'Задача'], [key, 'Раз']], february as Sheet)[0]?.fields.source?.ref ?? '';
    expect([long.length, long.endsWith(`, ${key}`)]).toEqual([LIMITS.sourceField, true]);
  });

  it('whoever sets no milestones brings the cards alone: into those of the board, and with a name in the description where there is none', () => {
    const b = emptyBoard();
    const beta = add(b, 'М1. Бета', '2027-01-15');
    const file = cardsOf(books(['Задачи', ['Задача', 'Веха'], ['Каталог', 'М1'], ['Оплата', 'М2'], ['Касса', 'Ярмарка'], ['Склад', '']], ['Вехи', ['Код', 'Веха', 'Срок'], ['М1', 'Бета', '2027-01-15'], ['М2', 'Запуск', '2020-02-15']]), 'x');
    const plan = planOf(b, file.cards, rowsOf(file.cards), NOW, { file: file.milestones as FileMilestones, chosen: null });
    expect([plan.dates, plan.mistakes, plan.send.map((c) => c.milestone)]).toEqual([[], [], [beta.id, undefined, undefined, undefined]]);
    expect([...plan.steps.values()].map((x) => x.why)).toEqual([null, 'Without the milestone "М2": it is not added.', 'The board has no open milestone "Ярмарка": the name goes to the description.', null]);
    expect(plan.send[1]?.record).toContain('Веха: М2');
    // Whoever does set them has a mistake to put right.
    expect(planOf(b, file.cards, rowsOf(file.cards), NOW, { file: file.milestones as FileMilestones, chosen: new Set() }).mistakes.map((x) => x.row)).toEqual([4]);
  });

  it('where more than one sheet would do, a person chooses, and what there is to choose from stays the same', () => {
    const month = (name: string, ...tasks: string[]): Sheet => [name, ['Task', 'Milestone', 'Owner'], ...tasks.map((x) => [x, 'Beta', 'Anna'])];
    const year = (name: string, ...titles: string[]): Sheet => [name, ['Milestone', 'Due'], ...titles.map((x) => [x, '2027-01-15'])];
    const book = [month('January', 'One', 'Two'), month('February', 'Three'), year('Milestones 2027', 'Beta'), year('Milestones 2028', 'Store', 'Export'), ['Contacts', ['Person'], ['Anna']] as Sheet];
    const choice = { tasks: ['January', 'February'], dates: ['Milestones 2027', 'Milestones 2028'] };
    expect(seen(...book)).toEqual({ tasks: ['January', 2], dates: ['Milestones 2027', 1], unread: ['Sheets that are not read: "February", "Milestones 2028", "Contacts".'] });
    expect(seenAs({ tasks: 'February', dates: 'Milestones 2028' }, ...book)).toEqual({ tasks: ['February', 1], dates: ['Milestones 2028', 2], unread: ['Sheets that are not read: "January", "Milestones 2027", "Contacts".'] });
    expect(seenAs({ dates: 'Milestones 2028' }, ...book)).toMatchObject({ tasks: ['January', 2], dates: ['Milestones 2028', 2] });
    // A sheet that is not there to choose changes nothing.
    expect(seenAs({ tasks: 'Contacts', dates: 'Contacts' }, ...book)).toEqual(seen(...book));
    // None of them is an answer too.
    expect(seenAs({ tasks: null }, ...book)).toMatchObject({ tasks: ['', 0], dates: ['Milestones 2027', 1] });
    expect(seenAs({ dates: null }, ...book)).toMatchObject({ tasks: ['January', 2], dates: null });
    expect(seenAs({ tasks: null, dates: null }, ...book)).toEqual({ tasks: ['', 0], dates: null, unread: ['Sheets that are not read: "January", "February", "Milestones 2027", "Milestones 2028", "Contacts".'] });
    for (const chosen of [{}, { tasks: 'February' }, { tasks: null, dates: null }, { tasks: 'February', dates: 'Milestones 2028' }]) expect(cardsOf(books(...book), 'x', chosen).choice).toEqual(choice);
    // One of each: there is nothing to choose, whatever the columns are called, and a sheet with nothing in it is no choice.
    const nothing = { tasks: [], dates: [] };
    const empty = ([name, heads = []]: Sheet, as: string): Sheet => [`${as} ${name}`, heads];
    expect(choiceOf(month('January', 'One'))).toEqual(nothing);
    for (const dates of [year('Milestones', 'Beta'), ['Milestones', ['Name', 'Due'], ['Beta', '2027-01-15']] as Sheet]) expect(choiceOf(month('January', 'One'), dates, empty(month('February'), 'Next'), empty(dates, 'Next'))).toEqual(nothing);
    expect(choiceOf(['Tasks', ['Task', 'Status']], ['Milestones', ['Name', 'Due'], ['Beta', '2027-01-15']])).toEqual(nothing);
  });

  it('a sheet that can be either is read as what the person says, and as one thing', () => {
    const either: Sheet = ['Milestones', ['Name', 'Due'], ['Beta', '2027-01-15'], ['Launch', '2027-02-15']];
    expect(choiceOf(either)).toEqual({ tasks: ['Milestones'], dates: ['Milestones'] });
    expect(seen(either)).toEqual({ tasks: ['', 0], dates: ['Milestones', 2], unread: [] });
    for (const chosen of [{ tasks: 'Milestones' }, { tasks: 'Milestones', dates: 'Milestones' }]) expect(seenAs(chosen, either)).toEqual({ tasks: ['Milestones', 2], dates: null, unread: [] });
    const other: Sheet = ['Checkpoints', ['Milestone', 'Due'], ['Store', '2027-03-15']];
    expect(seenAs({ tasks: 'Milestones' }, either, other)).toEqual({ tasks: ['Milestones', 2], dates: ['Checkpoints', 1], unread: [] });
    expect(seenAs({ dates: 'Checkpoints' }, either, other)).toMatchObject({ tasks: ['', 0], dates: ['Checkpoints', 1], unread: ['Sheets that are not read: "Milestones".'] });
  });

  it.each(['en', 'ru'] as const)('%s: of our own workbook the tasks are read, and nothing is said of the rest', async (lang) => {
    const file = cardsOf(await template(lang), 'x');
    expect([file.unread, file.choice, file.milestones]).toEqual([[], { tasks: [], dates: [] }, null]);
    // One sheet of the same name says nothing: it is the book that is ours.
    const [board = '', back = ''] = lang === 'en' ? ['Board', 'Returns'] : ['Доска', 'Возвраты'];
    expect(seen(['Plan', ['Task', 'Owner'], ['One', 'Anna']], [board, ['Task', 'Owner'], ['Two', 'Igor']], [back, ['Task'], ['Three']]).unread).toEqual([`Sheets that are not read: "${board}", "${back}".`]);
  });

  it('of two sheets that look the same it is read which one the tasks speak of, then which one is called so; the other is named', () => {
    const plan = (name: string, title: string, ...more: string[]): Sheet => [name, ['Milestone', 'Due', ...more.map(() => 'Reached')], [title, '2027-01-15', ...more]];
    const tasks: Sheet = ['Tasks', ['Task'], ['One']];
    expect(seen(tasks, plan('Plan', 'Alpha'), plan('Milestones', 'Beta'))).toEqual({ tasks: ['Tasks', 1], dates: ['Milestones', 1], unread: ['Sheets that are not read: "Plan".'] });
    const two = [tasks, plan('Closed', 'Alpha', '2026-12-01'), plan('Plan', 'Beta')];
    expect([seen(...two).dates, choiceOf(...two)]).toEqual([['Closed', 1], { tasks: ['Tasks'], dates: ['Closed', 'Plan'] }]);
    // Of two the one that the tasks speak of, by the name or by its number.
    expect(seen(['Tasks', ['Task', 'Milestone'], ['One', 'Beta']], plan('First', 'Alpha'), plan('Second', 'Beta')).dates).toEqual(['Second', 1]);
    const coded = (name: string, code: string): Sheet => [name, ['Веха', 'Название', 'Срок'], [code, 'Готово', '2027-01-15']];
    expect(seen(['Задачи', ['Задача', 'Веха'], ['Раз', 'КТ1']], coded('Вехи сайта', 'А1'), coded('Вехи склада', 'КТ1')).dates).toEqual(['Вехи склада', 1]);
    // A heading that is there once more is not where the table begins.
    expect(seen(tasks, ['Plan', ['Milestone', 'Due'], ['Beta', '2027-01-15'], ['Milestone', 'Due'], ['Launch', '2027-02-15']]).dates).toEqual(['Plan', 3]);
    // Where a name stands twice it can be a log: a person says what it is, and then the rows say which.
    const slip: Sheet = ['Plan', ['Milestone', 'Due'], ...['Beta', 'Launch', 'Beta', 'Store'].map((x) => [x, '2027-01-15'])];
    expect([seen(tasks, slip), choiceOf(tasks, slip)]).toEqual([{ tasks: ['Tasks', 1], dates: null, unread: ['Sheets that are not read: "Plan".'] }, { tasks: ['Tasks'], dates: ['Plan'] }]);
    const said = cardsOf(books(tasks, slip), 'x', { dates: 'Plan' });
    expect(words(said, bring(emptyBoard(), said))).toEqual(['Sheet "Plan", row 4, "Milestone": The same milestone is in row 2.']);
    // An empty one that is not called so is none, and the names of the tasks go to their records.
    expect(seen(['Tasks', ['Task', 'Milestone'], ['One', 'Beta']], ['Plan', ['Milestone', 'Due']]).dates).toBeNull();
    // An empty one is not in the way of one that is filled in.
    expect(seen(tasks, ['Milestones', ['Milestone', 'Due']], plan('Plan', 'Beta'))).toMatchObject({ dates: ['Plan', 1], unread: [] });
    expect(seen(plan('First half', 'Alpha'), plan('Second half', 'Beta'))).toEqual({ tasks: ['', 0], dates: ['First half', 1], unread: ['Sheets that are not read: "Second half".'] });
    // Half of the names are there already: it is a list of something else.
    const rows = [['Date', 'Milestone'], ...['Beta', 'Beta', 'Alpha', 'Alpha'].map((x) => ['2027-01-15', x])];
    const log: Sheet = ['Log', ...rows];
    expect([seen(tasks, log), choiceOf(tasks, log)]).toEqual([{ tasks: ['Tasks', 1], dates: null, unread: ['Sheets that are not read: "Log".'] }, { tasks: [], dates: [] }]);
    expect(seen(tasks, log, plan('Plan', 'Beta'))).toMatchObject({ dates: ['Plan', 1], unread: ['Sheets that are not read: "Log".'] });
    // Alone in the file it is still the best there is, and so is one with a slip.
    expect([seen(log).dates, seen(['Plan', ['Milestone', 'Due'], ['Beta', '2027-01-15'], ['Beta', '2027-01-16']]).dates]).toEqual([['Log', 4], ['Plan', 2]]);
    // On a sheet that is called so it is a mistake, and the rows say which.
    expect(seen(tasks, ['Milestones', ...rows])).toMatchObject({ dates: ['Milestones', 4], unread: [] });
    expect(seen(tasks, ['Milestones', ['Name', 'Due'], ['Beta', '2027-01-15'], ['Beta', '2027-01-16']])).toMatchObject({ dates: ['Milestones', 2], unread: [] });
    // Unless they are what its tasks are for.
    expect(seen(['Milestones', ['Milestone', 'Task', 'Due'], ['Beta', 'One', '2027-01-15'], ['Beta', 'Two', '2027-01-15']])).toEqual({ tasks: ['Milestones', 2], dates: null, unread: [] });
  });

  it('on a sheet that is called so a plain name is enough, and what is missing is said', () => {
    const tasks: Sheet = ['Tasks', ['Task', 'Milestone'], ['One', 'Beta']];
    expect(seen(tasks, ['Checkpoints', ['Name', 'End date'], ['Beta', '2027-01-15']])).toEqual({ tasks: ['Tasks', 1], dates: ['Checkpoints', 1], unread: [] });
    expect(seen(tasks, ['Milestones', ['Name', 'When'], ['Beta', '2027-01-15']])).toEqual({ tasks: ['Tasks', 1], dates: null, unread: ['No milestones were read from the sheet "Milestones", a column is missing: "By what day".'] });
    expect(seen(tasks, ['Milestones', ['What', 'When'], ['Beta', '2027-01-15']]).unread).toEqual(['No milestones were read from the sheet "Milestones", a column is missing: "What will be ready", "By what day".']);
    expect(() => seen(['Tasks', ['Task']], ['Milestones', ['What', 'When'], ['Beta', 'soon']])).toThrow('There are no tasks on the sheet "Tasks". No milestones were read from the sheet "Milestones"');
    expect(seen(['Tasks', ['Task', 'Status'], ['One', '']], ['Milestones', ['Task', 'Status'], ['Two', '']]).unread).toEqual(['No milestones were read from the sheet "Milestones", a column is missing: "What will be ready", "By what day".']);
    // Without the day it can still be the table of tasks, and it is said why there are no milestones. One with names and days never is.
    expect(seen(['Milestones', ['Name', 'When'], ['Beta', '2027-01-15']])).toEqual({ tasks: ['Milestones', 1], dates: null, unread: ['No milestones were read from the sheet "Milestones", a column is missing: "By what day".'] });
    expect(seen(['Tasks', ['Task', 'Owner'], ['One', 'Anna']], ['Milestones', ['Name'], ['Beta']])).toEqual({ tasks: ['Tasks', 1], dates: null, unread: ['No milestones were read from the sheet "Milestones", a column is missing: "By what day".'] });
    expect(seen(['Milestones', ['Name', 'Due'], ['Beta', '2027-01-15']], ['Checkpoints', ['Name', 'Due'], ['Launch', '2027-02-15']])).toEqual({ tasks: ['', 0], dates: ['Milestones', 1], unread: ['Sheets that are not read: "Checkpoints".'] });
    // The more exact name of two is the day, wherever it stands; the rest a milestone has no place for, and that is said too.
    const file = cardsOf(books(['Milestones', ['No.', 'Date', 'Milestone', 'Due', 'Owner', 'Empty'], ['1', '2026-12-01', 'Beta', '2027-01-15', 'Anna', '']]), 'x');
    expect([file.milestones?.list.map((m) => m.due), file.unread]).toEqual([['2027-01-15'], ['A milestone has a name and a day. Not read: "Date", "Owner".']]);
    // Tasks nobody can find are not passed over in silence.
    expect(seen(['Work', ['What to finish', 'Milestone'], ['One', 'Beta']], ['Milestones', ['Milestone', 'Due'], ['Beta', '2027-01-15']]).unread).toEqual(['No tasks were found: they are known by the column "What to do".', 'Sheets that are not read: "Work".']);
    expect(namesOf(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('"a", "b", "c", "d", "e" and 2 more');
  });

  it('"no" and a dash say that there is nothing: no pin, no end, no milestone', () => {
    const file = cardsOf(books(
      ['Tasks', ['Task', 'Milestone'], ['One', 'no'], ['Two', '-'], ['Three', 'Beta']],
      ['Milestones', ['Milestone', 'Due', 'The date is pinned', 'Reached', 'Cancelled'], ...[['no', 'FALSE', '-'], ['yes', '', ''], ['', '2026-12-01', ''], ['', '', 'x']].map((x, i) => [`M ${i}`, '2027-01-15', ...x]), ['Beta', '2027-01-15']],
    ), 'x');
    expect(file.milestones?.list.map((m) => [m.pinned, m.over])).toEqual([[false, null], [true, null], [false, 'reached'], [false, 'cancelled'], [false, null]]);
    const b = emptyBoard();
    const plan = bring(b, file);
    expect([plan.mistakes, plan.send.map((c) => [c.milestone, c.record])]).toEqual([[], [[undefined, '**From the file.**\n- Milestone: no'], [undefined, '**From the file.**\n- Milestone: -'], [4, undefined]]]);
  });

  it('е and ё are one letter, on the board and in the file', () => {
    const b = emptyBoard();
    const own = add(b, 'Приём заказов', '2027-01-15');
    createCard(b, { title: 'Ещё одна' }, NOW, HUMAN);
    const file = cardsOf(books(['Tasks', ['Task', 'Milestone'], ['Еще одна', ''], ['Касса', 'прием заказов']], ['Milestones', ['Milestone', 'Due'], ['Прием заказов', '2027-02-15']]), 'x');
    expect([[...already(b, file.cards)], [...alreadyDated(b, file.milestones?.list ?? [])].map(([row, m]) => [row, m.milestone.id])]).toEqual([[[2, 'K-001']], [[2, own.id]]]);
    expect(bring(b, file, { cards: [3] })).toMatchObject({ dates: [], mistakes: [], send: [{ title: 'Касса', milestone: own.id }] });
  });

  it('milestones of one name do not run together on the way out and back', async () => {
    const was = emptyBoard();
    const [old, next, third] = [add(was, 'Release', '2027-01-15'), add(was, 'release', '2027-02-15'), add(was, 'Release', '2027-03-15')];
    for (const m of [old, next, third]) createCard(was, { title: `Of ${m.id}`, milestone: m.id }, NOW, HUMAN);
    act(was, { do: 'cancel', id: old.id, reason: 'Too dear' });
    const milestones = was.timeline?.milestones ?? [];
    const file = cardsOf(await readBook(await xlsxOfTables([cardsTable(was.cards, milestones), milestonesTable(milestones)])), 'x');
    expect(file.milestones?.list.map((m) => [m.title, m.due, m.over])).toEqual([['Release (3)', '2027-01-15', 'cancelled'], ['release', '2027-02-15', null], ['Release (2)', '2027-03-15', null]]);
    const b = emptyBoard();
    const plan = bring(b, file, { dates: [3, 4] });
    expect(plan.mistakes).toEqual([]);
    load(b, plan);
    expect(b.cards.map((c) => [c.title, c.milestone ?? null])).toEqual([['Of M-1', null], ['Of M-2', 'M-1'], ['Of M-3', 'M-2']]);
    expect(b.cards[0]?.record).toContain('Release (3)');
    // Of some cards only: each milestone is called as it is with all of them.
    const some = cardsOf(await readBook(await xlsxOfTables([cardsTable(was.cards.filter((c) => c.milestone === third.id), milestones), milestonesTable([third], milestones)])), 'x');
    expect([some.cards.map((c) => c.milestone?.name), some.milestones?.list.map((m) => m.title)]).toEqual([['Release (2)'], ['Release (2)']]);
    // On the board it came from each is found again, and a card added to the file comes into its own.
    expect([...alreadyDated(was, file.milestones?.list ?? [])].map(([row, m]) => [row, m.milestone.id])).toEqual([[2, old.id], [3, next.id], [4, third.id]]);
    const more = cardsOf(books(['Tasks', ['Task', 'Milestone'], ['New', 'release (2)']]), 'x');
    expect(bring(was, more).send).toMatchObject([{ title: 'New', milestone: third.id }]);
    // The longest name still has room for the number.
    const long = { id: 'M-1', title: 'x'.repeat(LIMITS.milestone), due: '2027-01-15', created_at: NOW, shifts: [] };
    const names = [...namesIn([long, { ...long, id: 'M-2' }]).values()];
    expect(names).toEqual([long.title, `${'x'.repeat(LIMITS.milestone - 6)} (2)`]);
  });

  it('a merged cell is said of every row under it, a month is no day, and a date of the strict format is read', async () => {
    const day = (n: number) => `<v>${n}</v>`;
    const milestones = (rows: string, merged = '') => bookOf(`<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>${rows}</sheetData>${merged}</worksheet>`, ['<t>Milestone</t>', '<t>Due</t>', '<t>Alpha</t>', '<t>Beta</t>', '<t>Gamma</t>']);
    const cells = (row: number, text: number, due: string) => `<row r="${row}"><c r="A${row}" t="s"><v>${text}</v></c>${due}</row>`;
    // 46407 is 2027-01-20, 46419 is 2027-02-01. The look 3 shows a month and a year, and 4 is the one Excel gives to "Feb 27" by itself.
    const read = async (file: Uint8Array<ArrayBuffer>) => cardsOf(await readBook(file), 'x').milestones?.list.map((m) => [m.title, m.due, m.typed]);
    expect(await read(milestones(cells(2, 2, `<c r="B2" s="1">${day(46407)}</c>`) + cells(3, 3, '<c r="B3" s="1"/>') + '<row r="4"><c r="C4"><v>3</v></c></row>' + cells(5, 4, ''), '<mergeCells count="1"><mergeCell ref="B2:B4"/></mergeCells>'))).toEqual([['Alpha', '2027-01-20', '2027-01-20'], ['Beta', '2027-01-20', '2027-01-20'], ['Gamma', null, '']]);
    expect(await read(milestones(cells(2, 2, `<c r="B2" s="3">${day(46419)}</c>`) + cells(3, 3, `<c r="B3" s="4">${day(46419)}</c>`) + cells(4, 4, `<c r="B4" s="3">${day(46407)}</c>`)))).toEqual([['Alpha', null, '2027-02'], ['Beta', null, '2027-02'], ['Gamma', '2027-01-20', '2027-01-20']]);
    expect(await read(milestones(cells(2, 2, '<c r="B2" s="1" t="d"><v>2027-01-20T00:00:00</v></c>')))).toEqual([['Alpha', '2027-01-20', '2027-01-20']]);
    // The tasks under one merged milestone are all of it, also after a cell that is merged down to the end of the sheet.
    const tasks = bookOf(`<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>${[2, 3, 4].map((r) => `<row r="${r}">${r === 2 ? '<c r="A2" t="s"><v>2</v></c>' : ''}<c r="B${r}" t="s"><v>${r + 1}</v></c></row>`).join('')}</sheetData><mergeCells><mergeCell ref="oops"/><mergeCell ref="B1:B1048576"/><mergeCell ref="A2:A3"/></mergeCells></worksheet>`, ['<t>Milestone</t>', '<t>Task</t>', '<t>Alpha</t>', '<t>One</t>', '<t>Two</t>', '<t>Three</t>']);
    expect(cardsOf(await readBook(tasks), 'x').cards.map((c) => [c.fields.title, c.milestone?.name])).toEqual([['One', 'Alpha'], ['Two', 'Alpha'], ['Three', undefined]]);
    const month = cardsOf(await readBook(milestones(cells(2, 2, `<c r="B2" s="3">${day(46419)}</c>`))), 'x');
    expect(words(month, bring(emptyBoard(), month))).toEqual(['Sheet "My & plan", row 2, "Due": There is a month only. Name the day.']);
  });

  it('a table of tasks with a deadline of their own is no plan, and a milestone counted by a formula is read', () => {
    const cell = (text: string, counted = false) => ({ text, counted });
    const sheet = { name: 'Work', rows: [['Task', 'Milestone', 'Deadline'], ['One', 'Alpha', '2027-01-15']].map((r, i) => ({ n: i + 1, level: 0, cells: new Map(r.map((text, k) => [k, cell(text, i === 1 && k === 1)])) })) };
    const file = cardsOf([sheet], 'x');
    expect([file.milestones, file.cards.map((c) => c.milestone?.name)]).toEqual([null, ['Alpha']]);
  });

  it('a day counted by a formula goes into the description, and a sum does not', () => {
    const rows = [['Task', 'Start', 'Finish', 'Days'], ['One', '2027-01-11', '=2027-01-25', '=14']];
    const sheet = { name: 'Work', rows: rows.map((r, i) => ({ n: i + 1, level: 0, cells: new Map(r.map((text, k) => [k, { text: text.replace('=', ''), counted: text.startsWith('=') }])) })) };
    expect(cardsOf([sheet], 'x').cards[0]?.fields.record).toBe('**From the file.**\n- Start: 2027-01-11\n- Finish: 2027-01-25');
  });

  it('on a board without milestones the table does not speak of them', () => {
    const b = emptyBoard();
    createCard(b, { title: 'One' }, NOW, HUMAN);
    expect(cardsTable(b.cards).columns.map((c) => c.id)).not.toContain('milestone');
    expect(cardsTable(b.cards, [add(b, 'Alpha', '2027-01-15')]).columns.map((c) => c.id)).toContain('milestone');
  });

  it('can begin with the dates alone', async () => {
    const file = await filled([], [['Alpha', '2027-01-15']]);
    expect([file.cards, file.milestones?.list.length]).toEqual([[], 1]);
    const b = emptyBoard();
    load(b, bring(b, file));
    expect([b.timeline?.milestones.length, b.cards.length]).toEqual([1, 0]);
    // A book of dates that has no table of tasks at all.
    const alone = cardsOf(await readBook(await xlsxOfTables([milestonesTable(b.timeline?.milestones ?? [])])), 'x');
    expect([alone.cards, alone.milestones?.list.map((m) => m.title)]).toEqual([[], ['Alpha']]);
    await expect(filled([], [])).rejects.toThrow('no tasks');
  });

  it('says every mistake by the sheet, the row and the column', async () => {
    const b = emptyBoard();
    const file = await filled(
      [['One', 'Alhpa'], ['x'.repeat(201)], ['Three', 'Alpha'], ['Four', undefined, { section: 'y'.repeat(41) }]],
      [['Alpha', '2027-01-15'], ['Beta', 'end of May'], ['Gamma', ''], ['', '2027-01-15'], ['Old', '2026-12-19'], ['alpha', '2027-02-15'], ['Far', '2047-01-15'], ['05/06', '03/04/2027'], ['z'.repeat(101), '2027-01-15'], ['ALPHA', '2027-03-15']],
    );
    const plan = bring(b, file);
    expect(words(file, plan)).toEqual([
      'Sheet "Milestones", row 3, "By what day": "end of May" is not a date. Write it like this: 2027-01-15.',
      'Sheet "Milestones", row 4, "By what day": There is no day.',
      'Sheet "Milestones", row 5, "What will be ready": Say what will be ready.',
      'Sheet "Milestones", row 6, "By what day": This day has passed. Choose today or later.',
      'Sheet "Milestones", row 7, "What will be ready": The same milestone is in row 2.',
      'Sheet "Milestones", row 8, "By what day": This is more than 10 years from today. Check the year.',
      'Sheet "Milestones", row 9, "By what day": "03/04/2027" is not a date. Write it like this: 2027-01-15.',
      expect.stringMatching(/^Sheet "Milestones", row 10, "What will be ready": .*100/),
      'Sheet "Milestones", row 11, "What will be ready": The same milestone is in row 2.',
      'Sheet "Tasks", row 2, "Milestone": "Alhpa" is neither on the sheet "Milestones" nor among the open milestones of the board.',
      expect.stringMatching(/^Sheet "Tasks", row 3, "What to do": .*200/),
      expect.stringMatching(/^Sheet "Tasks", row 5, "Section": .*40/),
    ]);
    // What a card names is on the sheet, only with a mistake: there is one thing to put right and not two.
    const beta = await filled([['One', 'Beta']], [['Beta', 'end of May']]);
    expect(words(beta, bring(b, beta))).toHaveLength(1);
    // Without the ticks of these rows nothing is in the way, and the rest comes.
    const rest = bring(b, file, { cards: [4], dates: [2] });
    expect(rest.mistakes).toEqual([]);
    load(b, rest);
    expect([b.timeline?.milestones.map((m) => m.title), b.cards.map((c) => [c.title, c.milestone])]).toEqual([['Alpha'], [['Three', 'M-1']]]);
    setLangResolver(() => 'ru');
    expect(mistakeWords({ ...file, sheet: 'План', heads: new Map([['milestone', 'Веха']]) }, { on: 'cards', row: 7, field: 'milestone', why: 'Нет такой.' })).toBe('Лист "План", строка 7, "Веха": Нет такой.');
    expect(mistakeWords(file, { on: 'milestones', row: 2, field: undefined, why: 'Много.' })).toBe('Лист "Milestones", строка 2: Много.');
  });

  it('a card whose milestone is not ticked comes without it and says so', async () => {
    const b = emptyBoard();
    const file = await filled([['One', 'Alpha', { record: 'About it' }]], [['Alpha', '2027-01-15']]);
    const plan = bring(b, file, { dates: [] });
    expect([plan.dates, plan.mistakes, plan.steps.get(2)?.why]).toEqual([[], [], 'Without the milestone "Alpha": it is not added.']);
    expect(plan.send).toEqual([expect.objectContaining({ title: 'One', record: 'About it\n\n**From the file.**\n- Milestone: Alpha' })]);
    expect(plan.send[0]).not.toHaveProperty('milestone');
  });

  it('a file with no sheet of dates comes as before: a name nobody knows goes to the description, and is no mistake', async () => {
    const b = emptyBoard();
    const own = add(b, 'Alpha', '2027-01-15');
    const [tasks] = blankTables();
    if (!tasks) throw new Error('no tasks');
    const row = (over: Record<string, string>) => tasks.columns.map((c) => over[c.id] ?? null);
    const file = cardsOf(await readBook(await xlsxOfTables([{ ...tasks, rows: [row({ title: 'One', milestone: 'Release 2' }), row({ title: 'Two', milestone: 'ALPHA' })] }])), 'x');
    expect(file.milestones).toBeNull();
    const plan = bring(b, file);
    expect([plan.dates, plan.mistakes]).toEqual([[], []]);
    expect(plan.steps.get(2)?.why).toBe('The board has no open milestone "Release 2": the name goes to the description.');
    expect(plan.send).toEqual([expect.objectContaining({ record: '**From the file.**\n- Milestone: Release 2' }), expect.objectContaining({ milestone: own.id })]);
    // Nothing comes into one that is over.
    act(b, { do: 'cancel', id: own.id, reason: 'Too dear' });
    const late = bring(b, file);
    expect([late.steps.get(3)?.id, late.steps.get(3)?.why, late.steps.get(3)?.milestone]).toEqual(['K-002', 'The board has no open milestone "ALPHA": the name goes to the description.', undefined]);
  });

  it('a repair from a table without the column of milestones comes where the broken card is; an empty cell says it does not', async () => {
    const b = emptyBoard();
    const own = add(b, 'Alpha', '2027-01-15');
    createCard(b, { title: 'Broken', milestone: own.id }, NOW, HUMAN);
    const [tasks] = blankTables();
    if (!tasks) throw new Error('no tasks');
    const read = async (columns: typeof tasks.columns) => {
      const number = { id: 'number', title: 'No.', kind: 'text' as const };
      const all = [number, ...columns];
      const row = (over: Record<string, string>) => all.map((c) => over[c.id] ?? null);
      return cardsOf(await readBook(await xlsxOfTables([{ ...tasks, columns: all, rows: [row({ number: 'K-001', title: 'Broken' }), row({ title: 'Repair', fixes: 'K-001' })] }])), 'x');
    };
    const fixes = { id: 'fixes', title: 'Fixes', kind: 'text' as const };
    for (const [with_, into] of [[true, undefined], [false, 'Alpha']] as const) {
      const file = await read([...tasks.columns.filter((c) => with_ || c.id !== 'milestone'), fixes]);
      const plan = bring(b, file, { cards: [3] });
      expect(plan.send.map((c) => [c.title, c.fixes]), String(with_)).toEqual([['Repair', 'K-001']]);
      expect(plan.steps.get(3)?.milestone, String(with_)).toBe(into);
      const copy = structuredClone(b);
      load(copy, plan);
      expect(copy.cards.at(-1)?.milestone, String(with_)).toBe(into && own.id);
    }
  });

  it('a day is taken when there is no doubt which one it is', () => {
    expect(['2027-01-15', '15.01.2027', '5.1.2027', '29.02.2028'].map(dayIn)).toEqual(['2027-01-15', '2027-01-15', '2027-01-05', '2028-02-29']);
    for (const no of ['', '15.01.27', '01/02/2027', '31.02.2027', '2027-1-5', '15 January', '15.01.2027 10:00']) expect(dayIn(no), no).toBeNull();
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

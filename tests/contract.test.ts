// The data contract: what the board writes passes the JSON Schema from docs/, so the schema and the code stay in step. What it says of the timeline in
// words is held to the code too, in both languages.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { CAUSES, LIMITS, createCard, emptyBoard, moveCard, shelveCard, updateCard, upgradeBoard, validateBoard } from '../src/domain/board';
import type { Board } from '../src/domain/board';
import { TIMELINE_ACTS, changeTimeline } from '../src/domain/timeline';
import type { TimelineChange } from '../src/domain/timeline';
import { AGENT, HUMAN } from './helpers';

const schema = JSON.parse(readFileSync(resolve(__dirname, '../docs/board.schema.json'), 'utf8'));
const validate = new Ajv2020({ allErrors: true, strict: false }).compile(schema);
const NOW = '2026-10-20T12:00:00+03:00';

describe('docs/board.schema.json', () => {
  it('a board with every place filled and a journal passes the schema', () => {
    const b = emptyBoard();
    createCard(b, { title: 'First', criteria: [{ text: 'ok', done: true }], record: '**What it is.** x\n\n```commit\nfeat: K-001 x\n```', source: { system: 'jira', ref: 'ABC-1' } }, NOW, HUMAN);
    createCard(b, { title: 'Second', criteria: ['ok'], estimate_tokens: 40_000_000 }, NOW);
    createCard(b, { title: 'Third' }, NOW);
    moveCard(b, 'K-001', 'verify', null, NOW, HUMAN);
    moveCard(b, 'K-001', 'release', null, NOW, HUMAN);
    shelveCard(b, 'K-001', 'archive', null, NOW, HUMAN);
    createCard(b, { title: 'Fourth', criteria: [{ text: 'ok', done: true, result: '3 of 3' }, { text: 'fast', done: true, result: '0.2 s' }], fixes: 'K-001' }, NOW, { ...AGENT, name: 'Codex' });
    moveCard(b, 'K-004', 'verify', null, NOW, { ...AGENT, own_decisions: ['Search by name only, not by price'] });
    moveCard(b, 'K-004', 'release', null, NOW, HUMAN).history.at(-1)!.word = 'Accepted'; // as agents could leave it before 0.10.0
    expect(updateCard(b, 'K-004', { criteria: [{ text: 'ok', done: true }] }, NOW, HUMAN).former_criteria).toEqual([{ text: 'fast', result: '0.2 s', at: NOW }]);
    const forecast = { at: NOW, basis: 'track' as const, track: 'small' as const, cards: 4, tokens: { about: 20_000_000, low: 10_000_000, high: 30_000_000 }, usd: null };
    moveCard(b, 'K-002', 'build', null, NOW, { ...HUMAN, forecast: () => forecast });
    expect(b.cards.find((c) => c.id === 'K-002')?.forecast).toEqual(forecast);
    shelveCard(b, 'K-002', 'trash', 'duplicate', NOW, HUMAN);
    const ok = validate(JSON.parse(JSON.stringify(b)));
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it('a schema 1 file passes the schema after the upgrade', () => {
    const v1 = { schema: 1, version: 3, next_number: 2, wip: { plan: 3, build: 3 }, cards: [] as unknown[] };
    const b1 = emptyBoard();
    const c = createCard(b1, { title: 'x' }, NOW) as unknown as Record<string, unknown>;
    for (const key of ['state', 'next', 'section', 'record', 'source']) delete c[key];
    v1.cards.push(c);
    expect(validate(upgradeBoard(v1))).toBe(true);
  });

  it('the schema catches what the board catches', () => {
    const b = emptyBoard();
    createCard(b, { title: 'x' }, NOW);
    const broken = JSON.parse(JSON.stringify(b));
    broken.cards[0].stage = 'done';
    broken.cards[0].forecast = { at: NOW, basis: 'a guess' };
    broken.cards[0].former_criteria = [{ text: 'fast' }];
    broken.trash.push({ ...b.cards[0], id: 'K-009', shelf: { at: NOW, from: 'inbox', reason: '' } });
    expect(validate(broken)).toBe(false);
    const paths = (validate.errors ?? []).map((e) => e.instancePath);
    expect(paths).toContain('/cards/0/stage');
    expect(paths).toContain('/cards/0/forecast/basis');
    expect(paths).toContain('/cards/0/former_criteria/0');
    expect(validateBoard(broken).join()).toContain('former_criteria must be a list');
    expect(paths.some((p) => p.startsWith('/trash/0/shelf'))).toBe(true);
  });
});

describe('the timeline in the contract', () => {
  const read = (path: string) => readFileSync(resolve(__dirname, '..', path), 'utf8').replace(/\r\n/g, '\n');
  /** The section of the contract, from its heading to the end of the file: it is the last one. */
  const said = (file: string) => read(file).split(/^## 13\. /m)[1] ?? '';
  const CONTRACTS = ['docs/DATA-CONTRACT.md', 'docs/ru/DATA-CONTRACT.md'];
  const DAY = '2027-02-01T12:00:00+03:00';
  const act = (b: Board, change: TimelineChange) => changeTimeline(b, change, DAY, HUMAN);

  /** Every field of it filled in, by the commands themselves. */
  function filled(): Board {
    const b = emptyBoard();
    for (const title of ['First', 'Second', 'Third']) createCard(b, { title }, DAY);
    act(b, { do: 'add', title: 'Reached', due: '2027-02-10', cards: ['K-001'] });
    act(b, { do: 'add', title: 'Pinned', due: '2027-03-10', pinned: true, cards: ['K-002'] });
    act(b, { do: 'add', title: 'Cancelled', due: '2027-04-10' });
    for (const c of b.cards.filter((x) => x.id === 'K-001')) c.stage = 'release';
    act(b, { do: 'shift', moves: [{ id: 'M-2', from: '2027-03-10', to: '2027-03-24' }, { id: 'M-3', from: '2027-04-10', to: '2027-04-24' }], cause: 'other', reason: 'The office was flooded', day: '2027-01-30' });
    act(b, { do: 'plan', cards: [{ id: 'K-002', from: '2027-02-08', to: '2027-02-12' }] });
    act(b, { do: 'reach', id: 'M-1' });
    act(b, { do: 'cancel', id: 'M-3', reason: 'Nobody asked for it' });
    act(b, { do: 'pause', from: '2027-01-04', to: '2027-01-10', reason: 'Holidays' });
    act(b, { do: 'pause', reason: 'Waiting for the bank' });
    act(b, { do: 'cancel_project', reason: 'The shop is sold' });
    b.timeline!.milestones[1].shifts[0].by = 'Anna'; // as a board with several people writes it
    return b;
  }

  it('passes the schema when it is just begun, and with every field filled in', () => {
    const begun = emptyBoard();
    act(begun, { do: 'add', title: 'Pilot', due: '2027-03-10' });
    expect(validate(JSON.parse(JSON.stringify(begun)))).toBe(true);
    const file = JSON.parse(JSON.stringify(filled()));
    expect(validateBoard(file)).toEqual([]);
    validate(file);
    expect(validate.errors ?? []).toEqual([]);
    expect(file.cards[1].planned).toEqual({ from: '2027-02-08', to: '2027-02-12' });
    const all = JSON.stringify(file.timeline);
    for (const field of ['pinned', 'reached', 'cancelled', 'cause', 'reason', 'day', 'with', 'by', 'to']) expect(all, field).toContain(`"${field}":`);
  });

  it('the schema catches what the board catches in it', () => {
    const broken = JSON.parse(JSON.stringify(filled()));
    const { milestones, pauses } = broken.timeline;
    broken.cards[2].milestone = 'second';
    delete milestones[0].shifts;
    milestones[1].due = 'in March';
    milestones[1].pinned.cards = -1;
    delete milestones[2].cancelled.reason;
    pauses[0].from = 4;
    milestones[1].shifts[0].day = 'on Monday';
    broken.cards[1].planned = { from: '2027-02-08' };
    expect(validateBoard(broken).join('; ')).toMatch(/planned.*milestone.*milestones\[0\].*milestones\[1\].*milestones\[2\].*pauses/);
    validate(broken);
    const paths = (validate.errors ?? []).map((e) => e.instancePath);
    for (const path of ['/cards/1/planned', '/timeline/milestones/1/shifts/0/day', '/cards/2/milestone', '/timeline/milestones/0', '/timeline/milestones/1/due', '/timeline/milestones/1/pinned/cards', '/timeline/milestones/2/cancelled', '/timeline/pauses/0/from']) expect(paths).toContain(path);
  });

  it('has the same limits as the code', () => {
    const { timeline, milestone, shift, pause, ending } = schema.$defs;
    expect([timeline.properties.milestones.maxItems, milestone.properties.title.maxLength, milestone.properties.shifts.maxItems, timeline.properties.pauses.maxItems]).toEqual([LIMITS.milestonesKept, LIMITS.milestone, LIMITS.shifts, LIMITS.pauses]);
    expect([shift, pause, ending].map((x) => x.properties.reason.maxLength)).toEqual([LIMITS.reason, LIMITS.reason, LIMITS.reason]);
    const lists = { Milestone: LIMITS.milestonesKept, Pause: LIMITS.pauses, Shift: LIMITS.shifts };
    for (const file of CONTRACTS) {
      for (const [list, n] of Object.entries(lists)) expect(said(file), `${file}: ${list}`).toMatch(new RegExp(`\`${list}\\[\\]\`, (up to|до) ${n} \\|`));
      for (const n of [` 1-${LIMITS.milestone} |`, ` ${LIMITS.reason} `, ` ${LIMITS.yearsAhead} `, ` ${LIMITS.milestones} `]) expect(said(file), `${file}: ${n}`).toContain(n);
    }
  });

  it.each(CONTRACTS)('%s names every act, every cause and every refusal', (file) => {
    const text = said(file);
    for (const x of TIMELINE_ACTS) expect(text, x).toMatch(new RegExp(`^\\| \`${x}\` \\|`, 'm'));
    for (const { id } of CAUSES) expect(text, id).toMatch(new RegExp(`^\\| \`${id}\` \\|`, 'm'));
    const codes = [...read('src/domain/timeline.ts').matchAll(/new Refusal\(\s*'([a-z_]+)'/g)].map((m) => m[1]);
    expect(codes.length).toBeGreaterThan(20);
    const table = read(file).split('\n').filter((l) => /^\| [45]\d\d \|/.test(l)).join('\n');
    for (const code of new Set(codes)) {
      expect(text, code).toContain(`\`${code}\``);
      if (!code.startsWith('invalid_')) expect(table, code).toContain(`\`${code}\``);
    }
    expect(table).toContain('`work_stopped`');
  });

  it('its examples are carried out as they stand, in both languages alike', () => {
    const examples = CONTRACTS.map((file) => (/^```json\n([\s\S]*?)\n```$/m.exec(said(file))?.[1] ?? '').split('\n').map((l) => JSON.parse(l) as TimelineChange));
    for (const lines of examples) {
      const b = emptyBoard();
      for (let i = 0; i < 21; i++) createCard(b, { title: `Card ${i + 1}` }, DAY);
      for (const c of b.cards) if (['K-012', 'K-015'].includes(c.id)) c.stage = 'release';
      for (const line of lines) act(b, line);
      expect(b.timeline).toMatchObject({ milestones: [{ due: '2027-03-26', pinned: { first: '2027-03-12', cards: 2 }, reached: {} }, { due: '2027-04-29' }], pauses: [] });
      expect(b.cards.find((c) => c.id === 'K-021')?.milestone).toBe('M-2');
      expect(validateBoard(b)).toEqual([]);
    }
    const bare = (lines: TimelineChange[]) => JSON.stringify(lines, (k, v) => (k === 'title' || k === 'reason' ? '' : v));
    expect(bare(examples[1])).toBe(bare(examples[0]));
    expect(new Set(examples[0].map((x) => x.do)).size).toBeGreaterThan(5);
  });
});

// The data contract: what the board writes passes the JSON Schema from docs/, so the schema and the code stay in step.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import { describe, expect, it } from 'vitest';
import { createCard, emptyBoard, moveCard, setAcceptMode, shelveCard, upgradeBoard } from '../src/domain/board';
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
    setAcceptMode(b, 'word', HUMAN);
    createCard(b, { title: 'Fourth', criteria: [{ text: 'ok', done: true, result: '3 of 3' }, { text: 'fast', done: true, result: '0.2 s' }], fixes: 'K-001' }, NOW, { ...AGENT, name: 'Codex' });
    moveCard(b, 'K-004', 'verify', null, NOW, { ...AGENT, own_decisions: ['Search by name only, not by price'] });
    moveCard(b, 'K-004', 'release', null, NOW, { ...AGENT, word: 'Accepted' });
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
    broken.trash.push({ ...b.cards[0], id: 'K-009', shelf: { at: NOW, from: 'inbox', reason: '' } });
    expect(validate(broken)).toBe(false);
    const paths = (validate.errors ?? []).map((e) => e.instancePath);
    expect(paths).toContain('/cards/0/stage');
    expect(paths).toContain('/cards/0/forecast/basis');
    expect(paths.some((p) => p.startsWith('/trash/0/shelf'))).toBe(true);
  });
});

// The costs taken away as files: every format says what the page says, a spreadsheet gets numbers and dates and never a formula, and the open format
// of FinOps tools has every column its rules ask for.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 as crcOfNode } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { createCard, emptyBoard } from '../src/domain/board';
import { economicsReport, workOf, zeroTokens } from '../src/domain/economics';
import type { Billing, EconomicsConfig, HarnessId, Tokens, UsageLedger, UsagePart, UsageSession } from '../src/domain/economics';
import { bookOf, spendingOf } from '../src/domain/spending';
import { FOCUS_COLUMNS, developerOf, focusOf, focusRows } from '../src/export/focus';
import { csvOf, csvOfTable, fileName, jsonOf } from '../src/export/report';
import type { Report } from '../src/export/report';
import { crc32, letterOf, xlsxOf } from '../src/export/xlsx';
import { setLangResolver } from '../src/i18n';
import { myReport } from '../src/kanban/myReport';
// @ts-expect-error a script without types
import { xlsxLines, xlsxParts } from '../scripts/xlsx-text.mjs';

const PRICE = { input: 3, cache_write_5m: 3.75, cache_write_1h: 6, cache_read: 0.3, output: 15 };
const CONFIG: EconomicsConfig = { checked: '2026-12-01', models: { 'claude-x': { title: 'Claude X', source: 'test', ...PRICE } }, agents: [], billing_rules: [] };
const TOKENS: Tokens = { input: 200_000, cache_write_5m: 40_000, cache_write_1h: 10_000, cache_read: 1_000_000, output: 100_000 };
const COST = 0.6 + 0.15 + 0.06 + 0.3 + 1.5;
let n = 0;
const session = (card: string | null, day: string, billing: Billing, part: Partial<UsagePart> = {}, harness: HarnessId = 'claude-code'): UsageSession => ({
  key: `${harness}:${++n}`, harness, session: String(n), folder: 'x', started_at: `${day}T09:00:00+05:00`, ended_at: `${day}T10:00:00+05:00`, billing_hint: billing,
  parts: [{ card, model: 'claude-x', messages: 1, tokens: { ...zeroTokens(), ...TOKENS }, cost_usd: null, ...part }],
});
const ledger = (...sessions: UsageSession[]): UsageLedger => ({ schema: 1, updated_at: '2026-12-20T12:00:00+05:00', sessions });
const board = (...titles: string[]) => {
  const b = emptyBoard();
  for (const title of titles) createCard(b, { title, criteria: ['ok'] }, '2026-10-01T10:00:00+05:00');
  return b;
};

const PARTS = {
  shop: [board('=1+1', 'Второй; "экран"'), ledger(session('K-001', '2026-12-05', 'subscription'), session('K-002', '2026-12-06', 'api'), session(null, '2026-12-06', 'subscription'))],
  site: [board('Page'), ledger(session('K-001', '2026-12-19', 'api', { cost_usd: 5 }, 'opencode'), session('K-001', '2026-12-19', 'api', { model: 'own-model' }, 'opencode'))],
} as const;
const book = bookOf(Object.entries(PARTS).map(([name, [b, l]]) => economicsReport(name, b, l, CONFIG)), {
  today: '2026-12-20', unread: [], loose: [], subscriptions: [{ harness: 'claude-code', history: [{ since: '2026-12-01', value: 31 }] }],
});
const work = Object.entries(PARTS).flatMap(([project, [, l]]) => workOf(l, CONFIG, project).map((x) => ({ ...x, project })));
const now = spendingOf(book, { days: 30, project: null });
const taken = myReport(book, now, work, null);
const sum = (list: readonly (number | null | string)[]) => list.reduce<number>((a, b) => a + Number(b ?? 0), 0);

/** The file read back as a spreadsheet would read it. */
async function readBack(report: Report): Promise<{ parts: Map<string, string>; lines: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'kanban-xlsx-'));
  try {
    writeFileSync(join(dir, 'x.xlsx'), await xlsxOf(report, 'Summary'));
    return { parts: xlsxParts(join(dir, 'x.xlsx')), lines: xlsxLines(join(dir, 'x.xlsx')) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the report of my costs', () => {
  it('says what the page says, in every table', () => {
    const { report, lines } = taken;
    const of = (id: string) => report.summary.find((x) => x.id === id)?.value;
    expect(of('usd')).toBe(now.total.usd);
    expect(of('usd')).toBeCloseTo(3 * COST + 5, 9);
    expect(of('api')).toBeCloseTo(COST + 5, 9);
    // 20 of the 31 days of December have passed, at a dollar a day.
    expect(of('real')).toBeCloseTo(20 + COST + 5, 9);
    expect(sum(lines.map((x) => x.usd))).toBeCloseTo(now.total.usd, 9);
    expect(sum(lines.map((x) => x.real))).toBeCloseTo(now.money.real ?? 0, 9);
    for (const id of ['projects', 'models', 'programs', 'tasks', 'periods']) {
      const table = report.tables.find((x) => x.id === id);
      const at = table?.columns.findIndex((c) => c.id === 'usd') ?? -1;
      expect([id, Number(sum(table?.rows.map((r) => r[at] ?? null) ?? []).toFixed(6))]).toEqual([id, Number(now.total.usd.toFixed(6))]);
      expect(table?.total?.[at]).toBe(now.total.usd);
    }
    for (const x of [...report.tables, report.work]) for (const row of [...x.rows, ...(x.total ? [x.total] : [])]) expect([x.id, row.length]).toEqual([x.id, x.columns.length]);
  });
  it('one project takes its part of the subscription, and says so only when the price is known', () => {
    const shop = myReport(book, spendingOf(book, { days: 30, project: 'shop' }), work, 'shop');
    expect(shop.lines.every((x) => x.project === 'shop')).toBe(true);
    expect(shop.report.summary.find((x) => x.id === 'real')?.value).toBeCloseTo(20 + COST, 9);
    expect(shop.report.tables.map((x) => x.id)).toEqual(['models', 'programs', 'tasks', 'periods']);
    const unsaid = { ...book, subscriptions: [] };
    expect(myReport(unsaid, spendingOf(unsaid, { days: 30, project: 'shop' }), work, 'shop').report.summary.find((x) => x.id === 'real')?.value).toBeNull();
  });
  it('a model without a price has no cost, and its tokens are there', () => {
    expect(taken.lines.find((x) => x.model === 'own-model')).toMatchObject({ usd: null, real: null, price: null, tokens: TOKENS });
  });
});

describe('a table for a spreadsheet', () => {
  it('keeps the separators of the language, and a title is never a formula', () => {
    const lines = [['a', 'b'], ['=1+1', 1234.5], ['x; "y"', null], ['-2+3', -0.25]];
    expect(csvOf(lines, 'en-GB')).toBe('\uFEFFa,b\r\n\'=1+1,1234.5\r\n"x; ""y""",\r\n\'-2+3,-0.25\r\n');
    expect(csvOf(lines, 'ru-RU')).toBe('\uFEFFa;b\r\n\'=1+1;1234,5\r\n"x; ""y""";\r\n\'-2+3;-0,25\r\n');
  });
  it('has a line for a day of a model on a task', () => {
    const lines = csvOfTable(taken.report.work, 'en-GB').trimEnd().split('\r\n');
    expect(lines).toHaveLength(1 + taken.lines.length);
    expect(lines[0]).toMatch(/^\uFEFFDay,Project,Task,Title,Program,Model,Payment,All the work,In money,Tokens,/);
    expect(lines[1]).toBe(`2026-12-05,shop,K-001,'=1+1,Claude Code,Claude X,Estimate of work by subscription,${Number(COST.toFixed(6))},10,1350000,200000,50000,1000000,100000`);
  });
  it('a name of a file is one every system takes', () => {
    expect(fileName('onmyok', 'Мой проект: "a/b"', '2026-12-01')).toBe('onmyok-Мой-проект-a-b-2026-12-01');
    expect(fileName('..', '', 'x')).toBe('x');
  });
});

describe('a book of Excel', () => {
  it('is a zip every program reads, with a sheet for every table', async () => {
    const { parts, lines } = await readBack(taken.report);
    expect([...parts.keys()].filter((x) => x.startsWith('xl/worksheets/'))).toHaveLength(2 + taken.report.tables.length);
    expect(lines.join('\n')).toContain('Второй; "экран"');
    const bytes = new TextEncoder().encode('Расход, 123');
    expect(crc32(bytes)).toBe(crcOfNode(bytes));
    expect([0, 25, 26, 701, 702].map(letterOf)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });
  it('has numbers as numbers, days as days, and no formulas', async () => {
    const { parts } = await readBack(taken.report);
    const xml = [...parts].filter(([name]) => name.startsWith('xl/worksheets/')).map(([, x]) => x);
    const last = xml.at(-1) ?? '';
    expect(xml.join('')).not.toMatch(/<f>|<f /);
    expect(last).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1</t></is>');
    expect(last).toMatch(/<c r="A2" s="\d+"><v>46361<\/v><\/c>/); // 5 December 2026
    expect(last).toContain('<v>1350000</v>');
  });
  it('takes titles with signs of XML, broken halves of a letter, and names of sheets that are alike', async () => {
    const table = { id: 'x', title: 'A/B: [a very long name of a table]', columns: [{ id: 'a', title: '<a> & "b"', kind: 'text' as const }], rows: [['\u0000x\uD800y <&>'], ['ok 😀']] };
    const { parts } = await readBack({ ...taken.report, tables: [table, table], work: { ...table, title: 'Summary' } });
    const names = [...(parts.get('xl/workbook.xml') ?? '').matchAll(/<sheet name="([^"]*)"/g)].map((m) => m[1] ?? '');
    expect(new Set(names).size).toBe(4);
    expect(names.every((x) => x.length <= 31 && !/[[\]:*?/\\]/.test(x))).toBe(true);
    expect(parts.get('xl/worksheets/sheet2.xml')).toContain('>xy &lt;&amp;&gt;<');
    expect(parts.get('xl/worksheets/sheet2.xml')).toContain('ok 😀');
  });
});

describe('a file for a program', () => {
  it('has names that do not depend on the language', () => {
    const inEnglish = JSON.parse(jsonOf(taken.report));
    setLangResolver(() => 'ru');
    try {
      const { report } = myReport(book, now, work, null);
      const inRussian = JSON.parse(jsonOf(report));
      expect(report.title).toBe('Расходы на работу агентов');
      expect(Object.keys(inRussian)).toEqual(Object.keys(inEnglish));
      expect(Object.keys(inRussian.work[0])).toEqual(Object.keys(inEnglish.work[0]));
      expect(inRussian.summary).toEqual(inEnglish.summary);
    } finally {
      setLangResolver(() => 'en');
    }
    expect(inEnglish).toMatchObject({ schema: 1, currency: 'USD', from: '2026-11-21', to: '2026-12-20' });
    expect(inEnglish.projects[0]).toMatchObject({ name: 'shop', accepted: 0 });
  });
});

describe('FOCUS 1.5', () => {
  const rows = focusRows(taken.lines, taken.account);
  /** What has to be there and is never empty (CostAndUsage, version 1.5). */
  const NEVER_EMPTY = ['BilledCost', 'BillingAccountId', 'BillingCurrency', 'BillingPeriodEnd', 'BillingPeriodStart', 'ChargeCategory', 'ChargePeriodEnd', 'ChargePeriodStart', 'ContractedCost', 'EffectiveCost', 'InvoiceIssuerName', 'ListCost', 'ServiceCategory', 'ServiceName', 'ServiceProviderName'] as const;
  const MAY_BE_EMPTY = ['BillingAccountName', 'ChargeClass', 'ChargeDescription', 'HostProviderName', 'PricingQuantity', 'PricingUnit'];

  it('has every column the format wants', () => {
    expect(FOCUS_COLUMNS).toEqual(expect.arrayContaining([...NEVER_EMPTY, ...MAY_BE_EMPTY]));
    for (const row of rows) for (const id of NEVER_EMPTY) expect([id, row[id] === null || row[id] === '']).toEqual([id, false]);
    expect(FOCUS_COLUMNS.filter((x) => !/^(x_)?[A-Z][A-Za-z]+$/.test(x))).toEqual([]);
  });
  it('adds up to what the page says, and never to an invoice', () => {
    expect(sum(rows.map((x) => x.BilledCost))).toBe(0);
    expect(sum(rows.map((x) => x.ListCost))).toBeCloseTo(now.total.usd, 9);
    expect(sum(rows.map((x) => x.EffectiveCost))).toBeCloseTo(now.money.real ?? 0, 9);
    expect(sum(rows.map((x) => x.x_Tokens))).toBe(now.total.tokens);
  });
  it('a cost is a price by a quantity, for each kind of tokens', () => {
    for (const x of rows.filter((r) => r.SkuPriceId !== null)) {
      expect(x.ListCost).toBeCloseTo(Number(x.ListUnitPrice) * Number(x.PricingQuantity), 9);
      expect(x.ContractedCost).toBe(x.ListCost);
      expect(x.PricingUnit).toBe('1000000 Tokens');
    }
    const first = rows.slice(0, 5);
    expect(first.map((x) => [x.SkuMeter, x.ConsumedQuantity, Number(Number(x.ListUnitPrice).toFixed(9))])).toEqual([
      ['Input Tokens', 200_000, 3], ['Cache Write Input Tokens, 5 Minutes', 40_000, 3.75], ['Cache Write Input Tokens, 1 Hour', 10_000, 6], ['Cache Read Input Tokens', 1_000_000, 0.3], ['Output Tokens', 100_000, 15],
    ]);
    expect(JSON.parse(String(first[3]?.SkuPriceDetails))).toEqual({ ModelDeveloper: 'Anthropic', ModelId: 'claude-x', TokenDirection: 'Input', TokenCacheAction: 'Read' });
    expect(first[0]).toMatchObject({ BillingPeriodStart: '2026-12-01T00:00:00Z', BillingPeriodEnd: '2027-01-01T00:00:00Z', ChargePeriodStart: '2026-12-05T00:00:00Z', ChargePeriodEnd: '2026-12-06T00:00:00Z', SubAccountId: 'shop', x_Billing: 'Subscription' });
  });
  it('what has no price is empty and not zero, and its tokens are counted', () => {
    const x = rows.filter((r) => r.ServiceProviderName === 'Unknown');
    expect(x).toHaveLength(1);
    expect(x[0]).toMatchObject({ ListUnitPrice: null, SkuId: null, SkuPriceId: null, SkuPriceDetails: null, PricingQuantity: null, PricingUnit: null, ConsumedQuantity: null, ConsumedUnit: null, x_ListCostKnown: 'false', x_Tokens: 1_350_000 });
  });
  it('is a plain CSV: commas, points, and no words for what is absent', () => {
    const text = focusOf(taken.lines, taken.account);
    const [head, first] = text.split('\r\n');
    expect(head).toBe(FOCUS_COLUMNS.join(','));
    expect(first).toContain('"{""onmyok/project"":""shop"",""onmyok/task"":""K-001"",""onmyok/program"":""Claude Code""}"');
    expect(text).not.toMatch(/null|undefined|NaN|\de[+-]\d/);
    expect(text).not.toContain('1+1'); // The titles of tasks stay at home.
  });
  it('knows whose a model is by its name', () => {
    expect(['claude-opus-5-6', 'gpt-5.6-codex', 'openai/o3', 'google/gemini-3', 'deepseek-v4', 'my-own'].map(developerOf)).toEqual(['Anthropic', 'OpenAI', 'OpenAI', 'Google', 'DeepSeek', 'Unknown']);
  });
});

// The same work in the columns of FOCUS 1.5, the open format FinOps tools read (https://focus.finops.org). A line for each kind of tokens, because
// each has its own price. A pure module with no I/O and no clock.
//
// WHAT IT IS NOT. Nobody here sends invoices, so by the rules of the format `BilledCost` is zero: the invoice of the provider, loaded beside this file,
// is then not counted twice. The numbers are ours:
//   - ListCost, ContractedCost: tokens by the API prices of their day, also for work by subscription (its estimate);
//   - EffectiveCost: what it was in money: the same for what is paid by the token, a part of the price of the subscription for the rest.
// The format wants EffectiveCost to be equal to BilledCost where nothing covers the charge. With no invoice it cannot be, and x_CostSource says so.
import { TOKEN_KINDS, totalTokens } from '../domain/economics.ts';
import type { TokenKind } from '../domain/economics.ts';
import { word } from './report.ts';
import type { WorkLine } from './work.ts';

export const FOCUS_VERSION = '1.5';
export const FOCUS_COLUMNS = [
  'BilledCost', 'BillingAccountId', 'BillingAccountName', 'BillingCurrency', 'BillingPeriodEnd', 'BillingPeriodStart', 'ChargeCategory', 'ChargeClass', 'ChargeDescription', 'ChargeFrequency',
  'ChargePeriodEnd', 'ChargePeriodStart', 'ConsumedQuantity', 'ConsumedUnit', 'ContractedCost', 'ContractedUnitPrice', 'EffectiveCost', 'HostProviderName', 'InvoiceIssuerName', 'ListCost', 'ListUnitPrice',
  'PricingCategory', 'PricingQuantity', 'PricingUnit', 'ServiceCategory', 'ServiceName', 'ServiceProviderName', 'ServiceSubcategory', 'SkuId', 'SkuMeter', 'SkuPriceDetails', 'SkuPriceId',
  'SubAccountId', 'SubAccountName', 'SubAccountType', 'Tags', 'x_Billing', 'x_CostSource', 'x_EffectiveCostKnown', 'x_ListCostKnown', 'x_Tokens',
] as const;
type Id = (typeof FOCUS_COLUMNS)[number];
type Value = string | number | null;

/** Whose model it is, by its name. The name of the seller is not in the logs of the agents. */
const DEVELOPERS: ReadonlyArray<readonly [RegExp, string]> = [
  [/claude/, 'Anthropic'], [/gpt|codex|(^|\/)o\d/, 'OpenAI'], [/gemini|gemma/, 'Google'], [/deepseek/, 'DeepSeek'], [/qwen|qwq/, 'Alibaba Cloud'], [/glm/, 'Z.ai'], [/kimi|moonshot/, 'Moonshot AI'],
  [/grok/, 'xAI'], [/mistral|devstral|codestral|magistral/, 'Mistral AI'], [/llama/, 'Meta'], [/minimax/, 'MiniMax'], [/nemotron/, 'NVIDIA'],
];
export const developerOf = (model: string): string => DEVELOPERS.find(([re]) => re.test(model.toLowerCase()))?.[1] ?? 'Unknown';

const METERS: Readonly<Record<TokenKind, { readonly meter: string; readonly details: Readonly<Record<string, string>> }>> = {
  input: { meter: 'Input Tokens', details: { TokenDirection: 'Input', TokenCacheAction: 'Uncached' } },
  cache_write_5m: { meter: 'Cache Write Input Tokens, 5 Minutes', details: { TokenDirection: 'Input', TokenCacheAction: 'Write', x_CacheLifetime: '5 Minutes' } },
  cache_write_1h: { meter: 'Cache Write Input Tokens, 1 Hour', details: { TokenDirection: 'Input', TokenCacheAction: 'Write', x_CacheLifetime: '1 Hour' } },
  cache_read: { meter: 'Cache Read Input Tokens', details: { TokenDirection: 'Input', TokenCacheAction: 'Read' } },
  output: { meter: 'Output Tokens', details: { TokenDirection: 'Output' } },
};
const MILLION = 1_000_000;
/** Plain digits with a point: ten after it, or a small price of a small number of tokens would be lost. */
const number = (x: number): string => (Number.isInteger(x) ? String(x) : x.toFixed(10).replace(/\.?0+$/, ''));
const start = (day: string): string => `${day}T00:00:00Z`;
const plus = (day: string, n: number): string => new Date(Date.parse(start(day)) + n * 86_400_000).toISOString().slice(0, 10);
const nextMonth = (day: string): string => `${plus(`${day.slice(0, 7)}-28`, 4).slice(0, 7)}-01`;

interface Part {
  /** `null`: all the kinds together, because it is not known what each of them has cost. */
  readonly kind: TokenKind | null;
  readonly tokens: number;
  /** For a million; `null`: not known. */
  readonly unit: number | null;
}
function partsOf(x: WorkLine): Part[] {
  const all = totalTokens(x.tokens);
  const list = x.price === null ? 0 : TOKEN_KINDS.reduce((n, k) => n + x.tokens[k] * (x.price?.[k] ?? 0), 0) / MILLION;
  if (x.usd === null || (x.price === null && all === 0)) return [{ kind: null, tokens: all, unit: null }];
  if (x.price === null || list === 0) return [{ kind: null, tokens: all, unit: all > 0 ? (x.usd / all) * MILLION : 0 }];
  // A cost the program has written down itself is one number: it is divided the way the price would divide it.
  const each = x.usd / list;
  return TOKEN_KINDS.filter((k) => x.tokens[k] > 0).map((k) => ({ kind: k, tokens: x.tokens[k], unit: (x.price?.[k] ?? 0) * each }));
}

/** Whose file it is: an organisation, or this computer. */
export interface Account { readonly id: string; readonly name: string }
export function focusRows(lines: readonly WorkLine[], account: Account): Record<Id, Value>[] {
  return lines.flatMap((x) => {
    const developer = developerOf(x.model);
    const tags = Object.fromEntries(Object.entries({ project: x.project, team: x.team, task: x.task, person: x.person, program: x.program }).flatMap(([k, v]) => (v === null || v === '' ? [] : [[`onmyok/${k}`, v]])));
    return partsOf(x).map(({ kind, tokens, unit }): Record<Id, Value> => {
      const cost = unit === null ? 0 : (tokens * unit) / MILLION;
      const effective = x.billing === 'api' ? cost : x.real === null || !x.usd ? 0 : (cost * x.real) / x.usd;
      const sku = unit === null ? null : `${x.model}-${kind?.replaceAll('_', '-') ?? 'tokens'}`;
      const meter = kind === null ? { meter: 'Tokens', details: {} } : METERS[kind];
      return {
        BilledCost: 0, BillingAccountId: account.id, BillingAccountName: account.name, BillingCurrency: 'USD', BillingPeriodEnd: start(nextMonth(x.day)), BillingPeriodStart: start(`${x.day.slice(0, 7)}-01`),
        ChargeCategory: 'Usage', ChargeClass: null, ChargeDescription: `${meter.meter} of ${x.model_title}`, ChargeFrequency: 'Usage-Based', ChargePeriodEnd: start(plus(x.day, 1)), ChargePeriodStart: start(x.day),
        ConsumedQuantity: sku && tokens, ConsumedUnit: sku && 'Tokens', ContractedCost: cost, ContractedUnitPrice: unit, EffectiveCost: effective, HostProviderName: developer, InvoiceIssuerName: developer,
        ListCost: cost, ListUnitPrice: unit, PricingCategory: sku && 'Standard', PricingQuantity: sku && tokens / MILLION, PricingUnit: sku && '1000000 Tokens',
        ServiceCategory: 'AI and Machine Learning', ServiceName: x.program, ServiceProviderName: developer, ServiceSubcategory: 'Generative AI', SkuId: sku, SkuMeter: sku && meter.meter,
        SkuPriceDetails: sku && JSON.stringify({ ModelDeveloper: developer, ModelId: x.model, ...meter.details }), SkuPriceId: sku && `${sku}-list`,
        SubAccountId: x.project, SubAccountName: x.project, SubAccountType: 'Project', Tags: JSON.stringify(tags),
        x_Billing: x.billing === 'api' ? 'Tokens' : 'Subscription', x_CostSource: 'Estimated, not invoiced', x_EffectiveCostKnown: String(unit !== null && (x.billing === 'api' || x.real !== null)), x_ListCostKnown: String(unit !== null), x_Tokens: tokens,
      };
    });
  });
}
/** A CSV for programs: commas, points, nothing for what is absent. People open it in a spreadsheet too, so no name in it may begin like a formula. */
export function focusOf(lines: readonly WorkLine[], account: Account): string {
  const say = (x: Value): string => (x === null ? '' : typeof x === 'number' ? number(x) : word(x, ','));
  return `${[FOCUS_COLUMNS.join(','), ...focusRows(lines, account).map((row) => FOCUS_COLUMNS.map((id) => say(row[id])).join(','))].join('\r\n')}\r\n`;
}

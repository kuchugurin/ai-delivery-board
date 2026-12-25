// Card economics: what a task has cost and what it will cost, in tokens and dollars, depending on which agent does it.
// A pure module with no I/O and no clock: both the server (the API report) and the page import it.
//
// Where the numbers come from:
//   - ACTUAL: the project's usage ledger, `<project>/board/usage.json`. The collector (server/usage) writes it from the
//     logs of the agents on this computer: Claude Code, Codex, opencode. Session tokens go to the card the agent touched
//     through the board API (`/api/tenants/<project>/cards/K-NNN`). The rule is in server/usage/attribute.ts.
//   - PRICES AND BILLING: the board's `config/economics.json`: the price per 1M tokens by model, and the billing rules
//     (subscription or API). A subscription does not pay per token; for it the board shows the API price for comparison.
//     A session is counted at the price of the day it ended on: the board remembers what the prices were (server/prices.ts).
//   - FORECAST: the median of accepted cards on the same track; an estimate can also be set by hand (`estimate_tokens`).
//     When a card enters Build for the first time, the board writes its forecast on it, to be held against the actual spend.
//
// The file formats are snake_case, like the board: they are a contract with the projects (docs/DATA-CONTRACT.md §12).

import { locale, t } from '../i18n/index.ts';
import { ACCEPTED_STAGES, localIso } from './board.ts';
import { onDay } from './dated.ts';
import type { History } from './dated.ts';
import type { Board, Card, ForecastSpan, SavedForecast, ShelvedCard, TrackId } from './board.ts';

// ---------------------------------------------------------------------------------------------- tokens and prices

/** Token kinds. Anthropic has two cache write lifetimes, each with its own price. */
export const TOKEN_KINDS = ['input', 'cache_write_5m', 'cache_write_1h', 'cache_read', 'output'] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];
export type Tokens = Record<TokenKind, number>;

// Getters: the text is read in the language of whoever asks, not of the module load.
export const TOKEN_TITLES: Readonly<Record<TokenKind, string>> = {
  get input() { return t('input', 'вход'); },
  get cache_write_5m() { return t('cache write (5 min)', 'запись в кэш (5 мин)'); },
  get cache_write_1h() { return t('cache write (1 h)', 'запись в кэш (1 ч)'); },
  get cache_read() { return t('cache read', 'чтение из кэша'); },
  get output() { return t('output', 'выход'); },
};

export const zeroTokens = (): Tokens => ({ input: 0, cache_write_5m: 0, cache_write_1h: 0, cache_read: 0, output: 0 });
export const totalTokens = (t: Tokens): number => TOKEN_KINDS.reduce((s, k) => s + t[k], 0);
export function addTokens(into: Tokens, t: Tokens): Tokens {
  for (const k of TOKEN_KINDS) into[k] += t[k];
  return into;
}

/** The price of a model: dollars per 1M tokens of each kind. */
export type ModelPrice = Record<TokenKind, number> & {
  readonly title: string;
  /** Where the price comes from: the vendor's price list, a bill, "not checked". */
  readonly source: string;
};

export type Billing = 'subscription' | 'api';
/** `auto`: the log itself tells the billing (Codex has plan limits, opencode records the cost). */
export type BillingRuleValue = Billing | 'auto';

/** Harnesses: the agent programs whose logs the collector reads. */
export const HARNESSES = [
  { id: 'claude-code', title: 'Claude Code' },
  { id: 'codex', title: 'Codex' },
  { id: 'opencode', title: 'opencode' },
  // Not an agent: other programs whose requests went through a gateway to the models. Only on a server.
  { id: 'litellm', title: 'LiteLLM' },
] as const;
export type HarnessId = (typeof HARNESSES)[number]['id'];
export const harnessTitle = (id: string): string => HARNESSES.find((h) => h.id === id)?.title ?? id;

/** A connected agent: harness, model, billing. The forecast "what will it cost with this agent" is built on it. */
export interface AgentProfile {
  readonly id: string;
  readonly title: string;
  readonly harness: HarnessId;
  readonly model: string;
  readonly billing: Billing;
}

/**
 * A billing rule for a session. The first match decides. An absent condition matches anything. `model` is an exact name or
 * a prefix ending in an asterisk (`claude-*`). `from`/`to` are session start dates, inclusive, YYYY-MM-DD.
 */
export interface BillingRule {
  readonly harness?: HarnessId;
  readonly model?: string;
  readonly projects?: readonly string[];
  readonly from?: string;
  readonly to?: string;
  /** Only for a session whose log does not say it. The board makes such rules itself, from the prices of subscriptions; they are not in the file. */
  readonly unsaid?: true;
  readonly billing: BillingRuleValue;
}

export interface EconomicsConfig {
  /** When the prices were checked. */
  readonly checked: string;
  readonly models: Readonly<Record<string, ModelPrice>>;
  readonly agents: readonly AgentProfile[];
  readonly billing_rules: readonly BillingRule[];
  /** What the prices were and since when. Without it, and for a model it does not know, `models` holds for all the time. */
  readonly history?: Readonly<Record<string, History<Tokens>>>;
}
/** The price of a model on a day. */
export const priceOn = (config: Pick<EconomicsConfig, 'models' | 'history'>, model: string, day: string): Tokens | undefined => onDay(config.history?.[model], day)?.value ?? config.models[model];

/** The cost of tokens at the model's price. `null` when the model has no price: prices are never made up. */
export function priceTokens(t: Tokens, price: Tokens | undefined): number | null {
  if (!price) return null;
  return TOKEN_KINDS.reduce((s, k) => s + (t[k] * price[k]) / 1_000_000, 0);
}

// ---------------------------------------------------------------------------------------------- usage ledger

/** Part of a session: the tokens of one model that went to one card (`null` means work outside cards). */
export interface UsagePart {
  readonly card: string | null;
  readonly model: string;
  readonly messages: number;
  readonly tokens: Tokens;
  /** The cost recorded by the harness itself (opencode). `null`: not recorded, so it is computed from the price list. */
  readonly cost_usd: number | null;
  /** How many times the card had been sent back before this work (isReturn in board.ts). Absent: not once, as far as is known. */
  readonly returned?: number;
}

export interface UsageSession {
  /** `<harness>:<session id>`: collecting again replaces the session by this key instead of adding it twice. */
  readonly key: string;
  readonly harness: HarnessId;
  readonly session: string;
  /** The folder where the agent worked, relative to the projects root ("shop", "shop-front"). */
  readonly folder: string;
  readonly started_at: string;
  readonly ended_at: string;
  /** What the log itself says about billing; the `auto` rule uses it. */
  readonly billing_hint: Billing | null;
  readonly parts: UsagePart[];
}

export interface UsageLedger {
  readonly schema: 1;
  readonly updated_at: string;
  /** Newest first. */
  readonly sessions: UsageSession[];
}

export const USAGE_FILE = 'board/usage.json';
export const emptyLedger = (): UsageLedger => ({ schema: 1, updated_at: '', sessions: [] });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const isTokens = (v: unknown): v is Tokens => isObj(v) && TOKEN_KINDS.every((k) => isNum(v[k]));
const isHarness = (v: unknown): v is HarnessId => HARNESSES.some((h) => h.id === v);
const isBilling = (v: unknown): v is Billing => v === 'subscription' || v === 'api';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Problems of the usage ledger. An empty list means it can be read. */
export function validateLedger(raw: unknown): string[] {
  if (!isObj(raw)) return ['the file root is not an object'];
  const p: string[] = [];
  if (raw.schema !== 1) p.push('schema must be 1');
  if (typeof raw.updated_at !== 'string') p.push('updated_at must be a string');
  if (!Array.isArray(raw.sessions)) return [...p, 'sessions must be a list'];
  raw.sessions.forEach((s: unknown, i: number) => {
    const at = `sessions[${i}]`;
    if (!isObj(s)) return void p.push(`${at} is not an object`);
    if (typeof s.key !== 'string' || typeof s.session !== 'string' || typeof s.folder !== 'string') p.push(`${at}: key, session and folder must be strings`);
    if (!isHarness(s.harness)) p.push(`${at}.harness must be one of ${HARNESSES.map((h) => h.id).join(', ')}`);
    if (typeof s.started_at !== 'string' || typeof s.ended_at !== 'string') p.push(`${at}: started_at and ended_at must be strings`);
    if (s.billing_hint !== null && !isBilling(s.billing_hint)) p.push(`${at}.billing_hint must be subscription, api or null`);
    if (!Array.isArray(s.parts)) return void p.push(`${at}.parts must be a list`);
    s.parts.forEach((x: unknown, j: number) => {
      if (
        !isObj(x) ||
        (x.card !== null && typeof x.card !== 'string') ||
        typeof x.model !== 'string' ||
        !isNum(x.messages) ||
        !isTokens(x.tokens) ||
        (x.cost_usd !== null && !isNum(x.cost_usd)) ||
        (x.returned !== undefined && !(Number.isInteger(x.returned) && isNum(x.returned)))
      ) {
        p.push(`${at}.parts[${j}] must be {card, model, messages, tokens, cost_usd, returned?}`);
      }
    });
  });
  return p.length > 20 ? [...p.slice(0, 20), '…'] : p;
}

/** Problems of the economics config. An empty list means it can be read. */
export function validateConfig(raw: unknown): string[] {
  if (!isObj(raw)) return ['the file root is not an object'];
  const p: string[] = [];
  if (typeof raw.checked !== 'string') p.push('checked must be a string with the date the prices were checked');
  if (!isObj(raw.models)) p.push('models must be an object of model → price');
  else {
    for (const [id, m] of Object.entries(raw.models)) {
      if (!isObj(m) || !TOKEN_KINDS.every((k) => isNum(m[k])) || typeof m.title !== 'string' || typeof m.source !== 'string') {
        p.push(`models.${id} must be {title, source, ${TOKEN_KINDS.join(', ')}} with prices as numbers >= 0`);
      }
    }
  }
  if (!Array.isArray(raw.agents)) p.push('agents must be a list');
  else {
    const ids = new Set<string>();
    raw.agents.forEach((a: unknown, i: number) => {
      if (!isObj(a) || typeof a.id !== 'string' || typeof a.title !== 'string' || !isHarness(a.harness) || typeof a.model !== 'string' || !isBilling(a.billing)) {
        p.push(`agents[${i}] must be {id, title, harness, model, billing: subscription | api}`);
      } else if (ids.has(a.id)) p.push(`agents[${i}].id ${a.id} is repeated`);
      else ids.add(a.id);
    });
  }
  if (!Array.isArray(raw.billing_rules)) p.push('billing_rules must be a list');
  else {
    raw.billing_rules.forEach((r: unknown, i: number) => {
      const at = `billing_rules[${i}]`;
      if (!isObj(r) || !(isBilling(r.billing) || r.billing === 'auto')) return void p.push(`${at}.billing must be subscription, api or auto`);
      if (r.harness !== undefined && !isHarness(r.harness)) p.push(`${at}.harness must be one of ${HARNESSES.map((h) => h.id).join(', ')}`);
      if (r.model !== undefined && typeof r.model !== 'string') p.push(`${at}.model must be a string`);
      if (r.projects !== undefined && !(Array.isArray(r.projects) && r.projects.every((x) => typeof x === 'string'))) p.push(`${at}.projects must be a list of names`);
      for (const k of ['from', 'to'] as const) if (r[k] !== undefined && !(typeof r[k] === 'string' && DATE_RE.test(r[k] as string))) p.push(`${at}.${k} must be YYYY-MM-DD`);
    });
  }
  return p;
}

// ---------------------------------------------------------------------------------------------- billing

const modelMatches = (pattern: string, model: string) => (pattern.endsWith('*') ? model.startsWith(pattern.slice(0, -1)) : pattern === model);

/** How a session of this model in this project is paid. The `auto` rule takes the log's hint; without one, API. */
export function resolveBilling(rules: readonly BillingRule[], session: Pick<UsageSession, 'harness' | 'started_at' | 'billing_hint'>, model: string, tenant: string): Billing {
  const day = dayOf(session.started_at);
  const rule = rules.find(
    (r) =>
      (r.harness === undefined || r.harness === session.harness) &&
      (r.model === undefined || modelMatches(r.model, model)) &&
      (r.projects === undefined || r.projects.includes(tenant)) &&
      (r.from === undefined || day >= r.from) &&
      (r.to === undefined || day <= r.to) &&
      (r.unsaid === undefined || session.billing_hint === null),
  );
  const value = rule?.billing ?? 'auto';
  return value === 'auto' ? (session.billing_hint ?? 'api') : value;
}

/**
 * Who writes down what a subscription costs says that the program is paid by it, from that day and while the price is not 0. That is said before the
 * general rule of the file about this program, and after its rules about a project, a model or a time: those know better.
 */
export function withSubscriptions(rules: readonly BillingRule[], subscriptions: readonly { readonly harness: HarnessId; readonly history: History<number> }[]): BillingRule[] {
  const isGeneral = (r: BillingRule, harness: HarnessId) => (r.harness === undefined || r.harness === harness) && [r.model, r.projects, r.from, r.to].every((x) => x === undefined);
  return subscriptions.reduce<BillingRule[]>((list, { harness, history }) => {
    const said = history.flatMap(({ since, value }, i): BillingRule[] => {
      const next = history[i - 1]?.since;
      const to = next === undefined ? {} : { to: new Date(Date.parse(`${next}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10) };
      return value > 0 ? [{ harness, ...(since === '' ? {} : { from: since }), ...to, unsaid: true, billing: 'subscription' }] : [];
    });
    const at = list.findIndex((r) => isGeneral(r, harness));
    return at < 0 ? [...list, ...said] : [...list.slice(0, at), ...said, ...list.slice(at)];
  }, [...rules]);
}

// ---------------------------------------------------------------------------------------------- summary

/** The spend of one model in one harness with one billing. */
export interface SpendLine {
  readonly harness: HarnessId;
  readonly model: string;
  readonly billing: Billing;
  readonly sessions: number;
  readonly messages: number;
  readonly tokens: Tokens;
  /** The API price: the cost recorded by the harness, or the price list. `null`: neither of them has it. */
  readonly api_usd: number | null;
  /** Money paid for tokens: with API billing, the API price; with a subscription, 0. */
  readonly paid_usd: number | null;
}

export interface Spend {
  readonly lines: SpendLine[];
  readonly tokens: Tokens;
  readonly api_usd: number;
  readonly paid_usd: number;
  /** Some tokens belong to models without a price, so the dollars are incomplete. */
  readonly unpriced: boolean;
  readonly sessions: number;
}

const emptySpend = (): Spend => ({ lines: [], tokens: zeroTokens(), api_usd: 0, paid_usd: 0, unpriced: false, sessions: 0 });

interface SpendAcc {
  harness: HarnessId;
  model: string;
  billing: Billing;
  sessions: Set<string>;
  messages: number;
  tokens: Tokens;
  usd: number;
  /** Some of the tokens have no price. */
  hole: boolean;
}

function finishSpend(accs: Iterable<SpendAcc>): Spend {
  const lines: SpendLine[] = [];
  const sessions = new Set<string>();
  for (const a of accs) {
    a.sessions.forEach((s) => sessions.add(s));
    const api = a.hole ? null : a.usd;
    lines.push({
      harness: a.harness,
      model: a.model,
      billing: a.billing,
      sessions: a.sessions.size,
      messages: a.messages,
      tokens: a.tokens,
      api_usd: api,
      paid_usd: a.billing === 'subscription' ? 0 : api,
    });
  }
  lines.sort((x, y) => totalTokens(y.tokens) - totalTokens(x.tokens));
  const tokens = lines.reduce((t, l) => addTokens(t, l.tokens), zeroTokens());
  return {
    lines,
    tokens,
    api_usd: lines.reduce((s, l) => s + (l.api_usd ?? 0), 0),
    paid_usd: lines.reduce((s, l) => s + (l.paid_usd ?? 0), 0),
    unpriced: lines.some((l) => l.api_usd === null),
    sessions: sessions.size,
  };
}

/** The sum of one model in one program, paid one way: a new one, if there was none. */
function accOf(accs: Map<string, SpendAcc>, harness: HarnessId, model: string, billing: Billing): SpendAcc {
  const key = `${harness}|${model}|${billing}`;
  const acc = accs.get(key) ?? { harness, model, billing, sessions: new Set<string>(), messages: 0, tokens: zeroTokens(), usd: 0, hole: false };
  accs.set(key, acc);
  return acc;
}
function addPart(accs: Map<string, SpendAcc>, s: UsageSession, part: UsagePart, billing: Billing, usd: number | null): void {
  const acc = accOf(accs, s.harness, part.model, billing);
  acc.sessions.add(s.key);
  acc.messages += part.messages;
  addTokens(acc.tokens, part.tokens);
  acc.usd += usd ?? 0;
  if (usd === null) acc.hole = true;
}

/** A log cut short may have no time of its last answer. */
const endOf = (s: Pick<UsageSession, 'started_at' | 'ended_at'>): string => dayOf(s.ended_at || s.started_at);
/** What a part of a session has cost: as the harness has written it down, or by the price of that day. `null`: neither is known. */
function costOf(s: UsageSession, part: UsagePart, config: EconomicsConfig): number | null {
  return part.cost_usd ?? (totalTokens(part.tokens) === 0 ? 0 : priceTokens(part.tokens, priceOn(config, part.model, endOf(s))));
}
/** The same money by what it was paid for: the context read again, the context read for the first time, the answers. */
export interface KindsSpend {
  readonly again: number;
  readonly fresh: number;
  readonly answers: number;
}
function addKinds(kinds: { -readonly [K in keyof KindsSpend]: number }, tokens: Tokens, price: Tokens | undefined, usd: number): void {
  const list = priceTokens(tokens, price);
  if (!price || !list) return;
  // A cost that was written down is one number: it is divided the way the price would divide it.
  const each = usd / list / 1_000_000;
  const { input, cache_write_5m, cache_write_1h, cache_read, output } = tokens;
  kinds.again += cache_read * price.cache_read * each;
  kinds.fresh += (input * price.input + cache_write_5m * price.cache_write_5m + cache_write_1h * price.cache_write_1h) * each;
  kinds.answers += output * price.output * each;
}
function kindsOf(ledger: UsageLedger, config: EconomicsConfig): KindsSpend {
  const kinds = { again: 0, fresh: 0, answers: 0 };
  for (const s of ledger.sessions) for (const part of s.parts) addKinds(kinds, part.tokens, priceOn(config, part.model, endOf(s)), costOf(s, part, config) ?? 0);
  return kinds;
}

/** Project spend by card, and the total. The key `''` is work outside cards. */
export function spendOf(ledger: UsageLedger, config: EconomicsConfig, tenant: string): { byCard: Map<string, Spend>; total: Spend } {
  const byCard = new Map<string, Map<string, SpendAcc>>();
  const total = new Map<string, SpendAcc>();
  for (const s of ledger.sessions) {
    for (const part of s.parts) {
      const billing = resolveBilling(config.billing_rules, s, part.model, tenant);
      const card = part.card ?? '';
      const accs = byCard.get(card) ?? new Map<string, SpendAcc>();
      byCard.set(card, accs);
      const usd = costOf(s, part, config);
      addPart(accs, s, part, billing, usd);
      addPart(total, s, part, billing, usd);
    }
  }
  return {
    byCard: new Map([...byCard].map(([card, accs]) => [card, finishSpend(accs.values())])),
    total: finishSpend(total.values()),
  };
}

/** What was spent on each card after each of its returns. */
function redoneOf(ledger: UsageLedger, config: EconomicsConfig): ReadonlyMap<string, CardEconomics['redone']> {
  const all = new Map<string, { api_usd: number; tokens: number }[]>();
  for (const s of ledger.sessions) {
    for (const part of s.parts) {
      const nth = part.returned ?? 0;
      if (part.card === null || nth === 0) continue;
      const of = all.get(part.card) ?? [];
      all.set(part.card, of);
      while (of.length < nth) of.push({ api_usd: 0, tokens: 0 });
      const sum = of[nth - 1];
      if (!sum) continue;
      sum.api_usd += costOf(s, part, config) ?? 0;
      sum.tokens += totalTokens(part.tokens);
    }
  }
  return all;
}

// ---------------------------------------------------------------------------------------------- forecast

/** How many accepted cards a track needs for its median to mean something. With fewer there is no forecast: what a large card took says nothing about a small one. */
export const MIN_HISTORY = 3;

/**
 * The default mix of token kinds, for an estimate set by hand when there is no history. Measured on real agent sessions
 * with Claude Opus 5.5: an agent reads almost everything from the cache.
 */
export const DEFAULT_MIX: Readonly<Tokens> = { input: 0.0001, cache_write_5m: 0, cache_write_1h: 0.0066, cache_read: 0.9902, output: 0.0031 };

export type ForecastBasis =
  /** What was written on the card when its work started. */
  | 'saved'
  /** The median of accepted cards on the same track, most of whose tokens are this agent's. */
  | 'agent_track'
  /** The median of accepted cards on the same track, all agents. */
  | 'track'
  /** An estimate set on the card by a human or an agent. */
  | 'manual';

export const BASIS_TITLES: Readonly<Record<ForecastBasis, string>> = {
  get saved() { return t('as it was when the work started', 'каким он был в начале работы'); },
  get agent_track() { return t("from this agent's tasks of the same size", 'по задачам этого агента того же размера'); },
  get track() { return t("from all agents' tasks of the same size", 'по задачам того же размера у всех агентов'); },
  get manual() { return t('estimate on the card', 'оценка в карточке'); },
};

export interface AgentForecast {
  readonly agent: string;
  readonly tokens: Tokens;
  readonly basis: ForecastBasis;
  /** How many accepted cards the median is based on (0 for an estimate set by hand). */
  readonly history: number;
  readonly api_usd: number | null;
  /** The middle half of the cards behind the median lies between these two; `null` when there are too few of them. */
  readonly low_usd: number | null;
  readonly high_usd: number | null;
  readonly paid_usd: number | null;
}

/**
 * What is still to be spent on a card: its forecast without what has been spent already. A card over its forecast has nothing
 * left. The part is counted in tokens, so it is the same whichever agent finishes the work.
 */
export function remainingOf(card: Pick<CardEconomics, 'actual'>, forecast: AgentForecast): { tokens: number; api_usd: number | null } {
  const whole = totalTokens(forecast.tokens);
  const left = Math.max(0, whole - totalTokens(card.actual.tokens));
  return { tokens: left, api_usd: forecast.api_usd === null ? null : whole === 0 ? 0 : (forecast.api_usd * left) / whole };
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** The value below which this part of the list lies. Never outside the list. */
function quantile(xs: readonly number[], part: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const at = (s.length - 1) * part;
  const below = s[Math.floor(at)];
  const above = s[Math.ceil(at)];
  return below + (above - below) * (at - Math.floor(at));
}

/** The median and the middle half around it: a quarter of the list is below `low`, a quarter above `high`. */
function spanOf(xs: number[]): ForecastSpan {
  const enough = xs.length >= MIN_HISTORY;
  return { about: median(xs), low: enough ? quantile(xs, 0.25) : null, high: enough ? quantile(xs, 0.75) : null };
}

const mapSpan = (s: ForecastSpan, f: (n: number) => number): ForecastSpan => ({ about: f(s.about), low: s.low === null ? null : f(s.low), high: s.high === null ? null : f(s.high) });

/** A card in the middle of the list: the median of the totals, split the way the whole list is. A median of each kind on its own could be below every card. */
const typical = (list: Tokens[]): Tokens => scale(mixOf(list), median(list.map(totalTokens)));

/** The shares of token kinds in the list, to split an estimate set by hand. */
function mixOf(list: Tokens[]): Tokens {
  const sum = list.reduce((t, x) => addTokens(t, x), zeroTokens());
  const total = totalTokens(sum);
  if (total === 0) return { ...DEFAULT_MIX };
  const out = zeroTokens();
  for (const k of TOKEN_KINDS) out[k] = sum[k] / total;
  return out;
}

function scale(mix: Tokens, total: number): Tokens {
  const out = zeroTokens();
  for (const k of TOKEN_KINDS) out[k] = Math.round(mix[k] * total);
  return out;
}

interface HistoryCard {
  readonly track: TrackId;
  readonly spend: Spend;
}

/**
 * The forecast a card keeps, if it can be relied on. Boards used to write one made from cards of every size, even from a single card: such a guess stays in
 * the file, and nothing is counted from it.
 */
export const keptForecast = (card: Pick<Card, 'forecast'>): SavedForecast | null => (card.forecast && card.forecast.basis !== 'all' ? card.forecast : null);

/** Whether this agent (harness and model) did most of the card. One that helped with a small part says nothing about the whole. */
function didMost(spend: Spend, agent: AgentProfile): boolean {
  const mine = spend.lines.filter((l) => l.harness === agent.harness && l.model === agent.model).reduce((n, l) => n + totalTokens(l.tokens), 0);
  return mine * 2 > totalTokens(spend.tokens);
}

function forecastFor(card: Card, agent: AgentProfile, history: HistoryCard[], config: EconomicsConfig): AgentForecast | null {
  const sameTrack = history.filter((h) => h.track === card.track);
  const price = config.models[agent.model];
  const priced = (tokens: Tokens, basis: ForecastBasis, n: number, span: Pick<ForecastSpan, 'low' | 'high'>): AgentForecast => {
    const api = priceTokens(tokens, price);
    const whole = totalTokens(tokens);
    // The same mix of kinds, so the money grows with the tokens.
    const usd = (part: number | null) => (api === null || part === null || whole === 0 ? null : (api * part) / whole);
    return { agent: agent.id, tokens, basis, history: n, api_usd: api, low_usd: usd(span.low), high_usd: usd(span.high), paid_usd: agent.billing === 'subscription' ? 0 : api };
  };
  // One number for the whole card is split into kinds like the cards of its size.
  const split = (total: number) => scale(mixOf((sameTrack.length ? sameTrack : history).map((h) => h.spend.tokens)), total);
  const estimate = card.estimate_tokens ?? null;
  if (estimate !== null && estimate > 0) return priced(split(estimate), 'manual', 0, { low: null, high: null });
  const kept = keptForecast(card);
  if (kept) return priced(split(kept.tokens.about), 'saved', kept.cards, kept.tokens);
  const own = sameTrack.filter((h) => didMost(h.spend, agent));
  const from = (list: HistoryCard[], basis: ForecastBasis) => priced(typical(list.map((h) => h.spend.tokens)), basis, list.length, spanOf(list.map((h) => totalTokens(h.spend.tokens))));
  if (own.length >= MIN_HISTORY) return from(own, 'agent_track');
  if (sameTrack.length >= MIN_HISTORY) return from(sameTrack, 'track');
  return null;
}

/**
 * The forecast the card keeps from the moment its work starts. It names no agent: who finishes the card is not known yet, so it
 * is what accepted cards of its size took, whoever made them. `null`: no estimate, and too few accepted cards of its size.
 */
export function forecastToSave(tenant: string, board: Board, card: Card, ledger: UsageLedger, config: EconomicsConfig, now: string): SavedForecast | null {
  const history = historyOf(board, spendOf(ledger, config, tenant).byCard);
  const sameTrack = history.filter((h) => h.track === card.track);
  const enough = sameTrack.length >= MIN_HISTORY;
  // A card with a model of unknown price costs more than its sum says.
  const pricedOf = (list: readonly HistoryCard[]) => list.filter((h) => !h.spend.unpriced);
  const cents = (n: number) => Math.round(n * 100) / 100;
  const estimate = card.estimate_tokens ?? 0;
  if (estimate > 0) {
    // What a token costs hardly depends on the size of the task.
    const priced = pricedOf(enough ? sameTrack : history);
    const tokens = priced.reduce((n, h) => n + totalTokens(h.spend.tokens), 0);
    const usd = priced.reduce((n, h) => n + h.spend.api_usd, 0);
    return { at: now, basis: 'manual', track: card.track, cards: 0, tokens: { about: estimate, low: null, high: null }, usd: tokens === 0 ? null : { about: cents((usd / tokens) * estimate), low: null, high: null } };
  }
  if (!enough) return null;
  const priced = pricedOf(sameTrack);
  return {
    at: now,
    basis: 'track',
    track: card.track,
    cards: sameTrack.length,
    tokens: mapSpan(spanOf(sameTrack.map((h) => totalTokens(h.spend.tokens))), Math.round),
    usd: priced.length < MIN_HISTORY ? null : mapSpan(spanOf(priced.map((h) => h.spend.api_usd)), cents),
  };
}

// ---------------------------------------------------------------------------------------------- project report

export interface CardEconomics {
  readonly id: string;
  readonly title: string;
  readonly section: string;
  readonly track: TrackId;
  /** When a human accepted it last; `null`: not accepted, or the board does not know when. */
  readonly accepted_at: string | null;
  /** The stage on the board, `archive` or `trash`; `null`: the card is gone (deleted), but its spend remains. */
  readonly place: string | null;
  readonly actual: Spend;
  /** The part of `actual` that was spent after the card had been sent back: after the first return, after the second, and so on. */
  readonly redone: ReadonlyArray<{ readonly api_usd: number; readonly tokens: number }>;
  readonly estimate_tokens: number | null;
  /** A forecast for every connected agent. Empty when there is no estimate and too few accepted cards of this size. */
  readonly forecast: AgentForecast[];
  /** The forecast the card has kept since its work started; `null` when there was none to rely on. */
  readonly saved: SavedForecast | null;
}

export interface TrackStat {
  readonly track: TrackId;
  readonly cards: number;
  /** Those of them whose every model has a price: the dollars are a median of these. */
  readonly priced: number;
  readonly median_tokens: number;
  readonly median_api_usd: number;
}

/** What one model in one program, paid one way, has spent on one card in the sessions that ended on this day. */
export interface DaySpend {
  readonly day: string;
  /** `null`: outside cards. */
  readonly card: string | null;
  readonly model: string;
  readonly harness: HarnessId;
  readonly billing: Billing;
  /** 0 also when the model has no price. */
  readonly api_usd: number;
  readonly tokens: number;
}

/** The same with the kinds of its tokens: out of such days the report of any time is made (reportWithin). */
export interface DayKinds extends DaySpend {
  readonly kinds: Tokens;
  /** A part of it has no price, so `api_usd` is too low. */
  readonly hole: boolean;
}

/** What the sessions that ended in this week cost. */
export interface WeekSpend {
  /** Monday, YYYY-MM-DD. */
  readonly start: string;
  readonly api_usd: number;
}

export interface EconomicsReport {
  readonly tenant: string;
  readonly config: EconomicsConfig;
  readonly ledger_updated_at: string;
  readonly cards: CardEconomics[];
  /** Work outside cards: sessions in the project folder where the agent touched no card. */
  readonly unattributed: Spend;
  readonly total: Spend;
  readonly tracks: TrackStat[];
  /** Oldest first, only the weeks with spend. */
  readonly weeks: WeekSpend[];
  /** Oldest first, only the days with spend. */
  readonly days: DayKinds[];
  /** What the tokens were paid for. */
  readonly kinds: KindsSpend;
}

/** The day by the clock of this computer. Agents write their logs in UTC, the board in local time: at night these are two days. */
export const dayOf = (iso: string): string => (iso.endsWith('Z') && !Number.isNaN(Date.parse(iso)) ? localIso(new Date(iso)) : iso).slice(0, 10);

/** The Monday of the week of a date, YYYY-MM-DD. */
export function mondayOf(iso: string): string {
  const day = new Date(`${dayOf(iso)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

/** The same line with everything it was counted from: for a file that somebody will count anew. */
export interface DayWork extends DayKinds {
  /** Dollars for a million tokens of each kind on that day; `null`: the model had no price. */
  readonly price: Tokens | null;
}
export function workOf(ledger: UsageLedger, config: EconomicsConfig, tenant: string): DayWork[] {
  const days = new Map<string, DayWork>();
  for (const s of ledger.sessions) {
    const day = endOf(s);
    if (!DATE_RE.test(day)) continue;
    for (const part of s.parts) {
      const { card, model } = part;
      const cost = costOf(s, part, config);
      const usd = cost ?? 0;
      const all = totalTokens(part.tokens);
      if (usd <= 0 && all <= 0) continue;
      const billing = resolveBilling(config.billing_rules, s, model, tenant);
      const key = JSON.stringify([day, card, model, s.harness, billing]);
      const had = days.get(key);
      days.set(key, {
        day, card, model, harness: s.harness, billing, api_usd: (had?.api_usd ?? 0) + usd, tokens: (had?.tokens ?? 0) + all,
        kinds: addTokens(addTokens(zeroTokens(), had?.kinds ?? zeroTokens()), part.tokens), price: priceOn(config, model, day) ?? null, hole: (had?.hole ?? false) || cost === null,
      });
    }
  }
  return [...days.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}
const daysOf = (ledger: UsageLedger, config: EconomicsConfig, tenant: string): DayKinds[] => workOf(ledger, config, tenant).map(({ price: _p, ...day }) => day);

function weeksOf(days: readonly DaySpend[]): WeekSpend[] {
  const weeks = new Map<string, number>();
  for (const { day, api_usd } of days) if (api_usd > 0) weeks.set(mondayOf(day), (weeks.get(mondayOf(day)) ?? 0) + api_usd);
  return [...weeks].sort(([a], [b]) => (a < b ? -1 : 1)).map(([start, api_usd]) => ({ start, api_usd }));
}

/** A card with spend joins the forecast history once it is accepted: Release, Retro or the archive. */
export const isAccepted = (place: string) => place === 'archive' || ACCEPTED_STAGES.includes(place as Card['stage']);

/** Accepted cards with spend: what forecasts are made from. */
const historyOf = (board: Board, spend: ReadonlyMap<string, Spend>): HistoryCard[] =>
  [...board.cards.filter((c) => isAccepted(c.stage)), ...board.archive].flatMap((c) => {
    const s = spend.get(c.id);
    return s && totalTokens(s.tokens) > 0 ? [{ track: c.track, spend: s }] : [];
  });

export function economicsReport(tenant: string, board: Board, ledger: UsageLedger, config: EconomicsConfig): EconomicsReport {
  const { byCard: spend, total } = spendOf(ledger, config, tenant);
  const all: Array<{ card: Card | ShelvedCard; place: string }> = [
    ...board.cards.map((c) => ({ card: c as Card, place: c.stage as string })),
    ...board.archive.map((c) => ({ card: c as Card, place: 'archive' })),
    ...board.trash.map((c) => ({ card: c as Card, place: 'trash' })),
  ];
  const history = historyOf(board, spend);
  const redone = redoneOf(ledger, config);

  const cards: CardEconomics[] = all.map(({ card, place }) => ({
    id: card.id,
    title: card.title,
    section: card.section,
    track: card.track,
    // Coming back from Retro, the archive or the trash is not a second acceptance.
    accepted_at: isAccepted(place) ? (card.history.filter((h) => h.to === 'release' && !['retro', 'archive', 'trash'].includes(h.from)).at(-1)?.at ?? null) : null,
    place,
    actual: spend.get(card.id) ?? emptySpend(),
    redone: redone.get(card.id) ?? [],
    estimate_tokens: card.estimate_tokens ?? null,
    forecast: isAccepted(place) || place === 'trash' ? [] : config.agents.map((a) => forecastFor(card, a, history, config)).filter((f): f is AgentForecast => f !== null),
    saved: keptForecast(card),
  }));
  // Spend on ids that are no longer on the board (deleted): the money is gone, so it is shown.
  const known = new Set(all.map((x) => x.card.id));
  for (const [id, s] of spend) {
    if (id !== '' && !known.has(id)) cards.push({ id, title: '', section: '', track: 'small', accepted_at: null, place: null, actual: s, redone: redone.get(id) ?? [], estimate_tokens: null, forecast: [], saved: null });
  }

  const tracks: TrackStat[] = (['trivial', 'small', 'full'] as const).map((track) => {
    const h = history.filter((x) => x.track === track);
    const priced = h.filter((x) => !x.spend.unpriced);
    return { track, cards: h.length, priced: priced.length, median_tokens: median(h.map((x) => totalTokens(x.spend.tokens))), median_api_usd: median(priced.map((x) => x.spend.api_usd)) };
  });

  const days = daysOf(ledger, config, tenant);
  return {
    tenant,
    config,
    ledger_updated_at: ledger.updated_at,
    cards,
    unattributed: spend.get('') ?? emptySpend(),
    total,
    tracks,
    weeks: weeksOf(days),
    days,
    kinds: kindsOf(ledger, config),
  };
}

/**
 * The same report as if only the work of these days had been done: the spend of every card, of all of them together, and what it went to. What is known
 * of a card as a whole stays: when it was accepted, its forecast, what its returns have cost; and so does what tasks usually cost. A day does not know how
 * many sessions and answers there were: here they are 0.
 */
export function reportWithin(report: EconomicsReport, from: string, to: string): EconomicsReport {
  const days = report.days.filter((x) => x.day >= from && x.day <= to);
  const total = new Map<string, SpendAcc>();
  const byCard = new Map<string, Map<string, SpendAcc>>();
  const kinds = { again: 0, fresh: 0, answers: 0 };
  for (const x of days) {
    const own = byCard.get(x.card ?? '') ?? new Map<string, SpendAcc>();
    byCard.set(x.card ?? '', own);
    for (const accs of [own, total]) {
      const acc = accOf(accs, x.harness, x.model, x.billing);
      addTokens(acc.tokens, x.kinds);
      acc.usd += x.api_usd;
      if (x.hole) acc.hole = true;
    }
    addKinds(kinds, x.kinds, priceOn(report.config, x.model, x.day), x.api_usd);
  }
  const spentOn = (card: string): Spend => finishSpend(byCard.get(card)?.values() ?? []);
  return { ...report, days, weeks: weeksOf(days), kinds, total: finishSpend(total.values()), unattributed: spentOn(''), cards: report.cards.map((c) => ({ ...c, actual: spentOn(c.id) })) };
}

// ---------------------------------------------------------------------------------------------- how numbers read

/** "175M", "1.2M", "48K", "900". */
export function formatTokens(n: number): string {
  const nf = (v: number, digits: number) => v.toLocaleString(locale(), { maximumFractionDigits: digits, minimumFractionDigits: 0 });
  if (n >= 1_000_000_000) return `${nf(n / 1_000_000_000, 1)}${t('B', ' млрд')}`;
  if (n >= 1_000_000) return `${nf(n / 1_000_000, n >= 100_000_000 ? 0 : 1)}${t('M', ' млн')}`;
  if (n >= 1_000) return `${nf(n / 1_000, 0)}${t('K', ' тыс')}`;
  return nf(n, 0);
}

/** "$12.40", "$0.03", "<$0.01". */
export function formatUsd(v: number | null): string {
  if (v === null) return '-';
  if (v > 0 && v < 0.01) return t('<$0.01', '<$0,01');
  return `$${v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** For a glance: "$1,137", "$14", "$0.40": cents only where there is nothing else. */
export const formatUsdShort = (v: number | null): string => (v === null || (v > 0 && v < 1) ? formatUsd(v) : `$${v.toLocaleString(locale(), { maximumFractionDigits: 0 })}`);

/** A forecast is not known to the cent: two digits are all it can promise. "$14", "$1.5", "$0.40", "$1,100". */
export const formatUsdAbout = (v: number | null): string => (v === null ? formatUsd(v) : roughly(v, v));

/** Rounded the way `scale` would be, so that both ends of a range are equally rough. */
function roughly(v: number, scale: number): string {
  if (scale < 1) return formatUsd(v);
  const step = scale < 3 ? 0.1 : scale < 100 ? 1 : 10 ** (Math.floor(Math.log10(scale)) - 1);
  return `$${(Math.round(v / step) * step).toLocaleString(locale(), { maximumFractionDigits: 1 })}`;
}

/** "$8-23"; `null` when there is no range to speak of. */
export function formatUsdRange(low: number | null, high: number | null): string | null {
  if (low === null || high === null) return null;
  const [from, to] = [roughly(low, high), roughly(high, high)];
  return from === to ? from : `${from}-${to.replace('$', '')}`;
}

/** What came out against what was usual; `null` when the two cannot be compared. */
export function againstSaved(f: SavedForecast, actual: Pick<Spend, 'tokens' | 'api_usd' | 'unpriced'>): 'below' | 'usual' | 'above' | null {
  const money = f.usd !== null && !actual.unpriced;
  const { low, high } = money && f.usd ? f.usd : f.tokens;
  const spent = money ? actual.api_usd : totalTokens(actual.tokens);
  if (low === null || high === null || spent === 0) return null;
  return spent < low ? 'below' : spent > high ? 'above' : 'usual';
}

/** "about $14, usually $8-23": a forecast in one phrase, in tokens when it has no price. */
export function forecastPhrase(f: Pick<SavedForecast, 'tokens' | 'usd'>): string {
  const about = f.usd ? formatUsdAbout(f.usd.about) : `${formatTokens(f.tokens.about)} ${t('tokens', 'токенов')}`;
  const range = f.usd ? formatUsdRange(f.usd.low, f.usd.high) : null;
  return `${t('about', 'около')} ${about}${range ? `, ${t('usually', 'обычно')} ${range}` : ''}`;
}

export const billingTitle = (b: Billing): string => (b === 'subscription' ? t('subscription', 'подписка') : 'API');

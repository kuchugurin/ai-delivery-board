// A gateway to the models (LiteLLM) as one more source for a board that is kept on a server: what went through it, whoever sent it.
// This program stands beside the gateway, reads its log of spending and sends numbers, as from a computer (send.ts). The key of the gateway
// stays here, and it needs to read `/spend/logs/v2` and nothing else.
//
// WHAT GOES. The project, the hour, the model, the tokens, the cost, the program, and whose it is: the address of a person goes as its
// fingerprint, so the server finds only those who are on the board. The names of keys, teams and strangers stay here.
//
// WHICH PROJECT. The gateway does not know the board, so in this order: the tag `project:<name>` of the request; what the person said with
// `--map`; a team or a key called like a project; the only project of a team called the same on the board; `--rest`. What fits nowhere is
// not sent, and is named on the screen. A card comes only with the tag `card:K-012`.
//
// NOTHING TWICE. Claude Code, Codex and opencode tell the gateway their session, by the same name as in their logs. So it gets the same
// fingerprint here and on the computer, and of the two the server believes the computer, which knows the cards.

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { addTokens, TOKEN_KINDS, totalTokens, zeroTokens } from '../../src/domain/economics.ts';
import type { Billing, HarnessId, Tokens } from '../../src/domain/economics.ts';
import { digest } from './mark.ts';
import { SendProblem, fingerprint, unplacedOf } from './send.ts';
import type { Link, SentHour, SentSession } from './send.ts';

export interface Gateway {
  readonly address: string;
  readonly token: string;
  /** Nothing before this hour is read. */
  readonly since: string;
  /** The name of a team or a key there -> the project here. */
  readonly map: Readonly<Record<string, string>>;
  /** Where goes what fits nowhere; `null`: it is not sent. */
  readonly rest: string | null;
}
export type GatewayLink = Omit<Link, 'moved'> & { readonly gateway: Gateway };

const HOUR = 3_600_000;
const PAGE = 100;
/** A long answer gets into the log when it ends, under the time it began: the last hours are read again every time. */
const SETTLES = 3 * HOUR;
/** How far back the first run goes. */
const BACK = 90 * 24 * HOUR;
const hourOf = (ms: number): string => `${new Date(ms).toISOString().slice(0, 13)}:00:00Z`;
export const firstHour = (now: number): string => hourOf(now - BACK);

/** The key of the gateway goes there: over HTTPS, or inside one's own network, where such gateways usually stand. */
export function gatewayAt(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.includes('://') ? raw : `https://${raw}`);
  } catch {
    throw new SendProblem(`${raw} is not an address of a gateway.`);
  }
  const { hostname: h, protocol } = url;
  const inside = !/[.:]/.test(h) || /\.(?:local|internal|lan|home\.arpa)$/.test(h) || /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.[\d.]+$/.test(h) || h === '[::1]';
  if (protocol !== 'https:' && !(protocol === 'http:' && inside)) throw new SendProblem('Outside your own network the address of the gateway must begin with https://');
  return (url.origin + url.pathname).replace(/\/+$/, '');
}

/** What the log says of one request, as far as we look at it. */
interface LogRow {
  readonly request_id?: string;
  readonly startTime?: string;
  readonly status?: string;
  readonly spend?: number;
  readonly model?: string;
  readonly model_group?: string;
  readonly custom_llm_provider?: string;
  readonly cache_hit?: string | boolean;
  readonly prompt_tokens?: number;
  readonly completion_tokens?: number;
  readonly request_tags?: unknown;
  readonly session_id?: string;
  readonly metadata?: {
    readonly user_agent?: string;
    readonly usage_object?: Record<string, unknown> | null;
    readonly used_client_oauth_token?: boolean;
    readonly user_api_key_alias?: string | null;
    readonly user_api_key_team_alias?: string | null;
    readonly user_api_key_user_email?: string | null;
  } | null;
}

/** Requests of one hour that differ in nothing we send. */
export interface Portion {
  readonly hour: string;
  readonly harness: HarnessId;
  readonly session: string | null;
  /** The fingerprint of the address; `null`: the key belongs to nobody. */
  readonly person: string | null;
  readonly team: string | null;
  readonly key: string | null;
  readonly project: string | null;
  readonly card: string | null;
  readonly model: string;
  readonly paid: Billing;
  messages: number;
  readonly tokens: Tokens;
  cost_usd: number | null;
}

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const word = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);

/** Everything it was given is in `prompt_tokens`, the cache too, whoever the provider is. */
function tokensOf(row: LogRow): Tokens {
  const usage = obj(row.metadata?.usage_object);
  const details = obj(usage.prompt_tokens_details);
  const t = zeroTokens();
  t.cache_read = num(usage.cache_read_input_tokens) || num(details.cached_tokens);
  const written = num(usage.cache_creation_input_tokens) || num(details.cache_creation_tokens) || num(details.cache_write_tokens);
  t.cache_write_1h = Math.min(written, num(obj(details.cache_creation_token_details).ephemeral_1h_input_tokens));
  t.cache_write_5m = written - t.cache_write_1h;
  t.input = Math.max(0, (num(usage.prompt_tokens) || num(row.prompt_tokens)) - t.cache_read - written);
  t.output = num(usage.completion_tokens) || num(row.completion_tokens);
  return t;
}
const PROGRAMS: readonly (readonly [RegExp, HarnessId])[] = [[/^claude-cli\b/i, 'claude-code'], [/^codex/i, 'codex'], [/\bopencode\b/i, 'opencode']];
/** The address of a person as the server compares it. */
export const printOf = (email: string): string => createHash('sha256').update(email.trim().toLowerCase()).digest('hex');

/** `null`: it cost nothing, or was answered from the cache of the gateway itself. */
export function portionOf(row: LogRow): Portion | null {
  const at = Date.parse(row.startTime ?? '');
  const tokens = tokensOf(row);
  if (Number.isNaN(at) || totalTokens(tokens) === 0 || String(row.cache_hit).toLowerCase() === 'true') return null;
  const { metadata: m } = row;
  const agent = m?.user_agent ?? '';
  const tags = Array.isArray(row.request_tags) ? row.request_tags.filter((x) => typeof x === 'string') : [];
  const tag = (name: string): string | null => word(tags.find((x) => x.startsWith(`${name}:`))?.slice(name.length + 1));
  const card = tag('card');
  const email = word(m?.user_api_key_user_email);
  const provider = `${row.custom_llm_provider ?? ''}/`;
  const model = word(row.model) ?? word(row.model_group) ?? 'unknown';
  const paid: Billing = m?.used_client_oauth_token === true ? 'subscription' : 'api';
  return {
    hour: hourOf(at),
    harness: PROGRAMS.find(([is]) => is.test(agent))?.[1] ?? 'litellm',
    session: word(row.session_id),
    person: email === null ? null : printOf(email),
    team: word(m?.user_api_key_team_alias),
    key: word(m?.user_api_key_alias),
    project: tag('project'),
    card: card !== null && /^K-(?!0+$)\d{3,9}$/.test(card) ? card : null,
    model: provider.length > 1 && model.startsWith(provider) ? model.slice(provider.length) : model,
    paid,
    messages: 1,
    tokens,
    // Its price may be a contract of the customer. Work by subscription has no price there that anybody pays.
    cost_usd: paid === 'api' && typeof row.spend === 'number' && row.spend > 0 ? row.spend : null,
  };
}

/** Puts together what differs in nothing but the numbers. */
function sumUp(portions: Iterable<Portion>): Portion[] {
  const all = new Map<string, Portion>();
  for (const p of portions) {
    const key = JSON.stringify([p.hour, p.harness, p.session, p.person, p.team, p.key, p.project, p.card, p.model, p.paid, p.cost_usd !== null]);
    const sum = all.get(key);
    if (!sum) all.set(key, { ...p, tokens: { ...p.tokens } });
    else {
      sum.messages += p.messages;
      addTokens(sum.tokens, p.tokens);
      if (sum.cost_usd !== null) sum.cost_usd += p.cost_usd ?? 0;
    }
  }
  return [...all.values()];
}

const moment = (ms: number): string => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
async function page({ address, token }: Pick<Gateway, 'address' | 'token'>, from: number, to: number, number: number, size = PAGE): Promise<{ rows: LogRow[]; last: boolean }> {
  const query = new URLSearchParams({ start_date: moment(from), end_date: moment(to), page: String(number), page_size: String(size), sort_by: 'startTime', sort_order: 'asc' });
  let res: Response;
  try {
    res = await fetch(`${address}/spend/logs/v2?${query}`, { redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { Accept: 'application/json', Authorization: `Bearer ${token}` } });
  } catch {
    throw new SendProblem(`No connection to ${address}. Nothing is lost: the next run reads it.`);
  }
  const got = (await res.json().catch(() => null)) as { data?: LogRow[]; page_size?: number } | null;
  // How many pages there are is not asked: it stops counting at some number.
  if (res.ok && Array.isArray(got?.data)) return { rows: got.data, last: got.data.length < (got.page_size ?? size) };
  if (res.status === 401 || res.status === 403) throw new SendProblem(`${address} does not let this key read the spending. It needs a key of a user with the role proxy_admin_viewer that may call /spend/logs/v2.`);
  throw new SendProblem(res.status === 404 ? `${address} has no /spend/logs/v2: this is not LiteLLM, or an old one.` : `${address} answered ${res.status}.`);
}
/** Whether the key opens the log, asked before anything is connected. */
export const tryGateway = async (gateway: Pick<Gateway, 'address' | 'token'>, now: number): Promise<void> => void (await page(gateway, now - HOUR, now, 1, 1));

interface Kept {
  readonly version: 1;
  readonly of: string;
  /** Everything before this hour is in `portions` and is not read again. */
  readonly until: number;
  readonly portions: readonly Portion[];
}

/** What went through the gateway since the first hour. A day is read once: the log of the gateway only grows. */
export async function readGateway(gateway: Gateway, now: number, cachePath: string, write: (path: string, data: unknown) => void, tell: (day: string) => void = () => undefined): Promise<Portion[]> {
  const since = Date.parse(gateway.since);
  const of = `${gateway.address} ${gateway.since}`;
  let kept: Kept = { version: 1, of, until: since, portions: [] };
  try {
    const raw = JSON.parse(readFileSync(cachePath, 'utf8')) as Kept;
    if (raw.version === 1 && raw.of === of && Array.isArray(raw.portions)) kept = raw;
  } catch {
    // The first time, or the file was removed: everything is read once more.
  }
  const settled = Date.parse(hourOf(now - SETTLES));
  for (let from = kept.until; from <= now; from += 24 * HOUR) {
    const to = Math.min(from + 24 * HOUR, now + HOUR);
    if (to - from === 24 * HOUR) tell(new Date(from).toISOString().slice(0, 10));
    const seen = new Map<string, Portion | null>();
    for (let n = 1; ; n++) {
      const { rows, last } = await page(gateway, from, to, n);
      // New rows may move the pages while they are turned, so a request is known by its number.
      rows.forEach((row, i) => seen.set(row.request_id ?? `${n} ${i}`, Date.parse(row.startTime ?? '') < to ? portionOf(row) : null));
      if (last) break;
    }
    const until = Math.min(to, settled);
    const portions = sumUp([...kept.portions, ...[...seen.values()].filter((x) => x !== null)]);
    if (until > kept.until) {
      write(cachePath, { version: 1, of, until, portions: portions.filter((p) => Date.parse(p.hour) < until) } satisfies Kept);
    }
    kept = { version: 1, of, until, portions };
  }
  return [...kept.portions];
}

/** Names are typed by people in two places. */
const plain = (name: string): string => name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');

export interface Placed {
  readonly sessions: SentSession[];
  /** What fits no project, by the name of its team or key. */
  readonly homeless: ReadonlyMap<string, { tokens: number; cost_usd: number }>;
}

export function placeAll(portions: readonly Portion[], gateway: Pick<Gateway, 'map' | 'rest'>, projects: readonly string[], teams: Readonly<Record<string, string>>): Placed {
  const known = new Map<string, string | null>();
  for (const p of projects) known.set(plain(p), known.has(plain(p)) ? null : p); // two that look the same: neither is meant
  const project = (name: string | null | undefined): string | null => (name == null ? null : (known.get(plain(name)) ?? null));
  const named = (list: Readonly<Record<string, string>>) => new Map(Object.entries(list).map(([name, to]) => [plain(name), to]));
  const [mapped, team] = [named(gateway.map), named(teams)];
  const projectOf = (p: Portion): string | null => {
    const names = [p.team, p.key].filter((x) => x !== null).map(plain);
    return project(p.project) ?? project(names.map((x) => mapped.get(x)).find((x) => x !== undefined)) ?? project(p.team) ?? project(p.key) ?? project(p.team === null ? null : team.get(plain(p.team))) ?? project(gateway.rest);
  };

  const homeless = new Map<string, { tokens: number; cost_usd: number }>();
  const sessions = new Map<string, { paid: Map<Billing, number>; harness: HarnessId; person: string | null; hours: Map<string, SentHour & { messages: number; tokens: number[]; cost_usd: number | null }>; lost: Map<string, number> }>();
  for (const p of portions) {
    const to = projectOf(p);
    if (to === null) {
      const name = p.team ?? p.key ?? '';
      const sum = homeless.get(name) ?? { tokens: 0, cost_usd: 0 };
      homeless.set(name, { tokens: sum.tokens + totalTokens(p.tokens), cost_usd: sum.cost_usd + (p.cost_usd ?? 0) });
    }
    // Without a session it is the day of one key.
    const key = p.harness !== 'litellm' && p.session !== null ? fingerprint(`${p.harness}:${p.session}`) : `litellm:${digest(JSON.stringify([p.harness, p.person, p.key, p.session ?? p.hour.slice(0, 10)]))}`;
    const s = sessions.get(key) ?? { paid: new Map(), harness: p.harness, person: p.person, hours: new Map(), lost: new Map() };
    sessions.set(key, s);
    if (to === null) {
      // The name of its team or key is told here, to the one who runs this; what goes is the number.
      if (totalTokens(p.tokens) > 0) s.lost.set(p.hour.slice(0, 10), (s.lost.get(p.hour.slice(0, 10)) ?? 0) + totalTokens(p.tokens));
      continue;
    }
    s.paid.set(p.paid, (s.paid.get(p.paid) ?? 0) + totalTokens(p.tokens));
    const at = JSON.stringify([to, p.hour, p.card, p.model, p.cost_usd !== null]);
    const h = s.hours.get(at) ?? { project: to, hour: p.hour, card: p.card, model: p.model, messages: 0, tokens: TOKEN_KINDS.map(() => 0), cost_usd: p.cost_usd === null ? null : 0 };
    s.hours.set(at, h);
    h.messages += p.messages;
    TOKEN_KINDS.forEach((k, i) => (h.tokens[i] += p.tokens[k]));
    if (h.cost_usd !== null) h.cost_usd += p.cost_usd ?? 0;
  }
  return {
    sessions: [...sessions].filter(([, s]) => s.hours.size + s.lost.size > 0).map(([key, s]) => ({
      key, harness: s.harness, person: s.person,
      paid: [...s.paid].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
      unplaced: unplacedOf(s.lost),
      hours: [...s.hours.values()].map((h) => ({ ...h, cost_usd: h.cost_usd === null ? null : Math.round(h.cost_usd * 1e6) / 1e6 })),
    })),
    homeless,
  };
}

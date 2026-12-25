// Splitting the spend of a session between cards. A pure function: it takes the session events in order (a model answer
// with its tokens; a board API call about a card) and returns the parts of the usage ledger by project.
//
// THE RULE. By the board protocol an agent takes a card into work (Build) and hands it over (Verify) through the API, and
// edits its state in between. So the tokens of an answer go to the NEXT card the agent touches: work before "taken" is
// preparation for it, work before "handed over" is the work itself. The tail of the session after the last touch goes to
// the last card touched. A session that touched no card is "outside cards" of the project its folder belongs to.
//
// A touch is a write to a card through the connector (`mcp__kanban__move_card` with `card: K-NNN`) or the address
// `/api/tenants/<project>/cards/K-NNN` in a tool call (curl, Invoke-RestMethod, fetch, whatever made it). When the call does
// not say which project (`$t` in a script, a connector named just `kanban`), it is the project of the folder. When it names one
// that is not here, it was some other board, tried out on the way: it is no touch, and the work goes on to the next card.

import { addTokens, zeroTokens } from '../../src/domain/economics.ts';
import type { Billing, HarnessId, Tokens, UsagePart } from '../../src/domain/economics.ts';

export type TraceEvent =
  /** `id`: the answer's own number, when its log has one: a copied session repeats it. */
  | { readonly at: string; readonly kind: 'usage'; readonly id?: string; readonly model: string; readonly tokens: Tokens; readonly cost_usd: number | null }
  /** `server`: the card is on a board that is kept on a server, not on the one of this computer. */
  | { readonly at: string; readonly kind: 'touch'; readonly tenant: string; readonly card: string; readonly server?: true };

/** An agent session as the collector read it from the log. */
export interface SessionTrace {
  readonly harness: HarnessId;
  readonly session: string;
  /** The agent's working folder, a full path. */
  readonly cwd: string;
  readonly started_at: string;
  readonly ended_at: string;
  readonly billing_hint: Billing | null;
  /** In time order. */
  readonly events: TraceEvent[];
}

const TOUCH_RE = /\/api\/tenants\/([^/\s"'`?#\\]+)\/cards\/(K-\d{3,})/g;

/** Card touches in the text of a tool call. The project is as in the address, decoded. */
export function touchesIn(text: string): Array<{ tenant: string; card: string }> {
  const out: Array<{ tenant: string; card: string }> = [];
  for (const m of text.matchAll(TOUCH_RE)) {
    let tenant = m[1];
    try {
      tenant = decodeURIComponent(tenant);
    } catch {
      /* as is */
    }
    out.push({ tenant, card: m[2] });
  }
  return out;
}

/**
 * How agents name a connector tool in their logs: `mcp__kanban__move_card` (Claude Code, Codex), `kanban_move_card`
 * (opencode). A second connector is named after its project: `kanban-shop`. Reading a card is not work on it.
 */
const WORK = ['take_card', 'leave_card', 'update_card', 'move_card', 'trash_card', 'prepare_artifacts'];
/** Whether a call of this tool is work on the card it names. */
export const isWork = (tool: string): boolean => WORK.includes(tool);
const TOOL_RE = new RegExp(`(?:^|__)kanban(?:-(.+?))?_{1,2}(?:${WORK.join('|')})$`);
/** The connector of a board on a server: `onmyok-shop`, as the page of the server names it. */
const SERVER_TOOL_RE = new RegExp(`(?:^|__)onmyok-(.+?)_{1,2}(?:${WORK.join('|')})$`);

export function touchOfTool(name: string, input: unknown): { tenant: string; card: string; server?: true } | null {
  const there = SERVER_TOOL_RE.exec(name);
  const m = there ?? TOOL_RE.exec(name);
  let args = input;
  if (m && typeof args === 'string') {
    try {
      args = JSON.parse(args);
    } catch {
      return null;
    }
  }
  const card = m && typeof args === 'object' && args !== null ? (args as { card?: unknown }).card : null;
  return m && typeof card === 'string' && /^K-\d{3,}$/.test(card) ? { tenant: m[1] ?? '', card, ...(there ? { server: true as const } : {}) } : null;
}

/** What the connector of a project is called: the page of the server makes the same name. */
export const connectorName = (project: string): string => project.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'board';
/** `$t` in a script, `<project>` in a text: only the folder tells which project it was. */
export const isUnsaid = (tenant: string): boolean => tenant === '' || /[$%{}<>*:]/.test(tenant);
/** Which of these projects is meant: by its own name, or by the one its connector has. */
export function projectNamed(tenant: string, projects: Iterable<string>): string | null {
  const all = [...projects];
  if (all.includes(tenant)) return tenant;
  const alike = tenant === connectorName(tenant) ? all.filter((p) => connectorName(p) === tenant) : [];
  return alike.length === 1 ? (alike[0] ?? null) : null;
}

export interface AttributedPart extends UsagePart {
  readonly tenant: string;
  /** The hour of the answers, `2026-12-24T09:00:00Z`: only when it was asked for. */
  readonly hour?: string;
  /** Their minute, `2026-12-24T09:41:00Z`: the same. */
  readonly minute?: string;
}

/** Whose the tokens are: a project, and its card or work outside cards. */
export interface Target {
  readonly tenant: string;
  readonly card: string | null;
}
export type Touch = Extract<TraceEvent, { kind: 'touch' }>;

/** The start of the hour or of the minute; `undefined`: there is no such time. */
export function startOfThe(unit: 'hour' | 'minute', at: string): string | undefined {
  if (Number.isNaN(Date.parse(at))) return undefined;
  const utc = new Date(at).toISOString();
  return unit === 'hour' ? `${utc.slice(0, 13)}:00:00Z` : `${utc.slice(0, 16)}:00Z`;
}

/**
 * Split the session tokens between cards. `targetOf`: whose card was touched, `null` when it does not count; `outside`: whose a session
 * without a touch is. `by`: answers of different hours, or of different minutes, are separate parts.
 */
export function split(trace: SessionTrace, targetOf: (touch: Touch) => Target | null, outside: Target | null, by: 'hour' | 'minute' | null = null): AttributedPart[] {
  const events = trace.events;
  const touchAt: Array<Target | null> = events.map((e) => (e.kind === 'touch' ? targetOf(e) : null));
  // The next touch for every place; after the last one, the last.
  const next: Array<Target | null> = new Array(events.length).fill(null);
  let upcoming: Target | null = null;
  for (let i = events.length - 1; i >= 0; i--) {
    if (touchAt[i]) upcoming = touchAt[i];
    next[i] = upcoming;
  }
  let last: Target | null = null;
  const parts = new Map<string, Target & { model: string; messages: number; tokens: Tokens; cost: number | null; at: string | undefined }>();
  events.forEach((e, i) => {
    if (touchAt[i]) last = touchAt[i];
    if (e.kind !== 'usage') return;
    const target: Target | null = next[i] ?? last ?? outside;
    if (target === null) return;
    // Answers with a recorded cost and without one are separate parts: one unknown must not throw the known money away.
    const known = e.cost_usd !== null;
    const at = by === null ? undefined : (startOfThe(by, e.at) ?? startOfThe(by, trace.ended_at));
    const key = `${target.tenant}\u0000${target.card ?? ''}\u0000${e.model}\u0000${known}\u0000${at ?? ''}`;
    const part = parts.get(key) ?? { ...target, model: e.model, messages: 0, tokens: zeroTokens(), cost: known ? 0 : null, at };
    parts.set(key, part);
    part.messages += 1;
    addTokens(part.tokens, e.tokens);
    if (part.cost !== null) part.cost += e.cost_usd ?? 0;
  });
  return [...parts.values()].map((p) => ({
    tenant: p.tenant,
    card: p.card,
    model: p.model,
    messages: p.messages,
    tokens: p.tokens,
    cost_usd: p.cost === null ? null : Math.round(p.cost * 1e6) / 1e6,
    ...(by === null || p.at === undefined ? {} : { [by]: p.at }),
  }));
}

/**
 * The same for the boards of this computer. `folderTenant` is the project of the session folder (`null` when the folder is
 * not a project with a board); `known` are the existing projects: a touch of any other name is not a touch.
 * Cards on a server are counted there (send.ts), so a touch of one says nothing here.
 */
export function attribute(trace: SessionTrace, folderTenant: string | null, known: ReadonlySet<string>, by: 'minute' | null = null): AttributedPart[] {
  const targetOf = (touch: Touch): Target | null => {
    if (touch.server) return null;
    const tenant = isUnsaid(touch.tenant) ? folderTenant : projectNamed(touch.tenant, known);
    return tenant === null ? null : { tenant, card: touch.card };
  };
  return split(trace, targetOf, folderTenant === null ? null : { tenant: folderTenant, card: null }, by);
}

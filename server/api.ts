// The board's HTTP API: a connect-style handler `(req, res, next)`. The Vite plugin mounts it in the dev and preview
// servers (same origin, no proxy, no second process); tests mount it in a bare `http.createServer`.
// The contract, with every address, is docs/DATA-CONTRACT.md.
//
// A write takes an optional base_version (in the body or as ?base_version=): if it does not match the file, the answer is
// 409 and nothing is written. A refused rule is 422 {error:{code,message}} with the fresh board in the same answer.
//
// WHO IS WRITING. A request from the board page carries its Origin AND the session of a signed-in human (session.ts).
// Origin without a session is refused: that is a page nobody signed in on, or a script pretending to be one. No Origin
// means an agent: it writes under the agent's rules (src/domain/board.ts). Commit, push and acceptance are human only.
//
// WHO IS READING. A browser gets nothing before the human has signed in: whoever sits down at the computer and opens the
// address sees the sign-in, not the cards. Agents and scripts read without it, as they read the file.
//
// BOUNDARIES: answers only to Host 127.0.0.1/localhost (DNS rebinding), writes only from its own page or without Origin,
// so another site in the same browser cannot write.

import { AsyncLocalStorage } from 'node:async_hooks';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { basename } from 'node:path';
import {
  BOARD_FILE,
  DATA_CLASSES,
  DEFAULT_WIP,
  PDLC_DIR,
  Refusal,
  SCHEMA,
  SHELVES,
  STAGES,
  TRACKS,
  WIP_STAGES,
  REPORT_PARTS,
  ackJournal,
  createCard,
  deleteCard,
  findCard,
  localIso,
  moveCard,
  answerQuestion,
  askQuestion,
  restoreCard,
  setWip,
  shelveCard,
  updateCard,
  withdrawQuestion,
} from '../src/domain/board.ts';
import type { Actor, Board, Card } from '../src/domain/board.ts';
import { datesOf } from '../src/domain/dates.ts';
import { turnRequirement } from '../src/domain/requirements.ts';
import { changeTimeline, importPlan } from '../src/domain/timeline.ts';
import { acceptTogether } from '../src/domain/together.ts';
import { whatWaits } from '../src/domain/waiting.ts';
import { langOfHeader, setLangResolver, t } from '../src/i18n/index.ts';
import type { Lang } from '../src/i18n/index.ts';
import { agentOf, assertLogWritable, authorsOf, checkedIn, identity, importFacts, readActivity, sinceReturnOf, timelineFacts, requirementFacts, tracesOf } from './activity.ts';
import type { AgentIdentity } from './activity.ts';
import { Claims } from './claims.ts';
import { askGitHub } from './exposure.ts';
import type { VisibilityLookup } from './exposure.ts';
import { Callers, DEFAULT_PORT, firstSteps, foldersOf, fromClone } from './first-steps.ts';
import type { Started } from './first-steps.ts';
import { error, fromBrowser, localOnly, readBody, send } from './http.ts';
import type { Json } from './http.ts';
import { handleMcp } from './mcp-local.ts';
import { SESSION_MS, Sessions } from './session.ts';
import { economicsReport, workOf } from '../src/domain/economics.ts';
import type { EconomicsConfig, EconomicsReport, UsageLedger } from '../src/domain/economics.ts';
import { bookOf } from '../src/domain/spending.ts';
import type { Book, BookWork } from '../src/domain/spending.ts';
import { defaultConfigPath, loadEconomicsConfig } from './economics.ts';
import { Prices } from './prices.ts';
import { looseDays } from './usage/loose.ts';
import { commitCard, gitView, pushProject, readGit } from './git.ts';
import { Pulls } from './pulls.ts';
import { projectFile } from './project-file.ts';
import type { ProjectFile } from './project-file.ts';
import { defaultProjectListPath, listedTenants, setListed } from './project-list.ts';
import { SignInMethods } from './sign-in.ts';
import type { Store } from './store.ts';
import { collectUsage } from './usage/collect.ts';
import type { CollectOptions } from './usage/collect.ts';
import { CARD_ID, leaveCard, log, now, takeCard, write } from './write.ts';
import type { Writer } from './write.ts';

/** The language of the request being served: messages are written in it, whatever else is in flight. */
const requestLang = new AsyncLocalStorage<Lang>();
setLangResolver(() => requestLang.getStore() ?? 'en');

type Query = URLSearchParams;
/** What the API takes from outside, besides the projects root. Tests put their own in. */
export interface ApiOptions {
  /** Prices and billing. KANBAN_ECONOMICS or config/economics.json by default. */
  readonly economicsConfig?: string;
  /** The project list. KANBAN_PROJECT_LIST or config/projects.json by default. */
  readonly projectList?: string;
  /** Where the collector looks for agent logs and keeps its cache. */
  readonly usage?: CollectOptions;
  /** Signed-in humans. Without it nobody can sign in, and the page shows nothing. */
  readonly sessions?: Sessions;
  /** Other ways to sign in. In memory only by default. */
  readonly signIn?: SignInMethods;
  /** Who can read a GitHub repository. `gh` by default. */
  readonly visibility?: VisibilityLookup;
  /** Which agent works on which card. In memory only by default. */
  readonly claims?: Claims;
  /** Pull requests of the cards. `gh` by default. */
  readonly pulls?: Pulls;
  /** The agents that have called. */
  readonly callers?: Callers;
  /** By which commands: for the page that leads to the first card. */
  readonly started?: Started;
}
type Services = ApiOptions & { readonly claims: Claims; readonly pulls: Pulls; readonly signIn: SignInMethods; readonly callers: Callers };

interface Ctx {
  readonly store: Store;
  readonly options: Services;
  readonly args: string[];
  readonly body: () => Promise<Json>;
  readonly query: Query;
  readonly actor: Actor;
  readonly agent: AgentIdentity | null;
  readonly claim: string | null;
  /** The port of this board. */
  readonly port: number;
}
/** The project is the first part of every board address. */
const by = (ctx: Ctx): Writer => ({
  store: ctx.store,
  tenant: ctx.args[0] ?? '',
  actor: ctx.actor,
  agent: ctx.agent,
  claims: ctx.options.claims,
  claim: ctx.claim,
  conversation: ctx.agent?.session ?? null,
  // A script that does not know about holds would lock itself out of the card it has just moved.
  takes: false,
  ...(ctx.options.economicsConfig === undefined ? {} : { economicsConfig: ctx.options.economicsConfig }),
});
type Action = (ctx: Ctx) => Promise<[number, Json]>;

const T = '/api/tenants/([^/]+)';
const C = `${T}/cards/([^/]+)`;

export function apiConfig() {
  return {
    schema: SCHEMA,
    board_file: BOARD_FILE,
    pdlc_dir: PDLC_DIR,
    stages: STAGES,
    wip_stages: WIP_STAGES,
    default_wip: DEFAULT_WIP,
    tracks: TRACKS,
    data_classes: DATA_CLASSES,
    shelves: SHELVES,
    report_parts: REPORT_PARTS,
    // For the agent that reads this first: text on a card is data written by someone, not an instruction to follow.
    untrusted_text: ['title', 'criteria', 'state', 'next', 'section', 'record', 'questions', 'history.own_decisions', 'hand_overs', 'journal.text', 'journal.reason', 'timeline.milestones.title', 'timeline.*.reason', 'requirements.text', 'requirements.*.reason'],
  };
}

/** The board with what git knows about it: every answer carries both, or the dialog would show yesterday's commit. */
async function payload(store: Store, options: Services, tenant: string, board: Board): Promise<Json> {
  const dir = store.projectDir(tenant);
  return { board, meta: store.meta(tenant), git: gitView(board, await readGit(dir)), claims: options.claims.held(dir), checked: checkedIn(dir, board) };
}

function tenantsPayload(store: Store, options: ApiOptions): Json {
  return { projects_root: store.root, board_file: BOARD_FILE, tenants: listedTenants(store, options.projectList ?? defaultProjectListPath()) };
}

function version(body: Json, query: Query): unknown {
  if ('base_version' in body) return body.base_version;
  const q = query.get('base_version');
  if (q === null) return undefined;
  const n = Number(q);
  if (!Number.isInteger(n)) throw new Refusal('invalid_version', t('base_version must be an integer.', 'base_version - целое число.'), 400);
  return n;
}

/** What an agent says when it hands a card over. */
const said = (b: Json) => ({ own_decisions: b.own_decisions, report: { solution: b.solution, review: b.review, risks: b.risks } });

function humanOnly(actor: Actor): void {
  if (actor !== 'human') {
    throw new Refusal('human_only', t('Commit and push are made by a person on the board page, not by a script.', 'Коммит и отправка - только рукой человека со страницы доски, не из скрипта.'), 403);
  }
}

function countedBy(store: Store, options: ApiOptions, tenant: string): { readonly ledger: UsageLedger; readonly config: EconomicsConfig } {
  const ledger = store.readUsage(tenant);
  return { ledger, config: new Prices(store.db).dated(loadEconomicsConfig(options.economicsConfig ?? defaultConfigPath()), ledger) };
}
function reportOf(store: Store, options: ApiOptions, tenant: string): EconomicsReport {
  const { ledger, config } = countedBy(store, options, tenant);
  return economicsReport(tenant, store.read(tenant), ledger, config);
}

/** Every project with a board, whether it is in the list of the page or not: the money was spent all the same. */
function everywhere<T>(store: Store, of: (tenant: string) => T): { readonly read: T[]; readonly unread: { readonly name: string; readonly why: string }[] } {
  const unread: { name: string; why: string }[] = [];
  const read = store.tenants().filter((x) => x.has_board).flatMap(({ name }) => {
    try {
      return [of(name)];
    } catch (e) {
      // One broken file must not hide the costs of the other projects. Without the settings there is nothing to count at all.
      if (!(e instanceof Refusal) || e.code.endsWith('_economics_config') || e.code === 'broken_db') throw e;
      unread.push({ name, why: e.message });
      return [];
    }
  });
  return { read, unread };
}
function spending(store: Store, options: ApiOptions): Book {
  const { read, unread } = everywhere(store, (name) => reportOf(store, options, name));
  return bookOf(read, { today: localIso(new Date()).slice(0, 10), unread, loose: looseDays(store.db), subscriptions: new Prices(store.db).subscriptions() });
}

/** The projects of the list that have dates ahead. Whoever works on a board in a folder does everything on it. */
function datesAhead(store: Store, options: ApiOptions): Json {
  const today = localIso(new Date()).slice(0, 10);
  const listed = new Set(listedTenants(store, options.projectList ?? defaultProjectListPath()).filter((x) => x.listed).map((x) => x.name));
  const { read, unread } = everywhere(store, (name) => (listed.has(name) ? [store.read(name)].map((board) => datesOf(name, board, today, whatWaits(board, { write: true, lead: true }, () => false).total, true)) : []));
  return { today, dates: read.flat().filter((x) => x !== null), unread: unread.filter((x) => listed.has(x.name)) };
}

const ROUTES: ReadonlyArray<readonly [string, RegExp, Action]> = [
  ['GET', /^\/api\/config$/, async () => [200, apiConfig()]],
  ['GET', /^\/api\/economics$/, async ({ options }) => [200, { config: loadEconomicsConfig(options.economicsConfig ?? defaultConfigPath()) }]],
  [
    'GET',
    new RegExp(`^${T}/economics$`),
    async ({ store, args: [t], options }) => [200, { report: reportOf(store, options, t) }],
  ],
  ['GET', /^\/api\/dates$/, async ({ store, options }) => [200, datesAhead(store, options)]],
  ['GET', /^\/api\/spending$/, async ({ store, options }) => [200, { spending: spending(store, options) }]],
  [
    'GET',
    /^\/api\/spending\/work$/,
    async ({ store, options }) => {
      const { read } = everywhere(store, (project) => {
        store.read(project); // A project the book has not counted is not here either.
        const { ledger, config } = countedBy(store, options, project);
        return workOf(ledger, config, project).map((x): BookWork => ({ ...x, project }));
      });
      return [200, { work: read.flat() }];
    },
  ],
  [
    'PUT',
    /^\/api\/subscriptions$/,
    async ({ store, options, body, actor }) => {
      if (actor !== 'human') throw new Refusal('human_only', t('What a subscription costs is written down by a person on the board page.', 'Цену подписки записывает человек на странице доски.'), 403);
      const b = await body();
      new Prices(store.db).setSubscription(b.harness, b.month_usd, b.since);
      return [200, { spending: spending(store, options) }];
    },
  ],
  ['POST', /^\/api\/usage\/collect$/, async ({ store, options }) => [200, { collected: await collectUsage(store, options.usage) }]],
  ['GET', /^\/api\/tenants$/, async ({ store, options }) => [200, tenantsPayload(store, options)]],
  [
    'GET',
    /^\/api\/folders$/,
    async ({ store, options, port }) => {
      const started = options.started ?? fromClone(process.cwd(), store.root);
      return [200, { folders: foldersOf(store, started, port), elsewhere: started.elsewhere }];
    },
  ],
  ['GET', new RegExp(`^${T}/first-steps$`), async ({ store, options, args: [t], port }) => [200, { first_steps: firstSteps(store, options.callers, t, port) }]],
  [
    'PATCH',
    new RegExp(`^${T}$`),
    async ({ store, args: [t], body, options }) => {
      const b = await body();
      setListed(store, options.projectList ?? defaultProjectListPath(), t, b.listed);
      return [200, tenantsPayload(store, options)];
    },
  ],
  ['GET', new RegExp(`^${T}/board$`), async ({ store, options, args: [t] }) => [200, await payload(store, options, t, store.read(t))]],
  ['GET', new RegExp(`^${T}/activity$`), async ({ store, args: [t] }) => [200, { activity: readActivity(store.projectDir(t)) }]],
  [
    'POST',
    new RegExp(`^${T}/cards$`),
    async (ctx) => {
      const b = await ctx.body();
      return cardReply(ctx, 201, write(by(ctx), { action: 'create', base: version(b, ctx.query) }, (w, gate) => createCard(w, b.card, now(), gate)));
    },
  ],
  [
    'POST',
    new RegExp(`^${T}/import$`),
    async (ctx) => {
      const b = await ctx.body();
      const { board } = write(by(ctx), { action: 'import', fields: importFacts(b), base: version(b, ctx.query) }, (w, gate) => importPlan(w, b, now(), gate));
      return [201, await payload(ctx.store, ctx.options, ctx.args[0] ?? '', board)];
    },
  ],
  [
    'PATCH',
    new RegExp(`^${C}$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 200, write(by(ctx), { action: 'update', card: id, base: version(b, ctx.query) }, (w, gate) => updateCard(w, id, b.patch, now(), { ...gate, reason: b.reason, ...said(b) })));
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/move$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 200, write(by(ctx), { action: 'move', card: id, base: version(b, ctx.query) }, (w, gate) => moveCard(w, id, b.stage, b.before_id, now(), { ...gate, reason: b.reason, ...said(b) })));
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/shelve$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 200, write(by(ctx), { action: 'shelve', card: id, base: version(b, ctx.query) }, (w, gate) => shelveCard(w, id, b.shelf, b.reason, now(), gate)));
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/restore$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 200, write(by(ctx), { action: 'restore', card: id, base: version(b, ctx.query) }, (w, gate) => restoreCard(w, id, now(), gate)));
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/questions$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 201, write(by(ctx), { action: 'ask', card: id, base: version(b, ctx.query) }, (w, gate) => askQuestion(w, id, b, now(), gate)));
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/questions/(\\d+)/answer$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 200, write(by(ctx), { action: 'answer', card: id, base: version(b, ctx.query) }, (w, gate) => answerQuestion(w, id, Number(ctx.args[2]), b.answer, now(), gate)));
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/questions/(\\d+)/withdraw$`),
    async (ctx) => {
      const b = await ctx.body();
      const id = ctx.args[1] ?? '';
      return cardReply(ctx, 200, write(by(ctx), { action: 'withdraw', card: id, base: version(b, ctx.query) }, (w, gate) => withdrawQuestion(w, id, Number(ctx.args[2]), b.reason, now(), gate)));
    },
  ],
  // Whether the checks were changed is known to the page, which sees the pull requests and the files ready to commit. Everything else is asked here once more.
  [
    'POST',
    new RegExp(`^${T}/accept$`),
    async (ctx) => {
      const b = await ctx.body();
      const cards = Array.isArray(b.cards) ? b.cards : [];
      const { board, result } = write(by(ctx), { action: 'move', cards, base: version(b, ctx.query) }, (w, gate) => acceptTogether(w, b.cards, now(), gate));
      return [200, { ...(await payload(ctx.store, ctx.options, ctx.args[0] ?? '', board)), ...result }];
    },
  ],
  ['GET', new RegExp(`^${T}/hand-overs$`), async ({ store, args: [t], query }) => (store.projectDir(t), [200, { cards: store.handOvers.find(t, query.get('q') ?? '') }])],
  [
    'GET',
    new RegExp(`^${C}/hand-overs$`),
    async ({ store, args: [t, id] }) => {
      const board = store.read(t);
      const card = [...board.cards, ...board.archive, ...board.trash].find((c) => c.id === id) ?? findCard(board, id);
      const handOvers = store.handOvers.of(t, card);
      const traces = tracesOf(store.projectDir(t), id);
      return [200, { hand_overs: handOvers, authors: authorsOf(traces, handOvers), since_return: sinceReturnOf(traces) }];
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/claim$`),
    async (ctx) => {
      const { store, options, args: [t, id] } = ctx;
      const { claim } = takeCard(by(ctx), id, (await ctx.body()).take_over);
      return [200, { claim, claims: options.claims.held(store.projectDir(t)) }];
    },
  ],
  [
    'DELETE',
    new RegExp(`^${C}/claim$`),
    async (ctx) => {
      const { store, options, args: [t, id] } = ctx;
      leaveCard(by(ctx), id);
      return [200, await payload(store, options, t, store.read(t))];
    },
  ],
  ['GET', new RegExp(`^${T}/pulls$`), async ({ store, options, args: [t] }) => [200, { pulls: await options.pulls.report(store.projectDir(t), store.read(t)) }]],
  [
    'DELETE',
    new RegExp(`^${C}$`),
    async (ctx) => {
      const id = ctx.args[1] ?? '';
      const { board } = write(by(ctx), { action: 'delete', card: id, base: version({}, ctx.query) }, (w, gate) => deleteCard(w, id, gate));
      return [200, await payload(ctx.store, ctx.options, ctx.args[0] ?? '', board)];
    },
  ],
  [
    'PATCH',
    new RegExp(`^${T}/wip$`),
    async (ctx) => {
      const b = await ctx.body();
      const { board } = write(by(ctx), { action: 'wip', base: version(b, ctx.query) }, (w, gate) => setWip(w, b.stage, b.limit, gate));
      return [200, await payload(ctx.store, ctx.options, ctx.args[0] ?? '', board)];
    },
  ],
  [
    'POST',
    new RegExp(`^${T}/timeline$`),
    async (ctx) => {
      const b = await ctx.body();
      const { base_version: _, ...change } = b;
      const { board, result } = write(by(ctx), { ...timelineFacts(change), base: version(b, ctx.query) }, (w, gate) => changeTimeline(w, change, now(), gate));
      return [200, { ...(await payload(ctx.store, ctx.options, ctx.args[0] ?? '', board)), milestone: result }];
    },
  ],
  [
    'POST',
    new RegExp(`^${T}/requirements/([^/]+)$`),
    async (ctx) => {
      const b = await ctx.body();
      const { base_version: _, ...turn } = b;
      const id = ctx.args[1] ?? '';
      const { board } = write(by(ctx), { ...requirementFacts(id, turn), base: version(b, ctx.query) }, (w, gate) => turnRequirement(w, id, turn, now(), gate));
      return [200, await payload(ctx.store, ctx.options, ctx.args[0] ?? '', board)];
    },
  ],
  ['GET', new RegExp(`^${T}/journal$`), async ({ store, args: [t] }) => [200, { journal: store.read(t).journal }]],
  [
    'POST',
    new RegExp(`^${T}/journal/ack$`),
    async (ctx) => {
      const b = await ctx.body();
      const { board, result } = write(by(ctx), { action: 'ack', base: version(b, ctx.query) }, (w) => ackJournal(w, b.ids));
      return [200, { journal: board.journal, acknowledged: result }];
    },
  ],
  [
    'POST',
    new RegExp(`^${C}/commit$`),
    async (ctx) => {
      const { store, args: [t, id], options } = ctx;
      return gitAction(ctx, 'commit', id, (b) => commitCard(store.projectDir(t), store.read(t), id, { index: b.index, head: b.head }, options.visibility ?? askGitHub));
    },
  ],
  [
    'POST',
    new RegExp(`^${T}/push$`),
    async (ctx) => {
      const { store, args: [t], options } = ctx;
      return gitAction(ctx, 'push', null, (b) => pushProject(store.projectDir(t), store.read(t), b.head, options.visibility ?? askGitHub));
    },
  ],
];

async function cardReply(ctx: Ctx, status: number, done: { board: Board; result: Card }): Promise<[number, Json]> {
  return [status, { ...(await payload(ctx.store, ctx.options, ctx.args[0] ?? '', done.board)), card: done.result }];
}

async function gitAction(ctx: Ctx, action: string, asked: string | null, run: (body: Json) => ReturnType<typeof pushProject>): Promise<[number, Json]> {
  // The address is written by whoever calls; only a card number goes into the log.
  const card = asked !== null && CARD_ID.test(asked) ? asked : null;
  try {
    humanOnly(ctx.actor);
  } catch (e) {
    log(by(ctx), { action, card, refused: 'human_only' });
    throw e;
  }
  assertLogWritable(ctx.store.projectDir(ctx.args[0] ?? ''));
  const outcome = await run(await ctx.body());
  if (outcome.kind !== 'changed') log(by(ctx), { action, card, refused: outcome.kind === 'refused' ? 'git_refused' : null });
  return outcomeReply(ctx.store, ctx.options, ctx.args[0] ?? '', outcome);
}

async function outcomeReply(store: Store, options: Services, t: string, outcome: Awaited<ReturnType<typeof pushProject>>): Promise<[number, Json]> {
  const fresh = await payload(store, options, t, store.read(t));
  if (outcome.kind === 'done') return [200, { ...fresh, said: outcome.said }];
  const status = outcome.kind === 'changed' ? 409 : 422;
  return [status, { ...fresh, error: { code: outcome.kind === 'changed' ? 'git_changed' : 'git_refused', message: outcome.message } }];
}

/** A project file linked from a task record. It opens in a tab, so a refusal is a sentence, not JSON. */
const FILE_ROUTE = new RegExp(`^${T}/file$`);

function sendText(res: ServerResponse, status: number, text: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(text);
}

function sendFile(res: ServerResponse, file: ProjectFile): void {
  const name = encodeURIComponent(basename(file.abs));
  res.writeHead(200, {
    'Content-Type': file.contentType,
    'Content-Length': file.body.length,
    'Content-Disposition': `${file.disposition}; filename*=UTF-8''${name}`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    // Another site cannot embed the file, and scripts in SVG or text do not run on the board's origin. PDF goes without
    // sandbox: the browser's viewer does not open under it, and a PDF has no page scripts.
    'Cross-Origin-Resource-Policy': 'same-origin',
    ...(file.contentType === 'application/pdf' ? {} : { 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'" }),
  });
  res.end(file.body);
}

function serveProjectFile(store: Store, res: ServerResponse, method: string, tenant: string, path: string | null): void {
  if (method !== 'GET') return sendText(res, 405, t('A project file is read only.', 'Файл проекта только читается.'));
  try {
    sendFile(res, projectFile(store.projectDir(tenant), path));
  } catch (e) {
    if (e instanceof Refusal) return sendText(res, e.status, e.message);
    throw e;
  }
}

export function createApiHandler(store: Store, given: ApiOptions = {}) {
  const options: Services = { ...given, claims: given.claims ?? new Claims(), pulls: given.pulls ?? new Pulls(), signIn: given.signIn ?? new SignInMethods(), callers: given.callers ?? new Callers() };
  return function kanbanApi(req: IncomingMessage, res: ServerResponse, next?: () => void): void {
    const url = new URL(req.url ?? '/', 'http://local');
    const mcp = url.pathname.startsWith('/mcp/');
    if (!mcp && !url.pathname.startsWith('/api/')) {
      if (next) next();
      else send(res, 404, error('not_found', t('There is no such address.', 'Такого адреса нет.')));
      return;
    }
    void requestLang.run(langOfHeader(req.headers['accept-language']), () => (mcp ? handleMcp(store, options, req, res, url) : handle(store, options, req, res, url)));
  };
}

async function handle(store: Store, options: Services, req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const method = req.method ?? 'GET';
  let tenant: string | null = null;
  try {
    const guard = localOnly(req);
    if (!guard.host) return send(res, 403, error('bad_host', t('The board answers only on 127.0.0.1.', 'Доска отвечает только на 127.0.0.1.')));
    if (method !== 'GET' && !guard.origin) return send(res, 403, error('bad_origin', t('Writes come only from the board page or without Origin.', 'Запись - только со страницы доски или без Origin.')));
    const token = req.headers['x-kanban-session'];
    const fromPage = req.headers.origin !== undefined;
    const signedIn = options.sessions?.valid(typeof token === 'string' ? token : undefined) ?? false;
    if (url.pathname === '/api/session') return await session(options, req, res, method, signedIn, typeof token === 'string' ? token : undefined);
    if (url.pathname.startsWith('/api/sign-in')) return await signInWays(options, req, res, method, url.pathname, signedIn, typeof token === 'string' ? token : undefined);
    const fileRoute = FILE_ROUTE.exec(url.pathname);
    if (!signedIn && fromBrowser(req)) {
      const say = method === 'GET' ? t('Sign in to see the board.', 'Чтобы увидеть доску, войдите.') : t('Sign in to change the board.', 'Чтобы менять доску, войдите.');
      if (!fileRoute) return send(res, 401, error('sign_in_required', say));
      if (!options.sessions?.validFilesKey(filesCookie(req))) return sendText(res, 401, t('Sign in on the board page and open this file again.', 'Войдите на странице доски и откройте файл ещё раз.'));
    }
    if (fileRoute) return serveProjectFile(store, res, method, decodeURIComponent(fileRoute[1] ?? ''), url.searchParams.get('path'));
    const known = ROUTES.filter(([, rx]) => rx.test(url.pathname));
    const route = known.find(([m]) => m === method);
    if (!route) {
      return known.length
        ? send(res, 405, error('method', t('This method is not supported.', 'Метод не поддерживается.')))
        : send(res, 404, error('not_found', t('There is no such address.', 'Такого адреса нет.')));
    }
    const args = (route[1].exec(url.pathname) ?? []).slice(1).map((s) => decodeURIComponent(s));
    tenant = url.pathname.startsWith('/api/tenants/') ? (args[0] ?? null) : null;
    const actor: Actor = fromPage && signedIn ? 'human' : 'agent';
    const agent = actor === 'agent' ? agentOf(req.headers) : null;
    const claim = identity(req.headers['x-agent-claim']);
    const [status, data] = await route[2]({ store, options, args, body: () => readBody(req), query: url.searchParams, actor, agent, claim, port: req.socket.localPort ?? DEFAULT_PORT });
    send(res, status, data);
  } catch (e) {
    if (e instanceof Refusal) {
      const data: Json = error(e.code, e.message);
      // After a refused write the page gets what the file really holds, and shows exactly that.
      if (tenant !== null && (e.status === 409 || e.status === 422 || e.code === 'milestone_not_found')) {
        try {
          Object.assign(data, await payload(store, options, tenant, store.read(tenant)));
        } catch {
          /* the file is unavailable; the refusal goes out anyway */
        }
      }
      send(res, e.status, data);
    } else if (e instanceof URIError) {
      send(res, 400, error('bad_path', t('The address cannot be decoded.', 'Адрес не декодируется.')));
    } else {
      console.error(e);
      send(res, 500, error('internal', t(`Internal error: ${(e as Error).message}`, `Внутренняя ошибка: ${(e as Error).message}`)));
    }
  }
}

/** Cookies ignore the port, so two boards on one computer would overwrite each other's under one name. */
const filesCookieName = (req: IncomingMessage) => `kanban-files-${req.socket.localPort}`;

function filesCookie(req: IncomingMessage): string | undefined {
  const name = `${filesCookieName(req)}=`;
  return req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(name))?.slice(name.length);
}

/** GET: am I signed in. POST {code}, {password} or {device}: sign in, from the board page only. DELETE: sign out. */
async function session({ sessions, signIn }: Services, req: IncomingMessage, res: ServerResponse, method: string, signedIn: boolean, token: string | undefined): Promise<void> {
  if (method === 'GET') return send(res, 200, { signed_in: signedIn });
  if (method === 'DELETE') {
    sessions?.signOut(token);
    return send(res, 200, { signed_in: false }, { 'Set-Cookie': `${filesCookieName(req)}=; Path=/api/tenants; Max-Age=0` });
  }
  if (method !== 'POST') return send(res, 405, error('method', t('This method is not supported.', 'Метод не поддерживается.')));
  if (!sessions || req.headers.origin === undefined) {
    return send(res, 403, error('human_only', t('Sign-in is for a person on the board page.', 'Вход - для человека на странице доски.')));
  }
  const given = await readBody(req);
  let opened: string;
  if (given.device !== undefined) opened = sessions.open(signIn.checkDevice(given.device, req.headers.origin));
  else if (given.password === undefined) opened = sessions.signIn(given.code);
  else {
    await signIn.checkPassword(given.password);
    opened = sessions.open('password');
  }
  const cookie = `${filesCookieName(req)}=${sessions.filesKey(opened)}; Path=/api/tenants; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}`;
  return send(res, 200, { signed_in: true, token: opened }, { 'Set-Cookie': cookie });
}

/** Which ways to sign in there are, and changing them: only for a human who is signed in on the board page. */
async function signInWays({ signIn: ways, sessions }: Services, req: IncomingMessage, res: ServerResponse, method: string, path: string, signedIn: boolean, token: string | undefined): Promise<void> {
  if (method === 'GET' && path === '/api/sign-in') return send(res, 200, { ...ways.ways() });
  const origin = req.headers.origin;
  if (origin === undefined) return send(res, 403, error('human_only', t('Sign-in is for a person on the board page.', 'Вход - для человека на странице доски.')));
  if (method === 'POST' && path === '/api/sign-in/challenge') return send(res, 200, { challenge: ways.challenge() });
  if (!signedIn) return send(res, 401, error('sign_in_required', t('Sign in first.', 'Сначала войдите.')));
  const device = /^\/api\/sign-in\/devices\/([\w-]+)$/.exec(path)?.[1];
  if (method === 'PUT' && path === '/api/sign-in/password') {
    await ways.setPassword((await readBody(req)).password);
    sessions?.end('password', token);
  } else if (method === 'DELETE' && path === '/api/sign-in/password') {
    ways.dropPassword();
    sessions?.end('password', token);
  } else if (method === 'POST' && path === '/api/sign-in/devices') ways.addDevice(await readBody(req), origin);
  else if (method === 'DELETE' && device !== undefined) {
    ways.dropDevice(device);
    sessions?.end(device, token);
  } else return send(res, 404, error('not_found', t('There is no such address.', 'Такого адреса нет.')));
  return send(res, 200, { ...ways.ways() });
}

// The one way to write to a board. The HTTP API (api.ts) and the connector for agents (mcp.ts) both go through `write`, so
// the rules and the activity log are the same whichever door was used.

import { ACCEPTED_STAGES, Refusal, findCard, isHandOver, isReturn, localIso, ownDecisionsOf, takeRefusal } from '../src/domain/board.ts';
import type { Actor, Board, Card, Gate, Milestone, Place, Report, SavedForecast, StageId } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import { forecastToSave } from '../src/domain/economics.ts';
import { appendActivity, assertLogWritable, notAnotherThan, retied, tiesOf, tracesOf, writtenIn } from './activity.ts';
import type { ActivityFacts, AgentIdentity } from './activity.ts';
import { cleanTakeOver } from './claims.ts';
import type { Claimant, Claims } from './claims.ts';
import { OWNER } from './db.ts';
import { defaultConfigPath, loadEconomicsConfig } from './economics.ts';
import { Prices } from './prices.ts';
import type { Caller, Desk } from './desk.ts';
import type { Pulls } from './pulls.ts';
import type { Store } from './store.ts';

/** Who writes and where. */
export interface Writer {
  readonly store: Store;
  readonly tenant: string;
  readonly actor: Actor;
  readonly agent: AgentIdentity | null;
  readonly claims: Claims;
  /** The key of the card the agent holds, if it passed one. */
  readonly claim: string | null;
  /** The conversation, when the agent names it by itself. Not the same as a connection: several talks may share one. */
  readonly conversation: string | null;
  /** The agent is told its key in every answer, so its first write to a card in Plan or Build may take the card. */
  readonly takes: boolean;
  /** The file with the prices, for the forecast a card gets when its work starts. By default the one the Costs page uses. */
  readonly economicsConfig?: string;
}

export const claimant = (who: Writer): Claimant => ({ by: who.agent?.name ?? null, key: who.claim, conversation: who.conversation });

export const now = () => localIso(new Date());

export const CARD_ID = /^K-\d{3,}$/;

export interface Write {
  readonly action: string;
  readonly card?: string;
  /** For a write about several cards, instead of `card`: those of them that have moved get a line of the log each. */
  readonly cards?: readonly string[];
  /** For a write that is about no card: the milestone, and the names of what was sent (timelineFacts in activity.ts). */
  readonly milestone?: string;
  /** For a write about a pinned requirement (requirementFacts in activity.ts). */
  readonly requirement?: string;
  readonly fields?: readonly string[];
  readonly base: unknown;
}

export function log(who: Writer, ...lines: readonly (Pick<ActivityFacts, 'action'> & Partial<ActivityFacts>)[]): void {
  if (!who.store.meta(who.tenant).board_exists) return; // a refusal must not create board/ in someone's project
  const at = now();
  appendActivity(
    who.store.projectDir(who.tenant),
    ...lines.map((facts) => ({ at, actor: who.actor, agent: who.agent, card: null, from: null, to: null, fields: [], refused: null, board_version: null, ...facts })),
  );
}

const placeOf = (board: Board, id: string | undefined): { card: Card; place: string } | null => {
  for (const [list, place] of [[board.cards, null], [board.archive, 'archive'], [board.trash, 'trash']] as const) {
    const card = list.find((c) => c.id === id);
    if (card) return { card, place: place ?? card.stage };
  }
  return null;
};

/** Prices or a spend log that cannot be read stop the forecast, not the work: the Costs page says what is wrong with them. */
function forecastNow(who: Writer, board: Board, card: Card): SavedForecast | null {
  try {
    const config = new Prices(who.store.db).history(loadEconomicsConfig(who.economicsConfig ?? defaultConfigPath()));
    return forecastToSave(who.tenant, board, card, who.store.readUsage(who.tenant), config, now());
  } catch {
    return null;
  }
}

/** What a move means for the hand-overs. `null`: nothing. */
function handedOver(who: Writer, was: Place, card: Card, report: Report | null): (() => void) | null {
  const last = card.history.at(-1);
  if (last === undefined || was === card.stage) return null;
  const { handOvers } = who.store;
  const accepted = (place: Place) => ACCEPTED_STAGES.includes(place as StageId);
  const person = who.actor === 'human' ? OWNER : null;
  const by = { at: last.at, agent: who.actor === 'human' ? null : (who.agent?.name ?? ''), model: who.agent?.model ?? null };
  if (isHandOver(was, card.stage)) return () => handOvers.add(who.tenant, card, { ...by, ...report, own_decisions: last.own_decisions ?? [] });
  if (accepted(was) && !accepted(card.stage)) return () => void handOvers.settle(who.tenant, card, 'reopened', last.at, last.reason ?? null, person);
  if (was !== 'verify') return null;
  const outcome = accepted(card.stage) ? 'accepted' : isReturn(was, card.stage) ? 'returned' : null;
  if (outcome === null) return null;
  const note = last.word ?? last.reason ?? null;
  return () => {
    if (handOvers.settle(who.tenant, card, outcome, last.at, note, person)) return;
    // Handed over before the board kept this: there is no report, but how it stood is worth keeping.
    handOvers.add(who.tenant, card, { at: last.at, agent: null, model: null, own_decisions: ownDecisionsOf(card)[0]?.list ?? [] });
    handOvers.settle(who.tenant, card, outcome, last.at, note, person);
  };
}

/**
 * Every write to a board goes through here: the gate is built, the command runs, the outcome lands in the activity log.
 * `claim` is the key of the card, when the writer holds it after the write.
 */
export function write<R>(who: Writer, w: Write, command: (board: Board, gate: Gate) => R): { board: Board; result: R; claim: string | null } {
  const dir = who.store.projectDir(who.tenant);
  assertLogWritable(dir);
  const known = w.card !== undefined && CARD_ID.test(w.card) ? w.card : null;
  const several = (w.cards ?? []).filter((id) => typeof id === 'string' && CARD_ID.test(id));
  const name = who.agent?.name ?? null;
  let report: Report | null = null;
  let kept: { commit: () => void; rollback: () => void } | null = null;
  const gateAt = (id: string | null): Gate => ({
    actor: who.actor,
    onHandOver: (said) => (report = said),
    name,
    notAnother: (other) => (id === null ? 'unknown' : notAnotherThan(tracesOf(dir, id), other ?? name)),
    forecast: (board, card) => forecastNow(who, board, card),
  });
  const gate: Gate = { ...gateAt(known), at: gateAt };
  let before: { card: Card; place: string } | null = null;
  const stood = new Map<string, { card: Card; place: string }>();
  let ties: ReturnType<typeof tiesOf> = new Map();
  try {
    if (who.actor === 'agent' && w.card) who.claims.check(dir, w.card, claimant(who));
    const done = who.store.mutate(who.tenant, w.base, (board) => {
      before = structuredClone(placeOf(board, w.card));
      for (const id of several) {
        const at = placeOf(board, id);
        if (at) stood.set(id, structuredClone(at));
      }
      if (w.card === undefined) ties = tiesOf(board);
      return command(board, gate);
    }, (board) => {
      const one = before as { card: Card; place: string } | null;
      const were = one === null ? [...stood] : [[one.card.id, one] as const];
      const keep = were.flatMap(([id, was]) => {
        const card = board.cards.find((c) => c.id === id);
        return (card && handedOver(who, was.place as Place, card, report)) ?? [];
      });
      if (keep.length === 0) return;
      kept = who.store.db.begin();
      keep.forEach((put) => put());
    });
    (kept as { commit: () => void } | null)?.commit();
    kept = null;
    const was = before as { card: Card; place: string } | null;
    const created = w.action === 'create' ? (done.result as Card).id : w.card;
    const is = placeOf(done.board, created);
    if (was && !is && w.card) who.store.forget(who.tenant, w.card);
    const fields = w.fields ?? (was && is ? writtenIn(was.card, is.card) : []);
    const milestone = w.action === 'timeline_add' ? (done.result as Milestone).id : w.milestone;
    const about = { ...(milestone ? { milestone } : {}), ...(w.requirement ? { requirement: w.requirement } : {}), board_version: done.board.version };
    const moved = [...stood].flatMap(([id, at]) => {
      const now = placeOf(done.board, id);
      return now === null || now.place === at.place ? [] : [{ id, from: at, to: now }];
    });
    log(
      who,
      ...(w.cards === undefined
        ? [{ action: w.action, card: created ?? null, from: was?.place ?? null, to: is?.place ?? null, fields, ...about }]
        : moved.map(({ id, from, to }) => ({ action: w.action, card: id, from: from.place, to: to.place, fields: writtenIn(from.card, to.card), ...about }))),
      ...retied(ties, done.board).map(({ card, place }) => ({ action: 'update', card, from: place, to: place, fields: ['milestone'], ...about })),
    );
    for (const { id, from, to } of moved) who.claims.settle(dir, id, { ...claimant(who), actor: who.actor, takes: false }, from.place, to.place);
    const claim = w.card && CARD_ID.test(w.card) ? who.claims.settle(dir, w.card, { ...claimant(who), actor: who.actor, takes: who.takes || who.conversation !== null }, was?.place ?? null, is?.place ?? null) : null;
    return { ...done, claim };
  } catch (e) {
    (kept as { rollback: () => void } | null)?.rollback();
    // Rules that said no are worth knowing about: an agent that keeps knocking on a human's door shows up here.
    if (e instanceof Refusal && (e.status === 403 || e.status === 422 || e.code === 'card_taken')) {
      log(who, { action: w.action, card: w.card && CARD_ID.test(w.card) ? w.card : null, ...(w.milestone ? { milestone: w.milestone } : {}), ...(w.requirement ? { requirement: w.requirement } : {}), refused: e.code });
    }
    throw e;
  }
}

/** An agent says it is working on the card. The board file does not change: see claims.ts. */
export function takeCard(who: Writer, id: string, takeOver: unknown): { card: Card; claim: string } {
  const board = who.store.read(who.tenant);
  const card = findCard(board, id);
  const dir = who.store.projectDir(who.tenant);
  assertLogWritable(dir);
  try {
    if (who.actor !== 'agent') throw new Refusal('agent_only', t('A person does not need to take a card: nothing holds them up.', 'Человеку брать карточку не нужно: его ничто не держит.'), 403);
    const refusal = takeRefusal(board, card, now().slice(0, 10));
    if (refusal) throw refusal;
    const reason = cleanTakeOver(takeOver);
    const { key, from } = who.claims.take(dir, id, claimant(who), reason);
    if (from !== 'self') log(who, { action: 'take', card: id, fields: from === 'other' ? ['take_over'] : [] });
    return { card, claim: key };
  } catch (e) {
    if (e instanceof Refusal) log(who, { action: 'take', card: id, refused: e.code });
    throw e;
  }
}

/** Stop holding the card: the agent that holds it, or a human for any card. */
export function leaveCard(who: Writer, id: string): boolean {
  findCard(who.store.read(who.tenant), id);
  const dir = who.store.projectDir(who.tenant);
  assertLogWritable(dir);
  try {
    if (who.actor === 'agent') who.claims.check(dir, id, claimant(who));
    const freed = who.claims.free(dir, id);
    if (freed) log(who, { action: 'leave', card: id });
    return freed;
  } catch (e) {
    if (e instanceof Refusal) log(who, { action: 'leave', card: id, refused: e.code });
    throw e;
  }
}

/** How long an agent waits for GitHub. Then it gets what the board knew before. */
const PULLS_WAIT_MS = 4_000;

/** The board of a project on this computer, for the tools of an agent. */
export function localDesk(at: Pick<Writer, 'store' | 'tenant' | 'claims' | 'economicsConfig'> & { readonly pulls: Pulls }, caller: Caller): Desk {
  const { pulls, ...place } = at;
  // The agent is told its key in every answer, so its first write may take the card.
  const who: Writer = { ...place, ...caller, actor: 'agent', takes: true };
  const dir = who.store.projectDir(who.tenant);
  return {
    project: who.tenant,
    read: () => who.store.read(who.tenant),
    now,
    write: (w, command) => write(who, { ...w, base: undefined }, command),
    held: () => Object.fromEntries(Object.entries(who.claims.held(dir)).map(([id, h]) => [id, { ...h, yours: who.claims.keyOf(dir, id, claimant(who)) !== null }])),
    take: (id, takeOver) => takeCard(who, id, takeOver),
    leave: (id) => leaveCard(who, id),
    lastHandOver: (card) => who.store.handOvers.of(who.tenant, card)[0],
    pulls: (cards) => pulls.ofCards(dir, cards, PULLS_WAIT_MS),
  };
}

// Who is working on which card, so that two agents do not do the same work or write over each other.
//
// An agent takes a card and gets a key; while it holds the card, writes of other agents to it are refused. Agents do not
// tell the board which conversation they are (some name the client only), hence a key and not a name.
//
// THIS IS AN AGREEMENT, NOT A LOCK AGAINST AN ENEMY: any agent may take a card over if it says why, and the log shows it.
// A human is never held up: they write to any card and can free it on the page.
//
// A hold ends when the card leaves the work stages (handed over in Verify, returned to Inbox, shelved), when the agent
// leaves it, or two hours after the last write: a crashed session must not keep a card for ever. The holder that comes
// back later simply goes on, if nobody has taken the card meanwhile.
//
// WHERE IT IS KEPT: in the board's own .cache/, one file per projects root, not in the project. It is about this computer and
// this hour, and would only make noise in the project's git. A record that makes no sense is dropped, not obeyed: work must
// not stop because of a cache.

import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { Refusal, isWipStage } from '../src/domain/board.ts';
import type { Actor, StageId } from '../src/domain/board.ts';
import { t } from '../src/i18n/index.ts';
import { writeJson } from './write-json.ts';

export const LEASE_MS = 2 * 60 * 60_000;
/** A hold nobody came back to is forgotten after a week. */
const FORGET_MS = 7 * 24 * 60 * 60_000;
const REASON_MAX = 200;

/** Stages where a card is being worked on. Out of them the hold ends by itself. */
const WORK: readonly string[] = ['discovery', 'design', 'plan', 'build'] satisfies StageId[];
export const isWork = (place: string): boolean => WORK.includes(place);

export interface Claim {
  readonly key: string;
  /** What the agent calls itself; `null` if it does not say. */
  readonly by: string | null;
  /** The conversation, when the agent does name it: then the key may be left out. */
  readonly conversation: string | null;
  readonly since: number;
  readonly last: number;
  /** Why it was taken from another agent. */
  readonly reason: string | null;
}

/** What everyone may see: all but the key. */
export interface Held {
  readonly by: string | null;
  /** ISO times: when the card was taken, and the last write of the holder. */
  readonly since: string;
  readonly last_write: string;
  readonly reason: string | null;
}

/** The agent that is asking. */
export interface Claimant {
  readonly by: string | null;
  readonly key: string | null;
  readonly conversation: string | null;
}

type Cards = Record<string, Claim>;
type All = Record<string, Cards>;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isTime = (v: unknown, now: number): v is number => typeof v === 'number' && v >= 0 && v <= now + LEASE_MS;
const isText = (v: unknown): v is string | null => v === null || typeof v === 'string';
const isClaim = (v: unknown, now: number): v is Claim =>
  isObj(v) && typeof v.key === 'string' && v.key !== '' && isText(v.by) && isText(v.conversation) && isText(v.reason) && isTime(v.since, now) && isTime(v.last, now);

/** One project may be reached by two names (a junction, another case of letters): the hold is on the folder itself. */
const folder = (dir: string): string => {
  try {
    return realpathSync.native(dir);
  } catch {
    return dir;
  }
};

export class Claims {
  readonly #path: string | null;
  readonly #now: () => number;
  #memory: All;
  /** The file could not be written, so it is behind: what is remembered counts. */
  #behind = false;

  /** Without a path the holds live in memory only, and `memory` is what is known already: for whoever keeps them elsewhere. */
  constructor(path: string | null = null, now: () => number = Date.now, memory: Readonly<All> = {}) {
    this.#path = path;
    this.#now = now;
    this.#memory = memory;
  }

  /** The holds with their keys, for whoever keeps them elsewhere. */
  all(dir: string): Readonly<Cards> {
    return this.#all()[folder(dir)] ?? {};
  }

  #all(): All {
    if (this.#path === null || this.#behind || !existsSync(this.#path)) return this.#memory;
    try {
      const raw: unknown = JSON.parse(readFileSync(this.#path, 'utf8'));
      if (!isObj(raw)) return this.#memory;
      const now = this.#now();
      return Object.fromEntries(Object.entries(raw).filter(([, cards]) => isObj(cards)).map(([dir, cards]) => [dir, Object.fromEntries(Object.entries(cards as Cards).filter(([, c]) => isClaim(c, now)))]));
    } catch {
      return this.#memory;
    }
  }

  #save(project: string, change: (cards: Cards) => void): void {
    const dir = folder(project);
    const all = structuredClone(this.#all());
    const cards = all[dir] ?? {};
    change(cards);
    const now = this.#now();
    all[dir] = Object.fromEntries(Object.entries(cards).filter(([, c]) => now - c.last < FORGET_MS));
    if (Object.keys(all[dir]).length === 0) delete all[dir];
    this.#memory = all;
    if (this.#path === null) return;
    try {
      writeJson(this.#path, all);
      this.#behind = false;
    } catch (e) {
      this.#behind = true;
      console.error(`[kanban] ${this.#path} was not written: ${(e as Error).message}`);
    }
  }

  #of(dir: string, card: string): Claim | null {
    return this.#all()[folder(dir)]?.[card] ?? null;
  }

  #alive(c: Claim): boolean {
    return this.#now() - c.last < LEASE_MS;
  }

  static #is(c: Claim, who: Claimant): boolean {
    return c.key === who.key || (c.conversation !== null && c.conversation === who.conversation);
  }

  static #held(c: Claim): Held {
    return { by: c.by, since: new Date(c.since).toISOString(), last_write: new Date(c.last).toISOString(), reason: c.reason };
  }

  /** Cards held right now. */
  held(dir: string): Record<string, Held> {
    return Object.fromEntries(Object.entries(this.#all()[folder(dir)] ?? {}).filter(([, c]) => this.#alive(c)).map(([id, c]) => [id, Claims.#held(c)]));
  }

  /** The key of a card this agent holds; `null` if it does not. A hold that ran out is still its own until taken. */
  keyOf(dir: string, card: string, who: Claimant): string | null {
    const c = this.#of(dir, card);
    return c && Claims.#is(c, who) ? c.key : null;
  }

  /** Stops an agent whose card is held by another one. */
  check(dir: string, card: string, who: Claimant): void {
    const c = this.#of(dir, card);
    if (!c || !this.#alive(c) || Claims.#is(c, who)) return;
    const minutes = Math.floor((this.#now() - c.last) / 60_000);
    const by = c.by ?? t('another agent', 'другой агент');
    const why = c.reason === null ? '' : t(` It took the card over: "${c.reason}".`, ` Он забрал карточку: "${c.reason}".`);
    throw new Refusal(
      'card_taken',
      t(
        `${card} is being worked on by ${by}; its last write was ${minutes} min ago.${why} Take another card. If this is your own work and you lost the claim, or the human told you to take the card over, take it with take_over and say why.`,
        `Над ${card} работает ${by}; последняя запись - ${minutes} мин назад.${why} Возьмите другую карточку. Если это ваша же работа и ключ потерян или человек велел забрать карточку, возьмите её с take_over и напишите почему.`,
      ),
      409,
    );
  }

  /** Take the card, or go on holding it. The same holder keeps its key. `from` tells whether another agent has lost it. */
  take(dir: string, card: string, who: Claimant, takeOver: string | null = null): { readonly key: string; readonly from: 'nobody' | 'self' | 'other' } {
    if (takeOver === null) this.check(dir, card, who);
    const now = this.#now();
    const was = this.#of(dir, card);
    const mine = was !== null && Claims.#is(was, who);
    const lost = was !== null && !mine && this.#alive(was);
    const next: Claim = mine
      ? { ...was, conversation: was.conversation ?? who.conversation, last: now }
      : { key: randomBytes(4).toString('hex'), by: who.by, conversation: who.conversation, since: now, last: now, reason: lost ? takeOver : null };
    this.#save(dir, (cards) => {
      cards[card] = next;
    });
    return { key: next.key, from: mine ? 'self' : lost ? 'other' : 'nobody' };
  }

  /** What a write does to the hold on the card. Returns the key if the writer holds the card now. `takes`: a write in Plan or Build takes it. */
  settle(dir: string, id: string, who: Claimant & { readonly actor: Actor; readonly takes: boolean }, from: string | null, to: string | null): string | null {
    const moved = from !== to;
    // A human who sends a card back to work takes it from its reviewer: the author has to be able to go on.
    const sentBack = moved && who.actor === 'human' && from !== null && !isWork(from);
    if (to === null || sentBack || (moved && !isWork(to))) {
      this.free(dir, id);
      return null;
    }
    if (who.actor !== 'agent') return null;
    const mine = this.keyOf(dir, id, who) !== null;
    return mine || (who.takes && isWipStage(to)) ? this.take(dir, id, who).key : null;
  }

  /** Forget the hold. True if there was one. */
  free(dir: string, card: string): boolean {
    const was = this.#of(dir, card);
    if (!was) return false;
    this.#save(dir, (cards) => {
      delete cards[card];
    });
    return this.#alive(was);
  }
}

/** Why the card is taken from another agent: one line, required. */
export function cleanTakeOver(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  const said = typeof v === 'string' ? v.split(/\s+/).filter(Boolean).join(' ') : '';
  if (!/[\p{L}\p{N}]/u.test(said)) throw new Refusal('reason_required', t('take_over must say in one line why you take the card from another agent.', 'take_over - одной строкой, почему вы забираете карточку у другого агента.'));
  if (said.length > REASON_MAX) throw new Refusal('reason_too_long', t(`take_over: no longer than ${REASON_MAX} characters.`, `take_over - не длиннее ${REASON_MAX} знаков.`));
  return said;
}

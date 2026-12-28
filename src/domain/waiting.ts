// What waits for a person: work to accept or send back, code that came after the acceptance, questions of agents, and milestones that lack only a word. The
// page makes the list from the board it shows; a server gathers it from the tables of all the projects of the person. What waits, for whom, what a line
// says and which comes first is decided here, so that both say the same.
import { ACCEPTED_STAGES, acceptedAt, brokenBy, criteriaDone, decisionsOf, isAccepted, isHandOver, isReturn, openQuestions } from './board.ts';
import type { Board, Card, Milestone, Place, Question, StageId, StageMove } from './board.ts';
import { inOrder, partsOf, standingOf } from './timeline.ts';
import type { Alone } from './together.ts';

/** In the order they are shown. An agent stands still while its question waits; then what takes one press, and what takes more than that. */
export const WAITS_FOR = ['question', 'ready', 'check', 'unmet', 'code', 'milestone'] as const;
export type WaitsFor = (typeof WAITS_FOR)[number];

export interface WaitingLine {
  readonly project: string;
  readonly waits: WaitsFor;
  /** Of the card, or of the milestone. */
  readonly id: string;
  /** Of the card or of the milestone; of a question, its own words. */
  readonly title: string;
  /** Since when. `null`: the board does not know. */
  readonly since: string | null;
  /** Who handed the work over or asks: an empty string is an agent that gave no name, `null` a person, or nobody knows who. */
  readonly agent: string | null;
  /** Whose agent that is: an agent hears its own person. Whoever has moved the card by hand is not the person of the agent that did the work. */
  readonly yours: boolean;
  /** Somebody else's, by their name. `null`: the reader's own, or nobody knows whose. */
  readonly person: string | null;
  /** How many criteria are met, and how many there are. */
  readonly met: readonly [met: number, all: number] | null;
  /** The number of the question on its card. */
  readonly question: number | null;
  /** Only of work that is ready: why it is accepted by itself (together.ts); `null`: together with others like it. Left out: nobody has said. */
  readonly alone?: Alone | null;
}

/** One line of the list and no other: a card may wait with its work and with two questions at once. */
/** Which line it is, wherever it is drawn. */
export type LineAt = Pick<WaitingLine, 'project' | 'id' | 'question'>;
export const lineKey = ({ project, id, question }: LineAt): string => `${project}/${id}${question === null ? '' : `/${question}`}`;

/**
 * What work in Verify waits for: one word; what only a person can check; or there is something that does not hold, or that nobody has looked at. `broken`: it
 * breaks what was accepted before (brokenBy).
 */
export function handedOver(card: Pick<Card, 'criteria'>, broken = false): 'ready' | 'check' | 'unmet' {
  if (broken) return 'unmet';
  if (criteriaDone(card)) return 'ready';
  const rest = card.criteria.filter((c) => !c.done);
  return rest.length > 0 && rest.every((c) => c.check_by === 'human' && !c.failed) ? 'check' : 'unmet';
}

const time = (line: WaitingLine): number => (line.since === null ? Infinity : Date.parse(line.since));
const number = (line: WaitingLine): number => Number(line.id.slice(2));
/** Whoever has waited longest is the first; a time nobody knows is the last. */
const longest = (a: WaitingLine, b: WaitingLine): number => {
  const [x, y] = [time(a), time(b)];
  return x === y ? number(a) - number(b) || (a.question ?? 0) - (b.question ?? 0) || (a.project < b.project ? -1 : 1) : x < y ? -1 : 1;
};
const step = (line: WaitingLine): number => WAITS_FOR.indexOf(line.waits);

/** The list: group by group, and in a group by how long it waits. */
export const inOrderOfWaiting = (lines: readonly WaitingLine[]): WaitingLine[] => [...lines].sort((a, b) => step(a) - step(b) || longest(a, b));

/** The few that are shown where there is no room for all: questions first, because an agent stands still, and then whatever has waited longest. */
export const mostUrgent = (lines: readonly WaitingLine[], few: number): WaitingLine[] =>
  [...lines].sort((a, b) => Number(b.waits === 'question') - Number(a.waits === 'question') || longest(a, b)).slice(0, few);

export interface Waiting {
  /** In Verify, with every criterion met: one press from being accepted. */
  readonly ready: readonly Card[];
  /** In Verify, with something not met or not checked, or with something broken that was accepted before. */
  readonly unmet: readonly Card[];
  /** Accepted, and the pull request has other code since. */
  readonly changed: readonly Card[];
  readonly questions: ReadonlyArray<{ readonly card: Card; readonly question: Question }>;
  /** All their cards are accepted. Whether that was all of the milestone, only a person knows. */
  readonly milestones: readonly Milestone[];
  readonly total: number;
}
/** `write`: works on the board. `lead`: accepts work. */
export interface Decides {
  readonly write: boolean;
  readonly lead: boolean;
}

/**
 * Whoever only looks at the board decides nothing on it, and whoever does not accept work is not told that it waits for them. `changed`: whether there is
 * other code now than the one that was accepted with the card.
 */
export function whatWaits(board: Board, can: Decides, changed: (card: Card) => boolean): Waiting {
  const { cards, timeline } = board;
  const accepts = can.write && can.lead;
  const verify = accepts ? cards.filter((c) => c.stage === 'verify') : [];
  const other = accepts ? cards.filter((c) => ACCEPTED_STAGES.includes(c.stage) && changed(c)) : [];
  const questions = can.write ? cards.flatMap((card) => openQuestions(card).map((question) => ({ card, question }))) : [];
  const parts = partsOf(board);
  // Nobody asks for anything of a cancelled project.
  const milestones = accepts && !timeline?.cancelled ? inOrder(timeline?.milestones ?? []).filter((m) => standingOf(m, parts.get(m.id)) === 'accepted') : [];
  const isReady = (c: Card) => criteriaDone(c) && brokenBy(board, c).length === 0;
  return { ready: verify.filter(isReady), unmet: verify.filter((c) => !isReady(c)), changed: other, questions, milestones, total: verify.length + other.length + questions.length + milestones.length };
}

/** Since the last move into the stage, or since the card was created. */
export const inStageSince = (card: Pick<Card, 'history' | 'stage' | 'created_at'>): string => [...card.history].reverse().find((h) => h.to === card.stage)?.at ?? card.created_at;

/** What the log says of a move. */
export interface Logged {
  readonly card: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly refused: string | null;
  readonly actor: string;
  readonly agent: { readonly name: string | null } | null;
}
/** The agent that handed the card over the last time, by the log, the newest first. `null`: a person did, or it was too long ago for the log. */
export function handedBy(card: string, log: readonly Logged[]): string | null {
  const line = log.find((e) => e.card === card && e.refused === null && isHandOver(e.from as Place, e.to as Place));
  return line?.actor === 'agent' ? (line.agent?.name ?? '') : null;
}

/** What waits on one board, as lines of the list, for the one person who works on it: every agent is theirs. `alone`: asked about work that is ready. */
export function linesOf(project: string, board: Board, can: Decides, changed: (card: Card) => boolean, log: readonly Logged[], alone: (card: Card) => Alone | null | undefined = () => undefined): WaitingLine[] {
  const waits = whatWaits(board, can, changed);
  const nothing = { project, since: null, agent: null, yours: true, person: null, met: null, question: null };
  return inOrderOfWaiting([
    ...waits.questions.map(({ card, question: q }): WaitingLine => ({ ...nothing, waits: 'question', id: card.id, title: q.text, since: q.at, agent: q.asked_by, question: q.id })),
    ...[...waits.ready, ...waits.unmet].map((c): WaitingLine => ({ ...nothing, waits: handedOver(c, brokenBy(board, c).length > 0), id: c.id, title: c.title, since: inStageSince(c), agent: handedBy(c.id, log), met: [c.criteria.filter((x) => x.done).length, c.criteria.length], ...(waits.ready.includes(c) ? { alone: alone(c) } : {}) })),
    ...waits.changed.map((c): WaitingLine => ({ ...nothing, waits: 'code', id: c.id, title: c.title })),
    ...waits.milestones.map((m): WaitingLine => ({ ...nothing, waits: 'milestone', id: m.id, title: m.title })),
  ]);
}

// ------------------------------------------------------------------------------------------- what no agent has heard of

/** The same moment, whatever the zone it is written in. */
export const sameTime = (a: string | null | undefined, b: string | null | undefined): boolean => Boolean(a && b) && Date.parse(a as string) === Date.parse(b as string);

/** The work came back, and it has not been handed over again, wherever the card has been moved since. */
export function backIn(card: Pick<Card, 'history'>): StageMove | null {
  const last = [...card.history].reverse().find((m) => m.to === 'verify' || isAccepted(m.to as StageId) || isReturn(m.from, m.to));
  return last !== undefined && isReturn(last.from, last.to) ? last : null;
}

/** A decision an agent has to hear of: work that came back, or (`question`) an answer. */
export interface Unheard extends Pick<WaitingLine, 'project' | 'id' | 'question'> {
  /** When the board wrote it down. A card may come back twice, and those are two decisions. */
  readonly at: string;
}

/**
 * The decisions that hold on this card: the return it still stands after, and the answers. Nobody goes on with accepted work, so nobody has to hear what was
 * answered before that. What was answered since, somebody has asked about work that is accepted already, and waits.
 */
export function decidedOn(card: Pick<Card, 'stage' | 'history' | 'questions'>): Pick<Unheard, 'question' | 'at'>[] {
  const back = backIn(card);
  const accepted = isAccepted(card.stage) ? acceptedAt(card) : null;
  const answers = decisionsOf(card).filter((q) => accepted === null || Date.parse(q.closed_at as string) >= Date.parse(accepted));
  return [...(back === null ? [] : [{ question: null, at: back.at }]), ...answers.map((q) => ({ question: q.id, at: q.closed_at as string }))];
}

/**
 * What a person has decided on one board, and no agent knows of yet: none has read the line about it in the journal, or written to the card since. The
 * board does not wake agents. `log`: the newest first; where it does not reach back to the decision, the card says by itself whether it was written to.
 */
export function unheardIn(project: string, board: Pick<Board, 'cards' | 'journal'>, log: ReadonlyArray<Logged & { readonly at: string; readonly action: string }>): Unheard[] {
  return board.cards.flatMap((card) =>
    decidedOn(card).flatMap(({ question, at }) => {
      if (!board.journal.some((j) => j.card === card.id && sameTime(j.at, at))) return [];
      const lines = log.filter((e) => e.card === card.id && e.refused === null);
      const same = lines.map((e) => (question === null ? isReturn(e.from as Place, e.to as Place) : e.action === 'answer') && Date.parse(e.at) >= Date.parse(at)).lastIndexOf(true);
      const heard = same === -1 ? Date.parse(card.updated_at) > Date.parse(at) : lines.slice(0, same).some((e) => e.actor === 'agent');
      return heard ? [] : [{ project, id: card.id, question, at }];
    }),
  );
}

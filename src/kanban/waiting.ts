// What waits for the person: work to accept or send back, code that came after the acceptance, questions of agents, and milestones that lack only a word. One count for the
// button over the board and for its list.
import { ACCEPTED_STAGES, STAGES, criteriaDone, openQuestions } from '../domain/board';
import type { Board, Card, Criterion, Milestone, Question, StageId } from '../domain/board';
import { inOrder, partsOf, standingOf } from '../domain/timeline';
import type { PullsReport } from '../api/client';
import type { Abilities } from './abilities';

export interface Waiting {
  /** In Verify, with every criterion met: one press from being accepted. */
  readonly ready: readonly Card[];
  /** In Verify, with something not met or not checked. */
  readonly unmet: readonly Card[];
  /** Accepted, and the pull request has other code since. */
  readonly changed: readonly Card[];
  readonly questions: ReadonlyArray<{ readonly card: Card; readonly question: Question }>;
  /** All their cards are accepted. Whether that was all of the milestone, only a person knows. */
  readonly milestones: readonly Milestone[];
  readonly total: number;
}

/** Whoever only looks at the board decides nothing on it, and whoever does not accept work is not told that it waits for them. */
export function waitingFor(board: Board, can: Pick<Abilities, 'write' | 'lead'>, pulls: PullsReport | null = null): Waiting {
  const { cards, timeline } = board;
  const accepts = can.write && can.lead;
  const verify = accepts ? cards.filter((c) => c.stage === 'verify') : [];
  const changed = accepts ? cards.filter((c) => changedOf(c, pulls).length > 0) : [];
  const ready = verify.filter(criteriaDone);
  const unmet = verify.filter((c) => !criteriaDone(c));
  const questions = can.write ? cards.flatMap((card) => openQuestions(card).map((question) => ({ card, question }))) : [];
  const parts = partsOf(board);
  // Nobody asks for anything of a cancelled project.
  const milestones = accepts && !timeline?.cancelled ? inOrder(timeline?.milestones ?? []).filter((m) => standingOf(m, parts.get(m.id)) === 'accepted') : [];
  return { ready, unmet, changed, questions, milestones, total: verify.length + changed.length + questions.length + milestones.length };
}

/** Pull requests of an accepted card with code that was not accepted. */
export const changedOf = (card: Pick<Card, 'id' | 'stage'>, pulls: PullsReport | null) => (ACCEPTED_STAGES.includes(card.stage) ? (pulls?.cards[card.id] ?? []).filter((p) => p.changed) : []);

/** The criteria that keep a card from being accepted: what does not hold first, then what nobody has checked. */
export const unmetOf = (card: Pick<Card, 'criteria'>): Criterion[] => [...card.criteria.filter((c) => !c.done && c.failed), ...card.criteria.filter((c) => !c.done && !c.failed)];

/** Where work goes when it is sent back: to where it was handed over from. A card that came past Plan and Build goes to Build, where work is done. */
export function returnStage(card: Pick<Card, 'history'>): StageId {
  const from = card.history.filter((h) => h.to === 'verify').at(-1)?.from;
  const at = (id: string | undefined) => STAGES.findIndex((s) => s.id === id);
  return at(from) >= at('plan') && at(from) < at('verify') ? (from as StageId) : 'build';
}

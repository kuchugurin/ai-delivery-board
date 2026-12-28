// What waits for the person on the board that is open, and where a card goes when it is sent back. The rules are in domain/waiting.ts: here they are asked
// with what the page knows about pull requests.
import { ACCEPTED_STAGES, STAGES } from '../domain/board';
import type { Board, Card, Criterion, StageId } from '../domain/board';
import { whatWaits } from '../domain/waiting';
import type { Decides, Waiting } from '../domain/waiting';
import type { PullsReport } from '../api/client';

/** Pull requests of an accepted card with code that was not accepted. */
export const changedOf = (card: Pick<Card, 'id' | 'stage'>, pulls: PullsReport | null) => (ACCEPTED_STAGES.includes(card.stage) ? (pulls?.cards[card.id] ?? []).filter((p) => p.changed) : []);

/** One count for the button over the board and for the page it opens. */
export const waitingFor = (board: Board, can: Decides, pulls: PullsReport | null = null): Waiting => whatWaits(board, can, (card) => changedOf(card, pulls).length > 0);

/** The criteria that keep a card from being accepted: what does not hold first, then what nobody has checked. */
export const unmetOf = (card: Pick<Card, 'criteria'>): Criterion[] => [...card.criteria.filter((c) => !c.done && c.failed), ...card.criteria.filter((c) => !c.done && !c.failed)];

/** Where work goes when it is sent back: to where it was handed over from. A card that came past Plan and Build goes to Build, where work is done. */
export function returnStage(card: Pick<Card, 'history'>): StageId {
  const from = card.history.filter((h) => h.to === 'verify').at(-1)?.from;
  const at = (id: string | undefined) => STAGES.findIndex((s) => s.id === id);
  return at(from) >= at('plan') && at(from) < at('verify') ? (from as StageId) : 'build';
}

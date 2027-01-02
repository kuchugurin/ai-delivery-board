// What the person may do with this board, and what the place where it is kept can do. The board of this computer can do all of it, and its
// person is alone here. A board that is kept elsewhere (setNetwork in api/client.ts) says less. This only hides what would be refused: the
// server decides.
import { ACCEPTED_STAGES, HUMAN_GATE, localIso, moveRefusal } from '../domain/board';
import type { Board, Card, MovingCard, StageId } from '../domain/board';
import { t } from '../i18n';

export interface Abilities {
  /** Change cards. */
  readonly write: boolean;
  /** Accept work, change what was accepted, delete for good, set the limits. */
  readonly lead: boolean;
  /** See what the work costs. */
  readonly costs: boolean;
  /** The project is a folder on this computer: the logs of agents, commit, push. */
  readonly folder: boolean;
  /** The pull requests of the cards are known. */
  readonly pulls: boolean;
  /** A card that is deleted from the trash is gone. Where it is not, somebody else can bring it back, and the page says so. */
  readonly erases: boolean;
}

export const EVERYTHING: Abilities = { write: true, lead: true, costs: true, folder: true, pulls: true, erases: true };

/** Whether this card is for them to change: what was accepted is changed by the one who accepts. */
export const mayChange = (can: Abilities, card: Pick<Card, 'stage'>): boolean => can.write && (can.lead || !ACCEPTED_STAGES.includes(card.stage));

/** Why the card does not go to this stage, in words; `null` means it can. */
export function whyNot(board: Board, card: MovingCard, stage: StageId, can: Abilities): string | null {
  if (!can.write) return t('You can look at this board and not change it.', 'Эту доску вы можете смотреть, но не менять.');
  if (!can.lead && (ACCEPTED_STAGES.includes(stage) || ACCEPTED_STAGES.includes(card.stage))) {
    return t('You cannot accept work in this project. An admin can give you that right.', 'У вас нет права принимать здесь работу. Его даёт администратор.');
  }
  return moveRefusal(board, card, stage, HUMAN_GATE, localIso(new Date()).slice(0, 10))?.message ?? null;
}

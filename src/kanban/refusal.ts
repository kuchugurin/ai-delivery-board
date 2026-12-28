// What the board has refused of anything done with the card in its window. The words stay at the bottom of the window until something is done, until the form
// opens, and until the card is moved on by somebody else: then there is nothing left that they are about.
import { useState } from 'react';
import { stageTitle } from '../domain/board';
import type { Card, StageId } from '../domain/board';
import { t } from '../i18n';
import type { OperationResult } from './KanbanProvider';

export interface Refused {
  readonly message: string;
  /** The person has just been told that something on the card is new. */
  readonly news: boolean;
}

/** Where the card stands and since when: between two readings it may go away and come back. */
const standsAt = ({ stage, history }: Pick<Card, 'stage' | 'history'>): string => `${stage} ${history[history.length - 1]?.at ?? ''}`;

export function useRefusal(card: Pick<Card, 'id' | 'stage' | 'history'> | null) {
  /** `from`: where the card stood for the person; `late`: somebody else was faster. */
  const [kept, setKept] = useState<(Refused & { readonly id: string; readonly from: StageId; readonly late: boolean; readonly at: string | null }) | null>(null);
  if (kept !== null && card !== null && kept.id === card.id && kept.at !== standsAt(card)) {
    // The answer comes with the card as it is now, moved on or not: from here on it is watched.
    setKept(kept.at === null ? { ...kept, at: standsAt(card) } : null);
  }
  const here = card !== null && kept?.id === card.id ? kept : null;
  // Moved on by somebody else, so there may be nothing here to press once more.
  const gone = here !== null && here.late && card !== null && card.stage !== here.from;
  return {
    refused: gone ? { ...here, message: t(`The card has been moved meanwhile: it is in ${stageTitle(card.stage)} now.`, `Карточку тем временем перенесли: сейчас она в ${stageTitle(card.stage)}.`) } : here,
    answered: ({ id, stage: from }: Pick<Card, 'id' | 'stage'>) => (r: OperationResult) =>
      setKept(r.ok ? null : { id, from, late: r.fresh !== undefined, at: null, message: r.message ?? t('Not done.', 'Не получилось.'), news: r.news !== undefined }),
    forget: () => setKept(null),
  };
}

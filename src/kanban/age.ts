// How long a card has been in its stage.
import type { Card } from '../domain/board';
import { count, t } from '../i18n';

const DAY = 86_400_000;

/** Since the last move into the stage, or since the card was created. */
export const sinceOf = (card: Card): string => [...card.history].reverse().find((h) => h.to === card.stage)?.at ?? card.created_at;

export const daysInStage = (card: Card): number => Math.max(0, Math.floor((Date.now() - Date.parse(sinceOf(card))) / DAY));

export function inStage(card: Card): string {
  const n = daysInStage(card);
  return n === 0 ? t('less than a day', 'меньше дня') : count(n, ['day', 'days'], ['день', 'дня', 'дней']);
}

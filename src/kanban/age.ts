// How long a card has been in its stage.
import type { Card } from '../domain/board';
import { inStageSince as sinceOf } from '../domain/waiting';
import { count, t } from '../i18n';

export { sinceOf };

const DAY = 86_400_000;

export const daysInStage = (card: Card): number => Math.max(0, Math.floor((Date.now() - Date.parse(sinceOf(card))) / DAY));

export function inStage(card: Card): string {
  const n = daysInStage(card);
  return n === 0 ? t('less than a day', 'меньше дня') : count(n, ['day', 'days'], ['день', 'дня', 'дней']);
}

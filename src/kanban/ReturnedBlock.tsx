// A card has just been sent back, and nobody but the human knows it. The words for the chat are ready, with the number, the project and the reason; the
// block goes away when an agent has read the journal, taken the card or written to it.
import { placeTitle } from '../domain/board';
import type { Card } from '../domain/board';
import { t } from '../i18n';
import { ForChat } from './AskAgent';
import { useKanban } from './KanbanProvider';
import { backWords, hearsOf } from './story';
import type { Story } from './story';
import styles from './Kanban.module.css';

export function ReturnedBlock({ card, project, reason, story }: { readonly card: Card; readonly project: string; readonly reason: string | undefined; readonly story: Story | null }) {
  const { can } = useKanban();
  return (
    <section className={styles.returned} aria-label={t('The card came back', 'Карточка вернулась')} data-kanban-returned="">
      <ForChat title={t(`The card is back in ${placeTitle(card.stage)}.`, `Карточка вернулась в ${placeTitle(card.stage)}.`)} who={hearsOf(story, can.folder)} words={backWords(project, card, reason)} />
    </section>
  );
}

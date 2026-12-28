// A card has just been sent back, and nobody but the human knows it: the board does not wake agents. The words for the chat are ready, with the number,
// the project and the reason; the block goes away when an agent has read the journal, taken the card or written to it.
import { CtbButton, CtbIcon } from '../design-system';
import type { Card } from '../domain/board';
import { placeTitle } from '../domain/board';
import { t } from '../i18n';
import { useCopy } from './AskAgent';
import { useKanban } from './KanbanProvider';
import { backWords, hearsOf } from './story';
import type { Story } from './story';
import styles from './Kanban.module.css';

export function ReturnedBlock({ card, project, reason, story }: { readonly card: Card; readonly project: string; readonly reason: string | undefined; readonly story: Story | null }) {
  const { can } = useKanban();
  const words = backWords(project, card, reason);
  const { copied, copy } = useCopy(words);
  return (
    <section className={styles.returned} aria-label={t('The card came back', 'Карточка вернулась')} data-kanban-returned="">
      <p className={styles.decisionSaid}>
        <strong>{t(`The card is back in ${placeTitle(card.stage)}.`, `Карточка вернулась в ${placeTitle(card.stage)}.`)}</strong> {hearsOf(story, can.folder)}
      </p>
      <p className={styles.returnedWords}>{words}</p>
      <CtbButton variant="primary" size="sm" onPress={copy} data-kanban-copy="">
        <CtbIcon name={copied === 'yes' ? 'check' : 'copy'} size="sm" />
        {copied === 'yes' ? t('Copied', 'Скопировано') : t('Copy for the chat', 'Скопировать для чата')}
      </CtbButton>
      {copied === 'failed' ? (
        <p className={styles.dialogError} role="alert">
          {t('Not copied: select the words and copy them by hand.', 'Не скопировалось: выделите текст и скопируйте сами.')}
        </p>
      ) : null}
    </section>
  );
}

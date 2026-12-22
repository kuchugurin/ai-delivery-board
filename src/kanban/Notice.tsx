// The last word of the board outside a window: a refused drag, a card the filter hides. One for all tabs.
import { useEffect } from 'react';
import { CtbIcon, CtbIconButton } from '../design-system';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

export function Notice() {
  const { notice, dismissNotice } = useKanban();
  // A refusal fades by itself: it answers the last gesture and does not hang over the board.
  useEffect(() => {
    if (notice === null) return undefined;
    const timer = window.setTimeout(dismissNotice, 8000);
    return () => window.clearTimeout(timer);
  }, [notice, dismissNotice]);
  if (notice === null) return null;
  return (
    <div className={styles.notice} role="status" data-kanban-notice="">
      <CtbIcon name="info" size="sm" />
      <span>{notice}</span>
      <CtbIconButton icon="close" label={t('Hide the message', 'Скрыть сообщение')} onPress={dismissNotice} />
    </div>
  );
}

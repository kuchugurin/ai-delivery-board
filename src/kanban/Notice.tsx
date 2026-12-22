// The last word of the board outside a window: a refused drag, a card the filter hides, a board that cannot be read again.
// One for all tabs.
import { useEffect } from 'react';
import { CtbButton, CtbIcon, CtbIconButton } from '../design-system';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

export function Notice() {
  const { notice, dismissNotice, board, loadError, reload } = useKanban();
  // A refusal fades by itself: it answers the last gesture and does not hang over the board.
  useEffect(() => {
    if (notice === null) return undefined;
    const timer = window.setTimeout(dismissNotice, 8000);
    return () => window.clearTimeout(timer);
  }, [notice, dismissNotice]);
  if (notice === null) {
    // It stays until the board is read: until then the page shows what was true some time ago.
    return board === null || loadError === null ? null : (
      <div className={styles.notice} role="status" data-kanban-stale="">
        <CtbIcon name="alert-triangle" size="sm" />
        <span>{t(`The board cannot be read again, so this page may be out of date. ${loadError}`, `Доска не перечитывается, и на странице может быть старое. ${loadError}`)}</span>
        <CtbButton variant="quiet" size="sm" onPress={reload}>
          {t('Try again', 'Повторить')}
        </CtbButton>
      </div>
    );
  }
  return (
    <div className={styles.notice} role="status" data-kanban-notice="">
      <CtbIcon name="info" size="sm" />
      <span>{notice}</span>
      <CtbIconButton icon="close" label={t('Hide the message', 'Скрыть сообщение')} onPress={dismissNotice} />
    </div>
  );
}

// One line over every tab while the project stands still: since when and why. Agents start nothing then, and whoever opens the board has to know it.
import { useState } from 'react';
import { CtbButton } from '../../design-system';
import { pauseOn } from '../../domain/board';
import { t } from '../../i18n';
import { OPEN_TAB, keepFocus, milestoneMenuOf } from '../focus';
import { useKanban } from '../KanbanProvider';
import { pauseDays } from './dialogs';
import { TimelineDialogs } from './TimelineDialogs';
import styles from './dialogs.module.css';

/** The line goes away with its button. */
const stay = () => keepFocus(milestoneMenuOf(null), OPEN_TAB);

export function ProjectStopped() {
  const { board, today, can, changeTimeline, saving, showNotice } = useKanban();
  const [resuming, setResuming] = useState(false);
  const cancelled = board?.timeline?.cancelled;
  const pause = board === null || cancelled ? null : pauseOn(board, today);
  const restore = () =>
    void changeTimeline({ do: 'restore_project' }).then((r) => {
      if (r.message !== null) showNotice(r.message);
      stay();
    });
  return (
    <>
      {cancelled || pause ? (
        <div className={styles.stopped} role="status" data-kanban-stopped="">
          <span>
            <strong>{pause ? t(`Paused ${pauseDays(pause, today)}`, `Проект на паузе ${pauseDays(pause, today)}`) : t('Cancelled', 'Проект отменён')}:</strong> {(pause ?? cancelled)?.reason}
          </span>
          {can.lead ? (
            <CtbButton variant="secondary" size="sm" isDisabled={saving} onPress={pause ? () => setResuming(true) : restore}>
              {pause ? t('Resume…', 'Продолжить…') : t('Bring back', 'Вернуть')}
            </CtbButton>
          ) : null}
        </div>
      ) : null}
      <TimelineDialogs
        dialog={resuming ? { kind: 'resume' } : null}
        onClose={() => {
          setResuming(false);
          stay();
        }}
      />
    </>
  );
}

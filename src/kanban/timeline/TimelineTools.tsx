// The tools of the timeline, in the row of the tabs: what the colours mean, what was done and is taken back, which days are seen. In a narrow window there is no scale, and only what does not
// speak of it is left.
import { useState } from 'react';
import { CtbButton, CtbIcon, CtbIconButton } from '../../design-system';
import { t } from '../../i18n';
import kanban from '../Kanban.module.css';
import { useKanban } from '../KanbanProvider';
import { ClientSheet } from './ClientSheet';
import type { Desk } from './useDesk';
import styles from './Timeline.module.css';

export function TimelineTools({ desk: { scale, acts, legend, showLegend, across, showAcross, full, toggleFull } }: { readonly desk: Desk }) {
  const { board, can, tenant, today, openTimelineOf } = useKanban();
  const [sheet, setSheet] = useState(false);
  const isEmpty = (board?.timeline?.milestones ?? []).length === 0;
  const line = <span className={kanban.viewLine} aria-hidden="true" />;
  const look = (on: boolean, words: string) => (
    <CtbButton variant={across === on ? 'secondary' : 'quiet'} size="sm" aria-pressed={across === on} data-timeline-across-show={on ? 'all' : 'one'} onPress={() => (across === on ? undefined : showAcross(on))}>
      {words}
    </CtbButton>
  );
  const choice =
    openTimelineOf === null ? null : (
      <span role="group" aria-label={t('What is on the scale', 'Что на шкале')} className={styles.choice}>
        {look(false, t('This project', 'Этот проект'))}
        {look(true, t('All projects', 'Все проекты'))}
      </span>
    );
  if (isEmpty && !across) return choice;
  return (
    <>
      {/* With the tabs and the header hidden nothing else says which project it is. */}
      {full ? <strong className={styles.where}>{across ? t('All projects', 'Все проекты') : tenant}</strong> : null}
      {choice}
      <CtbButton variant="quiet" size="sm" aria-expanded={legend} aria-controls="timeline-legend" data-timeline-legend="" onPress={() => showLegend(!legend)}>
        <CtbIcon name="list" size="sm" />
        {t('Legend', 'Легенда')}
      </CtbButton>
      {across || board === null ? null : (
        <CtbButton variant="quiet" size="sm" data-timeline-sheet-open="" onPress={() => setSheet(true)}>
          <CtbIcon name="printer" size="sm" />
          {t('For the customer', 'Лист заказчику')}
        </CtbButton>
      )}
      {sheet && board !== null ? <ClientSheet board={board} tenant={tenant} today={today} onClose={() => setSheet(false)} /> : null}
      {can.write && can.lead && !across ? (
        <>
          {line}
          <CtbIconButton icon="undo" label={t('Undo (Ctrl+Z)', 'Отменить (Ctrl+Z)')} isDisabled={!acts.canUndo} data-timeline-undo="" onPress={() => void acts.undo()} />
          <CtbIconButton icon="undo" className={styles.redo} label={t('Do it again (Ctrl+Shift+Z)', 'Повторить (Ctrl+Shift+Z)')} isDisabled={!acts.canRedo} data-timeline-redo="" onPress={() => void acts.redo()} />
        </>
      ) : null}
      {scale.isSeen ? (
        <>
          {line}
          <CtbIconButton icon="minus" label={t('Further (Ctrl and the wheel)', 'Дальше (Ctrl и колесо)')} isDisabled={scale.furthest} data-timeline-further="" onPress={scale.further} />
          <CtbButton variant="quiet" size="sm" data-timeline-today="" onPress={scale.home}>
            {t('Today', 'Сегодня')}
          </CtbButton>
          <CtbIconButton icon="plus" label={t('Closer (Ctrl and the wheel)', 'Ближе (Ctrl и колесо)')} isDisabled={scale.closest} data-timeline-closer="" onPress={scale.closer} />
          <CtbIconButton icon="fit" label={t('The whole plan', 'Весь план')} data-timeline-fit="" onPress={scale.whole} />
          <CtbIconButton icon={full ? 'minimize' : 'fullscreen'} label={full ? t('Leave the full screen (F)', 'Выйти из полного экрана (F)') : t('Full screen (F)', 'На весь экран (F)')} aria-pressed={full} data-timeline-full="" onPress={toggleFull} />
        </>
      ) : null}
    </>
  );
}

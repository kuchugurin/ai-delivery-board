// The workspace: tabs over the same work, with the archive, the trash and push as dialogs on top. The card window lives in
// the window layer of the shell (App).
import { useMemo, useState } from 'react';
import { CtbButton, CtbErrorState, CtbLoadingState, CtbTabs } from '../design-system';
import { forecastsOf } from '../domain/outlook';
import type { Forecast } from '../domain/outlook';
import { hasRequirements } from '../domain/requirements';
import { hasTimeline } from '../domain/timeline';
import { t } from '../i18n';
import { CardsFileMenu } from './CardsFile';
import { ImportDialog } from './ImportDialog';
import { KanbanActivity } from './KanbanActivity';
import { KanbanBoard } from './KanbanBoard';
import { KanbanEconomics } from './KanbanEconomics';
import { useKanban } from './KanbanProvider';
import type { KanbanTab } from './KanbanProvider';
import { KanbanRegister } from './KanbanRegister';
import { KanbanRequirements } from './KanbanRequirements';
import { Notice } from './Notice';
import { PushDialog } from './PushDialog';
import { QueueHere } from './queue/QueueHere';
import { ReturnDialog } from './ReturnDialog';
import { ShelfDialog } from './ShelfDialog';
import { KanbanTimeline } from './timeline/KanbanTimeline';
import { ProjectStopped } from './timeline/ProjectStopped';
import { TimelineAcross } from './timeline/TimelineAcross';
import { useDesk } from './timeline/useDesk';
import { ViewBar } from './ViewBar';
import { useZoom } from './useZoom';
import styles from './Kanban.module.css';

const NOTHING: ReadonlyMap<string, Forecast> = new Map();

export function KanbanWorkspace() {
  const { status, loadError, board, today, tab, setTab, reload, shelfView, shelfQuery, unseenActivity, can, queueOpen } = useKanban();
  const zoom = useZoom();
  const desk = useDesk();
  const forecasts = useMemo(() => (board === null ? NOTHING : forecastsOf(board, today)), [board, today]);
  /** Dates that will not hold, or have not: the one thing the timeline says without being opened. */
  const late = [...forecasts.values()].filter((f) => f.late).length;
  /** The button whose menu is open. */
  const [excel, setExcel] = useState<Element | null>(null);

  if (status === 'loading' && board === null) {
    return (
      <div className={styles.center}>
        <CtbLoadingState label={t('Reading the board…', 'Читаю доску проекта…')} />
      </div>
    );
  }
  if (board === null) {
    return (
      <div className={styles.center}>
        <CtbErrorState
          title={t('The board did not open', 'Доска не открылась')}
          description={loadError ?? undefined}
          action={
            <CtbButton variant="secondary" onPress={reload}>
              {t('Try again', 'Повторить')}
            </CtbButton>
          }
        />
      </div>
    );
  }

  return (
    <div className={styles.workspace} data-full={desk.full && tab === 'timeline' ? '' : undefined}>
      <ProjectStopped />
      <CtbTabs
        ariaLabel={t('Board view', 'Вид доски')}
        className={queueOpen ? `${styles.tabs} ${styles.under}` : styles.tabs}
        tabs={[
          { id: 'board', label: t('Board', 'Доска') },
          { id: 'register', label: `${t('List', 'Список')} · ${board.cards.length}` },
          // Whoever sets dates finds it without being told; the others see it where it is used.
          ...((can.write && can.lead) || hasTimeline(board) || tab === 'timeline' ? [{ id: 'timeline', label: `${t('Timeline', 'Сроки')}${late > 0 ? ` · ${late}` : ''}` }] : []),
          ...(hasRequirements(board) || tab === 'requirements' ? [{ id: 'requirements', label: t('Requirements', 'Требования') }] : []),
          ...(can.costs ? [{ id: 'economics', label: t('Costs', 'Экономика') }] : []),
          { id: 'activity', label: `${t("What's new", 'Что нового')}${unseenActivity > 0 && tab !== 'activity' ? ` · ${unseenActivity}` : ''}` },
        ]}
        selectedKey={tab}
        onSelectionChange={(id) => setTab(id as KanbanTab)}
        end={<ViewBar zoom={zoom} desk={desk} onExcel={setExcel} />}
        panels={{ board: <KanbanBoard zoom={zoom.value} viewportRef={zoom.viewportRef} />, register: <KanbanRegister />, timeline: desk.across ? <TimelineAcross desk={desk} /> : <KanbanTimeline desk={desk} calm={forecasts} />, requirements: <KanbanRequirements />, economics: <KanbanEconomics />, activity: <KanbanActivity /> }}
      />
      {queueOpen ? <QueueHere /> : null}
      {shelfView === 'archive' || shelfView === 'trash' ? <ShelfDialog key={`${shelfView}:${shelfQuery}`} shelf={shelfView} /> : null}
      {shelfView === 'push' ? <PushDialog /> : null}
      <CardsFileMenu anchor={excel} onClose={() => setExcel(null)} />
      {shelfView === 'import' ? <ImportDialog /> : null}
      <ReturnDialog />
      <Notice />
    </div>
  );
}

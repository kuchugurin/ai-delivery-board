// The workspace: tabs over the same work, with the archive, the trash and push as dialogs on top. The card window lives in
// the window layer of the shell (App).
import { useState } from 'react';
import { CtbButton, CtbErrorState, CtbLoadingState, CtbTabs } from '../design-system';
import { t } from '../i18n';
import { CardsFileMenu } from './CardsFile';
import { ImportDialog } from './ImportDialog';
import { KanbanActivity } from './KanbanActivity';
import { KanbanBoard } from './KanbanBoard';
import { KanbanEconomics } from './KanbanEconomics';
import { useKanban } from './KanbanProvider';
import type { KanbanTab } from './KanbanProvider';
import { KanbanRegister } from './KanbanRegister';
import { Notice } from './Notice';
import { PushDialog } from './PushDialog';
import { ReturnDialog } from './ReturnDialog';
import { ShelfDialog } from './ShelfDialog';
import { ViewBar } from './ViewBar';
import { useZoom } from './useZoom';
import styles from './Kanban.module.css';

export function KanbanWorkspace() {
  const { status, loadError, board, tab, setTab, reload, shelfView, shelfQuery, unseenActivity, can } = useKanban();
  const zoom = useZoom();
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
    <>
      <CtbTabs
        ariaLabel={t('Board view', 'Вид доски')}
        className={styles.tabs}
        tabs={[
          { id: 'board', label: t('Board', 'Доска') },
          { id: 'register', label: `${t('List', 'Реестр')} · ${board.cards.length}` },
          ...(can.costs ? [{ id: 'economics', label: t('Costs', 'Экономика') }] : []),
          { id: 'activity', label: `${t("What's new", 'Что нового')}${unseenActivity > 0 && tab !== 'activity' ? ` · ${unseenActivity}` : ''}` },
        ]}
        selectedKey={tab}
        onSelectionChange={(id) => setTab(id as KanbanTab)}
        end={<ViewBar zoom={zoom} onExcel={setExcel} />}
        panels={{ board: <KanbanBoard zoom={zoom.value} viewportRef={zoom.viewportRef} />, register: <KanbanRegister />, economics: <KanbanEconomics />, activity: <KanbanActivity /> }}
      />
      {shelfView === 'archive' || shelfView === 'trash' ? <ShelfDialog key={`${shelfView}:${shelfQuery}`} shelf={shelfView} /> : null}
      {shelfView === 'push' ? <PushDialog /> : null}
      <CardsFileMenu anchor={excel} onClose={() => setExcel(null)} />
      {shelfView === 'import' ? <ImportDialog /> : null}
      <ReturnDialog />
      <Notice />
    </>
  );
}

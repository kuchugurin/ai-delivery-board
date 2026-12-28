// The tools of the workspace, in one row with the tabs. The search is one for all of them and keeps the right corner; the
// icons before it belong to the open tab. Nothing stands over the board itself: what is needed now and then is behind an icon.
import { CtbCheckbox, CtbIcon, CtbIconButton, CtbPopover, CtbRadioGroup, CtbTextField } from '../design-system';
import { hasTimeline } from '../domain/timeline';
import { t } from '../i18n';
import { CanvasViewControls } from '../workspace/CanvasViewControls';
import { FloatingToolbar } from '../workspace/FloatingToolbar';
import { CardsFileButton } from './CardsFile';
import { ColoursPopover } from './ColoursPopover';
import { FilterPopover } from './FilterPopover';
import { useKanban } from './KanbanProvider';
import { WaitingButton } from './queue/QueueHere';
import { EMPTY_FILTER, FACTS, conditionsOf, filterIsActive, groupOf, groupingsOf } from './view';
import type { GroupBy } from './view';
import { ZOOM_MAX, ZOOM_MIN } from './useZoom';
import type { Zoom } from './useZoom';
import { TimelineTools } from './timeline/TimelineTools';
import type { Desk } from './timeline/useDesk';
import styles from './Kanban.module.css';

export function ViewBar({ zoom, desk, onExcel }: { readonly zoom: Zoom; readonly desk: Desk; readonly onExcel: (anchor: Element | null) => void }) {
  const { board, tab, filter, setFilter, visibleCards, openDialog, can } = useKanban();
  const cards = tab === 'board' || tab === 'register';
  const all = board?.cards.length ?? 0;
  const isAcross = tab === 'timeline' && desk.across;
  return (
    <FloatingToolbar label={t('Tools', 'Инструменты')} quiet className={styles.viewBar}>
      <WaitingButton />
      {cards && filterIsActive(filter) ? (
        <span className={styles.viewShown} data-kanban-shown="">
          {t(`${visibleCards.length} of ${all}`, `${visibleCards.length} из ${all}`)}
          {/* The search field has a cross of its own. */}
          {conditionsOf(filter) > 0 ? <CtbIconButton icon="close" label={t('Show all', 'Показать все')} onPress={() => setFilter(EMPTY_FILTER)} data-kanban-filter-reset="" /> : null}
        </span>
      ) : null}
      {cards ? (
        <>
          {can.write ? <CtbIconButton icon="plus" label={t('New card in Inbox', 'Новая карточка в Inbox')} data-kanban-new-card="" onPress={() => openDialog({ kind: 'create' })} /> : null}
          <CardsFileButton onOpen={onExcel} />
          <FilterPopover />
        </>
      ) : null}
      {tab === 'board' ? (
        <>
          <ColoursPopover />
          <ViewPopover />
          <span className={styles.viewLine} aria-hidden="true" />
          <CanvasViewControls
            label={t('Zoom', 'Масштаб')}
            zoom={zoom.value}
            onZoomOut={() => zoom.set(zoom.value - 0.1)}
            onZoomIn={() => zoom.set(zoom.value + 0.1)}
            onFit={zoom.fit}
            zoomOutDisabled={zoom.value <= ZOOM_MIN}
            zoomInDisabled={zoom.value >= ZOOM_MAX}
            hooks={{ zoom: 'data-kanban-zoom' }}
          />
        </>
      ) : null}
      {tab === 'register' ? <GroupsPopover /> : null}
      {tab === 'timeline' ? <TimelineTools desk={desk} /> : null}
      <CtbTextField
        label={t('Search', 'Поиск')}
        labelHidden
        type="search"
        className={styles.viewSearch}
        placeholder={isAcross ? t('Find a project', 'Найти проект') : tab === 'requirements' ? t('Find a requirement', 'Найти требование') : board !== null && hasTimeline(board) ? t('Find a card or a milestone', 'Найти карточку или точку') : t('Find a card', 'Найти карточку')}
        value={isAcross ? desk.finding : filter.query}
        onChange={(query) => (isAcross ? desk.find(query) : setFilter({ ...filter, query }))}
      />
    </FloatingToolbar>
  );
}

/** The list is grouped like the board; where the board has no rows, the list goes by stage, which the board shows as columns. */
function GroupsPopover() {
  const { board, view, setView } = useKanban();
  if (board === null) return null;
  return (
    <CtbPopover placement="bottom end" triggerVariant="icon" triggerLabel={t('Groups of the list', 'Группы списка')} trigger={<CtbIcon name="view" size="sm" />}>
      <div className={styles.viewPopover} data-kanban-groups="">
        <CtbRadioGroup
          label={t('Group by', 'Группировать')}
          items={groupingsOf(board).map((g) => ({ value: g.id, label: g.id === 'none' ? t('Stage', 'Стадия') : g.title }))}
          value={groupOf(view, board)}
          onChange={(v) => setView({ ...view, group: v as GroupBy })}
        />
      </div>
    </CtbPopover>
  );
}

function ViewPopover() {
  const { board, view, setView } = useKanban();
  if (board === null) return null;
  return (
    <CtbPopover placement="bottom end" triggerVariant="icon" triggerLabel={t('View: rows, card faces', 'Вид: строки, карточки')} trigger={<CtbIcon name="view" size="sm" />}>
      <div className={styles.viewPopover} data-kanban-view="">
        <CtbRadioGroup label={t('Rows of the board', 'Строки доски')} items={groupingsOf(board).map((g) => ({ value: g.id, label: g.title }))} value={groupOf(view, board)} onChange={(v) => setView({ ...view, group: v as GroupBy })} />
        <fieldset className={styles.filterGroup}>
          <legend className={styles.filterLegend}>{t('On the card', 'На карточке')}</legend>
          {FACTS.map((f) => (
            <CtbCheckbox key={f.id} isSelected={view.facts.includes(f.id)} onChange={(on) => setView({ ...view, facts: FACTS.map((x) => x.id).filter((id) => (id === f.id ? on : view.facts.includes(id))) })}>
              {f.title}
            </CtbCheckbox>
          ))}
        </fieldset>
      </div>
    </CtbPopover>
  );
}

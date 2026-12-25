// The tools of the workspace, in one row with the tabs. The search is one for all of them and keeps the right corner; the
// icons before it belong to the open tab. Nothing stands over the board itself: what is needed now and then is behind an icon.
import { CtbCheckbox, CtbIcon, CtbIconButton, CtbPopover, CtbRadioGroup, CtbTextField } from '../design-system';
import { t } from '../i18n';
import { CanvasViewControls } from '../workspace/CanvasViewControls';
import { FloatingToolbar } from '../workspace/FloatingToolbar';
import { CardsFileButton } from './CardsFile';
import { ColoursPopover } from './ColoursPopover';
import { FilterPopover } from './FilterPopover';
import { useKanban } from './KanbanProvider';
import { WaitingPopover } from './WaitingPopover';
import { EMPTY_FILTER, FACTS, GROUPS, conditionsOf, filterIsActive } from './view';
import type { GroupBy } from './view';
import { ZOOM_MAX, ZOOM_MIN } from './useZoom';
import type { Zoom } from './useZoom';
import styles from './Kanban.module.css';

export function ViewBar({ zoom, onExcel }: { readonly zoom: Zoom; readonly onExcel: (anchor: Element | null) => void }) {
  const { board, tab, filter, setFilter, visibleCards, openDialog, can } = useKanban();
  const cards = tab === 'board' || tab === 'register';
  const all = board?.cards.length ?? 0;
  return (
    <FloatingToolbar label={t('Tools', 'Инструменты')} quiet className={styles.viewBar}>
      <WaitingPopover />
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
      <CtbTextField
        label={t('Search', 'Поиск')}
        labelHidden
        type="search"
        className={styles.viewSearch}
        placeholder={t('Find a card', 'Найти карточку')}
        value={filter.query}
        onChange={(query) => setFilter({ ...filter, query })}
      />
    </FloatingToolbar>
  );
}

/** The list is grouped like the board; where the board has no rows, the list goes by stage, which the board shows as columns. */
function GroupsPopover() {
  const { view, setView } = useKanban();
  return (
    <CtbPopover placement="bottom end" triggerVariant="icon" triggerLabel={t('Groups of the list', 'Группы реестра')} trigger={<CtbIcon name="view" size="sm" />}>
      <div className={styles.viewPopover} data-kanban-groups="">
        <CtbRadioGroup
          label={t('Group by', 'Группировать')}
          items={GROUPS.map((g) => ({ value: g.id, label: g.id === 'none' ? t('Stage', 'Стадия') : g.title }))}
          value={view.group}
          onChange={(v) => setView({ ...view, group: v as GroupBy })}
        />
      </div>
    </CtbPopover>
  );
}

function ViewPopover() {
  const { view, setView } = useKanban();
  return (
    <CtbPopover placement="bottom end" triggerVariant="icon" triggerLabel={t('Rows, card faces', 'Строки, вид карточек')} trigger={<CtbIcon name="view" size="sm" />}>
      <div className={styles.viewPopover} data-kanban-view="">
        <CtbRadioGroup label={t('Rows of the board', 'Строки доски')} items={GROUPS.map((g) => ({ value: g.id, label: g.title }))} value={view.group} onChange={(v) => setView({ ...view, group: v as GroupBy })} />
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

// Cards as a file of Excel, both ways: the button in the tools of the board, and its menu. Taken away is what is seen: with a filter, the cards it
// shows. The menu stands beside the tabs and not in their row: there the tabs would draw it once more to count themselves, and a menu breaks of that.
import { useRef } from 'react';
import { CtbButton, CtbIcon, CtbMenu } from '../design-system';
import { cardsTable, returnsTable } from '../cards-file/cards';
import { milestonesTable } from '../cards-file/milestones';
import { fileName } from '../export/report';
import { t } from '../i18n';
import { inAll, saveBook } from './ImportDialog';
import { useKanban } from './KanbanProvider';
import { filterIsActive } from './view';

export function CardsFileButton({ onOpen }: { readonly onOpen: (anchor: Element | null) => void }) {
  const { can } = useKanban();
  const place = useRef<HTMLSpanElement>(null);
  return (
    <span ref={place} data-kanban-cards-file="">
      <CtbButton variant="quiet" size="sm" onPress={() => onOpen(place.current)} aria-label={can.write ? t('Excel: import and export cards', 'Excel: загрузить и выгрузить карточки') : t('Export the cards to Excel', 'Выгрузить карточки в Excel')}>
        <CtbIcon name="grid" size="sm" />
        Excel
      </CtbButton>
    </span>
  );
}

/** On an empty board: the agents may not know of it yet, and the tasks may be in a table already. */
export function BringCards() {
  const { openShelfView, onConnect } = useKanban();
  return (
    <>
      {onConnect === undefined ? null : (
        <CtbButton variant="quiet" size="sm" onPress={onConnect} data-kanban-connect="">
          <CtbIcon name="component" size="sm" />
          {t('Connect an agent', 'Подключить агента')}
        </CtbButton>
      )}
      <CtbButton variant="quiet" size="sm" onPress={() => openShelfView('import')} data-kanban-bring="">
        <CtbIcon name="upload" size="sm" />
        {t('Import from Excel', 'Загрузить из Excel')}
      </CtbButton>
    </>
  );
}

export function CardsFileMenu({ anchor, onClose }: { readonly anchor: Element | null; readonly onClose: () => void }) {
  const { board, tenant, visibleCards, filter, can, openDialog, openShelfView, showNotice } = useKanban();
  const some = filterIsActive(filter);
  // A plan can begin with its dates. With a filter: those of the cards it shows.
  const all = board?.timeline?.milestones ?? [];
  const milestones = all.filter((m) => !some || visibleCards.some((c) => c.milestone === m.id));
  const today = new Date();
  const day = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const act = async (id: string) => {
    try {
      if (id === 'take') {
        const back = returnsTable(visibleCards);
        await saveBook(fileName('onmyok', tenant, t('cards', 'карточки'), day), [cardsTable(visibleCards, milestones.length > 0 ? all : []), ...(milestones.length > 0 ? [milestonesTable(milestones, all)] : []), ...(back.rows.length > 0 ? [back] : [])]);
      } else if (openDialog(null)) openShelfView('import');
    } catch (e) {
      showNotice((e as Error).message);
    }
  };
  return (
    <CtbMenu
      label={t('Cards and Excel', 'Карточки и Excel')}
      anchor={anchor}
      items={[
        ...(can.write ? [{ id: 'bring', label: t('Import from Excel', 'Загрузить из Excel'), hint: t('You see what will become of every card first', 'Сначала покажем, что станет с каждой карточкой'), icon: 'upload' as const }] : []),
        {
          id: 'take', label: t('Export to Excel', 'Выгрузить в Excel'), icon: 'download' as const, isDisabled: visibleCards.length + milestones.length === 0,
          hint: some ? t(`${visibleCards.length} of ${board?.cards.length ?? 0}: what the filter shows`, `${visibleCards.length} из ${board?.cards.length ?? 0}: то, что показывает отбор`) : t(`The whole board: ${inAll(visibleCards.length, milestones.length)}`, `Вся доска: ${inAll(visibleCards.length, milestones.length)}`),
        },
      ]}
      onAction={(id) => void act(id)}
      onClose={onClose}
    />
  );
}

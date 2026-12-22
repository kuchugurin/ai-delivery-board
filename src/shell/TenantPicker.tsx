// A project (tenant) is a folder in the projects root. Which folders are listed is up to ProjectListEditor.
import { CtbObjectPicker } from '../design-system';
import type { TenantInfo } from '../api/client';
import { t } from '../i18n';
import { useKanbanOptional } from '../kanban/KanbanProvider';
import { pluralCards } from './plural';
import styles from './Shell.module.css';

export interface TenantPickerProps {
  readonly tenants: readonly TenantInfo[];
  readonly selected: string | null;
  readonly onSelect: (name: string) => void;
}

export const metaOf = (x: TenantInfo) =>
  x.broken ? t('the board file cannot be read', 'файл доски не читается') : x.has_board ? pluralCards(x.cards) : t('no board yet', 'доски ещё нет');

export function TenantPicker({ tenants, selected, onSelect }: TenantPickerProps) {
  const kanban = useKanbanOptional();
  return (
    <div className={styles.picker} data-tenant-picker="">
      <CtbObjectPicker
        label={t('Project', 'Проект')}
        labelHidden
        searchInList
        searchPlaceholder={t('Find a project', 'Найти проект')}
        options={tenants.map((x) => ({ id: x.name, label: x.name, meta: metaOf(x), trace: '' }))}
        selectedKey={selected}
        onSelectionChange={(key) => {
          if (key !== null && key !== selected && (kanban === null || kanban.mayLeave())) onSelect(key);
        }}
        placeholder={t('The list is empty', 'Список пуст')}
        emptyText={t('No such project in the list', 'Такого проекта в списке нет')}
      />
    </div>
  );
}

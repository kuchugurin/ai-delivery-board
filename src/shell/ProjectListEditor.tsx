// Which projects are in the picker: check a folder to add it, uncheck to remove. Boards and project files are not touched, so
// a removed project comes back with the same cards.
import { useState } from 'react';
import { CtbCheckbox, CtbIcon, CtbPopover, CtbTextField } from '../design-system';
import type { TenantInfo } from '../api/client';
import { t } from '../i18n';
import { metaOf } from './TenantPicker';
import styles from './Shell.module.css';

export interface ProjectListEditorProps {
  readonly tenants: readonly TenantInfo[];
  /** The folder the projects are in. */
  readonly root: string;
  /** The folders are read again: one may have been made a minute ago. */
  readonly onOpen: () => void;
  readonly onChange: (name: string, listed: boolean) => Promise<void>;
  readonly onClose: () => void;
}

const rank = (x: TenantInfo) => (x.listed ? 0 : x.has_board ? 1 : 2);

export function ProjectListEditor({ tenants, root, onOpen, onChange, onClose }: ProjectListEditorProps) {
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The order is taken on opening, checked ones first, so a row does not slip from under the pointer.
  const [order, setOrder] = useState<ReadonlyMap<string, number>>(new Map());

  const onOpenChange = (open: boolean) => {
    if (!open) return onClose();
    onOpen();
    setQuery('');
    setError(null);
    setOrder(new Map(tenants.map((x) => [x.name, rank(x)])));
  };

  const toggle = (name: string, listed: boolean) => {
    onChange(name, listed).then(
      () => setError(null),
      (e: unknown) => setError(e instanceof Error ? e.message : String(e)),
    );
  };

  const needle = query.trim().toLocaleLowerCase();
  const rows = tenants
    .filter((x) => x.name.toLocaleLowerCase().includes(needle))
    .sort((a, b) => (order.get(a.name) ?? rank(a)) - (order.get(b.name) ?? rank(b)));

  return (
    <CtbPopover
      placement="bottom start"
      triggerVariant="icon"
      triggerLabel={t('Add or remove projects', 'Добавить или убрать проекты')}
      trigger={<CtbIcon name="edit" size="sm" />}
      onOpenChange={onOpenChange}
    >
      <div className={styles.projectList} data-project-list="">
        <CtbTextField label={t('Projects in the list', 'Проекты в списке')} type="search" placeholder={t('Find a folder', 'Найти папку')} value={query} onChange={setQuery} />
        <div className={styles.projectRows} role="group" aria-label={t('Projects in the list', 'Проекты в списке')}>
          {rows.map((x) => (
            <CtbCheckbox key={x.name} className={styles.projectRow} isSelected={x.listed} onChange={(on) => toggle(x.name, on)}>
              <span className={styles.projectName}>{x.name}</span>
              {x.has_board ? <span className={styles.projectMeta}>{metaOf(x)}</span> : null}
            </CtbCheckbox>
          ))}
          {rows.length === 0 ? <span className={styles.projectMeta}>{t('No such folder', 'Такой папки нет')}</span> : null}
        </div>
        <span className={`${styles.projectMeta} ${styles.projectRoot}`}>{t(`Folders of ${root}. Make a new one there, and it appears here.`, `Папки из ${root}. Создайте там новую, и она появится здесь.`)}</span>
        {error !== null ? (
          <span className={styles.projectError} role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </CtbPopover>
  );
}

// A new card in place: a title and Enter, and the field is ready for the next one. Everything else can be filled in later, and
// the arrow opens the full form with what has been typed.
import { useEffect, useRef, useState } from 'react';
import { CtbButton, CtbIcon, CtbIconButton, CtbTextField } from '../design-system';
import type { CardFields } from '../domain/board';
import { t } from '../i18n';
import { useKanban } from './KanbanProvider';
import styles from './Kanban.module.css';

export interface QuickAddProps {
  /** What the place already says about the card, such as the section of the row. */
  readonly fields?: Partial<CardFields>;
  /** On the button, where there is less room for it. */
  readonly label?: string;
  /** Whether the field is open, where somebody else can open it too. */
  readonly isOpen?: boolean;
  readonly onOpen?: (open: boolean) => void;
}

export function QuickAdd({ fields, label, isOpen, onOpen }: QuickAddProps) {
  const { createCard, openDialog } = useKanban();
  const [own, setOwn] = useState(false);
  const open = isOpen ?? own;
  const setOpen = onOpen ?? setOwn;
  const [title, setTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (open) form.current?.querySelector('input')?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    setTitle('');
    setError(null);
  };
  // The field is free at once: whoever has a list in mind types the next title without waiting for the server. Writes go one
  // after another. A refused title comes back, unless the next one is already being typed; then the message names it.
  const latest = useRef('');
  latest.current = title;
  const add = async () => {
    const typed = title.trim();
    if (typed === '') return;
    setTitle('');
    setError(null);
    const r = await createCard({ ...fields, title: typed });
    if (r.ok) return;
    if (latest.current === '') setTitle(typed);
    setError(latest.current === '' ? r.message : `${typed}: ${r.message ?? ''}`);
  };

  if (!open) {
    return (
      <CtbButton variant="quiet" size="sm" className={styles.addCard} data-kanban-add-card="" onPress={() => setOpen(true)}>
        <CtbIcon name="plus" size="sm" />
        {label ?? t('Add a card', 'Добавить карточку')}
      </CtbButton>
    );
  }
  return (
    <form
      ref={form}
      className={styles.quickAdd}
      data-kanban-quick-add=""
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') close();
      }}
    >
      <CtbTextField
        label={t('Title of the new card', 'Название новой карточки')}
        labelHidden
        placeholder={t('Title, then Enter', 'Название и Enter')}
        value={title}
        onChange={(v) => {
          setTitle(v);
          setError(null);
        }}
        isInvalid={error !== null}
        errorMessage={error ?? undefined}
      />
      <CtbIconButton
        icon="external-link"
        label={t('Open the full form', 'Открыть полную форму')}
        onPress={() => {
          if (openDialog({ kind: 'create', fields: { ...fields, title } })) close();
        }}
      />
      <CtbIconButton icon="close" label={t('Cancel', 'Отмена')} onPress={close} />
    </form>
  );
}

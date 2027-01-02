// The archive and the trash. On the left a searchable list, newest first; on the right the chosen card: how it got here and
// what is in it. "Return to board" puts a card back into the stage it left. From the trash a card can be deleted for good; its
// number is not reused.
import { useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { CtbButton, CtbDialog, CtbEmptyState, CtbTextField } from '../design-system';
import { ACCEPTED_STAGES } from '../domain/board';
import type { ShelfId, ShelvedCard as Shelved } from '../domain/board';
import { t } from '../i18n';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { ShelvedCard } from './ShelvedCard';
import styles from './Kanban.module.css';

const texts = (erases: boolean): Record<ShelfId, { title: string; empty: string; description: string }> => ({
  archive: {
    title: t('Archive', 'Архив'),
    empty: t('The archive is empty', 'Архив пуст'),
    description: t(
      'Accepted work. "Return to board" puts a card back into the stage it left, with everything in it.',
      'Принятое. "Вернуть на доску" ставит карточку обратно в стадию, из которой она ушла, со всем, что в ней было.',
    ),
  },
  trash: {
    title: t('Trash', 'Корзина'),
    empty: t('The trash is empty', 'Корзина пуста'),
    description: erases
      ? t(
          'Not being done, with a reason. "Return to board" puts a card back; "Delete for good" removes it from the file, and its number is not reused.',
          'Не делаем - с причиной. "Вернуть на доску" ставит карточку обратно; "Удалить насовсем" убирает её из файла, номер не возвращается.',
        )
      : t(
          'Not being done, with a reason. "Return to board" puts a card back; "Delete" takes it out of the trash, and an admin can bring it back.',
          'Не делаем - с причиной. "Вернуть на доску" ставит карточку обратно; "Удалить" убирает её из корзины, и вернуть её может администратор.',
        ),
  },
});

const matches = (c: Shelved, q: string) =>
  q === '' || [c.id, c.title, c.shelf.reason ?? '', c.state, c.record, c.source?.ref ?? ''].some((s) => s.toLowerCase().includes(q));

export function ShelfDialog({ shelf }: { readonly shelf: ShelfId }) {
  const { board, openShelfView, shelfQuery, restoreCard, deleteCard, saving, can } = useKanban();
  const [query, setQuery] = useState(shelfQuery);
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  if (board === null) return null;

  const list = board[shelf];
  const q = query.trim().toLowerCase();
  const shown = list.filter((c) => matches(c, q));
  const card = shown.find((c) => c.id === chosen) ?? shown[0];
  const text = texts(can.erases)[shelf];

  const choose = (id: string) => {
    setChosen(id);
    setError(null);
    setConfirm(null);
  };
  // The card leaves the list together with the focused button, and without focus inside the dialog Esc does not close it, so
  // focus goes to the search field. The next card takes the place of the one that has left.
  const leave = async (write: Promise<{ ok: boolean; message: string | null }>, gone: Shelved) => {
    const at = shown.indexOf(gone);
    const next = shown[at + 1] ?? shown[at - 1];
    const r = await write;
    setConfirm(null);
    setError(r.ok ? null : r.message);
    if (!r.ok) return;
    setChosen(next?.id ?? null);
    ref.current?.querySelector('input')?.focus();
  };
  /** One Tab stop for the whole list; the arrows go through it. */
  const arrows = (e: KeyboardEvent<HTMLUListElement>) => {
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    const next = card === undefined ? undefined : shown[shown.indexOf(card) + step];
    if (step === 0 || next === undefined) return;
    e.preventDefault();
    choose(next.id);
    e.currentTarget.querySelector<HTMLElement>(`[data-kanban-shelf-card="${next.id}"]`)?.focus();
  };

  return (
    <CtbDialog
      isOpen
      onOpenChange={(open) => {
        if (!open) openShelfView(null);
      }}
      title={`${text.title} · ${list.length}`}
      description={text.description}
      size="wide"
    >
      <div className={styles.shelf} data-kanban-shelf={shelf} ref={ref}>
        {list.length === 0 ? (
          <CtbEmptyState icon={shelf === 'archive' ? 'archive' : 'delete'} title={text.empty} />
        ) : (
          <>
            <div className={styles.shelfSide}>
              <CtbTextField
                label={t('Search', 'Поиск')}
                type="search"
                placeholder={t('Number, title, reason, text', 'Номер, название, причина, текст')}
                value={query}
                onChange={setQuery}
              />
              <ul className={styles.shelfList} aria-label={text.title} onKeyDown={arrows}>
                {shown.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      className={styles.shelfRow}
                      aria-current={c === card ? 'true' : undefined}
                      tabIndex={c === card ? 0 : -1}
                      onClick={() => choose(c.id)}
                      data-kanban-shelf-card={c.id}
                    >
                      <span className={styles.shelfTitle}>{c.title}</span>
                      <span className={styles.shelfMeta}>
                        <span className={styles.cardNumber}>{c.id}</span> · {formatDate(c.shelf.at.slice(0, 10))}
                      </span>
                      {c.shelf.reason ? <span className={styles.shelfReason}>{c.shelf.reason}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <div className={styles.shelfCard} key={card?.id}>
              {error ? (
                <p className={styles.dialogError} role="alert">
                  {error}
                </p>
              ) : null}
              {card === undefined ? (
                <CtbEmptyState icon="search" title={t('Nothing matches the search', 'Под поиск ничего нет')} />
              ) : (
                <ShelvedCard
                  card={card}
                  board={board}
                  shelf={shelf}
                  actions={
                    <>
                      {can.lead || (can.write && !ACCEPTED_STAGES.includes(card.shelf.from)) ? (
                        <CtbButton variant="secondary" size="sm" isDisabled={saving} onPress={() => void leave(restoreCard(card.id), card)} data-kanban-shelf-restore="">
                          {t('Return to board', 'Вернуть на доску')}
                        </CtbButton>
                      ) : null}
                      {shelf === 'trash' && can.lead ? (
                        <CtbButton
                          variant={confirm === card.id ? 'destructive' : 'quiet'}
                          size="sm"
                          isDisabled={saving}
                          onPress={() => {
                            if (confirm === card.id) void leave(deleteCard(card.id), card);
                            else setConfirm(card.id);
                          }}
                          data-kanban-shelf-delete=""
                        >
                          {confirm === card.id ? t('Really delete?', 'Точно удалить?') : can.erases ? t('Delete for good', 'Удалить насовсем') : t('Delete', 'Удалить')}
                        </CtbButton>
                      ) : null}
                    </>
                  }
                />
              )}
            </div>
          </>
        )}
      </div>
    </CtbDialog>
  );
}

// The cards of a milestone, ticked in a list: by sections, the accepted ones after them. A card of another milestone says which one, and leaves it when
// it is ticked here.
import { memo, useMemo, useState } from 'react';
import type { Dispatch, KeyboardEvent, SetStateAction } from 'react';
import { CtbCheckbox, CtbTextField } from '../../design-system';
import type { Board } from '../../domain/board';
import { t } from '../../i18n';
import { firstOf, freeOf, groupsOf, ticks } from './dialogs';
import type { CardGroup, CardLine } from './dialogs';
import styles from './dialogs.module.css';

/** With fewer cards they are all in sight anyway. */
const SEARCH_FROM = 12;
/** The rest is found by the search. */
const LINES = 200;
type Ticked = ReadonlySet<string>;

// Remembered: one tick must not draw a list of several hundred anew.
const Line = memo(function Line({ line: { id, title, elsewhere }, on, onTick }: { readonly line: CardLine; readonly on: boolean; readonly onTick: Dispatch<SetStateAction<Ticked>> }) {
  return (
    <CtbCheckbox className={styles.card} isSelected={on} onChange={(is) => onTick((was) => ticks(was, [id], is))}>
      <span className={styles.number}>{id}</span>
      <span className={styles.cardTitle} title={title}>
        {title}
      </span>
      {elsewhere === null ? null : (
        <span className={styles.elsewhere} title={elsewhere}>
          {on ? t(`from "${elsewhere}"`, `из "${elsewhere}"`) : t(`in "${elsewhere}"`, `в "${elsewhere}"`)}
        </span>
      )}
    </CtbCheckbox>
  );
});

interface CardsFieldsProps {
  readonly board: Board;
  /** The milestone the window is about; `null` for a new one. */
  readonly own: string | null;
  readonly ticked: Ticked;
  readonly onTick: Dispatch<SetStateAction<Ticked>>;
  /** By what the list goes; by the sections of the board when nothing is said. */
  readonly groups?: (board: Board, own: string, query: string) => CardGroup[];
}

export function CardsFields({ board, own, ticked, onTick, groups }: CardsFieldsProps) {
  const [query, setQuery] = useState('');
  const { shown, more } = useMemo(() => firstOf(groups === undefined || own === null ? groupsOf(board, own, query) : groups(board, own, query), LINES), [board, own, query, groups]);
  const total = board.cards.length + board.archive.length;
  if (total === 0) return null;
  const search = t('Find a card', 'Найти карточку');
  /** Enter looks for a card and does not send the window; Esc empties the search first, and only then closes the window. */
  const inSearch = (e: KeyboardEvent) => {
    if (e.key === 'Enter') e.preventDefault();
    if (e.key !== 'Escape' || query === '') return;
    e.stopPropagation();
    setQuery('');
  };
  return (
    <fieldset className={styles.group}>
      <legend className={styles.label}>
        {t('Cards', 'Карточки')}
        {ticked.size > 0 ? ` · ${ticked.size}` : ''}
      </legend>
      {total > SEARCH_FROM ? (
        <div onKeyDown={inSearch}>
          <CtbTextField label={search} labelHidden type="search" placeholder={search} value={query} onChange={setQuery} />
        </div>
      ) : null}
      <div className={styles.cards} data-kanban-timeline-cards="">
        {shown.length === 0 ? <p className={styles.note}>{t('Nothing matches the search', 'Под поиск ничего нет')}</p> : null}
        {shown.map((g) => {
          const free = freeOf(g);
          const [on, all] = [g.lines.filter((l) => ticked.has(l.id)).length, free.every((id) => ticked.has(id))];
          return (
            <div key={g.id} role="group" aria-label={g.title}>
              {free.length === 0 ? (
                <span className={styles.section}>{g.title}</span>
              ) : (
                <CtbCheckbox className={styles.section} isSelected={on === g.lines.length} isIndeterminate={on > 0 && on < g.lines.length} onChange={() => onTick((was) => ticks(was, free, !all))}>
                  {g.title}
                </CtbCheckbox>
              )}
              {g.lines.map((line) => (
                <Line key={line.id} line={line} on={ticked.has(line.id)} onTick={onTick} />
              ))}
            </div>
          );
        })}
        {more > 0 ? <p className={styles.note}>{t(`${more} more: find a card by the search`, `Ещё ${more}: найдите карточку поиском`)}</p> : null}
      </div>
    </fieldset>
  );
}

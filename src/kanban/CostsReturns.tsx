// What was done twice and why: every card sent back from Verify or from accepted work, newest first. Read down the reasons: the
// same one twice is a rule nobody has written down.
import { useMemo } from 'react';
import { CTB_REGISTER_WINDOW_ROWS, CTB_TABLE_ROW_HEIGHT, CtbEmptyState, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData } from '../design-system';
import { placeTitle } from '../domain/board';
import { formatUsdShort } from '../domain/economics';
import type { EconomicsReport } from '../domain/economics';
import { returnsPicture } from '../domain/insights';
import { count, t } from '../i18n';
import { formatDate } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { finds } from './view';
import styles from './Economics.module.css';

const columns = (): CtbTableColumn[] => [
  { id: 'at', label: t('When', 'Когда'), width: '104px' },
  { id: 'reason', label: t('What had to be redone', 'Что переделать'), isRowHeader: true, width: 'minmax(0, 3fr)' },
  { id: 'number', label: 'ID', width: '76px' },
  { id: 'title', label: t('Card', 'Карточка'), width: 'minmax(0, 2fr)' },
  { id: 'way', label: t('From and to', 'Откуда и куда'), width: '150px' },
  { id: 'nth', label: t('Which time', 'Который раз'), width: '110px', align: 'end' },
  { id: 'spent', label: t('Card cost', 'Цена карточки'), width: '130px', align: 'end' },
];

export function CostsReturns({ report }: { readonly report: EconomicsReport }) {
  const { board, filter, openCardRef, saidIn } = useKanban();
  const picture = useMemo(() => (board === null ? null : returnsPicture(board)), [board]);
  const spent = useMemo(() => new Map(report.cards.map((c) => [c.id, c.actual.api_usd] as const)), [report]);
  if (board === null || picture === null) return null;
  const found = finds(board, filter.query, saidIn);
  const rows: CtbTableRowData[] = picture.list
    .filter((x) => found(x.card.id))
    .map(({ card, move, nth }) => ({
      id: `${card.id}:${nth}`,
      at: formatDate(move.at.slice(0, 10)),
      reason: move.reason ? <span className={styles.name} title={move.reason}>{move.reason}</span> : <span className={styles.muted}>{t('not written down', 'не записано')}</span>,
      number: <span className={styles.mono}>{card.id}</span>,
      title: <span title={card.title}>{card.title}</span>,
      way: `${placeTitle(move.from)} → ${placeTitle(move.to)}`,
      nth: nth > 1 ? <span className={`${styles.num} ${styles.high}`}>{nth}</span> : <span className={styles.num}>{nth}</span>,
      spent: spent.get(card.id) ? <span className={styles.num}>{formatUsdShort(spent.get(card.id) ?? 0)}</span> : null,
    }));
  const times = count(picture.list.length, ['return', 'returns'], ['возврат', 'возврата', 'возвратов']);
  return (
    <>
      {picture.list.length > 0 ? (
        <p className={styles.sum} data-kanban-returns-sum="">
          {t(`${times}: ${picture.cards} of ${picture.checked} cards that reached Verify`, `${times}: ${picture.cards} из ${picture.checked} карточек, дошедших до Verify`)}
        </p>
      ) : null}
      <CtbTable
        ariaLabel={t('Cards sent back', 'Возвращённые карточки')}
        className={styles.lines}
        columns={columns()}
        rows={rows}
        bodyScroll
        fitWidth
        rowHeight={CTB_TABLE_ROW_HEIGHT}
        windowRows={CTB_REGISTER_WINDOW_ROWS}
        selectionMode="single"
        selectedKeys={new Set()}
        onSelectionChange={(keys) => {
          const [id] = keys === 'all' ? [] : [...keys];
          if (id !== undefined) openCardRef(String(id).split(':')[0] ?? '');
        }}
        emptyContent={
          picture.list.length > 0 ? (
            <CtbEmptyState icon="search" title={t('Nothing found', 'Ничего не найдено')} description={t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')} />
          ) : (
            <CtbEmptyState icon="check" title={t('Nothing was sent back', 'Возвратов нет')} description={t('When a card goes back from Verify, the reason appears here.', 'Когда карточка вернётся из Verify, причина появится здесь.')} />
          )
        }
      />
    </>
  );
}

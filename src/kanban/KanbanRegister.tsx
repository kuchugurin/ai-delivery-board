// The list: the same work as a table, one card per row, ordered by stage and within a stage as on the board. The filter is
// shared with the board, the menu of a row is the menu of a card. A row opens the card window.
//
// THE TABLE FITS THE WINDOW. Short columns take what they need, the title gets the rest; the edges of the headers can be
// dragged, and the widths stay in this browser. A column with nothing in it on the whole board is not drawn.
import { useCallback, useMemo, useRef, useState } from 'react';
import { CtbEmptyState, CtbIcon, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData, CtbTableSort } from '../design-system';
import { STAGE_IDS, hasCriteria, stageTitle } from '../domain/board';
import type { Board, Card } from '../domain/board';
import { formatTokens, formatUsd, totalTokens } from '../domain/economics';
import type { Spend } from '../domain/economics';
import { lang, locale, t } from '../i18n';
import { CardMenu } from './CardMenu';
import type { CardMenuHandle } from './CardMenu';
import { moneyPhrase } from './EconomicsBlock';
import { dataClassTitle, formatDate, markStyle, trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { readWidths, trackOf, writeWidths } from './widths';
import type { Widths } from './widths';
import { colourOf, marksOf } from './view';
import styles from './Kanban.module.css';

type Column = CtbTableColumn & { /** Pixels on a wide screen; `null`: a share of what is left. */ readonly px: number | null; readonly share?: number };

const columns = (): Column[] => [
  { id: 'number', label: 'ID', px: 76, allowsSorting: true },
  { id: 'title', label: t('Title', 'Название'), isRowHeader: true, px: null, share: 3, allowsSorting: true },
  { id: 'section', label: t('Section', 'Раздел'), px: null, share: 1, allowsSorting: true },
  { id: 'stage', label: t('Stage', 'Стадия'), px: 96, allowsSorting: true },
  { id: 'track', label: t('Size', 'Размер'), px: 76, allowsSorting: true },
  { id: 'data_class', label: t('Data class', 'Класс данных'), px: 136, allowsSorting: true },
  { id: 'criteria', label: t('Criteria', 'Критерии'), px: 92, align: 'end', allowsSorting: true },
  { id: 'ok_owner', label: t('Who says OK', 'Владелец «ок»'), px: 132, allowsSorting: true },
  { id: 'date', label: t('Date', 'Дата'), px: 100, allowsSorting: true },
  { id: 'docs', label: t('Documents', 'Документы'), px: 108, allowsSorting: true },
  { id: 'spend', label: t('Spend', 'Расход'), px: 156, align: 'end', allowsSorting: true },
  { id: 'menu', label: t('Actions', 'Действия'), labelHidden: true, fixed: true, px: 48 },
];

type SpendById = ReadonlyMap<string, Spend>;
const spentOn = (spend: SpendById, c: Card): number => {
  const s = spend.get(c.id);
  return s === undefined ? 0 : totalTokens(s.tokens);
};

/** The cards as the table shows them: by the chosen column, and otherwise as on the board. */
function inOrder(board: Board, visible: readonly Card[], sort: CtbTableSort | undefined, spend: SpendById, docs: ReadonlySet<string>): Card[] {
  const place = new Map(board.cards.map((c, i) => [c.id, i] as const));
  const byBoard = (a: Card, b: Card) => STAGE_IDS.indexOf(a.stage) - STAGE_IDS.indexOf(b.stage) || (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0);
  const collator = new Intl.Collator(locale(), { numeric: true });
  const words = (a: string, b: string) => Number(a === '') - Number(b === '') || collator.compare(a, b);
  const ready = (c: Card) => (c.criteria.length ? c.criteria.filter((x) => x.done).length / c.criteria.length : -1);
  const by: Record<string, (a: Card, b: Card) => number> = {
    number: (a, b) => words(a.id, b.id),
    title: (a, b) => words(a.title, b.title),
    section: (a, b) => words(a.section, b.section),
    stage: byBoard,
    track: (a, b) => words(a.track, b.track),
    data_class: (a, b) => words(dataClassTitle(a.data_class), dataClassTitle(b.data_class)),
    criteria: (a, b) => ready(a) - ready(b),
    ok_owner: (a, b) => words(a.ok_owner, b.ok_owner),
    date: (a, b) => words(a.date, b.date),
    docs: (a, b) => Number(docs.has(b.id)) - Number(docs.has(a.id)),
    spend: (a, b) => spentOn(spend, a) - spentOn(spend, b),
  };
  const way = sort?.direction === 'descending' ? -1 : 1;
  return [...visible].sort((a, b) => (sort ? (by[sort.column]?.(a, b) ?? 0) * way : 0) || byBoard(a, b));
}

function rowsOf(cards: readonly Card[], marks: ReadonlyMap<string, number> | null, spend: SpendById, docs: ReadonlySet<string>, openMenu: (card: Card, anchor: Element) => void): CtbTableRowData[] {
  const dash = <span className={styles.rowMuted}>—</span>;
  return cards.map((c) => {
    const mark = marks?.get(c.section);
    const s = spend.get(c.id);
    return {
      id: c.id,
      number: <span className={styles.rowNumber}>{c.id}</span>,
      title: (
        <span className={styles.rowTitle} title={c.title}>
          {c.title}
        </span>
      ),
      section: c.section ? (
        <span title={c.section}>
          {mark === undefined ? null : <span className={`${styles.legendDot} ${styles.rowDot}`} style={markStyle(mark)} aria-hidden="true" />}
          {c.section}
        </span>
      ) : (
        dash
      ),
      stage: stageTitle(c.stage),
      track: trackTitle(c.track),
      data_class: <span title={dataClassTitle(c.data_class)}>{dataClassTitle(c.data_class)}</span>,
      criteria: hasCriteria(c) ? (
        `${c.criteria.filter((x) => x.done).length}/${c.criteria.length}`
      ) : (
        <span className={styles.rowGate}>
          <CtbIcon name="lock" size="sm" />
          {t('none', 'нет')}
        </span>
      ),
      ok_owner: c.ok_owner ? <span title={c.ok_owner}>{c.ok_owner}</span> : dash,
      date: formatDate(c.date),
      docs: docs.has(c.id) ? <span title={c.docs}>{t('yes', 'есть')}</span> : dash,
      spend:
        s && spentOn(spend, c) > 0 ? (
          <span title={moneyPhrase(s)}>
            {formatTokens(totalTokens(s.tokens))} · {formatUsd(s.api_usd)}
          </span>
        ) : (
          dash
        ),
      menu: (
        <button
          type="button"
          className={styles.rowMenu}
          aria-label={t(`Actions with ${c.id}`, `Действия с ${c.id}`)}
          aria-haspopup="menu"
          data-kanban-card-menu={c.id}
          // The row opens the card on a press; the button keeps the press to itself.
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ' ? e.stopPropagation() : undefined)}
          onClick={(e) => {
            e.stopPropagation();
            openMenu(c, e.currentTarget);
          }}
        >
          <CtbIcon name="more" size="sm" />
        </button>
      ),
    };
  });
}

export function KanbanRegister() {
  const { board, meta, visibleCards, openDialog, economics, view } = useKanban();
  const menu = useRef<CardMenuHandle>(null);
  const openMenu = useCallback((card: Card, anchor: Element) => menu.current?.open(card, anchor), []);
  const [widths, setWidths] = useState<Widths | null>(readWidths);
  const [sort, setSort] = useState<CtbTableSort | undefined>(undefined);

  const spend = useMemo(() => new Map(economics?.cards.map((c) => [c.id, c.actual] as const) ?? []), [economics]);
  const docs = useMemo(() => new Set(meta?.pdlc_dirs ?? []), [meta]);
  const colour = colourOf(view, board?.cards ?? []);
  const language = lang();
  // Three hundred rows are not built anew because a window opened or a write began. The words in them change with the language.
  const rows = useMemo(
    () => (board === null ? [] : rowsOf(inOrder(board, visibleCards, sort, spend, docs), colour === 'section' ? marksOf(board, 'section') : null, spend, docs, openMenu)),
    [board, visibleCards, sort, spend, docs, colour, openMenu, language], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const all = board?.cards ?? [];
  const has: Record<string, boolean> = { section: all.some((c) => c.section !== ''), ok_owner: all.some((c) => c.ok_owner !== ''), docs: docs.size > 0, spend: all.some((c) => spentOn(spend, c) > 0) };
  const shown = columns().filter((c) => has[c.id] ?? true);
  const layout = JSON.stringify([shown.map((c) => [c.id, c.label]), widths]);
  // The same array while nothing in it has changed: the table builds its rows anew for a new one.
  const tracks = useMemo<CtbTableColumn[]>(() => shown.map(({ px, share, ...c }) => ({ ...c, width: trackOf(c.id, px, share, widths) })), [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  if (board === null) return null;
  return (
    <div className={styles.register} data-kanban-register="">
      <CtbTable
        ariaLabel={t('Card list', 'Реестр карточек')}
        className={styles.registerTable}
        columns={tracks}
        rows={rows}
        sortDescriptor={sort}
        onSortChange={setSort}
        onColumnWidthsChange={(next) => {
          writeWidths(next);
          setWidths(next);
        }}
        selectionMode="single"
        selectedKeys={new Set()}
        onSelectionChange={(keys) => {
          const [id] = keys === 'all' ? [] : [...keys];
          if (id !== undefined) openDialog({ kind: 'edit', id });
        }}
        bodyScroll
        emptyContent={
          <CtbEmptyState
            icon="board"
            title={board.cards.length === 0 ? t('No cards yet', 'Карточек пока нет') : t('No cards match the filter', 'Под отбор карточек нет')}
            description={
              board.cards.length === 0
                ? t('A new card starts in Inbox.', 'Новая карточка заводится в Inbox.')
                : t('Reset the filter to see everything.', 'Сбросьте отбор, чтобы увидеть всё.')
            }
          />
        }
      />
      <CardMenu ref={menu} />
    </div>
  );
}

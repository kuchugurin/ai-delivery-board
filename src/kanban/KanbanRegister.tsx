// The list: the same work as a table, one card per row, in groups. By stage the groups go from what waits for the human down to
// what is done; the grouping of the board, where one is chosen, counts here too. The filter is shared with the board, the menu
// of a row is the menu of a card. A row opens the card window, a heading folds its group.
//
// THE TABLE FITS THE WINDOW. Short columns take what they need, the title gets the rest; the edges of the headers can be
// dragged, and the widths stay in this browser. A row says only what tells it from its neighbours: an empty value is an empty
// cell, and a column that would say the same in every row is not drawn.
import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import { CTB_REGISTER_WINDOW_ROWS, CTB_TABLE_ROW_HEIGHT, CtbEmptyState, CtbIcon, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData, CtbTableSort } from '../design-system';
import { ACCEPTED_STAGES, SENSITIVE_DATA_CLASSES, STAGE_IDS, hasCriteria, stageTitle } from '../domain/board';
import type { Board, Card, StageId } from '../domain/board';
import { formatTokens, formatUsdShort, totalTokens } from '../domain/economics';
import type { Spend } from '../domain/economics';
import { lang, locale, t } from '../i18n';
import { daysInStage, inStage, sinceOf } from './age';
import { CardMenu } from './CardMenu';
import type { CardMenuHandle } from './CardMenu';
import { moneyPhrase } from './EconomicsBlock';
import { dataClassTitle, formatDate, markStyle, trackTitle } from './KanbanCard';
import { BringCards } from './CardsFile';
import { useKanban } from './KanbanProvider';
import { MilestoneHead } from './MilestoneHead';
import { readClosed, readWidths, trackOf, writeClosed, writeWidths } from './widths';
import type { Widths } from './widths';
import { colourOf, filterIsActive, groupOf, isOver, marksOf, valueBy, valueTitle, valuesOf } from './view';
import type { GroupBy } from './view';
import styles from './Kanban.module.css';

type Column = CtbTableColumn & { /** Pixels on a wide screen; `null`: a share of what is left. */ readonly px: number | null; readonly share?: number; /** The narrowest window that has room for it. */ readonly from?: number };

const columns = (): Column[] => [
  { id: 'number', label: 'ID', px: 76, from: 540, allowsSorting: true },
  { id: 'title', label: t('Title', 'Название'), isRowHeader: true, px: null, share: 3, allowsSorting: true },
  { id: 'section', label: t('Section', 'Раздел'), px: null, share: 1, from: 1100, allowsSorting: true },
  { id: 'stage', label: t('Stage', 'Стадия'), px: 96, from: 1000, allowsSorting: true },
  { id: 'track', label: t('Size', 'Размер'), px: 84, from: 1000, allowsSorting: true },
  { id: 'ok_owner', label: t('Who accepts', 'Кто принимает'), px: 132, from: 1240, allowsSorting: true },
  { id: 'criteria', label: t('Criteria', 'Критерии'), px: 150, allowsSorting: true },
  { id: 'since', label: t('In stage', 'В стадии'), px: 116, from: 640, allowsSorting: true },
  { id: 'spend', label: t('Spent', 'Потрачено'), px: 170, from: 840, allowsSorting: true },
  { id: 'menu', label: t('Actions', 'Действия'), labelHidden: true, fixed: true, px: 48 },
];

/** The width of the window, in the steps at which a column comes or goes: between them nothing is built anew. */
const STEPS = [540, 640, 840, 1000, 1100, 1240];
const roomNow = (): number => STEPS.filter((s) => window.innerWidth >= s).at(-1) ?? 0;
function onResize(changed: () => void): () => void {
  window.addEventListener('resize', changed);
  return () => window.removeEventListener('resize', changed);
}

type SpendById = ReadonlyMap<string, Spend>;
const usdOf = (spend: SpendById, c: Card): number => spend.get(c.id)?.api_usd ?? 0;
const checked = (c: Card): number => c.criteria.filter((x) => x.done).length;

/** From what waits for a human to what is done: the list is read from the top, the board from the left. */
const BY_NEED: readonly StageId[] = [...STAGE_IDS.filter((s) => !ACCEPTED_STAGES.includes(s)).reverse(), ...ACCEPTED_STAGES];

interface Group {
  readonly key: string;
  readonly title: ReactNode;
  readonly note: string;
  /** The note asks something of the human. */
  readonly yours: boolean;
  /** Folded until somebody looks into it. The other groups are open until somebody folds them. */
  readonly over?: boolean;
  readonly cards: readonly Card[];
}

function noteOf(stage: string, cards: readonly Card[]): { note: string; yours: boolean } {
  if (stage === 'verify') return { note: t('waits for you to accept', 'ждёт вашей приёмки'), yours: true };
  const bare = cards.filter((c) => !hasCriteria(c)).length;
  if (stage === 'inbox' && bare > 0) return { note: t(`without criteria: ${bare}`, `без критериев: ${bare}`), yours: false };
  return { note: '', yours: false };
}

/** The cards as the list shows them: in groups, and inside a group by the chosen column or as on the board. */
function groupsOf(tenant: string, board: Board, visible: readonly Card[], by: GroupBy, sort: CtbTableSort | undefined, spend: SpendById): Group[] {
  const place = new Map(board.cards.map((c, i) => [c.id, i] as const));
  const byBoard = (a: Card, b: Card) => BY_NEED.indexOf(a.stage) - BY_NEED.indexOf(b.stage) || (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0);
  const collator = new Intl.Collator(locale(), { numeric: true });
  const words = (a: string, b: string) => Number(a === '') - Number(b === '') || collator.compare(a, b);
  const ready = (c: Card) => (c.criteria.length ? checked(c) / c.criteria.length : -1);
  const orders: Record<string, (a: Card, b: Card) => number> = {
    number: (a, b) => words(a.id, b.id),
    title: (a, b) => words(a.title, b.title),
    section: (a, b) => words(a.section, b.section),
    stage: byBoard,
    track: (a, b) => words(a.track, b.track),
    ok_owner: (a, b) => words(a.ok_owner, b.ok_owner),
    criteria: (a, b) => ready(a) - ready(b),
    since: (a, b) => Date.parse(sinceOf(b)) - Date.parse(sinceOf(a)),
    spend: (a, b) => usdOf(spend, a) - usdOf(spend, b),
  };
  const way = sort?.direction === 'descending' ? -1 : 1;
  const cards = [...visible].sort((a, b) => (sort ? (orders[sort.column]?.(a, b) ?? 0) * way : 0) || byBoard(a, b));
  if (by === 'none') {
    return BY_NEED.map((stage) => {
      const mine = cards.filter((c) => c.stage === stage);
      return { key: `stage:${stage}`, title: stageTitle(stage), ...noteOf(stage, mine), cards: mine };
    });
  }
  const of = valueBy(by, board);
  return valuesOf(visible, by, board).map((value) => {
    const group = { note: '', yours: false, cards: cards.filter((c) => of(c) === value) };
    if (by !== 'milestone') return { key: `${by}:${value}`, title: valueTitle(by, value), ...group };
    const over = isOver(by, value, board);
    // The headings a person has pressed are remembered for all the projects, and every one of them has its own M-1. Of one that is over it means the opposite.
    return { key: `${by}:${tenant}:${value}${over ? ':over' : ''}`, title: <MilestoneHead board={board} value={value} />, over, ...group };
  });
}

/** A length and its number. `whole` shows what is left as well: for a part of something already begun, not for a sum. */
function Meter({ value, max, whole, title, children }: { readonly value: number; readonly max: number; readonly whole?: boolean; readonly title: string; readonly children: string }) {
  return (
    <span className={styles.rowMeter} title={title}>
      <span className={styles.rowMeterTrack} data-whole={whole ? '' : undefined} aria-hidden="true">
        {value > 0 ? <span className={styles.rowMeterFill} style={{ inlineSize: `max(3px, ${(value / max) * 100}%)` }} /> : null}
      </span>
      <span className={styles.rowMeterValue}>{children}</span>
    </span>
  );
}

function rowOf(c: Card, marks: ReadonlyMap<string, number> | null, spend: Spend | undefined, dearest: number, openMenu: (card: Card, anchor: Element) => void): CtbTableRowData {
  const mark = marks?.get(c.section);
  const accepted = ACCEPTED_STAGES.includes(c.stage);
  return {
    id: c.id,
    number: <span className={styles.rowNumber}>{c.id}</span>,
    title: (
      <span className={styles.rowTitle}>
        <span className={styles.rowName} title={c.title}>
          {c.title}
        </span>
        {SENSITIVE_DATA_CLASSES.includes(c.data_class) ? (
          <span className={styles.rowGate} title={`${t('Data class', 'Класс данных')}: ${dataClassTitle(c.data_class)}`}>
            <CtbIcon name="shield" size="sm" />
          </span>
        ) : null}
      </span>
    ),
    section: c.section ? (
      <span title={c.section}>
        {mark === undefined ? null : <span className={`${styles.legendDot} ${styles.rowDot}`} style={markStyle(mark)} aria-hidden="true" />}
        {c.section}
      </span>
    ) : null,
    stage: stageTitle(c.stage),
    track: <span className={c.track === 'full' ? styles.rowLarge : undefined}>{trackTitle(c.track)}</span>,
    ok_owner: c.ok_owner ? <span title={c.ok_owner}>{c.ok_owner}</span> : null,
    criteria: hasCriteria(c) ? (
      <Meter whole={checked(c) > 0} value={checked(c)} max={c.criteria.length} title={t(`Acceptance criteria: ${checked(c)} of ${c.criteria.length} checked`, `Критерии приёмки: отмечено ${checked(c)} из ${c.criteria.length}`)}>
        {`${checked(c)}/${c.criteria.length}`}
      </Meter>
    ) : accepted ? null : (
      <span className={styles.rowGate} title={t('No acceptance criteria: the card goes no further without them', 'Нет критериев приёмки: без них карточка дальше не уйдёт')}>
        <CtbIcon name="lock" size="sm" />
      </span>
    ),
    since: <span title={formatDate(sinceOf(c).slice(0, 10))}>{daysInStage(c) === 0 ? t('today', 'сегодня') : inStage(c)}</span>,
    spend:
      spend && totalTokens(spend.tokens) > 0 ? (
        <Meter value={spend.api_usd} max={dearest} title={`${moneyPhrase(spend)}, ${formatTokens(totalTokens(spend.tokens))}`}>
          {formatUsdShort(spend.api_usd)}
        </Meter>
      ) : null,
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
}

/** A heading is a row of the table, so that the keyboard reaches it like any other. Its id cannot be the id of a card. */
const HEAD = 'group:';

function headOf(g: Group, closed: boolean): CtbTableRowData {
  return {
    id: HEAD + g.key,
    title: (
      <span className={styles.group} data-closed={closed ? '' : undefined}>
        <CtbIcon name={closed ? 'chevron-right' : 'chevron-down'} size="sm" />
        {g.title}
        <span className={styles.groupCount}>{g.cards.length}</span>
        {g.note ? (
          <span className={styles.groupNote} data-yours={g.yours ? '' : undefined}>
            {g.note}
          </span>
        ) : null}
      </span>
    ),
  };
}

export function KanbanRegister() {
  const { tenant, board, visibleCards, openDialog, economics, view, filter, can } = useKanban();
  const menu = useRef<CardMenuHandle>(null);
  const openMenu = useCallback((card: Card, anchor: Element) => menu.current?.open(card, anchor), []);
  const [widths, setWidths] = useState<Widths | null>(readWidths);
  const [sort, setSort] = useState<CtbTableSort | undefined>(undefined);
  const [closed, setClosed] = useState<ReadonlySet<string>>(readClosed);

  const spend = useMemo(() => new Map(economics?.cards.map((c) => [c.id, c.actual] as const) ?? []), [economics]);
  const colour = colourOf(view, board?.cards ?? []);
  const group = board === null ? 'none' : groupOf(view, board);
  const searching = filterIsActive(filter);
  const language = lang();
  // Three hundred rows are not built anew because a window opened or a write began. The words in them change with the language.
  const rows = useMemo(() => {
    if (board === null) return [];
    const marks = colour === 'section' ? marksOf(board, 'section') : null;
    const dearest = Math.max(0, ...board.cards.map((c) => usdOf(spend, c)));
    return groupsOf(tenant, board, visibleCards, group, sort, spend)
      .filter((g) => g.cards.length > 0)
      .flatMap((g) => {
        // What was searched for is not hidden in a folded group.
        const folded = !searching && closed.has(g.key) !== (g.over ?? false);
        return [headOf(g, folded), ...(folded ? [] : g.cards.map((c) => rowOf(c, marks, spend.get(c.id), dearest, openMenu)))];
      });
  }, [tenant, board, visibleCards, group, sort, spend, colour, closed, searching, openMenu, language]); // eslint-disable-line react-hooks/exhaustive-deps

  const room = useSyncExternalStore(onResize, roomNow);
  const all = board?.cards ?? [];
  const named = all.map((c) => c.ok_owner).filter((x) => x !== '');
  const has: Record<string, boolean> = {
    section: group !== 'section' && all.some((c) => c.section !== ''),
    stage: group !== 'none',
    track: group !== 'track',
    // One name in every row says nothing about the row, and a name in every tenth row is a column of holes.
    ok_owner: group !== 'ok_owner' && new Set(named).size > 1 && named.length * 2 >= all.length,
    spend: all.some((c) => usdOf(spend, c) > 0),
  };
  const shown = columns().filter((c) => (has[c.id] ?? true) && room >= (c.from ?? 0));
  const layout = JSON.stringify([shown.map((c) => [c.id, c.label]), widths]);
  // The same array while nothing in it has changed: the table builds its rows anew for a new one.
  const tracks = useMemo<CtbTableColumn[]>(() => shown.map(({ px, share, ...c }) => ({ ...c, width: trackOf(c.id, px, share, widths) })), [layout]); // eslint-disable-line react-hooks/exhaustive-deps

  const press = (id: string) => {
    if (!id.startsWith(HEAD)) return openDialog({ kind: 'edit', id });
    const key = id.slice(HEAD.length);
    const next = new Set(closed);
    if (!next.delete(key)) next.add(key);
    writeClosed(next);
    setClosed(next);
  };

  if (board === null) return null;
  return (
    <div className={styles.register} data-kanban-register="">
      <CtbTable
        // Another grouping is another list: it is read from the top.
        key={group}
        ariaLabel={t('Card list', 'Список карточек')}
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
          if (id !== undefined) press(id);
        }}
        rowAttributes={(row) => (row.id.startsWith(HEAD) ? { 'data-kanban-group': row.id.slice(HEAD.length) } : undefined)}
        bodyScroll
        // Only the rows in sight are drawn: folding a group of two hundred cards then takes a blink and not a second.
        rowHeight={CTB_TABLE_ROW_HEIGHT}
        windowRows={CTB_REGISTER_WINDOW_ROWS}
        emptyContent={
          <CtbEmptyState
            icon="board"
            title={board.cards.length === 0 ? t('No cards yet', 'Карточек пока нет') : t('No cards match the filter', 'Под отбор карточек нет')}
            description={
              board.cards.length === 0
                ? t('A new card starts in Inbox.', 'Новая карточка заводится в Inbox.')
                : t('Reset the filter to see everything.', 'Сбросьте отбор, чтобы увидеть всё.')
            }
            action={board.cards.length === 0 && can.write ? <BringCards /> : undefined}
          />
        }
      />
      <CardMenu ref={menu} />
    </div>
  );
}

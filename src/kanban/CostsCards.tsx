// The cards one by one: what each has cost, how that compares with a usual card of its size, what is still ahead.
import { useMemo, useState } from 'react';
import { CTB_REGISTER_WINDOW_ROWS, CTB_TABLE_ROW_HEIGHT, CtbEmptyState, CtbTable } from '../design-system';
import type { CtbTableColumn, CtbTableRowData, CtbTableSort } from '../design-system';
import { placeTitle } from '../domain/board';
import type { Place } from '../domain/board';
import { BASIS_TITLES, formatTokens, formatUsd, formatUsdAbout, totalTokens } from '../domain/economics';
import type { AgentProfile, CardEconomics, EconomicsReport } from '../domain/economics';
import { ABOVE, aheadOf, usualOf } from '../domain/insights';
import { locale, t } from '../i18n';
import { Bar } from './CostsParts';
import { moneyPhrase } from './EconomicsBlock';
import { trackTitle } from './KanbanCard';
import { useKanban } from './KanbanProvider';
import { finds } from './view';
import styles from './Economics.module.css';

interface Line {
  readonly card: CardEconomics;
  readonly spent: number;
  /** `null`: nothing to compare with, or nothing spent. */
  readonly times: number | null;
  readonly ahead: number | null;
}

const columns = (sections: boolean): CtbTableColumn[] => [
  { id: 'number', label: 'ID', width: '76px' },
  { id: 'title', label: t('Card', 'Карточка'), isRowHeader: true, width: 'minmax(0, 3fr)' },
  ...(sections ? [{ id: 'section', label: t('Section', 'Раздел'), width: 'minmax(0, 1fr)' }] : []),
  { id: 'place', label: t('Stage', 'Стадия'), width: '100px' },
  { id: 'track', label: t('Size', 'Размер'), width: '80px' },
  { id: 'spent', label: t('Spent', 'Потрачено'), width: '260px', align: 'end', allowsSorting: true },
  { id: 'times', label: t('To the usual', 'К обычной'), width: '120px', align: 'end', allowsSorting: true },
  { id: 'ahead', label: t('Ahead', 'Впереди'), width: '110px', align: 'end', allowsSorting: true },
];

export function CostsCards({ report, agent }: { readonly report: EconomicsReport; readonly agent: AgentProfile | undefined }) {
  const { openDialog, board, filter, saidIn } = useKanban();
  const [sort, setSort] = useState<CtbTableSort>({ column: 'spent', direction: 'descending' });
  const lines = useMemo((): Line[] => {
    const ahead = aheadOf(report, agent?.id ?? '');
    const usual = usualOf(report);
    return report.cards
      .filter((c) => totalTokens(c.actual.tokens) > 0 || ahead.has(c.id))
      .map((card) => {
        const u = usual(card);
        return { card, spent: card.actual.api_usd, times: u && card.actual.api_usd > 0 ? card.actual.api_usd / u : null, ahead: ahead.get(card.id)?.api_usd ?? null };
      });
  }, [report, agent]);
  const found = board === null ? () => true : finds(board, filter.query, saidIn);
  const value = (l: Line) => (sort.column === 'times' ? l.times : sort.column === 'ahead' ? l.ahead : l.spent) ?? -1;
  const way = sort.direction === 'ascending' ? 1 : -1;
  const shown = lines.filter((l) => found(l.card.id)).sort((a, b) => (value(a) - value(b)) * way || (b.ahead ?? 0) - (a.ahead ?? 0));
  const max = Math.max(0, ...shown.map((l) => l.spent));
  const rows: CtbTableRowData[] = shown.map(({ card: c, spent, times, ahead }) => {
    const forecast = c.forecast.find((f) => f.agent === agent?.id);
    return {
      id: c.id,
      number: <span className={styles.mono}>{c.id}</span>,
      title: c.title ? <span className={styles.name} title={c.title}>{c.title}</span> : <span className={styles.muted}>{t('not on the board', 'карточки на доске нет')}</span>,
      section: <span title={c.section}>{c.section}</span>,
      place: c.place === null ? t('deleted', 'удалена') : placeTitle(c.place as Place),
      track: trackTitle(c.track),
      spent:
        totalTokens(c.actual.tokens) === 0 ? null : (
          <span className={styles.measure} title={`${moneyPhrase(c.actual)}, ${formatTokens(totalTokens(c.actual.tokens))}`}>
            <Bar value={spent} max={max} />
            {/* A model without a price is not free work. */}
            <span className={styles.measureValue}>{c.actual.unpriced && spent === 0 ? <span className={styles.muted}>{t('no price', 'нет цены')}</span> : `${c.actual.unpriced ? '≥ ' : ''}${formatUsd(spent)}`}</span>
          </span>
        ),
      times: times === null ? null : <span className={`${styles.num} ${times >= ABOVE ? styles.high : ''}`}>× {times.toLocaleString(locale(), { maximumFractionDigits: 1, minimumFractionDigits: 1 })}</span>,
      // Nothing is left of the forecast: the card has already cost more.
      ahead: !ahead ? null : <span className={styles.num} title={forecast ? BASIS_TITLES[forecast.basis] : undefined}>{formatUsdAbout(ahead)}</span>,
    };
  });
  return (
    <CtbTable
      ariaLabel={t('Costs of the cards', 'Расход по карточкам')}
      className={styles.lines}
      columns={columns(lines.some((l) => l.card.section !== ''))}
      rows={rows}
      sortDescriptor={sort}
      onSortChange={setSort}
      bodyScroll
      fitWidth
      rowHeight={CTB_TABLE_ROW_HEIGHT}
      windowRows={CTB_REGISTER_WINDOW_ROWS}
      selectionMode="single"
      selectedKeys={new Set()}
      onSelectionChange={(keys) => {
        const [id] = keys === 'all' ? [] : [...keys];
        if (id !== undefined && board?.cards.some((c) => c.id === id)) openDialog({ kind: 'edit', id });
      }}
      rowAttributes={(r) => ({ 'data-kanban-economics-row': r.id })}
      emptyContent={
        lines.length > 0 ? (
          <CtbEmptyState icon="search" title={t('Nothing found', 'Ничего не найдено')} description={t('Clear the search to see everything.', 'Очистите поиск, чтобы увидеть всё.')} />
        ) : (
          <CtbEmptyState
            icon="coins"
            title={t('No spend yet', 'Расхода пока нет')}
            description={t('A forecast appears with the first accepted cards that have spend, or from the estimate on a card.', 'Прогноз появится с первыми принятыми карточками, у которых есть расход, или по оценке в карточке.')}
          />
        )
      }
    />
  );
}

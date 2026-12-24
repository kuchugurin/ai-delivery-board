// The report on paper: totals, the spend by time, the main tables, and what the numbers mean. It is seen only when the page is printed.
import { formatUsd, formatUsdShort } from '../domain/economics';
import type { Cell, Column, Kind, Report, Table } from '../export/report';
import { lang, locale, t } from '../i18n';
import { PAID } from './measures';
import { named, ticksOf } from './scale';
import styles from './Paper.module.css';

const dayOf = (day: string): string => new Intl.DateTimeFormat(locale(), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(Date.parse(`${day}T00:00:00Z`));
function say(x: Cell | undefined, kind: Kind): string {
  if (x === null || x === undefined || x === '') return kind === 'text' ? '' : '-';
  if (typeof x === 'string') return kind === 'day' ? dayOf(x) : x;
  switch (kind) {
    case 'usd': return x === 0 ? '-' : formatUsd(x);
    case 'part': return x.toLocaleString(locale(), { style: 'percent', maximumFractionDigits: 0 });
    default: return x.toLocaleString(locale(), { maximumFractionDigits: kind === 'rate' ? 4 : 0 });
  }
}

/** The last word under the chart needs a little room on the right. */
const [WIDE, HIGH, LEFT, RIGHT, FOOT] = [720, 170, 44, 14, 18];
function Bars({ bars }: { readonly bars: Report['bars'] }) {
  const max = Math.max(...bars.map((b) => b.subscription + b.api), 0);
  if (max <= 0) return null;
  const ticks = ticksOf(max);
  const top = Math.max(ticks.at(-1) ?? max, max);
  const step = (WIDE - LEFT - RIGHT) / bars.length;
  const wide = Math.min(28, step * 0.7);
  const y = (v: number) => HIGH - (v / top) * (HIGH - 8);
  const both = bars.some((b) => b.api > 0) && bars.some((b) => b.subscription > 0);
  const words = new Set(named(bars.length, WIDE - LEFT - RIGHT));
  return (
    <figure className={styles.figure}>
      {both ? (
        <figcaption>
          {(['subscription', 'api'] as const).map((id) => (
            <span key={id}>
              <i style={{ background: PAID[id].paint }} />
              {PAID[id].title()}
            </span>
          ))}
        </figcaption>
      ) : null}
      <svg viewBox={`0 0 ${WIDE} ${HIGH + FOOT}`} role="img" aria-label={t('Spend by time', 'Расход по времени')}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={LEFT} x2={WIDE} y1={y(v)} y2={y(v)} className={styles.grid} />
            <text x={LEFT - 8} y={y(v) + 3} textAnchor="end">
              {formatUsdShort(v)}
            </text>
          </g>
        ))}
        {bars.map((b, i) => {
          const x = LEFT + step * i + (step - wide) / 2;
          const [first, all] = [y(b.subscription), y(b.subscription + b.api)];
          return (
            <g key={`${i}`}>
              {b.subscription > 0 ? <rect x={x} width={wide} y={first} height={HIGH - first} style={{ fill: PAID.subscription.paint }} /> : null}
              {b.api > 0 ? <rect x={x} width={wide} y={all} height={Math.max(0, first - all - (b.subscription > 0 ? 1 : 0))} style={{ fill: PAID.api.paint }} /> : null}
              {words.has(i) ? (
                <text x={x + wide / 2} y={HIGH + 13} textAnchor="middle">
                  {b.title}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

function Lines({ table }: { readonly table: Table }) {
  const shown = table.columns.flatMap((c, i): [Column, number][] => (c.print ? [[c, i]] : []));
  const rows = table.rows.slice(0, table.print);
  const more = table.rows.length - rows.length;
  const side = (c: Column) => (c.kind === 'text' || c.kind === 'day' ? undefined : '');
  return (
    <section className={styles.table}>
      <h2>{table.title}</h2>
      <table>
        <thead>
          <tr>
            {shown.map(([c]) => (
              <th key={c.id} scope="col" data-number={side(c)}>
                {c.title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, n) => (
            <tr key={`${n}`}>
              {shown.map(([c, i]) => (
                <td key={c.id} data-number={side(c)}>
                  {say(row[i], c.kind)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {table.total ? (
          // Not a foot: a browser repeats that one on every page.
          <tbody>
            <tr data-total="">
              {shown.map(([c, i]) => (
                <td key={c.id} data-number={side(c)}>
                  {table.total?.[i] === null ? '' : say(table.total?.[i], c.kind)}
                </td>
              ))}
            </tr>
          </tbody>
        ) : null}
      </table>
      {more > 0 ? <p>{t(`${more} more lines are in the Excel file.`, `Ещё строк: ${more}. Все они есть в файле Excel.`)}</p> : null}
    </section>
  );
}

export function Paper({ report }: { readonly report: Report }) {
  return (
    <article className={styles.paper} lang={lang()} data-paper="">
      <header>
        <h1>{report.title}</h1>
        <p>
          {report.place}, {dayOf(report.from)} - {dayOf(report.to)}
        </p>
      </header>
      <dl className={styles.summary}>
        {report.summary.map((x) => (
          <div key={x.id}>
            <dt>{x.title}</dt>
            <dd>{say(x.value, x.kind)}</dd>
          </div>
        ))}
      </dl>
      <Bars bars={report.bars} />
      {report.tables.filter((x) => x.print !== undefined && x.rows.length > 0).map((x) => <Lines key={x.id} table={x} />)}
      <footer>
        {report.notes.map((x) => (
          <p key={x}>{x}</p>
        ))}
        <p>OnMyOK, onmyok.com</p>
      </footer>
    </article>
  );
}

// The main tile of the costs. On top the numbers everything is about, side by side; the one that is pressed is what the chart under them shows, and
// what the whole sheet is counted in. The chart is divided the way a person asks, in the colours of the tables of the sheet. The numbers and the legend
// are the reading at once: of all the time, or of the day under the pointer.
import { useContext, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { t } from '../i18n';
import type { Room, Widget } from './CostsCanvas';
import { Read, columnReader } from './CostsTiles';
import { named, ticksOf } from './scale';
import styles from './CostsChart.module.css';

export interface Series {
  readonly id: string;
  readonly title: string;
  readonly paint: string;
  readonly values: readonly number[];
}
/** One way to divide the sum. The first series stands at the bottom of a column. */
export interface ChartCut {
  readonly id: string;
  readonly title: string;
  readonly series: readonly Series[];
}
/** One of the numbers on top. */
export interface Metric {
  readonly id: string;
  readonly title: string;
  readonly value: string;
  /** A short word beside the number, and the whole of it. */
  readonly note?: string;
  readonly hint?: string;
  /** The same of one column. */
  readonly on: (at: number) => string;
  /** Its tone in the tables: by subscription or through the API. */
  readonly tone?: 'full' | 'light';
}
interface ChartThing {
  readonly metrics: readonly Metric[];
  readonly metric: string;
  readonly onMetric: (id: string) => void;
  /** What time this is, while no day is read. */
  readonly span: string;
  readonly cut: ChartCut;
  readonly say: (size: number) => string;
  /** The day under a column. */
  readonly under: (at: number) => string;
}

/** The height of a line of numbers, and the least there must be for the columns with the days under them. */
const NUMBERS = 62;
const PLOT = 110;
const sum = (list: readonly number[]) => list.reduce((a, b) => a + b, 0);

function Chart({ metrics, metric, onMetric, span, cut, say, under, room }: ChartThing & { readonly room: Room }) {
  const { at, setAt, nameOf } = useContext(Read);
  const [only, setOnly] = useState<string | null>(null);
  const columns = cut.series[0]?.values.map((_, i) => sum(cut.series.map((s) => s.values[i] ?? 0))) ?? [];
  const top = Math.max(0, ...columns) || 1;
  // There is no half of a card.
  const whole = columns.every(Number.isInteger);
  const ticks = columns.some((x) => x > 0) ? ticksOf(top).filter((x) => !whole || Number.isInteger(x)) : [];
  const gutter = Math.max(0, ...ticks.map((x) => say(x).length)) * 7 + 10;
  const part = (x: number) => `${(x / top) * 100}%`;
  // A small tile keeps the chart: first the legend goes, then the numbers it is not about; in a low one the number stands beside the columns.
  const beside = room.wide >= 700 ? metrics.length : room.wide >= 300 ? 3 : 2;
  const height = room.rows * 36 - 72;
  const few = height - Math.ceil(metrics.length / beside) * NUMBERS < PLOT;
  const numbers = few ? metrics.filter((m) => m.id === metric) : metrics;
  const low = height < NUMBERS + PLOT;
  const plot = !low || (height >= 70 && room.wide >= 280);
  // One series without a name of its own is what the number over it is, and the averages of days cannot be added up.
  const legend = (cut.title !== '' || cut.series.length > 1) && height - (few ? 1 : Math.ceil(metrics.length / beside)) * NUMBERS >= PLOT + 40;
  return (
    <div className={styles.chart} data-low={low ? '' : undefined}>
      <div className={styles.metrics} role="group" aria-label={t('What to show', 'Что показать')} style={{ '--beside': few ? 1 : beside } as CSSProperties}>
        {numbers.map((m, i) => (
          <button key={m.id} type="button" data-first={i % beside === 0 ? '' : undefined} aria-pressed={m.id === metric} title={m.hint} onClick={() => onMetric(m.id)}>
            <span className={styles.metric}>
              {m.tone ? <i data-tone={m.tone} aria-hidden /> : null}
              <span>{m.title}</span>
            </span>
            <span className={styles.sum}>
              <span className={styles.value}>{at === null ? m.value : m.on(at)}</span>
              {at === null && m.note && (few || room.wide / beside >= 125) ? <span className={styles.note}>{m.note}</span> : null}
            </span>
          </button>
        ))}
      </div>
      <div className={styles.top} hidden={low}>
        <span className={styles.span} role="status">
          {at === null ? span : nameOf(at)}
        </span>
        <ul className={styles.legend} hidden={!legend}>
          {cut.series.map((s) => {
            const x = at === null ? sum(s.values) : (s.values[at] ?? 0);
            return (
              <li key={s.id} data-none={x > 0 ? undefined : ''} onPointerEnter={() => setOnly(s.id)} onPointerLeave={() => setOnly(null)}>
                <i style={{ background: s.paint }} />
                <span>{s.title}</span>
                <b>{x > 0 ? say(x) : '-'}</b>
              </li>
            );
          })}
        </ul>
      </div>
      <div className={styles.plot} hidden={!plot} style={{ '--gutter': `${gutter}px` } as CSSProperties}>
        <div className={styles.lines} aria-hidden>
          {ticks.map((x) => (
            <i key={x} style={{ insetBlockEnd: part(x) }}>
              <span>{say(x)}</span>
            </i>
          ))}
        </div>
        <span className={styles.columns} {...columnReader(columns.length, at, setAt, columns.map((x, i) => `${nameOf(i)}: ${say(x)}`).join('; '))}>
          {columns.map((x, i) => (
            <i key={i} data-on={i === at ? '' : undefined}>
              <i style={{ blockSize: x > 0 ? `max(2px, ${part(x)})` : 0 }}>
                {cut.series.map((s) => ((s.values[i] ?? 0) > 0 ? <i key={s.id} data-dim={only !== null && only !== s.id ? '' : undefined} style={{ flexGrow: s.values[i], background: s.paint }} /> : null))}
              </i>
            </i>
          ))}
        </span>
        <div className={styles.days} aria-hidden>
          {named(columns.length, room.wide - gutter).map((i) => (
            <span key={i} style={{ insetInlineStart: `${((i + 0.5) / columns.length) * 100}%` }}>
              {under(i)}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Which way the sum is divided. Where the names do not fit beside the title they stand in a list. */
function Cuts({ cuts, cut, onCut, room }: { readonly cuts: readonly ChartCut[]; readonly cut: ChartCut; readonly onCut: (id: string) => void; readonly room: Room }) {
  if (cuts.length < 2) return null;
  const label = t('Divide by', 'Разделить на');
  if (room.wide < 160 + cuts.length * 90) {
    return (
      <select className={styles.select} aria-label={label} value={cut.id} onChange={(e) => onCut(e.target.value)}>
        {cuts.map((x) => (
          <option key={x.id} value={x.id}>
            {x.title}
          </option>
        ))}
      </select>
    );
  }
  return (
    <span className={styles.cuts} role="group" aria-label={label}>
      {cuts.map((x) => (
        <button key={x.id} type="button" aria-pressed={x.id === cut.id} onClick={() => onCut(x.id)}>
          {x.title}
        </button>
      ))}
    </span>
  );
}

/** The tile with the chart. `chosen`: the way to divide that the person has asked for, if it is among these; otherwise the first one. */
export function chart({ id, title, about, info, undo, busy, cuts, chosen, onCut, ...thing }: Omit<ChartThing, 'cut'> & { readonly id: string; readonly title: string; readonly about?: string; readonly info?: ReactNode; readonly undo?: ReactNode; readonly busy?: boolean; readonly cuts: readonly ChartCut[]; readonly chosen: string | null; readonly onCut: (id: string) => void }): Widget {
  const cut = cuts.find((x) => x.id === chosen) ?? cuts[0] ?? { id: '', title: '', series: [] };
  return {
    id,
    title,
    about,
    info,
    undo,
    busy,
    need: 12,
    tall: 14,
    alone: true,
    side: (room) => <Cuts cuts={cuts} cut={cut} onCut={onCut} room={room} />,
    body: (room) => <Chart {...thing} cut={cut} room={room} />,
  };
}

// A tile with a table: whom the money went to, one line for each. The name, a length to compare with the eye, then the numbers in columns, one value
// in a cell. The names of the columns stand in the head of the tile, in line with its title, and sort by a press. The tile shows as many columns as its
// width has room for: those of a lower rank go last.
import { useContext, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { t } from '../i18n';
import type { Room, Widget } from './CostsCanvas';
import { Read } from './CostsTiles';
import styles from './CostsTable.module.css';

export type Values = Readonly<Record<string, number | string | null | undefined>>;
export interface Column {
  readonly id: string;
  readonly title: string;
  /** Its room, in pixels. */
  readonly wide: number;
  /** How a number is said. A column without it has words. */
  readonly say?: (n: number) => string;
  /** The hidden lines can be added up in it. */
  readonly adds?: boolean;
  /** Who goes first when there is no room: the highest. Equal ones go from the end. */
  readonly rank?: number;
  /** The part of the length that this column is: the full tone or the light one. One without the other says nothing. */
  readonly tone?: 'full' | 'light';
  /** What it is, said when the pointer stands on its name. */
  readonly hint?: string;
  /** Words with an order of their own, the first at the top: the alphabet would put a middle size last. */
  readonly words?: readonly string[];
}
export interface TableLine {
  readonly id: string;
  readonly lead?: ReactNode;
  readonly title: string;
  readonly values: Values;
  /** The length, and how much of it is in the light tone. */
  readonly size: number;
  readonly light?: number;
  readonly paint: string;
  /** The values of one day. */
  readonly on?: (at: number) => Values;
  readonly hint?: string;
  readonly chosen?: boolean;
  readonly open?: () => void;
}

/** The name and the length take what the columns leave, and not less than this. */
const NAME = 170;
const LENGTH = 70;
const GAP = 14;

const isNone = (x: Values[string]): boolean => x === null || x === undefined || x === 0 || x === '';
/** A line with nothing in this column stands at the end, whichever way it is sorted. */
export const order = (by: string, up: boolean, words?: readonly string[]) => (a: TableLine, b: TableLine) => {
  const [x, y] = [a.values[by], b.values[by]];
  if (isNone(x) !== isNone(y)) return isNone(x) ? 1 : -1;
  if (words) return (words.indexOf(String(x)) - words.indexOf(String(y))) * (up ? -1 : 1);
  const n = typeof x === 'number' && typeof y === 'number' ? y - x : String(x ?? '').localeCompare(String(y ?? ''));
  return up ? -n : n;
};

/** The columns there is room for, and whether there is room for the length too. Lines without a size (`sized`) leave its room to the columns. */
function fitting(columns: readonly Column[], by: string, wide: number, sized: boolean): { readonly shown: readonly Column[]; readonly long: boolean; readonly taken: number } {
  const long = sized && wide >= NAME + LENGTH + 90;
  let left = wide - NAME - (long ? LENGTH + GAP : 0);
  const first = columns.find((c) => c.id === by) ?? columns[0];
  const fits = new Set<string>();
  for (const c of [...columns].sort((a, b) => Number(b === first) - Number(a === first) || (a.rank ?? 0) - (b.rank ?? 0))) {
    if (left < c.wide + GAP && fits.size > 0) break;
    fits.add(c.id);
    left -= c.wide + GAP;
  }
  const halves = columns.filter((c) => c.tone && fits.has(c.id));
  if (halves.length === 1 && halves[0] !== first) fits.delete(halves[0]?.id ?? '');
  const shown = columns.filter((c) => fits.has(c.id));
  return { shown, long, taken: shown.reduce((n, c) => n + c.wide + GAP, 0) };
}

interface TableThing {
  /** What a line is: said to those who do not see the title over it. */
  readonly head: string;
  readonly columns: readonly Column[];
  /** The column the sheet is about now: it is sorted by it, and it is always there. */
  readonly by: string;
  readonly lines: readonly TableLine[];
  /** All of them together, where there is a line to spare. */
  readonly total?: Values;
  readonly empty: string;
  /** The names of the columns stand in a line of their own: the head of the tile has something else in it. */
  readonly apart?: boolean;
}

/** Long names take more of the room than the length does. */
const LONG = 18;

function Table({ head, columns, by, lines, total, empty, apart: always = false, room }: TableThing & { readonly room: Room }) {
  const apart = always || room.whole;
  const corner = apart ? 0 : room.corner;
  const { at } = useContext(Read);
  const [all, setAll] = useState(false);
  const [asked, setAsked] = useState<{ readonly of: string; readonly by: string; readonly up: boolean } | null>(null);
  if (lines.length === 0) return <p className={styles.empty}>{empty}</p>;

  const filled = columns.filter((c) => c.id === by || lines.some((x) => !isNone(x.values[c.id])));
  const { shown, long } = fitting(filled, by, room.wide - corner, lines.some((x) => x.size > 0));
  const name = lines.some((x) => x.title.length > LONG) ? 2 : 1;
  const tones = shown.some((c) => c.tone === 'light');

  const sort = asked?.of === by && shown.some((c) => c.id === asked.by) ? asked : { of: by, by, up: false };
  const sorted = [...lines].sort(order(sort.by, sort.up, columns.find((c) => c.id === sort.by)?.words));
  // A line is a row of the sheet; the head of the tile and the space under the lines take two.
  const fit = Math.max(1, room.rows - (apart ? 3 : 2));
  const open = all && lines.length > fit;
  const listed = open || lines.length <= fit ? sorted : sorted.slice(0, fit - 1);
  const rest = sorted.slice(listed.length);
  const max = Math.max(0, ...lines.map((x) => x.size));
  const cell = (c: Column, x: Values[string]) => (isNone(x) ? '-' : typeof x === 'number' ? (c.say?.(x) ?? String(x)) : x);
  /** `sum`: of several lines, and what cannot be added up is left empty. */
  const cells = (values: Values, sum = false) =>
    shown.map((c) => (
      <span key={c.id} role="cell" data-words={c.say ? undefined : ''} data-main={c.id === by ? '' : undefined} data-none={isNone(values[c.id]) ? '' : undefined}>
        {sum && isNone(values[c.id]) ? '' : cell(c, values[c.id])}
      </span>
    ));
  return (
    <div className={styles.table} role="table" style={{ '--corner': `${corner}px`, '--columns': [`minmax(${NAME - 40}px, ${name}fr)`, ...(long ? [`minmax(${LENGTH}px, 0.8fr)`] : []), ...shown.map((c) => `${c.wide}px`)].join(' ') } as CSSProperties}>
      <div className={styles.head} role="row" data-apart={apart ? '' : undefined}>
        <span role="columnheader" className={styles.said}>
          {head}
        </span>
        {long ? <span role="presentation" /> : null}
        {shown.map((c) => (
          <span key={c.id} role="columnheader" data-words={c.say ? undefined : ''} aria-sort={c.id === sort.by ? (sort.up ? 'ascending' : 'descending') : undefined}>
            <button type="button" title={c.hint ?? t(`Sort: ${c.title}`, `Упорядочить: ${c.title}`)} onClick={() => setAsked({ of: by, by: c.id, up: c.id === sort.by && !sort.up })}>
              {tones && c.tone ? <i data-tone={c.tone} aria-hidden /> : null}
              {c.title}
            </button>
          </span>
        ))}
      </div>
      <div className={styles.lines} role="rowgroup">
        {listed.map((x) => {
          const common = { className: styles.line, role: 'row', 'data-line': x.id, 'data-chosen': x.chosen ? '' : undefined, title: x.hint } as const;
          const light = x.size > 0 ? Math.min(1, (x.light ?? 0) / x.size) : 0;
          const inside = (
            <>
              <span className={styles.name} role="rowheader">
                {x.lead}
                {x.open ? (
                  <button type="button" aria-pressed={x.chosen} onClick={x.open}>
                    {x.title}
                  </button>
                ) : (
                  <span>{x.title}</span>
                )}
              </span>
              {long ? (
                <span className={styles.length} role="presentation" style={{ '--paint': x.paint } as CSSProperties}>
                  {x.size > 0 && max > 0 ? (
                    <i style={{ inlineSize: `max(4px, ${(x.size / max) * 100}%)` }}>
                      {light < 1 ? <i style={{ flexGrow: 1 - light }} /> : null}
                      {light > 0 ? <i data-tone="light" style={{ flexGrow: light }} /> : null}
                    </i>
                  ) : null}
                </span>
              ) : null}
              {cells(at !== null && x.on ? x.on(at) : x.values)}
            </>
          );
          return (
            <div key={x.id} {...common}>
              {inside}
            </div>
          );
        })}
        {rest.length > 0 || open ? (
          <div className={styles.line} role="row" data-line="more">
            <span className={styles.name} role="rowheader">
              <button type="button" data-more="" onClick={() => setAll(!open)}>
                {open ? t('Show fewer', 'Свернуть') : t(`${rest.length} more`, `Ещё ${rest.length}`)}
              </button>
            </span>
            {long ? <span role="presentation" /> : null}
            {open ? null : cells(Object.fromEntries(filled.filter((c) => c.adds).map((c) => [c.id, at === null ? rest.reduce((n, x) => n + (Number(x.values[c.id]) || 0), 0) : null])), true)}
          </div>
        ) : total && at === null && lines.length > 1 && lines.length < fit ? (
          <div className={styles.line} role="row" data-line="total">
            <span className={styles.name} role="rowheader">
              {t('Together', 'Вместе')}
            </span>
            {long ? <span role="presentation" /> : null}
            {cells(total, true)}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export const table = ({ head, columns, by, lines, total, empty = '', apart = false, side, ...rest }: Omit<Widget, 'body' | 'need' | 'taken'> & Omit<TableThing, 'empty'> & { readonly empty?: string }): Widget => ({
  ...rest,
  // Without a line of their own the names of the columns stand there.
  side: apart ? side : undefined,
  need: Math.min(8, Math.max(2, lines.length)) + (apart ? 3 : 2),
  taken: (room) => (lines.length === 0 || apart ? 0 : fitting(columns, by, room.wide - room.corner, lines.some((x) => x.size > 0)).taken),
  body: (room) => <Table head={head} columns={columns} by={by} lines={lines} total={total} empty={empty} apart={apart} room={room} />,
});

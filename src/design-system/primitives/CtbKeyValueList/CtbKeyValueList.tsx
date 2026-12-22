// CtbKeyValueList — the canonical primitive for structured, read-only facts in right panels.
// A two-column definition list: a subdued parameter label and a primary readable value, aligned on one shared label
// column. Presentation-only — NOT a form, NOT editable, no inputs and no actions. Use it for stable field/value facts
// (assignee, status, date, counts, references, …). Do not use it for narrative prose (guidance, rationale,
// descriptions) — those stay paragraphs.
// Semantics: <dl> root, <dt> parameter, <dd> value, laid out on a CSS grid so every row shares one label-column width
// and long values wrap in the value column without overlapping the label. A missing value renders one canonical
// placeholder, so a row never disappears and there is no layout shift between loading and resolved values. A value may
// carry an optional semantic tone, mapped to existing tokens only.
// SEVERAL lists in one panel: each grid aligns only itself, so a panel of five lists shows five different value
// columns. A container that wants them read as ONE table sets `--ctb-key-value-label-column` once (a fixed track, e.g.
// `11rem`) and every list inside shares it. Unset, each list sizes its own label column.

import { Fragment } from 'react';
import type { ReactNode } from 'react';
import styles from './CtbKeyValueList.module.css';

/** Optional semantic emphasis for a VALUE — mapped to existing status/text tokens only, never a decorative hue. */
export type CtbKeyValueTone = 'default' | 'muted' | 'success' | 'warning' | 'critical';

export interface CtbKeyValueRow {
  /** The parameter name (subdued). */
  readonly label: ReactNode;
  /** The value (primary). `null` / `undefined` / `''` render the canonical missing placeholder; `0` is kept. */
  readonly value: ReactNode;
  /** Optional semantic tone for the value. */
  readonly tone?: CtbKeyValueTone;
  /** Optional stable React key (defaults to the row index). */
  readonly key?: string;
  /** Optional generic hook rendered as `data-row` on the value cell (for a consumer's own scoped selectors). */
  readonly dataRow?: string;
}

/** A row may be conditionally omitted by passing a falsy entry — those are skipped. */
export type CtbKeyValueRowInput = CtbKeyValueRow | null | undefined | false;

export interface CtbKeyValueListProps {
  readonly rows: ReadonlyArray<CtbKeyValueRowInput>;
  /** Optional accessible name for the list (applied as aria-label on the <dl>). */
  readonly label?: string;
  readonly className?: string;
  /** Override the data-ctb hook (defaults to "key-value-list"); lets a thin wrapper keep its own hook. */
  readonly dataCtb?: string;
}

/** One canonical representation for an absent value across every panel. */
export const KEY_VALUE_MISSING = '—';

/** Only `null` / `undefined` / `''` are "missing" — a numeric `0` (e.g. a count) is a real, kept value. */
function isMissing(value: ReactNode): boolean {
  return value === null || value === undefined || value === '';
}

export function CtbKeyValueList({ rows, label, className, dataCtb = 'key-value-list' }: CtbKeyValueListProps) {
  const items = rows.filter((row): row is CtbKeyValueRow => Boolean(row));
  return (
    <dl
      className={[styles.list, className].filter(Boolean).join(' ')}
      data-ctb={dataCtb}
      {...(label ? { 'aria-label': label } : {})}
    >
      {/* dt/dd are DIRECT grid children (Fragment adds no element), so every row shares one label column. */}
      {items.map((row, index) => (
        <Fragment key={row.key ?? index}>
          <dt className={styles.term}>{row.label}</dt>
          <dd
            className={styles.value}
            data-row={row.dataRow}
            data-tone={row.tone && row.tone !== 'default' ? row.tone : undefined}
          >
            {isMissing(row.value) ? KEY_VALUE_MISSING : row.value}
          </dd>
        </Fragment>
      ))}
    </dl>
  );
}

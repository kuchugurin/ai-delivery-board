// The table of facts in the card window: short ones in pairs, and those that need the whole width.
import type { ReactNode } from 'react';
import styles from './Kanban.module.css';

export interface Fact {
  readonly name: string;
  readonly value: ReactNode;
  readonly tone?: 'warning';
}

/** Short facts, two in a row. One that is not there leaves no hole: the next takes its place. */
export function Pairs({ facts }: { readonly facts: readonly (Fact | null)[] }) {
  const all = facts.filter((f) => f !== null);
  const rows = Array.from({ length: Math.ceil(all.length / 2) }, (_, i) => all.slice(2 * i, 2 * i + 2));
  return rows.map((row) => (
    <tr key={row[0]?.name} data-pair="">
      {row.map((f) => [
        <th key={f.name} scope="row">
          {f.name}
        </th>,
        <td key={`${f.name}:`} colSpan={row.length === 1 ? 3 : undefined} data-tone={f.tone}>
          {f.value}
        </td>,
      ])}
    </tr>
  ));
}

/** A fact that needs the whole width. */
export function Wide({ name, prose, mark, children }: { readonly name: string; readonly prose?: boolean; readonly mark?: string; readonly children: ReactNode }) {
  return (
    <tr data-prose={prose ? '' : undefined} {...(mark ? { [`data-kanban-${mark}`]: '' } : {})}>
      <th scope="row">{name}</th>
      <td colSpan={3}>{children}</td>
    </tr>
  );
}

export const Sheet = ({ label, children }: { readonly label: string; readonly children: ReactNode }) => (
  <table className={`${styles.grid} ${styles.sheet}`} aria-label={label}>
    <colgroup>
      <col className={styles.sheetLabel} />
      <col className={styles.sheetFirst} />
      <col className={styles.sheetLabel} />
      <col />
    </colgroup>
    <tbody>{children}</tbody>
  </table>
);

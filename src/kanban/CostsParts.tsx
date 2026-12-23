// Parts shared by the three views of the Costs tab.
import type { ReactNode } from 'react';
import { CtbFieldInfo } from '../design-system';
import type { CtbFieldInfoText } from '../design-system';
import styles from './Economics.module.css';

/** A length next to its number: the eye compares lengths faster than digits. `more` is not spent yet, so it is an outline. */
export function Bar({ value, more = 0, max }: { readonly value: number; readonly more?: number; readonly max: number }) {
  const share = (v: number) => (max > 0 ? `${(v / max) * 100}%` : 0);
  return (
    <span className={styles.track} aria-hidden="true">
      {value > 0 ? <span className={styles.length} style={{ inlineSize: share(value) }} /> : null}
      {more > 0 ? <span className={styles.length} data-ahead="" style={{ inlineSize: share(more) }} /> : null}
    </span>
  );
}

/** The "i" after a title. It opens to the right of it: the titles stand at the left edge. */
export const Info = ({ title, info }: { readonly title: string; readonly info: CtbFieldInfoText }) => (
  <CtbFieldInfo label={title} placement="bottom start" {...(typeof info === 'string' ? { meaning: info } : { parts: info })} />
);

export function Block({ id, title, info, note, children }: { readonly id: string; readonly title: string; readonly info?: CtbFieldInfoText; readonly note?: ReactNode; readonly children: ReactNode }) {
  return (
    <section className={styles.block} aria-label={title} data-kanban-costs={id}>
      <h2 className={styles.blockTitle}>
        {title} {info ? <Info title={title} info={info} /> : null}
        {note ? <span className={styles.blockNote}>{note}</span> : null}
      </h2>
      {children}
    </section>
  );
}

/** One whole in parts, with a name and a number under each: the colour never speaks alone. */
export function Parts({ parts, total }: { readonly parts: ReadonlyArray<{ readonly id: string; readonly title: string; readonly usd: number; readonly value: string; readonly hint: string }>; readonly total: number }) {
  const shown = parts.filter((p) => p.usd > 0);
  return (
    <>
      <div className={styles.whole} aria-hidden="true">
        {shown.map((p) => (
          <span key={p.id} className={styles.part} data-part={p.id} style={{ flexGrow: p.usd }} title={`${p.title}: ${p.value}`} />
        ))}
      </div>
      <ul className={styles.legend}>
        {shown.map((p) => (
          <li key={p.id} data-kanban-costs-part={p.id}>
            <span className={styles.swatch} data-part={p.id} aria-hidden="true" />
            <span className={styles.legendName}>{p.title}</span>
            <span className={styles.legendShare}>{total > 0 ? `${Math.max(1, Math.round((p.usd / total) * 100))}%` : ''}</span>
            <span className={styles.legendHint}>{p.hint}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

// CtbFormSection — CANDIDATE composite. Groups form fields under an optional
// heading + description and arranges them in a responsive 1- or 2-column grid.
// Presentational and domain-agnostic; it owns no form state.

import { useId } from 'react';
import type { ReactNode } from 'react';
import styles from './CtbFormSection.module.css';

export type CtbFormSectionColumns = 1 | 2;

export interface CtbFormSectionProps {
  /** Optional section heading. */
  title?: string;
  /** Optional supporting description under the heading. */
  description?: string;
  /** The fields belonging to this section. */
  children: ReactNode;
  /** Number of columns in the field grid. */
  columns?: CtbFormSectionColumns;
  className?: string;
}

export function CtbFormSection({
  title,
  description,
  children,
  columns = 1,
  className,
}: CtbFormSectionProps) {
  const headingId = useId();

  return (
    <section
      data-ctb="form-section"
      data-columns={columns}
      aria-labelledby={title ? headingId : undefined}
      className={[styles.section, className].filter(Boolean).join(' ')}
    >
      {title ? (
        <div className={styles.header}>
          <h3 id={headingId} className={styles.title}>
            {title}
          </h3>
          {description ? <p className={styles.description}>{description}</p> : null}
        </div>
      ) : null}
      <div className={styles.body}>{children}</div>
    </section>
  );
}

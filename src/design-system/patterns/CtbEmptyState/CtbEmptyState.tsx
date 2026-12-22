// CtbEmptyState — CANDIDATE state pattern. A concise, restrained "nothing here
// yet" block (no giant illustration, no card, no gradient). Domain-agnostic:
// copy and any optional action are supplied by the consumer.

import type { ReactNode } from 'react';
import { CtbIcon } from '../../primitives/CtbIcon';
import type { CtbIconName } from '../../primitives/CtbIcon';
import styles from './CtbEmptyState.module.css';

export interface CtbEmptyStateProps {
  /** Decorative glyph. */
  icon?: CtbIconName;
  /** Primary message. */
  title: string;
  /** Optional supporting text. */
  description?: string;
  /** Optional call to action (e.g. a CtbButton). */
  action?: ReactNode;
  className?: string;
}

export function CtbEmptyState({
  icon = 'inbox',
  title,
  description,
  action,
  className,
}: CtbEmptyStateProps) {
  return (
    <div
      data-ctb="empty-state"
      role="status"
      className={[styles.empty, className].filter(Boolean).join(' ')}
    >
      <CtbIcon name={icon} size="xl" className={styles.icon} />
      <p className={styles.title}>{title}</p>
      {description ? <p className={styles.description}>{description}</p> : null}
      {action ? <div className={styles.action}>{action}</div> : null}
    </div>
  );
}

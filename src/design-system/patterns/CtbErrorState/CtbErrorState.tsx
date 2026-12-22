// CtbErrorState - CANDIDATE state pattern. A restrained inline error block (not
// oversized): a decorative alert glyph, a title, optional description, and an
// optional recovery action. Domain-agnostic; copy is supplied by the consumer.

import type { ReactNode } from 'react';
import { CtbIcon } from '../../primitives/CtbIcon';
import styles from './CtbErrorState.module.css';

export interface CtbErrorStateProps {
  /** Primary error message. */
  title: string;
  /** Optional supporting detail. */
  description?: string;
  /** Optional recovery action (e.g. a retry CtbButton). */
  action?: ReactNode;
  className?: string;
}

export function CtbErrorState({ title, description, action, className }: CtbErrorStateProps) {
  return (
    <div
      data-ctb="error-state"
      role="alert"
      className={[styles.error, className].filter(Boolean).join(' ')}
    >
      <CtbIcon name="alert-triangle" size="md" className={styles.icon} />
      <div className={styles.body}>
        <p className={styles.title}>{title}</p>
        {description ? <p className={styles.description}>{description}</p> : null}
        {action ? <div className={styles.action}>{action}</div> : null}
      </div>
    </div>
  );
}

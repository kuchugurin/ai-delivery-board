// CtbLoadingState - CANDIDATE state pattern. A polite, accessible "busy" block:
// an animated spinner glyph plus an always-visible text label (so the busy
// signal is never animation-only). Domain-agnostic.

import { t } from '../../../i18n';
import styles from './CtbLoadingState.module.css';
import { CtbIcon } from '../../primitives/CtbIcon';

export interface CtbLoadingStateProps {
  /** Visible status label (also the non-animated busy signal). */
  label?: string;
  className?: string;
}

export function CtbLoadingState({ label = t('Loading…', 'Загрузка…'), className }: CtbLoadingStateProps) {
  return (
    <div
      data-ctb="loading-state"
      role="status"
      aria-live="polite"
      aria-busy="true"
      className={[styles.loading, className].filter(Boolean).join(' ')}
    >
      <CtbIcon name="spinner" size="md" className={styles.spinner} />
      <span className={styles.label}>{label}</span>
    </div>
  );
}

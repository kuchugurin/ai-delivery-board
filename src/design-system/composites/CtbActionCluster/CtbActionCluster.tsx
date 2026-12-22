// CtbActionCluster - CANDIDATE composite. Layout-only grouping for a row of
// actions with a consistent gap and alignment. Carries no behaviour and no
// domain knowledge; it only arranges whatever children it is given.

import type { ReactNode } from 'react';
import styles from './CtbActionCluster.module.css';

export type CtbActionClusterAlign = 'start' | 'end';
export type CtbActionClusterGap = 'sm' | 'md';

export interface CtbActionClusterProps {
  children: ReactNode;
  /** Horizontal alignment of the row. */
  align?: CtbActionClusterAlign;
  /** Spacing between actions. */
  gap?: CtbActionClusterGap;
  className?: string;
}

export function CtbActionCluster({
  children,
  align = 'start',
  gap = 'sm',
  className,
}: CtbActionClusterProps) {
  return (
    <div
      data-ctb="action-cluster"
      data-align={align}
      data-gap={gap}
      className={[styles.cluster, className].filter(Boolean).join(' ')}
    >
      {children}
    </div>
  );
}

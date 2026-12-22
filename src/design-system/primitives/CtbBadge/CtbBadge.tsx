// CtbBadge — CANDIDATE primitive. Restrained status label. Neutral is default;
// semantic variants are for genuine status, not decorative metadata colouring.

import type { ReactNode } from 'react';
import styles from './CtbBadge.module.css';

export type CtbBadgeVariant = 'neutral' | 'informational' | 'success' | 'warning' | 'critical';

export interface CtbBadgeProps {
  variant?: CtbBadgeVariant;
  children: ReactNode;
  className?: string;
}

export function CtbBadge({ variant = 'neutral', children, className }: CtbBadgeProps) {
  return (
    <span
      data-ctb="badge"
      data-variant={variant}
      className={[styles.badge, className].filter(Boolean).join(' ')}
    >
      {children}
    </span>
  );
}

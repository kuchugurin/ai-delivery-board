// FloatingToolbar. A compact floating group of icon actions for a CanvasWorkspace overlay. It is a thin wrapper that
// gives the canonical floating-toolbar chrome + ARIA toolbar semantics; the actions inside are CtbIconButton (each
// already carries an accessible label + tooltip). Token-only chrome; no business logic.

import type { ReactNode } from 'react';
import styles from './FloatingToolbar.module.css';

export interface FloatingToolbarProps {
  /** CtbIconButton actions (and optional inline labels/separators). */
  readonly children: ReactNode;
  /** Required accessible name for the toolbar. */
  readonly label: string;
  readonly orientation?: 'horizontal' | 'vertical';
  /** Quiet variant: drops the floating pill chrome (border/bg/padding) for an inline surface-local cluster
   *  on non-canvas surfaces — same icon-action language, no isolated "white pill island". */
  readonly quiet?: boolean;
  readonly className?: string;
}

export function FloatingToolbar({ children, label, orientation = 'horizontal', quiet, className }: FloatingToolbarProps) {
  return (
    <div
      role="toolbar"
      aria-label={label}
      aria-orientation={orientation}
      data-ctb="floating-toolbar"
      data-orientation={orientation}
      data-quiet={quiet ? '' : undefined}
      className={[styles.toolbar, className].filter(Boolean).join(' ')}
    >
      {children}
    </div>
  );
}

// CanvasWorkspace archetype.
// The full-weight VISUAL working surface: the canvas/viewport fills the available height and the service controls
// FLOAT over it (no permanent toolbar / contour / prose rows between the tabs and the canvas).
// Slots: `toolbar` (floating top-left icon actions), `controls` (floating top-right zoom/fit/reset/layers), `tray`
// (floating bottom dock). The canvas itself is `children`. Presentation-only; it owns no data.

import type { ReactNode } from 'react';
import styles from './CanvasWorkspace.module.css';

export interface CanvasWorkspaceProps {
  /** Floating icon toolbar - top-left overlay (create / primary actions). */
  readonly toolbar?: ReactNode;
  /** Floating controls - top-right overlay (zoom / fit / reset / layers). */
  readonly controls?: ReactNode;
  /** Floating tray dock - bottom overlay (e.g. unplaced items). */
  readonly tray?: ReactNode;
  /** The canvas / viewport (fills the frame). */
  readonly children: ReactNode;
  readonly label?: string;
  readonly className?: string;
}

export function CanvasWorkspace({ toolbar, controls, tray, children, label, className }: CanvasWorkspaceProps) {
  return (
    <section
      className={[styles.canvas, className].filter(Boolean).join(' ')}
      data-ctb-workspace="canvas"
      data-archetype="canvas"
      aria-label={label}
    >
      {children}
      {toolbar ? <div className={styles.overlayToolbar} data-canvas-overlay="toolbar">{toolbar}</div> : null}
      {controls ? <div className={styles.overlayControls} data-canvas-overlay="controls">{controls}</div> : null}
      {tray ? <div className={styles.overlayTray} data-canvas-overlay="tray">{tray}</div> : null}
    </section>
  );
}

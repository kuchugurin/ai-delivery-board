// The header: a fixed strip. On the left, where we are; on the right, the save state, sign-in, language, theme and the only
// full-screen control of the app.
import type { ReactNode, RefObject } from 'react';
import { CtbFullscreenAction } from '../design-system';
import styles from './ContextRow.module.css';

export interface ContextRowProps {
  readonly left: ReactNode;
  readonly right?: ReactNode;
  /** What goes full screen: the whole workspace. */
  readonly fullscreenTargetRef: RefObject<HTMLElement | null>;
}

export function ContextRow({ left, right, fullscreenTargetRef }: ContextRowProps) {
  return (
    <header className={styles.row} data-shell-context-row="">
      <div className={styles.left}>{left}</div>
      <div className={styles.right}>
        {right}
        <span className={styles.fullscreen}>
          <CtbFullscreenAction targetRef={fullscreenTargetRef} />
        </span>
      </div>
    </header>
  );
}

// CtbSwitch - CANDIDATE primitive. React Aria boundary.
// A binary on/off toggle. Keyboard operable; the label is clickable.

import type { ReactNode } from 'react';
import { Switch as AriaSwitch } from 'react-aria-components';
import styles from './CtbSwitch.module.css';

export interface CtbSwitchProps {
  children: ReactNode;
  isSelected?: boolean;
  defaultSelected?: boolean;
  onChange?: (value: boolean) => void;
  isDisabled?: boolean;
  className?: string;
}

export function CtbSwitch({
  children,
  isSelected,
  defaultSelected,
  onChange,
  isDisabled,
  className,
}: CtbSwitchProps) {
  return (
    <AriaSwitch
      isSelected={isSelected}
      defaultSelected={defaultSelected}
      onChange={onChange}
      isDisabled={isDisabled}
      data-ctb="switch"
      className={[styles.switch, className].filter(Boolean).join(' ')}
    >
      <span className={styles.track} aria-hidden="true">
        <span className={styles.thumb} />
      </span>
      <span className={styles.label}>{children}</span>
    </AriaSwitch>
  );
}

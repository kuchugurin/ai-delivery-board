// CtbCheckbox - CANDIDATE primitive. React Aria boundary.
// The check / dash glyph is the state signal - colour alone is never relied upon.

import type { ReactNode } from 'react';
import { Checkbox as AriaCheckbox } from 'react-aria-components';
import { CtbIcon } from '../../primitives/CtbIcon';
import styles from './CtbCheckbox.module.css';

export interface CtbCheckboxProps {
  children: ReactNode;
  isSelected?: boolean;
  defaultSelected?: boolean;
  isIndeterminate?: boolean;
  onChange?: (value: boolean) => void;
  isDisabled?: boolean;
  /** Looks locked, and keeps its mark and its place under the keyboard: for the time a press is being saved. */
  isReadOnly?: boolean;
  isInvalid?: boolean;
  /** Looked at, and it does not hold: a cross in the empty box. For assistive technology the label has to say it in words. */
  isCrossed?: boolean;
  value?: string;
  name?: string;
  className?: string;
  /**
   * The label stays accessible but is not painted and TAKES NO WIDTH - for checkboxes in narrow service columns.
   * An empty label (`{''}`) is not a substitute. It remains a flex item, so the gap before it is still reserved and
   * the box is clipped by a 16px column; and the accessible name becomes EMPTY, so the checkbox is announced without a
   * name. A hidden label solves both: it is absolutely positioned, so it needs no gap, and the name is real.
   * The same word as in `CtbSelect`, `CtbDatePicker` and `CtbObjectPicker`.
   */
  labelHidden?: boolean;
}

export function CtbCheckbox({
  children,
  isSelected,
  defaultSelected,
  isIndeterminate,
  onChange,
  isDisabled,
  isReadOnly,
  isInvalid,
  isCrossed,
  value,
  name,
  className,
  labelHidden,
}: CtbCheckboxProps) {
  return (
    <AriaCheckbox
      isSelected={isSelected}
      defaultSelected={defaultSelected}
      isIndeterminate={isIndeterminate}
      onChange={onChange}
      isDisabled={isDisabled}
      isReadOnly={isReadOnly}
      isInvalid={isInvalid}
      value={value}
      name={name}
      data-ctb="checkbox"
      data-crossed={isCrossed || undefined}
      className={[styles.checkbox, className].filter(Boolean).join(' ')}
    >
      {({ isSelected: selected, isIndeterminate: indeterminate }) => (
        <>
          <span className={styles.box} aria-hidden="true">
            {indeterminate ? (
              <CtbIcon name="minus" size="sm" className={styles.mark} />
            ) : selected ? (
              <CtbIcon name="check" size="sm" className={styles.mark} />
            ) : isCrossed ? (
              <CtbIcon name="close" size="sm" className={styles.mark} />
            ) : null}
          </span>
          <span className={labelHidden ? styles.srOnlyLabel : styles.label}>{children}</span>
        </>
      )}
    </AriaCheckbox>
  );
}

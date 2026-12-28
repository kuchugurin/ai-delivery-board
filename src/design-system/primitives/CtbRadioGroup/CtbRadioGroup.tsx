// CtbRadioGroup - CANDIDATE primitive. React Aria boundary.
// A labelled set of mutually exclusive radios. The filled dot is the state signal.

import {
  RadioGroup as AriaRadioGroup,
  Radio,
  Label,
  Text,
} from 'react-aria-components';
import type { ReactNode } from 'react';
import { withFieldInfo } from '../CtbFieldInfo/withFieldInfo';
import styles from './CtbRadioGroup.module.css';

export interface CtbRadioGroupItem {
  value: string;
  label: string;
  /**
   * Optional second line under the label: what choosing this option means. For options whose label alone does not say
   * it, e.g. a sort by due date does not tell where cards without a date go.
   */
  hint?: string;
  /** In a list: one more value of the row, at its far end. */
  meta?: string;
  isDisabled?: boolean;
}

export interface CtbRadioGroupProps {
  label: string;
  items: CtbRadioGroupItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  orientation?: 'vertical' | 'horizontal';
  /**
   * `segmented` - the options stand in one strip of joined buttons, the selected one is filled: for a few mutually
   * exclusive values that should be visible at once rather than in a list. The semantics are the same radio group:
   * arrows move between options, one choice. Always horizontal.
   * `list` - rows from edge to edge with a line under each: for many options of one kind, each with a value at its end.
   */
  variant?: 'radio' | 'segmented' | 'list';
  /** A segmented strip as wide and as high as the fields beside it, its options of one width. */
  isFilled?: boolean;
  /** The label is not painted but remains the accessible name of the group, as in `CtbSelect`. */
  labelHidden?: boolean;
  /** The field's `(i)` - the canonical `CtbFieldInfo`, in the same slot as in the other fields. */
  info?: ReactNode;
  isDisabled?: boolean;
  description?: string;
  className?: string;
}

export function CtbRadioGroup({
  label,
  items,
  value,
  defaultValue,
  onChange,
  orientation = 'vertical',
  variant = 'radio',
  isFilled,
  labelHidden,
  info,
  isDisabled,
  description,
  className,
}: CtbRadioGroupProps) {
  const segmented = variant === 'segmented';
  const control = (
    <AriaRadioGroup
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      orientation={segmented ? 'horizontal' : orientation}
      isDisabled={isDisabled}
      data-ctb="radio-group"
      data-variant={variant}
      data-filled={segmented && isFilled ? '' : undefined}
      className={[styles.group, className].filter(Boolean).join(' ')}
    >
      <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
      {description ? (
        <Text slot="description" className={styles.description}>
          {description}
        </Text>
      ) : null}
      <div className={styles.options} data-orientation={segmented ? 'horizontal' : orientation}>
        {items.map((item) => (
          <Radio
            key={item.value}
            value={item.value}
            isDisabled={item.isDisabled}
            className={styles.radio}
          >
            <span className={styles.control} aria-hidden="true">
              <span className={styles.dot} />
            </span>
            {item.hint ? (
              <span className={styles.optionText}>
                <span className={styles.optionLabel}>{item.label}</span>
                <span className={styles.optionHint}>{item.hint}</span>
              </span>
            ) : (
              <span className={styles.optionLabel}>{item.label}</span>
            )}
            {item.meta === undefined ? null : <span className={styles.optionMeta}>{item.meta}</span>}
          </Radio>
        ))}
      </div>
    </AriaRadioGroup>
  );
  return withFieldInfo(control, info, labelHidden);
}

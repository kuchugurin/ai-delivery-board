// CtbTextArea - CANDIDATE primitive. React Aria boundary.
// Multi-line field: Label + TextArea (+ optional description + FieldError).
// Shares the field geometry of CtbTextField; vertical resize only - not a
// full editor surface.

import {
  TextField as AriaTextField,
  Label,
  TextArea,
  Text,
  FieldError,
} from 'react-aria-components';
import type { ReactNode } from 'react';
import { withFieldInfo } from '../CtbFieldInfo/withFieldInfo';
import styles from './CtbTextArea.module.css';

export interface CtbTextAreaProps {
  label: string;
  /** Optional `(i)` explanation affordance rendered beside the label (e.g. a CtbFieldInfo). */
  info?: ReactNode;
  description?: string;
  errorMessage?: string;
  placeholder?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  name?: string;
  rows?: number;
  isRequired?: boolean;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  isInvalid?: boolean;
  className?: string;
}

export function CtbTextArea({
  label,
  info,
  description,
  errorMessage,
  placeholder,
  value,
  defaultValue,
  onChange,
  name,
  rows,
  isRequired,
  isDisabled,
  isReadOnly,
  isInvalid,
  className,
}: CtbTextAreaProps) {
  const control = (
    <AriaTextField
      data-ctb="text-area"
      className={[styles.field, className].filter(Boolean).join(' ')}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      name={name}
      isRequired={isRequired}
      isDisabled={isDisabled}
      isReadOnly={isReadOnly}
      isInvalid={isInvalid}
    >
      <Label className={styles.label}>{label}</Label>
      <TextArea
        placeholder={placeholder}
        rows={rows}
        className={styles.textarea}
      />
      {description ? (
        <Text slot="description" className={styles.description}>
          {description}
        </Text>
      ) : null}
      <FieldError className={styles.error}>{errorMessage}</FieldError>
    </AriaTextField>
  );
  return withFieldInfo(control, info);
}

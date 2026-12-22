// CtbTextField - CANDIDATE primitive. React Aria boundary.
// Compact single-line field: Label + Input (+ optional description + FieldError).
// Restrained, dense layout - label is visually stronger than the placeholder.

import {
  TextField as AriaTextField,
  Label,
  Input,
  Text,
  FieldError,
} from 'react-aria-components';
import type { ReactNode } from 'react';
import { withFieldInfo } from '../CtbFieldInfo/withFieldInfo';
import styles from './CtbTextField.module.css';

/** `password` is for sign-in: a password is not shown on the screen and does not get into autofill as text. */
export type CtbTextFieldType = 'text' | 'email' | 'search' | 'tel' | 'url' | 'password';

export interface CtbTextFieldProps {
  label: string;
  /**
   * Keep the label as the field's accessible name but stop painting it. For a control edited INSIDE a table
   * cell the COLUMN HEADER is the visible label, so repeating it above the input is noise that also multiplies
   * the row height. Never a placeholder substitute - `label` stays required and no placeholder is implied.
   */
  labelHidden?: boolean;
  /** Optional `(i)` explanation affordance rendered beside the label (e.g. a CtbFieldInfo). */
  info?: ReactNode;
  description?: string;
  errorMessage?: string;
  placeholder?: string;
  type?: CtbTextFieldType;
  value?: string;
  defaultValue?: string;
  onChange?: (v: string) => void;
  name?: string;
  isRequired?: boolean;
  isDisabled?: boolean;
  isReadOnly?: boolean;
  isInvalid?: boolean;
  /** Apply tabular figures to the input for aligned numeric entry. */
  numeric?: boolean;
  /**
   * Tells the browser WHAT the field is: `username`, `current-password`, `new-password`, `one-time-code`. Without it a
   * password manager does not recognise a sign-in form and a phone does not fill in the code.
   */
  autoComplete?: string;
  /** Keyboard on a phone or tablet: `numeric` for a code from an authenticator app. */
  inputMode?: 'text' | 'numeric';
  /** Only in a dialog opened to fill in this very field. */
  autoFocus?: boolean;
  className?: string;
}

export function CtbTextField({
  label,
  labelHidden,
  info,
  description,
  errorMessage,
  placeholder,
  type = 'text',
  value,
  defaultValue,
  onChange,
  name,
  isRequired,
  isDisabled,
  isReadOnly,
  isInvalid,
  numeric,
  autoComplete,
  inputMode,
  autoFocus,
  className,
}: CtbTextFieldProps) {
  const control = (
    <AriaTextField
      data-ctb="text-field"
      className={[styles.field, className].filter(Boolean).join(' ')}
      type={type}
      value={value}
      defaultValue={defaultValue}
      onChange={onChange}
      name={name}
      isRequired={isRequired}
      isDisabled={isDisabled}
      isReadOnly={isReadOnly}
      isInvalid={isInvalid}
      autoFocus={autoFocus}
    >
      <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
      <Input
        placeholder={placeholder}
        autoComplete={autoComplete}
        inputMode={inputMode}
        className={[styles.input, numeric ? styles.numeric : null]
          .filter(Boolean)
          .join(' ')}
      />
      {description ? (
        <Text slot="description" className={styles.description}>
          {description}
        </Text>
      ) : null}
      <FieldError className={styles.error}>{errorMessage}</FieldError>
    </AriaTextField>
  );
  return withFieldInfo(control, info, labelHidden);
}

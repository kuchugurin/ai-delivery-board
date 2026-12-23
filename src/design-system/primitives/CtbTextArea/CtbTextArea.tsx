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
  /** The label is read aloud but not painted: the row says what the field is. */
  labelHidden?: boolean;
  /** One line of text that wraps: as high as the text, and Enter sends the form as in a text field. */
  isLine?: boolean;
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
  labelHidden,
  isLine,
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
      <Label className={labelHidden ? styles.srOnlyLabel : styles.label}>{label}</Label>
      <TextArea
        placeholder={placeholder}
        rows={isLine ? 1 : rows}
        className={styles.textarea}
        data-line={isLine ? '' : undefined}
        onKeyDown={
          isLine
            ? (e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                e.preventDefault();
                e.currentTarget.form?.requestSubmit();
              }
            : undefined
        }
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

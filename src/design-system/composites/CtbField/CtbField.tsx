// CtbField - CANDIDATE composite. Presentational labelled-field wrapper that
// applies the shared field contract (label, description, error) around an
// ARBITRARY control passed as children. It owns no control state and no domain
// knowledge; wiring aria-describedby / aria-invalid onto the control is the
// consumer's job (this wrapper only renders the surrounding affordances).

import { useId } from 'react';
import type { ReactNode } from 'react';
import { withFieldInfo } from '../../primitives/CtbFieldInfo/withFieldInfo';
import styles from './CtbField.module.css';

export interface CtbFieldProps {
  /** Visible label text. */
  label: string;
  /** Optional `(i)` explanation affordance rendered beside the label (e.g. a CtbFieldInfo). */
  info?: ReactNode;
  /** id of the control this field labels (associates the <label>). */
  htmlFor?: string;
  /** Supplementary description rendered under the label. */
  description?: string;
  /** Error text shown when the field is invalid. */
  errorMessage?: string;
  /** Marks the field as required (renders a decorative marker). */
  isRequired?: boolean;
  /** When true (with an errorMessage), renders the error treatment. */
  isInvalid?: boolean;
  /** The control being labelled. */
  children: ReactNode;
  className?: string;
}

export function CtbField({
  label,
  info,
  htmlFor,
  description,
  errorMessage,
  isRequired = false,
  isInvalid = false,
  children,
  className,
}: CtbFieldProps) {
  const baseId = useId();
  const descriptionId = description ? `${baseId}-description` : undefined;
  const errorId = `${baseId}-error`;
  const showError = isInvalid && Boolean(errorMessage);

  const field = (
    <div
      data-ctb="field"
      data-invalid={showError || undefined}
      className={[styles.field, className].filter(Boolean).join(' ')}
    >
      <label className={styles.label} htmlFor={htmlFor}>
        {label}
        {isRequired ? <span className={styles.required} aria-hidden="true">*</span> : null}
      </label>
      {description ? (
        <p id={descriptionId} className={styles.description}>
          {description}
        </p>
      ) : null}
      <div className={styles.control}>{children}</div>
      {showError ? (
        <p id={errorId} className={styles.error}>
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
  // The (i) sits at the field's top-right (the accepted canonical field layout), outside the labelled control.
  return withFieldInfo(field, info);
}

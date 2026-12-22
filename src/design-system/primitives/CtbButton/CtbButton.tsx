// CtbButton - CANDIDATE primitive. React Aria boundary.
// Variants: primary (dark neutral, restrained - not green), secondary (bordered),
// quiet (text), destructive (reserved for explicit destructive confirmation).
// Resting state carries no decorative colour.

import type { ReactNode } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import type { ButtonProps as AriaButtonProps } from 'react-aria-components';
import { CtbIcon } from '../CtbIcon';
import styles from './CtbButton.module.css';

export type CtbButtonVariant = 'primary' | 'secondary' | 'quiet' | 'destructive';
export type CtbButtonSize = 'sm' | 'md';

export interface CtbButtonProps
  extends Omit<AriaButtonProps, 'className' | 'style' | 'children'> {
  variant?: CtbButtonVariant;
  size?: CtbButtonSize;
  isLoading?: boolean;
  className?: string;
  children?: ReactNode;
}

export function CtbButton({
  variant = 'secondary',
  size = 'md',
  isLoading = false,
  isDisabled,
  className,
  children,
  ...rest
}: CtbButtonProps) {
  return (
    <AriaButton
      {...rest}
      isDisabled={isDisabled || isLoading}
      aria-busy={isLoading || undefined}
      data-ctb="button"
      data-variant={variant}
      data-size={size}
      data-loading={isLoading || undefined}
      className={[styles.button, className].filter(Boolean).join(' ')}
    >
      {isLoading ? <CtbIcon name="spinner" size="sm" className={styles.spinner} /> : null}
      <span className={styles.label}>{children}</span>
    </AriaButton>
  );
}

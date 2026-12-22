// CtbDialog — CANDIDATE primitive. React Aria boundary.
// A modal dialog: a focusable trigger Button opens a backdrop-dimmed Modal that
// contains, traps, and returns focus, and closes on Escape (RAC default). The
// `Heading slot="title"` provides the accessible name. Pass role="alertdialog"
// (plus a destructive footer button) for destructive confirmations.

import { useId } from 'react';
import type { ReactNode } from 'react';
import {
  DialogTrigger,
  Button,
  ModalOverlay,
  Modal,
  Dialog,
  Heading,
  Text,
} from 'react-aria-components';
import { t } from '../../../i18n';
import { CtbIcon } from '../../primitives/CtbIcon';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbDialog.module.css';

export interface CtbDialogProps {
  /** Focusable trigger content rendered inside a RAC Button. Omit for a controlled, trigger-less dialog. */
  trigger?: ReactNode;
  /** Controlled open state (used when there is no visible trigger — the caller owns open/close). */
  isOpen?: boolean;
  /** Called when the dialog requests open/close (Escape, backdrop, close button). */
  onOpenChange?: (isOpen: boolean) => void;
  /** Accessible name of the dialog, rendered as the title heading. */
  title: string;
  /** Optional supporting description, associated to the dialog via aria-describedby (RAC `slot="description"`). */
  description?: ReactNode;
  /** The dialog body content. */
  children: ReactNode;
  /** Optional footer actions area (e.g. confirm / cancel buttons). */
  footer?: ReactNode;
  /** Whether clicking the backdrop or pressing Escape dismisses the dialog. */
  isDismissable?: boolean;
  /** ARIA role — use 'alertdialog' for destructive confirmations. */
  role?: 'dialog' | 'alertdialog';
  /**
   * WINDOW WIDTH. `default` — 480px, the size of a question or a single field. `wide` — for content that is READ as a
   * table.
   * In 480px a seven-column table cuts its columns, breaks rows into several lines and gets TWO nested scrollbars.
   * The window can NOT be moved or resized, on purpose: a modal is centred, and dragging would create state (where it
   * was left) that would have to be stored somewhere. The answer to "too narrow" is to give the content the width it
   * needs.
   */
  size?: 'default' | 'wide';
  /**
   * COVER. What is under the dialog must not be seen, not only not used (the session is over): the backdrop is opaque, and
   * there is no way to close the dialog but to do what it asks.
   */
  cover?: boolean;
  className?: string;
}

export function CtbDialog({
  trigger,
  isOpen,
  onOpenChange,
  title,
  description,
  children,
  footer,
  isDismissable = true,
  role = 'dialog',
  size = 'default',
  cover = false,
  className,
}: CtbDialogProps) {
  // Keep the modal inside document.fullscreenElement in browser fullscreen (shared overlay utility, same as
  // every other portaled overlay primitive). Undefined outside fullscreen → React Aria's default body portal.
  // ModalOverlay is the layer that owns modal portal placement in react-aria-components.
  const portalContainer = useFullscreenPortalContainer();
  // React Aria auto-labels the dialog from the title Heading but does NOT auto-associate a description slot,
  // so the description is wired explicitly via aria-describedby ↔ its id when present.
  const descriptionId = useId();
  // The overlay owns open state directly ONLY in the controlled, trigger-less case; with a trigger the
  // DialogTrigger owns it (and is optionally controlled via isOpen/onOpenChange below).
  const overlay = (
    <ModalOverlay
      className={styles.overlay}
      isDismissable={isDismissable && !cover}
      isKeyboardDismissDisabled={cover}
      data-cover={cover ? '' : undefined}
      UNSTABLE_portalContainer={portalContainer}
      {...(trigger === undefined ? { isOpen, onOpenChange } : {})}
    >
      <Modal className={styles.modal} data-size={size}>
        <Dialog
          role={role}
          data-ctb="dialog"
          aria-describedby={description ? descriptionId : undefined}
          className={[styles.dialog, className].filter(Boolean).join(' ')}
        >
          {({ close }) => (
            <>
              <header className={styles.header}>
                <Heading slot="title" className={styles.title}>
                  {title}
                </Heading>
                {cover ? null : (
                  <Button slot="close" aria-label={t('Close', 'Закрыть')} onPress={close} className={styles.close}>
                    <CtbIcon name="close" size="sm" />
                  </Button>
                )}
              </header>
              {description ? (
                <Text slot="description" id={descriptionId} className={styles.description}>
                  {description}
                </Text>
              ) : null}
              <div className={styles.body}>{children}</div>
              {footer ? <footer className={styles.footer}>{footer}</footer> : null}
            </>
          )}
        </Dialog>
      </Modal>
    </ModalOverlay>
  );

  // Controlled, trigger-less modal: the caller conditionally renders it and owns open/close.
  if (trigger === undefined) return overlay;

  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      <Button className={styles.trigger}>{trigger}</Button>
      {overlay}
    </DialogTrigger>
  );
}

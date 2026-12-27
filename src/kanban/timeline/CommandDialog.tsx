// The frame of the windows of the timeline: the fields, one button that sends them, and what the rules or the server say to it. That stands over the
// buttons, where nothing scrolls away. A window that was refused stays as it is, with all that was typed.
import { useEffect, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { CtbButton, CtbDialog } from '../../design-system';
import type { Board } from '../../domain/board';
import type { TimelineChange } from '../../domain/timeline';
import { t } from '../../i18n';
import { keepFocus } from '../focus';
import { sendsByEnter } from './dialogs';
import styles from './dialogs.module.css';

/** What every window gets from the door (TimelineDialogs). */
export interface Command {
  /** The board as this window shows it. It does not change under the hands: other dates come only with the refusal that speaks of them. */
  readonly board: Board;
  /** The moment the window was opened at, for the rules that are asked before anything is sent. Its day is today. */
  readonly now: string;
  readonly saving: boolean;
  /** What the server said to the last try, until something is changed. */
  readonly trouble: string | null;
  /** Something is typed or ticked already: a press beside the window does not throw it away. Esc still closes. */
  readonly touched: boolean;
  /** Wraps what puts a value into a field: the words of the server were about the old one. */
  readonly on: <T>(put: (value: T) => void) => (value: T) => void;
  readonly send: (change: TimelineChange) => void;
  readonly onClose: () => void;
}

/** The first thing to do in a window, as a selector. */
const FIRST = { field: 'input', day: '[role="spinbutton"]', choice: 'input[type="radio"]', send: '[data-kanban-timeline-send]', leave: '[data-kanban-timeline-leave]' } as const;

interface CommandDialogProps {
  readonly command: Command;
  /** For tests: which window it is. */
  readonly name: string;
  readonly title: string;
  readonly button: string;
  readonly isReady: boolean;
  readonly onSend: () => void;
  readonly first: keyof typeof FIRST;
  /** What is wrong with the fields as they stand. */
  readonly says?: string | null;
  /** The other button, where "Cancel" could be read as the command itself. */
  readonly leave?: string;
  /** Cannot be taken back. */
  readonly isFinal?: boolean;
  readonly children?: ReactNode;
}

export function CommandDialog({ command: { saving, trouble, touched, onClose }, name, title, button, isReady, onSend, first, says = null, leave, isFinal = false, children }: CommandDialogProps) {
  const form = useRef<HTMLFormElement>(null);
  // Only when it opens: what comes first later is for the person to say.
  useEffect(() => form.current?.closest('[data-ctb="dialog"]')?.querySelector<HTMLElement>(FIRST[first])?.focus(), []); // eslint-disable-line react-hooks/exhaustive-deps
  // While it is sent the button is off, and one that is off loses the focus.
  useEffect(() => {
    if (trouble !== null) keepFocus(`${FIRST.send}:not([disabled])`, FIRST.leave);
  }, [trouble]);
  const words = trouble ?? says;
  // The form does not send itself: the button is not one of it, and the parts of a date are not inputs.
  const enter = (e: KeyboardEvent<HTMLFormElement>) => {
    const at = e.target as HTMLElement;
    if (e.key !== 'Enter' || e.nativeEvent.isComposing || !sendsByEnter(at.getAttribute('role'), at instanceof HTMLInputElement ? at.type : null)) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.requestSubmit();
  };
  return (
    <CtbDialog
      isOpen
      isDismissable={!touched}
      role={isFinal ? 'alertdialog' : 'dialog'}
      title={title}
      onOpenChange={(open) => !open && !saving && onClose()}
      footer={
        <div className={styles.foot}>
          {words === null ? null : (
            <p className={styles.trouble} role="alert">
              {words}
            </p>
          )}
          {/* Not a submit button: that one would send by a press that began while it was off. When the field of a day is left by it, 31 February becomes
              the last day of the month, and the button is on before the finger is up. */}
          <CtbButton variant={isFinal ? 'destructive' : 'primary'} onPress={() => form.current?.requestSubmit()} isDisabled={!isReady || saving} isLoading={saving} data-kanban-timeline-send="">
            {button}
          </CtbButton>
          <CtbButton variant="quiet" isDisabled={saving} onPress={onClose} data-kanban-timeline-leave="">
            {leave ?? t('Cancel', 'Отмена')}
          </CtbButton>
        </div>
      }
    >
      <form
        ref={form}
        className={styles.form}
        data-kanban-timeline-form={name}
        onKeyDownCapture={enter}
        onSubmit={(e) => {
          e.preventDefault();
          if (isReady && !saving) onSend();
        }}
      >
        {children}
      </form>
    </CtbDialog>
  );
}

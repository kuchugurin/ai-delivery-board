// withFieldInfo — the shared field ↔ `(i)` layout. The CtbFieldInfo `(i)` sits in a slot at the field's
// top-right, on the label's line, OUTSIDE the control's own React/DOM subtree. Keeping it outside the control is
// what lets a CLICK on the `(i)` open its field-help popover instead of the control's own overlay (a Select
// listbox, a date calendar). Layout only — Foundation, never product CSS.

import type { KeyboardEvent, ReactNode } from 'react';
import styles from './withFieldInfo.module.css';

/* TAB GOES FROM FIELD TO FIELD, F1 OPENS THE EXPLANATION. The icon comes AFTER the field in the markup, so every Tab
   would land on it in every form. It is taken out of the Tab order (CtbFieldInfo), and since the explanation must stay
   reachable from the keyboard (React Aria requires another way), F1 in the field opens its (i). */
function openInfoOnF1(event: KeyboardEvent<HTMLSpanElement>): void {
  if (event.key !== 'F1') return;
  const trigger = event.currentTarget.querySelector<HTMLElement>('[data-ctb="field-info-slot"] [data-ctb="field-help-trigger"]');
  if (!trigger) return;
  // Keep the browser help from opening: in a field with an explanation F1 means "what is this field".
  event.preventDefault();
  trigger.click();
}

export function withFieldInfo(
  control: ReactNode,
  info: ReactNode | undefined,
  /**
   * The control paints no label. Then the field's top-right IS the control's top-right, and the `(i)` would sit
   * ON the control's own affordance — a select's chevron, a date picker's calendar button. The slot moves to the
   * control's inline end and the control reserves the room (see `--ctb-field-info-reserve`).
   */
  labelHidden?: boolean,
): ReactNode {
  if (!info) return control;
  return (
    <span
      className={styles.hasInfo}
      data-ctb="field-with-info"
      data-label-hidden={labelHidden ? '' : undefined}
      onKeyDown={openInfoOnF1}
    >
      {control}
      <span className={styles.slot} data-ctb="field-info-slot">{info}</span>
    </span>
  );
}

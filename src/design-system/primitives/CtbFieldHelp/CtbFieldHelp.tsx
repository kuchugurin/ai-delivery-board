// CtbFieldHelp — CANDIDATE primitive (field-help affordance).
// A quiet "(i)" info button placed immediately to the RIGHT of a field label. It opens a COMPACT, non-modal popover
// anchored NEAR the field (never a centered modal), dismissed on outside-click / Escape (RAC default). The trigger
// BLENDS with the surface — no outlined square / tablet chrome — and reads as part of the label, not a separate
// control. The help CONTENT is passed as children, so the affordance is reusable across the platform (no route-local
// styling hack). Supplementary explanation only — never put essential data here.

import type { ReactNode } from 'react';
import { DialogTrigger, Button, Popover, Dialog } from 'react-aria-components';
import type { Placement } from 'react-aria-components';
import { t } from '../../../i18n';
import { CtbIcon } from '../CtbIcon';
import type { CtbIconName } from '../CtbIcon';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbFieldHelp.module.css';

export interface CtbFieldHelpProps {
  /** Field name — builds the accessible name ("Explanation — <label>"). */
  label: string;
  /** Help content rendered inside the popover. */
  children: ReactNode;
  /** Placement of the popover relative to the (i). Default 'bottom end'. */
  placement?: Placement;
  /** Optional class applied to the popover panel. */
  className?: string;
  /** Optional data-* attributes forwarded onto the trigger button (test/automation hooks). */
  triggerData?: Record<`data-${string}`, string>;
  /**
   * Trigger glyph. Defaults to the canonical quiet "(i)". A different glyph is for a NON-explanatory note
   * anchored to the same field — e.g. a data-quality warning — so the surface keeps ONE light popover shell
   * instead of inventing a second overlay. The glyph is the visible signal; the popover carries the detail.
   */
  icon?: CtbIconName;
  /**
   * What the affordance is, used for the accessible name and the hover title. Defaults to "Explanation" in the current
   * language.
   */
  purpose?: string;
  /**
   * Take the icon out of the Tab order. Only for a field EXPLANATION (CtbFieldInfo): Tab must go from field to field,
   * and the explanation opens with F1 in the field itself (withFieldInfo). Warnings and refusals (a duplicate, "not
   * saved") stay in the Tab order: they carry meaning, not help.
   */
  excludeFromTabOrder?: boolean;
}

export function CtbFieldHelp({
  label,
  children,
  placement = 'bottom end',
  className,
  triggerData,
  icon = 'info',
  purpose = t('Explanation', 'Пояснение'),
  excludeFromTabOrder,
}: CtbFieldHelpProps) {
  const accessibleName = `${purpose} — ${label}`;
  // Keep the help overlay inside document.fullscreenElement in browser fullscreen (shared overlay utility).
  const portalContainer = useFullscreenPortalContainer();
  return (
    <DialogTrigger>
      <Button
        className={styles.trigger}
        data-ctb="field-help-trigger"
        aria-label={accessibleName}
        excludeFromTabOrder={excludeFromTabOrder}
        {...triggerData}
      >
        {/* The hover tooltip lives on the glyph (native title); the Button's accessible name carries the
            field context for assistive tech. */}
        <span className={styles.glyph} title={purpose}>
          <CtbIcon name={icon} size="sm" />
        </span>
      </Button>
      <Popover
        placement={placement}
        offset={6}
        data-ctb="field-help"
        className={[styles.popover, className].filter(Boolean).join(' ')}
        UNSTABLE_portalContainer={portalContainer}
      >
        <Dialog className={styles.dialog} aria-label={accessibleName}>
          {children}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
}

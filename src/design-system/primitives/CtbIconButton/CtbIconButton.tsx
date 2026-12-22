// CtbIconButton - CANDIDATE primitive. The canonical compact (28x28) icon action.
// Resting state is NEUTRAL (no green create/save, no red delete); semantic colour
// appears only on hover/pressed/active or for an explicit destructive tone.
// Every icon action REQUIRES an accessible name + a tooltip.

import { Button as AriaButton, TooltipTrigger, Tooltip, OverlayArrow } from 'react-aria-components';
import type { ButtonProps as AriaButtonProps } from 'react-aria-components';
import { CtbIcon } from '../CtbIcon';
import type { CtbIconName } from '../CtbIcon';
import styles from './CtbIconButton.module.css';

export type CtbIconButtonTone = 'neutral' | 'destructive';

export interface CtbIconButtonProps
  extends Omit<AriaButtonProps, 'className' | 'style' | 'children' | 'aria-label'> {
  /** Icon glyph name. */
  icon: CtbIconName;
  /** Required accessible name; also used as the tooltip text. */
  label: string;
  /** Resting tone is neutral; `destructive` is for explicit destructive confirmation contexts. */
  tone?: CtbIconButtonTone;
  /** Optional calm count (e.g. number of open items). Rendered as a small neutral pill NEXT TO the glyph - the
   *  button widens by the number - never over it, and never a severity/alert colour. Include the count in
   *  `label` too, so the accessible name/tooltip carries it. */
  badge?: number | string;
  className?: string;
}

export function CtbIconButton({ icon, label, tone = 'neutral', badge, isDisabled, className, ...rest }: CtbIconButtonProps) {
  const showBadge = badge !== undefined && badge !== null && badge !== '' && badge !== 0 && badge !== '0';
  return (
    <TooltipTrigger delay={400}>
      <AriaButton
        {...rest}
        isDisabled={isDisabled}
        aria-label={label}
        data-ctb="icon-button"
        data-tone={tone}
        data-badged={showBadge ? '' : undefined}
        className={[styles.button, className].filter(Boolean).join(' ')}
      >
        <CtbIcon name={icon} size="md" />
        {showBadge ? <span className={styles.badge} data-ctb-badge="" aria-hidden="true">{badge}</span> : null}
      </AriaButton>
      <Tooltip className={styles.tooltip} offset={6}>
        {/* SHARED overlay-arrow pattern - geometrically identical to the one in CtbTooltip.tsx (same 8×8 filled
            triangle). It is duplicated on purpose, NOT a second unique graphic: inline <svg> is allowed only in these
            two overlay files, and factoring a 3-line path into a third shared module would add a primitive for
            nothing. Keep the two byte-identical. */}
        <OverlayArrow className={styles.arrow}>
          <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden="true">
            <path d="M0 0 L4 4 L8 0" />
          </svg>
        </OverlayArrow>
        {label}
      </Tooltip>
    </TooltipTrigger>
  );
}

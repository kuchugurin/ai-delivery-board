// CtbPopover - CANDIDATE primitive. React Aria boundary.
// A non-modal popover: a focusable trigger Button opens a floating panel that
// does NOT trap focus or block the page behind it. Dismisses on outside click
// and Escape (RAC default). Collision handling (flip/shift) is RAC default.

import type { ReactNode } from 'react';
import {
  DialogTrigger,
  Button,
  Popover as AriaPopover,
  Dialog,
  TooltipTrigger,
  Tooltip,
  OverlayArrow,
} from 'react-aria-components';
import type { Placement } from 'react-aria-components';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbPopover.module.css';

export interface CtbPopoverProps {
  /** Focusable trigger content rendered inside a RAC Button. */
  trigger: ReactNode;
  /** The popover panel content. */
  children: ReactNode;
  /** Placement of the popover relative to the trigger. */
  placement?: Placement;
  /** Controlled open state. */
  isOpen?: boolean;
  /** Uncontrolled initial open state. */
  defaultOpen?: boolean;
  /** Open-state change callback. */
  onOpenChange?: (isOpen: boolean) => void;
  className?: string;
  /** Optional class applied to the trigger Button (e.g. a quiet icon-only field-help affordance). */
  triggerClassName?: string;
  /**
   * Accessible name of the trigger AND ITS TOOLTIP. With `aria-label` alone a screen reader has the name and the eye
   * does not: an icon trigger with no visible label explains itself by nothing. The tooltip belongs to the primitive,
   * so every consumer gets it.
   */
  triggerLabel?: string;
  /**
   * TRIGGER LOOK. `field` (default) - a labelled control: border, background and padding of a field. `icon` - an
   * ACTION ICON with the same calm look as `CtbIconButton`: 28px, no border, background only under the pointer. It
   * lives IN THE PRIMITIVE so that consumers do not each reset the field frame around an icon on their own.
   */
  triggerVariant?: 'field' | 'icon';
}

export function CtbPopover({
  trigger,
  children,
  placement = 'bottom start',
  isOpen,
  defaultOpen,
  onOpenChange,
  className,
  triggerClassName,
  triggerLabel,
  triggerVariant = 'field',
}: CtbPopoverProps) {
  const triggerClass = [triggerVariant === 'icon' ? styles.triggerIcon : styles.trigger, triggerClassName]
    .filter(Boolean)
    .join(' ');
  // Keep the overlay inside document.fullscreenElement in browser fullscreen (shared overlay utility).
  const portalContainer = useFullscreenPortalContainer();
  return (
    <DialogTrigger
      isOpen={isOpen}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange}
    >
      {/* THE TOOLTIP WRAPS THE TRIGGER instead of standing next to it: `TooltipTrigger` inside `DialogTrigger` is a
          documented React Aria composition, and both roles go to the same button. Without a name there is no tooltip
          at all: an empty bubble is worse than none. */}
      {triggerLabel === undefined ? (
        <Button className={triggerClass} data-trigger-variant={triggerVariant}>{trigger}</Button>
      ) : (
        <TooltipTrigger delay={400}>
          <Button
            className={triggerClass}
            data-trigger-variant={triggerVariant}
            aria-label={triggerLabel}
          >
            {trigger}
          </Button>
          <Tooltip className={styles.tooltip} offset={6}>
            {/* The same arrow and surface as every other tooltip: they use the same tokens. */}
            <OverlayArrow className={styles.tooltipArrow}>
              <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden="true">
                <path d="M0 0 L4 4 L8 0" />
              </svg>
            </OverlayArrow>
            {triggerLabel}
          </Tooltip>
        </TooltipTrigger>
      )}
      <AriaPopover
        placement={placement}
        offset={6}
        data-ctb="popover"
        className={[styles.popover, className].filter(Boolean).join(' ')}
        UNSTABLE_portalContainer={portalContainer}
      >
        <Dialog className={styles.dialog}>{children}</Dialog>
      </AriaPopover>
    </DialogTrigger>
  );
}

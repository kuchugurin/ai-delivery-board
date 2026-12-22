// CtbTooltip — CANDIDATE primitive. React Aria boundary.
// A descriptive overlay that appears on hover AND keyboard focus (RAC default),
// after a short delay. Carries no interactive content — purely informational.
//
// NOTE: `TooltipTrigger` requires its child to be a focusable element so the
// tooltip can surface on keyboard focus. Pass a RAC `Button` (or any element
// that forwards focus/hover props and renders a focusable DOM node) as the
// single child — a plain styled <div> will not receive focus and the tooltip
// will only appear on hover.
//
// TWO KINDS OF TRIGGER (`anchor`). `TooltipTrigger` hands its hover/focus props down through React Aria's
// focusable CONTEXT, and only a React Aria control (RAC `Button`, and every Design System control built on
// one) reads that context. A canvas object does not: the page draws it as a plain <button> positioned from its
// own data, and it can never become a CtbButton without inheriting control chrome it must not have.
// `anchor="element"` wraps such a child in RAC `Focusable`, which clones it with those props and merges the
// refs. Without it a canvas would be left with the native `title` attribute — a browser tooltip with its own
// delay, its own OS look and no keyboard surface, i.e. a second visual language for a role the platform has
// already settled.

import type { ComponentProps, ReactElement, ReactNode } from 'react';
import {
  TooltipTrigger,
  Tooltip as AriaTooltip,
  OverlayArrow,
  Focusable,
} from 'react-aria-components';
import { useFullscreenPortalContainer } from '../../utils/useFullscreenPortalContainer';
import styles from './CtbTooltip.module.css';

export type CtbTooltipPlacement = 'top' | 'bottom' | 'start' | 'end';

/**
 * What the trigger child is:
 *  · `control` (default) — a Design System / React Aria control that already consumes the focusable context;
 *  · `element` — a plain focusable DOM element (e.g. a <button> the page draws on a canvas).
 */
export type CtbTooltipAnchor = 'control' | 'element';

/** What React Aria's `Focusable` accepts as its single child — a host element it can clone with the props. */
type FocusableChild = ComponentProps<typeof Focusable>['children'];

export interface CtbTooltipProps {
  /** The focusable trigger element (e.g. a RAC Button). */
  children: ReactElement;
  /** The tooltip content (typically short text). */
  content: ReactNode;
  /** Hover open delay in milliseconds. */
  delay?: number;
  /** Placement of the tooltip relative to the trigger. */
  placement?: CtbTooltipPlacement;
  /** Trigger kind — see CtbTooltipAnchor. Defaults to a Design System control. */
  anchor?: CtbTooltipAnchor;
  className?: string;
}

export function CtbTooltip({
  children,
  content,
  delay = 400,
  placement = 'top',
  anchor = 'control',
  className,
}: CtbTooltipProps) {
  // Keep the tooltip inside document.fullscreenElement in browser fullscreen (shared overlay utility, same as
  // every other portaled overlay primitive). Undefined outside fullscreen → React Aria's default body portal.
  const portalContainer = useFullscreenPortalContainer();
  return (
    <TooltipTrigger delay={delay}>
      {/* `Focusable` types its child as a HOST element (a plain <button>, <a>, …) — exactly what
          `anchor="element"` documents, and what the shared `children: ReactElement` prop cannot express for
          both modes at once. Asserted once, here; React Aria re-checks it at runtime and warns in development
          if the child is not focusable. */}
      {anchor === 'element' ? <Focusable>{children as FocusableChild}</Focusable> : children}
      <AriaTooltip
        placement={placement}
        offset={6}
        data-ctb="tooltip"
        className={[styles.tooltip, className].filter(Boolean).join(' ')}
        UNSTABLE_portalContainer={portalContainer}
      >
        {/* SHARED overlay-arrow pattern — geometrically identical to the one in CtbIconButton.tsx (same 8×8 filled
            triangle; `fill` closes the path either way). Duplicated on purpose, not a second unique graphic — see the
            note in CtbIconButton.tsx. Keep the two byte-identical. */}
        <OverlayArrow className={styles.arrow}>
          <svg width={8} height={8} viewBox="0 0 8 8" aria-hidden="true">
            <path d="M0 0 L4 4 L8 0" />
          </svg>
        </OverlayArrow>
        {content}
      </AriaTooltip>
    </TooltipTrigger>
  );
}

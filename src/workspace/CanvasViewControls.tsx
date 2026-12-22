// CanvasViewControls — ONE view bar for EVERY canvas of the platform.
// Assembled per canvas, the same corner drifts apart: different glyphs and names for "fit", zoom as a number in one
// place and a word in another, a different order of − and +, one "reset" icon for several different actions.
// WHAT IS HERE: zoom out · zoom as a number · zoom in · fit, in this order, with one set of labels and icons.
// WHAT IS NOT HERE: actions on the CONTENT. Auto-layout and "reset layout" change layout data, not the view, and
// belong to the surface's own toolbar on the left. "Fit" also returns to the readable view, so there is no separate
// "normal zoom" button: two controls for one promise are a choice without a difference.
// Fullscreen stays ONE shell button (`CtbFullscreenAction`): it belongs to the workplace, not to the canvas, and works
// the same on registers, tables and canvases.

import type { ReactNode } from 'react';
import { t } from '../i18n';
import { CtbIconButton } from '../design-system';
import { FloatingToolbar } from './FloatingToolbar';
import styles from './CanvasViewControls.module.css';

/** Markup hooks of the consuming surface: a data attribute name per control (the value is an empty string). */
export interface CanvasViewControlsHooks {
  readonly out?: string;
  readonly in?: string;
  readonly fit?: string;
  readonly zoom?: string;
}

export interface CanvasViewControlsProps {
  /** Accessible name of the bar. Defaults to the platform one. */
  readonly label?: string;
  /** Zoom as a fraction (1 = 100%). When omitted, no number is shown. */
  readonly zoom?: number;
  /**
   * Text shown instead of the percentage when percent is wrong by nature: a time axis is measured in periods, so
   * "120%" means nothing there while "quarter" does.
   */
  readonly scaleLabel?: string;
  readonly onZoomOut?: () => void;
  readonly onZoomIn?: () => void;
  readonly onFit?: () => void;
  readonly zoomOutDisabled?: boolean;
  readonly zoomInDisabled?: boolean;
  /**
   * Toggles of the canvas VIEW itself (layers, link style, totals) — before the zoom group, behind a separator.
   */
  readonly children?: ReactNode;
  readonly hooks?: CanvasViewControlsHooks;
}

/** Platform labels, the same for all canvases; kept here so that they cannot drift apart. */
export const CANVAS_VIEW_LABEL = {
  get out() {
    return t('Zoom out', 'Отдалить');
  },
  get in() {
    return t('Zoom in', 'Приблизить');
  },
  get fit() {
    return t('Fit', 'Уместить');
  },
} as const;

const hook = (name: string | undefined) => (name ? { [name]: '' } : {});

export function CanvasViewControls({
  label = t('Canvas view', 'Вид холста'),
  zoom,
  scaleLabel,
  onZoomOut,
  onZoomIn,
  onFit,
  zoomOutDisabled,
  zoomInDisabled,
  children,
  hooks,
}: CanvasViewControlsProps) {
  const scale = scaleLabel ?? (zoom === undefined ? null : `${Math.round(zoom * 100)}%`);
  return (
    <FloatingToolbar label={label} quiet className={styles.bar}>
      {children ? (
        <>
          {children}
          <span className={styles.separator} aria-hidden="true" />
        </>
      ) : null}
      <CtbIconButton
        icon="minus"
        label={CANVAS_VIEW_LABEL.out}
        isDisabled={zoomOutDisabled}
        onPress={onZoomOut}
        {...hook(hooks?.out)}
      />
      {scale === null ? null : (
        <span className={styles.scale} data-canvas-view-scale="" {...hook(hooks?.zoom)}>
          {scale}
        </span>
      )}
      <CtbIconButton
        icon="plus"
        label={CANVAS_VIEW_LABEL.in}
        isDisabled={zoomInDisabled}
        onPress={onZoomIn}
        {...hook(hooks?.in)}
      />
      {onFit ? (
        <CtbIconButton icon="fit" label={CANVAS_VIEW_LABEL.fit} onPress={onFit} {...hook(hooks?.fit)} />
      ) : null}
    </FloatingToolbar>
  );
}

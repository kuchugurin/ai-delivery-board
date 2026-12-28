// CtbFloatingWindow - CANDIDATE pattern. The ONE window of the platform: a frame ON TOP of the working surface,
// dragged by its header, resized by its edges and closed with the cross.
// Menus and panels are windows because docked ones share the width with the working surface: an open card squeezes the
// register and breaks its tab row.
// The component is PRESENTATIONAL AND CONTROLLED FROM OUTSIDE: the shell holds and remembers position and size. The
// window does not know who opened it and knows nothing about routes.
// WHY IT IS NOT A SPLITTER. A splitter is ONE shared border between two docked areas: it moves along one axis and
// returns a width. A window shares its border with nothing: its own four edges are pulled, on two axes at once, and
// the opposite edge must stay in place.

import { useCallback, useEffect, useId, useRef } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { t } from '../../../i18n';
import { CtbIcon } from '../../primitives/CtbIcon';
import { CtbIconButton } from '../../primitives/CtbIconButton';
import styles from './CtbFloatingWindow.module.css';

/** Window position and size in pixels, from the top-left corner of the area it lives in. */
export interface CtbWindowGeometry {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Which edge is being pulled. `se` / `sw` are corners: two axes at once. */
type ResizeEdge = 'e' | 'w' | 's' | 'se' | 'sw';

export interface CtbFloatingWindowProps {
  /** Stable id of the window (an external button points here through aria-controls). */
  id?: string;
  /** Header title; also the accessible name of the window when ariaLabel is not set. */
  title: string;
  ariaLabel?: string;
  /** Optional line under the title (second row of the header). */
  contextLine?: string;
  /** Optional mark or logo before the title. */
  lead?: ReactNode;
  geometry: CtbWindowGeometry;
  minWidth?: number;
  maxWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  /** The new position/size, already clamped to the area. */
  onGeometryChange: (geometry: CtbWindowGeometry) => void;
  onClose: () => void;
  closeLabel: string;
  moveLabel?: string;
  resizeLabel?: string;
  /** Keyboard step for moving and resizing, px. */
  step?: number;
  /** Extra header buttons, placed before the cross. */
  headActions?: ReactNode;
  /** Height by content (for short windows); the width can still be changed. */
  autoHeight?: boolean;
  /** `data-ctb` marker on the root / header / body, so that a window can carry its own name. */
  dataCtb?: string;
  headDataCtb?: string;
  bodyDataCtb?: string;
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
}

const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

/** A button in the header? Then this is a press, not a drag. */
const isControl = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('button, a, input, [role="button"], [data-ctb-window-resizer]') !== null;

/** What opens over a window for a moment and gives the focus back to it: a question, a list, a menu. */
const OVER = '[role="dialog"], [role="alertdialog"], [role="listbox"], [role="menu"]';
/** For so many frames after a change the window looks where the focus is: a question closes in its own time, and an answer that is on its way locks the buttons. */
const WATCHED = 40;

/**
 * What had the focus is gone, or locked while something is being saved. The page would get the focus then, and with it every key, Escape too. It goes back to
 * where it was as soon as that can take it, so that the next Tab goes on from there; to the window itself, when that place is gone or stays locked.
 */
function useFocusKept(root: RefObject<HTMLElement>, body: RefObject<HTMLElement>): void {
  useEffect(() => {
    const frame = root.current;
    if (frame === null) return undefined;
    /** The person is at work in this window, and `last` is where in it. */
    let inside = false;
    let last: HTMLElement | null = null;
    /** The window itself has the focus only for want of a better place. */
    let instead = false;
    let left = 0;
    let next = 0;
    const isOver = (at: Element): boolean => {
      const over = at.closest(OVER);
      return over !== null && !over.contains(frame);
    };
    const follow = (e: Event) => {
      const at = e.target;
      if (!(at instanceof HTMLElement || at instanceof SVGElement)) return;
      if (!frame.contains(at)) {
        if (!isOver(at)) inside = false;
        return;
      }
      inside = true;
      if (e.type !== 'focusin') {
        // Pressed on purpose while the window had the focus: nothing is given back over their head.
        if (instead) [instead, last] = [false, null];
      } else if (!(instead && at === body.current)) [instead, last] = [false, at as HTMLElement];
    };
    const look = () => {
      next = 0;
      left -= 1;
      const at = document.activeElement;
      const lost = at === null || at === document.body;
      if (inside && (lost || (instead && at === body.current))) {
        const there = last !== null && last !== body.current && frame.contains(last);
        if (there && !last?.matches(':disabled')) {
          instead = false;
          last?.focus({ preventScroll: true });
        } else if (lost && (!there || left <= 0)) {
          instead = true;
          body.current?.focus({ preventScroll: true });
        }
      }
      if (left > 0) next = window.requestAnimationFrame(look);
    };
    const wake = () => {
      left = WATCHED;
      if (next === 0) next = window.requestAnimationFrame(look);
    };
    const watch = new MutationObserver(wake);
    watch.observe(frame, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    // A question over the window stands beside the page, and nothing in the window changes when it closes.
    watch.observe(document.body, { childList: true });
    document.addEventListener('focusin', follow);
    document.addEventListener('pointerdown', follow, true);
    return () => {
      watch.disconnect();
      window.cancelAnimationFrame(next);
      document.removeEventListener('focusin', follow);
      document.removeEventListener('pointerdown', follow, true);
    };
  }, [body, root]);
}

export function CtbFloatingWindow({
  id,
  title,
  ariaLabel,
  contextLine,
  lead,
  geometry,
  minWidth = 240,
  maxWidth = 960,
  minHeight = 200,
  maxHeight = 4000,
  onGeometryChange,
  onClose,
  closeLabel,
  moveLabel = t('Move window', 'Переместить окно'),
  resizeLabel = t('Resize window', 'Изменить размер окна'),
  step = 16,
  headActions,
  autoHeight = false,
  dataCtb = 'floating-window',
  headDataCtb = 'floating-window-head',
  bodyDataCtb = 'floating-window-body',
  children,
  footer,
  className,
}: CtbFloatingWindowProps) {
  const titleId = useId();
  const rootRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useFocusKept(rootRef, bodyRef);
  const dragRef = useRef<{ pointerId: number; pointerX: number; pointerY: number; start: CtbWindowGeometry; edge: ResizeEdge | null } | null>(null);

  /**
   * The area the window lives in: its positioned ancestor. The window never leaves it, otherwise there would be no
   * header left to grab it back by.
   */
  const bounds = useCallback((): { width: number; height: number } => {
    const parent = rootRef.current?.offsetParent;
    if (parent instanceof HTMLElement) return { width: parent.clientWidth, height: parent.clientHeight };
    return { width: window.innerWidth, height: window.innerHeight };
  }, []);

  /** The one place where position and size are clamped to the area: both mouse and keyboard go through it. */
  const fit = useCallback(
    (next: CtbWindowGeometry): CtbWindowGeometry => {
      const area = bounds();
      const width = clamp(next.width, minWidth, Math.min(maxWidth, area.width));
      const height = autoHeight ? next.height : clamp(next.height, minHeight, Math.min(maxHeight, area.height));
      return {
        width,
        height,
        x: clamp(next.x, 0, Math.max(0, area.width - width)),
        y: clamp(next.y, 0, Math.max(0, area.height - (autoHeight ? 0 : height))),
      };
    },
    [autoHeight, bounds, maxHeight, maxWidth, minHeight, minWidth],
  );

  const beginDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, edge: ResizeEdge | null) => {
      if (event.button !== 0) return;
      if (edge === null && isControl(event.target)) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      dragRef.current = { pointerId: event.pointerId, pointerX: event.clientX, pointerY: event.clientY, start: geometry, edge };
      // No text selection under the window while it is dragged: otherwise dragging over a table highlights half of its
      // rows.
      if (typeof document !== 'undefined') document.body.style.userSelect = 'none';
    },
    [geometry],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const drag = dragRef.current;
      if (drag === null || drag.pointerId !== event.pointerId) return;
      const dx = event.clientX - drag.pointerX;
      const dy = event.clientY - drag.pointerY;
      const s = drag.start;

      if (drag.edge === null) {
        onGeometryChange(fit({ ...s, x: s.x + dx, y: s.y + dy }));
        return;
      }
      // Pulling an edge keeps the opposite one in place, so the west edge changes both x and width.
      let { x, width, height } = s;
      if (drag.edge === 'e' || drag.edge === 'se') width = s.width + dx;
      if (drag.edge === 'w' || drag.edge === 'sw') {
        width = clamp(s.width - dx, minWidth, maxWidth);
        x = s.x + (s.width - width);
      }
      if (drag.edge === 's' || drag.edge === 'se' || drag.edge === 'sw') height = s.height + dy;
      onGeometryChange(fit({ x, y: s.y, width, height }));
    },
    [fit, maxWidth, minWidth, onGeometryChange],
  );

  const endDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (dragRef.current !== null && dragRef.current.pointerId !== event.pointerId) return;
    dragRef.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    if (typeof document !== 'undefined') document.body.style.userSelect = '';
  }, []);

  /** Keyboard: arrows move the window (Shift - a small step); on the size handle they resize it. */
  const arrows = useCallback(
    (event: ReactKeyboardEvent, mode: 'move' | 'resize') => {
      const delta = event.shiftKey ? Math.max(1, Math.round(step / 4)) : step;
      const dx = event.key === 'ArrowLeft' ? -delta : event.key === 'ArrowRight' ? delta : 0;
      const dy = event.key === 'ArrowUp' ? -delta : event.key === 'ArrowDown' ? delta : 0;
      if (dx === 0 && dy === 0) return;
      event.preventDefault();
      onGeometryChange(
        mode === 'move'
          ? fit({ ...geometry, x: geometry.x + dx, y: geometry.y + dy })
          : fit({ ...geometry, width: geometry.width + dx, height: geometry.height + dy }),
      );
    },
    [fit, geometry, onGeometryChange, step],
  );

  const style = {
    '--ctb-window-x': `${Math.round(geometry.x)}px`,
    '--ctb-window-y': `${Math.round(geometry.y)}px`,
    '--ctb-window-width': `${Math.round(geometry.width)}px`,
    '--ctb-window-height': `${Math.round(geometry.height)}px`,
  } as CSSProperties;

  const edge = (kind: ResizeEdge, cursorClass: string) => (
    <span
      key={kind}
      className={[styles.resizer, cursorClass].join(' ')}
      data-ctb-window-resizer={kind}
      aria-hidden="true"
      onPointerDown={(event) => beginDrag(event, kind)}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    />
  );

  return (
    <aside
      ref={rootRef}
      id={id}
      className={[styles.window, className].filter(Boolean).join(' ')}
      style={style}
      data-ctb={dataCtb}
      data-ctb-window=""
      data-auto-height={autoHeight ? '' : undefined}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : titleId}
      // A press on its words, also on those beside the body, leaves the control that had the keyboard for the window, and not for the page.
      tabIndex={-1}
      onKeyDown={(event) => {
        // A list or a calendar open over the window takes its own Escape.
        if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
        event.stopPropagation();
        onClose();
      }}
    >
      <header
        className={styles.head}
        data-ctb={headDataCtb}
        onPointerDown={(event) => beginDrag(event, null)}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className={styles.lane}>
          {/* The grip: a sign that the window can be dragged, and the only way to move it from the keyboard. */}
          <button
            type="button"
            className={styles.grip}
            data-ctb-window-grip=""
            aria-label={moveLabel}
            onKeyDown={(event) => arrows(event, 'move')}
          >
            <CtbIcon name="grip" size="md" decorative />
          </button>
          {lead}
          <h2 id={titleId} className={styles.title}>{title}</h2>
          {headActions ? <div className={styles.headActions}>{headActions}</div> : null}
          <CtbIconButton icon="close" label={closeLabel} onPress={onClose} />
        </div>
        {contextLine ? <p className={styles.context}>{contextLine}</p> : null}
      </header>

      <div ref={bodyRef} className={styles.body} data-ctb={bodyDataCtb} tabIndex={-1}>
        {children}
      </div>

      {footer ? <footer className={styles.footer}>{footer}</footer> : null}

      {edge('w', styles.edgeW)}
      {edge('e', styles.edgeE)}
      {edge('s', styles.edgeS)}
      {edge('sw', styles.cornerSW)}
      {/* The south-east corner is the only size handle reachable from the keyboard: one per window, so that every edge
          does not add a tab stop. */}
      <button
        type="button"
        className={[styles.resizer, styles.cornerSE].join(' ')}
        data-ctb-window-resizer="se"
        aria-label={resizeLabel}
        onPointerDown={(event) => beginDrag(event, 'se')}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onKeyDown={(event) => arrows(event, 'resize')}
      />
    </aside>
  );
}

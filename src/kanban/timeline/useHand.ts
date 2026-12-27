// One gesture of the hand, from the press to the release. The listeners are on the window: what was taken may be drawn anew meanwhile, and the pointer may leave the page.
import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Hold {
  /**
   * It is carried. `true`: once more on the next frame, because the page goes on by itself under a pointer that stands still; `ms` is the time since the last such
   * frame.
   */
  readonly move: (at: Point, ms: number) => boolean;
  readonly drop: (at: Point) => void;
  /** Esc, or the browser has taken the pointer away: everything goes back. */
  readonly back: () => void;
}

/** Until then it is a press. */
const THRESHOLD = 4;
/** So close to an edge the page goes on by itself, the faster the closer: from -1 to 1, and 0 further away. */
const EDGE = 36;
export const pull = (at: number, from: number, to: number): number => {
  const deep = at < from + EDGE ? at - from - EDGE : at > to - EDGE ? at - to + EDGE : 0;
  return Math.max(-1, Math.min(1, deep / EDGE));
};

/** The browser makes a click of the release over what was pressed. After a gesture it is not one. */
function noClick(): void {
  const stop = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }));
}

function take(press: ReactPointerEvent, hold: Hold): () => void {
  const { pointerId: id, clientX, clientY } = press;
  let at: Point = { x: clientX, y: clientY };
  let state: 'pressed' | 'carried' | 'over' = 'pressed';
  let [frame, last] = [0, 0];
  const go = (now: number) => {
    // A frame that came late does not make a jump.
    const ms = frame === 0 ? 0 : Math.max(0, Math.min(50, now - last));
    [frame, last] = [0, now];
    if (state === 'carried' && hold.move(at, ms)) frame = window.requestAnimationFrame(go);
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    // It was let go where the page could not hear it: behind a window of the system, under a locked screen.
    if (e.buttons === 0) return giveUp();
    if (state === 'over') return;
    at = { x: e.clientX, y: e.clientY };
    if (state === 'pressed' && Math.abs(at.x - clientX) < THRESHOLD && Math.abs(at.y - clientY) < THRESHOLD) return;
    state = 'carried';
    if (frame === 0) go(performance.now());
  };
  /** Says how far it had gone. */
  const end = () => {
    const was = state;
    state = 'over';
    window.cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('keydown', onKey, true);
    return was;
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const was = end();
    if (was !== 'pressed') noClick();
    if (was === 'carried') hold.drop({ x: e.clientX, y: e.clientY });
  };
  const giveUp = () => {
    if (end() === 'carried') hold.back();
  };
  const onCancel = (e: PointerEvent) => {
    if (e.pointerId === id) giveUp();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || state !== 'carried') return;
    e.preventDefault();
    e.stopPropagation();
    // The button is still down, and its release is not a click: the listeners wait for it.
    state = 'over';
    hold.back();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  // Before the windows of the page, which Esc would close.
  window.addEventListener('keydown', onKey, true);
  return giveUp;
}

/** The gesture is given up when the page goes away. */
export function useHand(): (press: ReactPointerEvent, hold: Hold) => void {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((press, hold) => {
    if (press.button !== 0) return;
    stop.current?.();
    stop.current = take(press, hold);
  }, []);
}

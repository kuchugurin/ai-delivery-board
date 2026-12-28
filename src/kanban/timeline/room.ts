// How much room the timeline has, and how much of it the names take: the same for one project and for all of them.
import { useLayoutEffect, useState } from 'react';
import type { RefObject } from 'react';

/** In a narrower window the scale has no room beside the titles. */
export const NARROW = 900;

/** The width of the names, in this browser. */
const [TITLE_KEY, TITLE] = ['kanban-timeline-title', 320];
export function readTitle(): number {
  try {
    const wide = Number(localStorage.getItem(TITLE_KEY) ?? NaN);
    return Number.isFinite(wide) && wide >= 200 && wide <= 640 ? wide : TITLE;
  } catch {
    return TITLE;
  }
}
export function writeTitle(wide: number): void {
  try {
    localStorage.setItem(TITLE_KEY, String(wide));
  } catch {
    /* a convenience, not data */
  }
}

/** The width of the page, and that of its scroll bar: the bar stands in the margin of the page and not beside it. */
export function useRoom(page: RefObject<HTMLDivElement>): { readonly wide: number; readonly bar: number } {
  const [room, setRoom] = useState({ wide: 0, bar: 0 });
  useLayoutEffect(() => {
    const el = page.current;
    if (!el) return;
    const measure = () => setRoom({ wide: el.offsetWidth, bar: el.offsetWidth - el.clientWidth });
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [page]);
  return room;
}

// The size of the board. The control stands in the toolbar and the board under it, so both are given the same state.
import { useCallback, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { STAGES } from '../domain/board';

/** Natural geometry of the row, for Fit: minimum column width, gaps and canvas padding. */
const COLUMN_MIN = 248;
const COLUMN_GAP = 12;
const BOARD_PADDING = 20;
export const NATURAL_WIDTH = STAGES.length * COLUMN_MIN + (STAGES.length - 1) * COLUMN_GAP + 2 * BOARD_PADDING;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 1.25;
const ZOOM_KEY = 'kanban-zoom';

const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));

function storedZoom(): number {
  try {
    const z = Number(localStorage.getItem(ZOOM_KEY));
    return Number.isFinite(z) && z > 0 ? clampZoom(z) : 1;
  } catch {
    return 1;
  }
}

export interface Zoom {
  readonly value: number;
  readonly set: (z: number) => void;
  /** All the stages at once, never larger than life. */
  readonly fit: () => void;
  readonly viewportRef: RefObject<HTMLDivElement>;
}

export function useZoom(): Zoom {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [value, setValue] = useState(storedZoom);
  const set = useCallback((z: number) => {
    const next = clampZoom(z);
    setValue(next);
    try {
      localStorage.setItem(ZOOM_KEY, String(next));
    } catch {
      /* zoom is a convenience, not data */
    }
  }, []);
  const fit = useCallback(() => {
    const width = viewportRef.current?.clientWidth ?? 0;
    if (width > 0) set(Math.min(1, Math.floor((width / NATURAL_WIDTH) * 20) / 20));
  }, [set]);
  return { value, set, fit, viewportRef };
}

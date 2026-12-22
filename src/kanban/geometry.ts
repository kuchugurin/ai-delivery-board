// Where the card window stands. Pure functions: the size of the browser changes (its zoom and full screen too), and a place
// counted once would end up in the middle of a larger window.
import { tokens } from '../design-system';
import type { CtbWindowGeometry } from '../design-system';

const px = (name: keyof typeof tokens) => parseInt(tokens[name] as string, 10);
export const PANEL_WIDTH = 560;
export const PANEL_MIN = px('component-shell-panel-width-min');
export const PANEL_MAX = px('component-shell-panel-width-max');

export interface Area {
  readonly width: number;
  readonly height: number;
}

/** The width the person gave the window, if what is stored can be one. */
export function widthOf(stored: string | null): number {
  const n = Number(stored);
  return n >= PANEL_MIN && n <= PANEL_MAX ? n : PANEL_WIDTH;
}

/** The header and the row of the tabs. The search stands at its right end, just where the window opens, and has to stay in reach. */
export const HEAD_HEIGHT = px('component-shell-context-row-height') + px('component-shell-breadcrumb-tabs-gap') + px('component-field-height') + px('space-75');

/** At the right edge, below the tabs, full height. */
export function docked(area: Area, wanted: number): CtbWindowGeometry {
  const inset = px('component-shell-window-inset');
  const top = HEAD_HEIGHT + inset;
  const width = Math.min(wanted, Math.max(PANEL_MIN, area.width - 2 * inset));
  return { x: Math.max(0, area.width - width - inset), y: top, width, height: Math.max(320, area.height - top - inset) };
}

/** Where the person has put it, moved only as far as needed to stay inside the browser window. */
export function inside(area: Area, g: CtbWindowGeometry): CtbWindowGeometry {
  const width = Math.min(g.width, area.width);
  const height = Math.min(g.height, area.height);
  return { width, height, x: Math.min(g.x, area.width - width), y: Math.min(g.y, area.height - height) };
}

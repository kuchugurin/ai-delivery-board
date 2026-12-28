// Where the card window stands. Pure functions: the size of the browser changes (its zoom and full screen too), and a place
// counted once would end up in the middle of a larger window.
import { tokens } from '../design-system';
import type { CtbWindowGeometry } from '../design-system';

const px = (name: keyof typeof tokens) => parseInt(tokens[name] as string, 10);
/** Just wide enough for the content of a card, whose lines have a limit (`.panel`): wider leaves an empty strip, narrower cuts. */
export const PANEL_WIDTH = 650;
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

/** The header and the row of the tabs. The tabs and the search stay in reach above the window. */
export const HEAD_HEIGHT = px('component-shell-context-row-height') + px('component-shell-breadcrumb-tabs-gap') + px('component-field-height') + px('space-75');

/** Less than this has no room for the card between its header and the decision. */
const HEIGHT_MIN = 320;

/** In the middle, below the tabs, full height. Where that is too low, the window goes up over the tabs: its last line is the decision, and it has to be in sight. */
export function centred(area: Area, wanted: number): CtbWindowGeometry {
  const inset = px('component-shell-window-inset');
  const top = HEAD_HEIGHT + inset;
  const width = Math.min(wanted, Math.max(PANEL_MIN, area.width - 2 * inset));
  const height = Math.min(area.height, Math.max(HEIGHT_MIN, area.height - top - inset));
  return { x: Math.max(0, Math.round((area.width - width) / 2)), y: Math.max(0, Math.min(top, area.height - height - inset)), width, height };
}

/** Where the person has put it, moved only as far as needed to stay inside the browser window. */
export function inside(area: Area, g: CtbWindowGeometry): CtbWindowGeometry {
  const width = Math.min(g.width, area.width);
  const height = Math.min(g.height, area.height);
  return { width, height, x: Math.min(g.x, area.width - width), y: Math.min(g.y, area.height - height) };
}

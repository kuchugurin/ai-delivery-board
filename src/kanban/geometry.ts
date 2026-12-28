// Where the card window stands. Pure functions: the size of the browser changes (its zoom and full screen too), and a place
// counted once would end up in the middle of a larger window.
import { tokens } from '../design-system';
import type { CtbWindowGeometry } from '../design-system';

const px = (name: keyof typeof tokens) => parseInt(tokens[name] as string, 10);
/** As the owner of the board has placed it by hand, with the height below: criteria and tables without broken lines, and the columns seen on both sides. */
export const PANEL_WIDTH = 884;
const PANEL_HEIGHT = 830;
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

/** Less than this has no room for the card between its header and the decision. */
const HEIGHT_MIN = 320;

/** In the middle, near the top and over the tabs. On a larger screen it grows with it, on a lower one it takes all there is: its last line is the decision, and it has to be in sight. */
export function centred(area: Area, wanted: number): CtbWindowGeometry {
  const inset = px('component-shell-window-inset');
  const top = 2 * inset;
  const width = Math.min(wanted, Math.max(PANEL_MIN, area.width - 2 * inset));
  const usual = Math.max(PANEL_HEIGHT, Math.round(area.height * 0.88));
  const height = Math.min(area.height, Math.max(HEIGHT_MIN, Math.min(usual, area.height - 2 * top)));
  return { x: Math.max(0, Math.round((area.width - width) / 2)), y: Math.max(0, Math.min(top, area.height - height)), width, height };
}

/** Where the person has put it, moved only as far as needed to stay inside the browser window. */
export function inside(area: Area, g: CtbWindowGeometry): CtbWindowGeometry {
  const width = Math.min(g.width, area.width);
  const height = Math.min(g.height, area.height);
  return { width, height, x: Math.min(g.x, area.width - width), y: Math.min(g.y, area.height - height) };
}

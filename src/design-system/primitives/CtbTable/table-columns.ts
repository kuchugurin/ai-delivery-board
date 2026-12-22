// CtbTable — arithmetic of the COLUMN WINDOW. Pure, without DOM or React, for the same reason as the row window: jsdom
// has no layout, so "which columns are visible now" cannot be tested through real scrolling.
// WHY. The cost of a re-render is linear in the number of CELLS, about 0.4 ms each. The row window limits one factor;
// in a wide table (dozens of columns, of which a third fits the screen) the other one makes every scroll step render
// several times more cells than are visible.
// WHAT IT DOES. Columns outside the visible area are replaced by TWO SPACERS, left and right, each as wide as
// everything it replaced. The table width and the scrollbar position do not change by a pixel.
// WHAT IT COSTS: spacers are real columns in the markup and assistive technology sees them, so they get explicit
// labels ("columns to the left", "columns to the right") instead of empty headers. The browser's search (Ctrl+F) does
// not find columns that are not drawn, just as with rows.

/** Spacer ids. The prefix can never occur in a real column of a consumer. */
export const CTB_COLUMN_SPACER_LEFT = '__ctb-columns-left';
export const CTB_COLUMN_SPACER_RIGHT = '__ctb-columns-right';

export interface CtbColumnWindow {
  /** Index of the first and last SHOWN column after the frozen ones, inclusive. */
  readonly first: number;
  readonly last: number;
  /** How many pixels are replaced by the left and right spacers. */
  readonly before: number;
  readonly after: number;
}

/**
 * Parse a declared width into pixels. `null` — the width is not in pixels (`auto`, `minmax(...)`, `1fr`).
 * Column virtualisation must KNOW the widths: the position of a column is the sum of the previous ones. A guess would
 * silently shift every column to the right.
 */
export function ctbColumnWidthPx(width: string | undefined): number | null {
  if (width === undefined) return null;
  const m = /^\s*(\d+(?:\.\d+)?)px\s*$/.exec(width);
  return m === null ? null : Number(m[1]);
}

/**
 * Compute the column window.
 * `widths` — widths of ALL columns in order, including the frozen ones; `frozen` — how many leading columns are frozen
 * (they are never virtualised: they are always on the screen). A `null` among the widths means "cannot be computed":
 * no window is built and all columns are drawn.
 * Columns do not need as much overscan as rows: they are wider and fewer, and one extra on each side covers smooth
 * scrolling and subpixel rounding.
 */
export function ctbColumnWindow(
  widths: readonly (number | null)[],
  frozen: number,
  scrollLeft: number,
  clientWidth: number,
): CtbColumnWindow | null {
  if (widths.some((w) => w === null)) return null;
  const px = widths as readonly number[];
  const start = Math.max(0, Math.min(frozen, px.length));
  if (start >= px.length) return null;
  // The visible width is not measured yet (first frame, hidden tab) — no window: everything is drawn rather than an
  // invented part.
  if (clientWidth <= 0) return null;

  // Frozen columns cover the left edge of the visible area: nothing has to be read under them.
  const frozenWidth = px.slice(0, start).reduce((a, b) => a + b, 0);
  const viewStart = scrollLeft + frozenWidth;
  const viewEnd = scrollLeft + clientWidth;

  let first = start;
  let last = px.length - 1;
  let offset = frozenWidth;
  let before = 0;
  let after = 0;

  // Left: everything that ends before the visible area starts.
  for (let i = start; i < px.length; i += 1) {
    if (offset + px[i] > viewStart) {
      first = i;
      break;
    }
    offset += px[i];
    before += px[i];
    first = i + 1;
  }
  // One spare column on the left, so that the edge is not exposed during smooth scrolling.
  if (first > start) {
    first -= 1;
    before -= px[first];
  }

  // Right: everything that starts after the visible area ends.
  let cursor = frozenWidth + before;
  for (let i = first; i < px.length; i += 1) {
    if (cursor > viewEnd) {
      last = i - 1;
      after = px.slice(i).reduce((a, b) => a + b, 0);
      break;
    }
    cursor += px[i];
    last = i;
  }
  // And one spare column on the right.
  if (last < px.length - 1) {
    last += 1;
    after -= px[last];
  }

  return { first, last, before: Math.max(0, before), after: Math.max(0, after) };
}

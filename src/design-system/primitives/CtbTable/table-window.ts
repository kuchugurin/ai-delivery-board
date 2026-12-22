// CtbTable - arithmetic of the ROW WINDOW. Pure, without DOM or React, because it cannot be tested otherwise: jsdom
// has no layout, and `clientHeight` is always zero there.
// THESE ARE NOT PAGES. A page is the user's decision ("show the next hundred") and a break in the list. Here the list
// is one and continuous: it is just not drawn in full, and scrolling stops at nothing. The primitive still has no
// pagination.
// WHY. Any re-render makes React Aria rebuild the whole collection, and the cost is linear, about 0.4 ms per cell: 60
// rows × 27 columns take ~0.7 s, 511 rows × 27 columns take ~21 s.
// THE WINDOW MOVES. Only adding rows on scroll would be a delay, not virtualisation: having reached the bottom, the
// user would have every row in the DOM for good, and every next re-render would cost the full price. Rows above the
// visible area are removed just as rows below it are not drawn, so the number of rows in the DOM has an upper bound
// that does not depend on the total.

import { tokens } from '../../foundations/tokens/generated/tokens';

/**
 * THE ROW HEIGHT IS FIXED. Virtualisation is impossible without it: to know which rows are visible and how far to
 * shift the rest, the height of each must be known, and the height of a row not drawn yet cannot be.
 * The price: a row does not stretch for long text. That matches the rule "one row - one line": long values are cut
 * with an ellipsis and the full value is in the tooltip.
 * The number lives in the `component.table.row-height` token; here it is READ, not set again - otherwise the row
 * height would have two sources.
 */
export const CTB_TABLE_ROW_HEIGHT_TOKEN = 'component-table-row-height';

/**
 * Row height as a number - the same token, read once. With two sources the CSS would draw one height, the window
 * arithmetic would use another, and the rows would drift.
 */
export const CTB_TABLE_ROW_HEIGHT = parseFloat(tokens[CTB_TABLE_ROW_HEIGHT_TOKEN] ?? '') || 36;

/**
 * A FIXED HEIGHT IS THE PRICE OF VIRTUALISATION, PAID ONLY BY THOSE WHO NEED IT.
 * Some registers have two- or three-line cells (a quiet second line under the value), and a common 36px height would
 * cut the second line in half. So virtualisation is switched on EXPLICITLY, by declaring a row height, and not implied
 * by `windowRows`. It is for a register with hundreds of rows in one continuous list; a paginated one has nothing to
 * gain from it.
 */


/**
 * Register portion - ONE number for the whole platform. Sixty rows: certainly more than any screen (so the window
 * never looks like a fragment) and well below the volume where a re-render becomes noticeable. A consumer may pass its
 * own number if it has a reason.
 */
export const CTB_REGISTER_WINDOW_ROWS = 60;

/** What is visible in the scroll element. Exactly three numbers: the window needs no more. */
export interface CtbTableWindowMetrics {
  readonly scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
}

/** Which rows to draw: where to start and how many to take. */
export interface CtbTableRowWindow {
  readonly first: number;
  readonly count: number;
}

/**
 * OVERSCAN - how many rows are drawn beyond the visible ones, so that scrolling does not expose emptiness. Scrolling
 * goes frame by frame and a re-render is not instant: without a reserve a fast move shows an empty strip until the new
 * rows are drawn.
 */
const OVERSCAN = 20;

/**
 * WINDOW STEP - the window moves in BLOCKS, not row by row, which keeps scrolling smooth.
 * Every recalculation of the window is a full rebuild of the React Aria collection; row by row, scrolling one screen
 * would re-render the table a couple of dozen times. While scrolling stays inside a block the window does not change,
 * and the overscan (`OVERSCAN`) keeps those rows already drawn.
 * A bigger buffer is not a substitute: the cost is linear in the number of CELLS, so it makes each jerk LONGER, not
 * rarer. The step makes them rarer, and fewer columns in the window (see column virtualisation) make them cheaper.
 */
const STEP = 40;

/**
 * Compute the moving row window.
 * `rowHeight` comes FROM OUTSIDE, from the token: the module reads neither the DOM nor styles. Zero or a negative
 * height means "draw everything": jsdom and any first frame before layout behave like that, and pretending to know the
 * geometry there would silently make the list look empty.
 * `page` is the minimum window size. It keeps the first render meaningful while the visible height is not measured yet
 * (a table in a dialog or on a hidden tab is mounted before it is shown).
 */
export function ctbTableRowWindow(
  total: number,
  page: number,
  rowHeight: number,
  metrics: CtbTableWindowMetrics,
): CtbTableRowWindow {
  if (total <= 0) return { first: 0, count: 0 };
  if (rowHeight <= 0) return { first: 0, count: total };

  // THE AREA HEIGHT IS NOT MEASURED - draw exactly one portion. Not zero (the list would look empty) and not "portion
  // plus overscan": overscan makes sense only next to a known visible height.
  if (metrics.clientHeight <= 0) return { first: 0, count: Math.min(total, page) };

  const visible = Math.ceil(metrics.clientHeight / rowHeight);
  const count = Math.min(total, Math.max(page, visible + OVERSCAN * 2));
  // The window start SNAPS TO A BLOCK: while scrolling stays inside a step, the window does not change and the table
  // is not re-rendered. The overscan keeps those rows drawn, so no emptiness is seen.
  const scrolled = Math.max(0, Math.floor(metrics.scrollTop / rowHeight) - OVERSCAN);
  const anchored = Math.floor(scrolled / STEP) * STEP;
  // The window stops at the end of the set instead of sliding past it: otherwise at the bottom it would show fewer
  // rows than fit the screen, with an empty strip under the last one.
  const first = Math.max(0, Math.min(anchored, total - count));
  return { first, count };
}

/** How much space the rows BEFORE and AFTER the window take - this keeps the scrollbar length right. */
export function ctbTableRowSpacers(
  total: number,
  window: CtbTableRowWindow,
  rowHeight: number,
): { readonly before: number; readonly after: number } {
  if (rowHeight <= 0) return { before: 0, after: 0 };
  const before = window.first * rowHeight;
  const after = Math.max(0, total - window.first - window.count) * rowHeight;
  return { before, after };
}

/**
 * Signature of the row SET: when it changes, the window returns to the start.
 * The row array is rebuilt on every render, so it cannot be compared by reference - the window would reset every time.
 * The length and three reference rows are taken: both ends and the middle.
 * THIS IS A HINT, NOT A PROOF. Two different sets of the same length with the same ends and middle give one signature,
 * and the window is not reset. That failure is harmless, while comparing whole sets would walk hundreds of rows on
 * every render for a decision about the window position only.
 */
export function ctbTableRowsSignature(rows: readonly { readonly id: string }[]): string {
  if (rows.length === 0) return '0';
  const middle = rows[Math.floor((rows.length - 1) / 2)].id;
  return `${rows.length}|${rows[0].id}|${middle}|${rows[rows.length - 1].id}`;
}

// CtbTable — arithmetic of the CELL CURSOR: selecting a rectangle of cells, as in Excel.
// PURE, without DOM or React: everything here is integer geometry (where the anchor is, where the focus is, which
// cells are inside, which edges to draw), and testing it through a rendered table would test React Aria instead of
// this logic. Work with elements lives in `CtbTable.tsx`.
// WHY INDEXES, NOT IDS. A selection is a RECTANGLE, and a rectangle exists only in a coordinate system: "from the
// third row to the seventh" makes sense, "from row A to row K" does not until the order is known. Ids appear at the
// exit, when the rectangle has to be named to the consumer.
// ANCHOR AND FOCUS ARE TWO DIFFERENT POINTS, which is what makes a drag different from a click. The anchor is where it
// started, the focus is where it was dragged to. Extending (Shift) moves ONLY the focus, a normal move moves both.

/** A cell in GRID coordinates: row number and column number, both from zero. */
export interface CtbCellPoint {
  readonly row: number;
  readonly column: number;
}

/** The grid cursor: where the drag started and where it got to. The selection is the rectangle between them. */
export interface CtbCellCursor {
  readonly anchor: CtbCellPoint;
  readonly focus: CtbCellPoint;
}

/** The selection rectangle, bounds INCLUSIVE. */
export interface CtbCellRect {
  readonly top: number;
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
}

/** Grid size; the cursor stops at its edges. */
export interface CtbGridBounds {
  readonly rows: number;
  readonly columns: number;
}

/** Which edges of the cell lie on the border of the rectangle. They draw ONE frame around the range. */
export interface CtbCellEdges {
  readonly top: boolean;
  readonly right: boolean;
  readonly bottom: boolean;
  readonly left: boolean;
}

const clamp = (value: number, max: number): number => Math.max(0, Math.min(value, max));

/** Clamp a point to the grid. `null` — there is no grid and nowhere for the cursor to stand. */
export function ctbClampPoint(point: CtbCellPoint, bounds: CtbGridBounds): CtbCellPoint | null {
  if (bounds.rows <= 0 || bounds.columns <= 0) return null;
  return { row: clamp(point.row, bounds.rows - 1), column: clamp(point.column, bounds.columns - 1) };
}

/**
 * Clamp the whole cursor to the grid. The row set changes under the cursor (filtering, loading, the row window), and a
 * selection left outside would report ids of rows that no longer exist.
 */
export function ctbClampCursor(cursor: CtbCellCursor, bounds: CtbGridBounds): CtbCellCursor | null {
  const anchor = ctbClampPoint(cursor.anchor, bounds);
  const focus = ctbClampPoint(cursor.focus, bounds);
  if (anchor === null || focus === null) return null;
  return { anchor, focus };
}

/** The rectangle between anchor and focus, whichever way it was dragged. */
export function ctbCellRect(cursor: CtbCellCursor): CtbCellRect {
  return {
    top: Math.min(cursor.anchor.row, cursor.focus.row),
    bottom: Math.max(cursor.anchor.row, cursor.focus.row),
    left: Math.min(cursor.anchor.column, cursor.focus.column),
    right: Math.max(cursor.anchor.column, cursor.focus.column),
  };
}

export function ctbCellRectContains(rect: CtbCellRect, row: number, column: number): boolean {
  return row >= rect.top && row <= rect.bottom && column >= rect.left && column <= rect.right;
}

/** How many cells are in the rectangle. Computed, not walked: a range can hold thousands of cells. */
export function ctbCellRectSize(rect: CtbCellRect): number {
  return (rect.bottom - rect.top + 1) * (rect.right - rect.left + 1);
}

/**
 * Edges of the cell on the border of the rectangle.
 * The frame is drawn AROUND THE PERIMETER, not around each cell: cells outlined one by one turn a selection into a
 * mesh that no longer reads as one range. A cell outside the rectangle has no edges.
 */
export function ctbCellEdges(rect: CtbCellRect, row: number, column: number): CtbCellEdges {
  if (!ctbCellRectContains(rect, row, column)) {
    return { top: false, right: false, bottom: false, left: false };
  }
  return {
    top: row === rect.top,
    right: column === rect.right,
    bottom: row === rect.bottom,
    left: column === rect.left,
  };
}

/** The edges as one string — this is how they go into an attribute and are read by the `~=` selector. */
export function ctbCellEdgeToken(edges: CtbCellEdges): string {
  return [
    edges.top ? 'top' : '',
    edges.right ? 'right' : '',
    edges.bottom ? 'bottom' : '',
    edges.left ? 'left' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * Keys that move the cell cursor. Everything else leaves it alone and goes to the table.
 * `Enter` and `Tab` are NOT here on purpose: in Excel they finish an input and move on, so they belong to entering a
 * value, not to selection.
 */
export const CTB_CELL_CURSOR_KEYS: readonly string[] = [
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
];

/**
 * Where the cursor goes on a key press. `null` — not our key, the table handles it itself.
 * `extend` (Shift is pressed) moves ONLY the focus: the anchor stays where it started and the range grows from it.
 * Without Shift both points move and the selection becomes one cell again.
 * Reaching the edge does NOT wrap to the next row, as in Excel: "right of the last column" is the edge, not the start
 * of the next record.
 */
export function ctbCellCursorAfterKey(
  cursor: CtbCellCursor,
  key: string,
  extend: boolean,
  bounds: CtbGridBounds,
): CtbCellCursor | null {
  if (bounds.rows <= 0 || bounds.columns <= 0) return null;
  const from = cursor.focus;
  let next: CtbCellPoint;
  switch (key) {
    case 'ArrowUp':
      next = { row: from.row - 1, column: from.column };
      break;
    case 'ArrowDown':
      next = { row: from.row + 1, column: from.column };
      break;
    case 'ArrowLeft':
      next = { row: from.row, column: from.column - 1 };
      break;
    case 'ArrowRight':
      next = { row: from.row, column: from.column + 1 };
      break;
    // Home / End go to the ends of the ROW, as in Excel: in a table with dozens of columns this is the only way to get
    // there without holding an arrow key.
    case 'Home':
      next = { row: from.row, column: 0 };
      break;
    case 'End':
      next = { row: from.row, column: bounds.columns - 1 };
      break;
    default:
      return null;
  }
  const focus = ctbClampPoint(next, bounds);
  if (focus === null) return null;
  const anchor = extend ? ctbClampPoint(cursor.anchor, bounds) : focus;
  if (anchor === null) return null;
  // The cursor is AT THE EDGE — no move. Returning "the same" is not allowed: the consumer would take it for a
  // selection change and report it again on every repeat of a held arrow key.
  if (anchor.row === cursor.anchor.row && anchor.column === cursor.anchor.column
    && focus.row === cursor.focus.row && focus.column === cursor.focus.column) {
    return null;
  }
  return { anchor, focus };
}

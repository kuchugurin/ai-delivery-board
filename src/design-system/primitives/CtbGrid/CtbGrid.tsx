// CtbGrid - CANDIDATE primitive. A DENSE GRID for spreadsheet-like surfaces.
// WHY IT IS SEPARATE FROM `CtbTable`. In `CtbTable` any change makes React Aria rebuild the whole collection, about
// 0.4 ms per cell. Row and column virtualisation reduces the number of cells but does not make scrolling of a large
// sheet smooth. Here the markup, accessibility, tokens and CSS modules STAY; only the React Aria collection builder
// goes. Rendering becomes a plain loop over the visible rows and columns, which React reconciles in a few
// milliseconds.
// THE BORDER BETWEEN THE TWO:
// `CtbTable` - a REGISTER. Dozens of rows per page, rich cells, height by content, sorting, row selection.
// `CtbGrid` - a SHEET. Thousands of cells in one continuous list, fixed geometry known in advance, keyboard and range
// selection.
// The test: if there can be more rows than a register page and all of them are equally tall, it is a grid. If a cell
// may grow with its content, it is a register.
// COLUMNS ARE CONTROLLED FROM THE HEADER: a column is HIDDEN from it, its edge is DRAGGED for the width, and the group
// strip above it collapses a whole group, like Excel's outline.
// ALL THREE STATES LIVE IN THE CONSUMER: hidden columns, widths and collapsed groups are a view of the workplace. The
// grid DRAWS them and REPORTS the intent; the consumer decides. Otherwise the same state would live in two places and
// drift apart.
// NOT HERE: business adapters, pagination, zebra, card frames, colours of its own.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { t } from '../../../i18n';
import { CtbIcon } from '../CtbIcon';
import {
  CTB_CELL_CURSOR_KEYS,
  ctbCellCursorAfterKey,
  ctbCellEdgeToken,
  ctbCellEdges,
  ctbCellRect,
  ctbClampCursor,
} from '../CtbTable/table-cell-selection';
import type { CtbCellCursor, CtbCellPoint, CtbCellRect } from '../CtbTable/table-cell-selection';
import { ctbCellHoldsControl } from '../CtbTable/table-cell-control';
import { CTB_TABLE_ROW_HEIGHT } from '../CtbTable/table-window';
import type { CtbTableCellRange } from '../CtbTable';
import styles from './CtbGrid.module.css';

/**
 * A grid column. The width is a NUMBER OF PIXELS, not a CSS string: the grid adds widths up to know where each column
 * stands and which are visible. `auto` cannot be added up.
 */
export interface CtbGridColumn {
  readonly id: string;
  readonly label: string;
  readonly width: number;
  readonly align?: 'start' | 'end';
  /** The column that carries the record name: the only one with emphasis. */
  readonly isRowHeader?: boolean;
  /** The label stays accessible but is not drawn - for icon and service columns. */
  readonly labelHidden?: boolean;
  /** A quiet number under the name: how many records the column counts. A count of facts, not an assessment. */
  readonly count?: ReactNode;
  /**
   * THE COLUMN'S CANONICAL "(i)" - the same `CtbFieldInfo` as for a field, in the same place: next to the label. The
   * column header is the label of the values under it, so the explanation lives here, not in a footnote or a cell
   * tooltip, which has to be found first.
   */
  readonly info?: ReactNode;
  /**
   * The column group this column belongs to (`id` from `columnGroups`). Columns of one group stand next to each other.
   */
  readonly groupId?: string;
  /**
   * THE COLUMN IS SORTABLE - a handle appears in its header.
   * A HANDLE, NOT A CLICK ON THE HEADER: a double click on the header already HIDES the column. With sorting on a
   * single click every hiding would go through two re-orderings of rows. A separate handle keeps the gestures apart by
   * PLACE, not by time, and does not have to wait for a second click. Excel does the same.
   */
  readonly allowsSorting?: boolean;
  /**
   * THE COLUMN STAYS WHEN ITS GROUP IS COLLAPSED (a total, a row name). The grid uses it to draw the BRACKET exactly
   * over what will disappear: a bracket that also covers the remaining columns promises to remove what is not removed.
   */
  readonly stays?: boolean;
  /**
   * THE COLUMN TAKES THE REMAINING WIDTH - at most one column should declare it.
   * Grid widths are NUMBERS (virtualisation rests on them), so there is no flexible column. When the sum of widths is
   * smaller than the window, the rest used to be an empty tail track, and row action icons ended up in the middle of
   * the row, right next to the neighbouring column. With `grows` the rest goes to the declared column, usually the
   * action strip: it is the last one and its content is right-aligned, so the icons stand at the end of the row at any
   * window width.
   * The mark is EXPLICIT, not "the last column always": the last column may hold numbers, which must not be stretched.
   * If more than one column is marked, the FIRST one takes the rest: there is no rule for splitting it.
   */
  readonly grows?: boolean;
  /**
   * THE COLUMN GIVES UP WIDTH IN A NARROW WINDOW - down to the minimum declared here and not a pixel less.
   * Without it, opening a side panel silently pushes the last columns out of the visible area. `grows` does not help:
   * it hands out the REST, and a wide table has none. This is its mirror: when the sum of widths exceeds the window,
   * the declaring columns give up the shortage IN PROPORTION to their reserve (`width - min`). A column without `min`
   * gives up nothing: numbers, dates and the action strip must not shrink - a cut number is a different number, and a
   * cut icon cannot be pressed.
   * The widths themselves are NOT rewritten: shrinking lives in the layout, like `grows`. When the window grows,
   * columns return to their widths, including those set by hand.
   */
  readonly min?: number;
  /**
   * COLUMN TONE - an opaque mark that the grid CARRIES into the markup and does not interpret. It goes into
   * `data-tone` of the header and of EVERY cell of the column, and the consumer colours by it: a column coloured
   * together with its header reads as an area, not as a strip of highlighted cells. The grid itself has no colours of
   * its own.
   */
  readonly tone?: string;
  /**
   * FILL GROUP - an opaque mark by which the grid decides WHERE the value of this cell may land. When omitted, the
   * column takes no part in a fill, neither as a source nor as a target.
   * A mark, not a meaning: the grid only knows that a value lands in columns WITH THE SAME mark. So an amount can be
   * stretched across months, while a reference to one kind of record can never land in a column of another kind.
   * The same rule keeps the fill frame honest: EXACTLY what will change is painted, and columns of another nature
   * inside the covered rectangle stay untouched and unpainted.
   */
  readonly fillGroup?: string;
}

/**
 * VALUE FILL - what the grid reports: where it is dragged from and what is covered.
 * Only geometry. What "put the value of this cell into those" means is decided by the consumer: the grid knows neither
 * the values nor whether a row accepts input.
 */
export interface CtbGridCellFill {
  /** The source cell: the value is taken from it. Also the corner of the covered rectangle. */
  readonly source: { readonly rowId: string; readonly columnId: string };
  /** Covered rows, including the source row. */
  readonly rowIds: readonly string[];
  /** Covered columns of THE SAME fill group, including the source column. Others are never here. */
  readonly columnIds: readonly string[];
}

/**
 * A column group - a whole CUT of the data (a year, a set of row attributes), not a decoration of the header. It
 * collapses as a whole.
 * WHAT DISAPPEARS ON COLLAPSE IS DECIDED BY THE CONSUMER: a collapsed year may, for example, leave its total. The grid
 * reports the press and shows the state.
 */
export interface CtbGridColumnGroup {
  readonly id: string;
  readonly label: string;
  /** The group is collapsed - some of its columns are removed by the consumer. */
  readonly collapsed?: boolean;
}

export type CtbGridRowData = { readonly id: string } & Record<string, ReactNode>;

/** What it is sorted by: column and direction. The same shape as in `CtbTable` - one sorting for the platform. */
export interface CtbGridSort {
  readonly column: string;
  readonly direction: 'ascending' | 'descending';
}

/**
 * ROW BLOCK - the vertical twin of a column group, with THE SAME language. The strip above the header answers "how far
 * does the group go and what will disappear"; for rows the same is done by a GUTTER on the left with the same "−/＋"
 * box and the same bracket, only turned.
 * THE BOUNDS ARE ROW INDEXES, not ids. A block is a SEGMENT of the list, and a segment exists only where the order is
 * known; range selection is counted in indexes for the same reason.
 */
export interface CtbGridRowGroup {
  readonly id: string;
  readonly label: string;
  /** Nesting depth, from zero. Defines how far from the gutter edge the bracket is drawn. */
  readonly level: number;
  /**
   * The head row: the box stands on it, and it STAYS on collapse - otherwise there would be nothing to expand with.
   */
  readonly headRow: number;
  /**
   * First and last rows of WHAT WILL DISAPPEAR, inclusive. The block subtotal is NOT included: it stays on the screen
   * with the collapsed block.
   * `from > to` - nothing to remove (the block is already collapsed): no bracket, only "＋". A collapsed column group
   * behaves the same way.
   */
  readonly from: number;
  readonly to: number;
  readonly collapsed?: boolean;
}

export interface CtbGridProps {
  /**
   * ALL columns of the set, including the hidden ones: hiding is a view, and without the column in this list the grid
   * could not show the seam and bring it back.
   */
  readonly columns: readonly CtbGridColumn[];
  readonly rows: readonly CtbGridRowData[];
  /**
   * Rows PINNED TO THE BOTTOM: visible wherever the list is scrolled, vertically or sideways. A total that needs
   * scrolling through hundreds of rows answers "how much in all" only to those who have already scrolled.
   * They are not part of a range selection: they are COMPUTED, and adding them to their own summands would count the
   * same amounts twice.
   * THERE MAY BE SEVERAL, because a total is not always one: amounts in two currencies have two.
   */
  readonly pinnedRows?: readonly CtbGridRowData[];
  /**
   * THE PINNED BLOCK COLLAPSES - the box stands in the GUTTER of the first pinned row. There is one collapse sign and
   * it lives in the gutter, as for row blocks; a box inside the first column would read as a part of the text. When
   * omitted, pinned rows do not collapse and their gutter is empty.
   */
  readonly pinnedGroup?: {
    readonly collapsed: boolean;
    /** What is collapsed, in words: the text goes into the button's title and accessible name. */
    readonly label: string;
    readonly onToggle: () => void;
  };
  readonly ariaLabel: string;
  /** Row height. Fixed by design: without it there is no way to know which rows are visible. */
  readonly rowHeight?: number;
  /**
   * Columns that stay in place under horizontal scrolling - BY NAME, not by count. A count ("the first three") breaks
   * on hiding: remove one, and whatever takes its place gets frozen. The leading run of VISIBLE columns named here is
   * frozen.
   */
  readonly frozenColumnIds?: readonly string[];
  /**
   * Columns PINNED TO THE RIGHT EDGE - the same freezing mechanism from the other end.
   * In a wide table the columns are virtualised, and the last one, the action strip, IS NOT RENDERED until scrolled
   * to. An action that must always be available has to stand where it is always visible. `grows` does not help here:
   * it hands out the REST of the width, and a wide table has none.
   * The columns named here are not virtualised and stick to the edge in the order declared in the set. They must not
   * overlap with `frozenColumnIds`: a column pinned to both edges would be two places for one cell.
   */
  readonly frozenEndColumnIds?: readonly string[];
  /** Column groups in order. When omitted, there is no group strip at all. */
  readonly columnGroups?: readonly CtbGridColumnGroup[];
  /** The group box was pressed. When omitted, groups do not collapse and the strip is only a label. */
  readonly onColumnGroupToggle?: (groupId: string) => void;
  /** Row blocks in order. When omitted, there is no gutter on the left and it takes no width. */
  readonly rowGroups?: readonly CtbGridRowGroup[];
  /** The block box was pressed. When omitted, there is no box and the gutter is only a drawing of the nesting. */
  readonly onRowGroupToggle?: (groupId: string) => void;
  /** Columns removed FROM THE SCREEN. The data stays in place: this is a view, not an edit. */
  readonly hiddenColumns?: readonly string[];
  /**
   * When omitted, hiding columns is not offered: the header does not react to a double click and draws no seam.
   * THE KEYBOARD WAY TO HIDE LIVES ON THE WIDTH HANDLE (`Delete`), because it is the only thing in a column that takes
   * focus. So without `onColumnWidthChange` hiding is available ONLY by mouse. A separate tab stop per column would
   * cost more than it fixes.
   */
  readonly onHiddenColumnsChange?: (hidden: readonly string[]) => void;
  /**
   * New column width after dragging the header edge; `null` - restore the original one (double click). When omitted,
   * the header edge cannot be dragged.
   */
  readonly onColumnWidthChange?: (id: string, width: number | null) => void;
  /**
   * WHAT IT IS SORTED BY NOW. The grid DOES NOT SORT ITSELF: it shows the state and reports a press.
   * The row order belongs to the surface: the default may be a priority made of several rules or a time order. A grid
   * sorting by itself would compare rendered cells, i.e. labels, and put statuses in alphabetical order.
   */
  readonly sortDescriptor?: CtbGridSort | null;
  /** The sort handle was pressed. When omitted, no column has a handle. */
  readonly onSortChange?: (sort: CtbGridSort) => void;
  /** The selected record. Row selection and cell selection are different questions to one grid. */
  readonly selectedId?: string | null;
  readonly onSelect?: (id: string) => void;
  /** Selecting a rectangle of cells: mouse, Shift+click, Shift+arrows. */
  readonly cellSelection?: boolean;
  /**
   * WHETHER A ROW TAKES PART IN SELECTION. When omitted, all do.
   * Needed where COMPUTED rows stand among the rows of the list: a block head or a subtotal. An outlined cell looks
   * like a place for input, and there is nothing to enter into a computed one. The same rule keeps pinned total rows
   * out of the selection. The frame gets gaps exactly where the sum does.
   */
  readonly rowSelectable?: (row: CtbGridRowData) => boolean;
  readonly onCellSelectionChange?: (range: CtbTableCellRange | null) => void;
  /**
   * THE FILL IS FINISHED - put the value of the source cell into the covered ones. When omitted, there is no such
   * gesture, and Ctrl+click stays an ordinary selection.
   * The gesture is Ctrl + left mouse button and uses THE SAME cell cursor as selection: there is no second frame with
   * other rules on one screen.
   */
  readonly onCellFill?: (fill: CtbGridCellFill) => void;
  /**
   * FILL PROGRESS - on every change of what is covered; `null` - the gesture ended or was cancelled.
   * It exists so that the amount of change is shown BEFORE the button is released. The grid rebuilds nothing: the
   * message goes out to one small listener, not to hundreds of rows.
   */
  readonly onCellFillPreview?: (fill: CtbGridCellFill | null) => void;
  /** Stable row attributes - for automation and tests. The grid does not read them. */
  /**
   * HEIGHT BY CONTENT - the grid stands IN THE FLOW and has no vertical scrolling of its own. For a short summary or a
   * list in a panel, placed among other content under COMMON scrolling, so that no second table primitive is needed
   * for it.
   * In this mode ALL rows are drawn: a dozen rows need no virtualisation, and the height is the true sum of the rows.
   * Do not use it for a register with hundreds of rows: the page gets long and scrolling gets slow.
   */
  readonly autoHeight?: boolean;
  readonly rowAttributes?: (row: CtbGridRowData) => Record<string, string> | undefined;
  readonly emptyContent?: ReactNode;
  readonly className?: string;
}

/** How many rows are drawn beyond the visible ones on each side, so that scrolling does not expose emptiness. */
const OVERSCAN_ROWS = 12;
/** Row window step: while scrolling stays inside a block, the set of drawn rows does not change. */
const STEP_ROWS = 20;
/** Spare columns on each side - they are wider and fewer than rows, so a few are enough. */
const OVERSCAN_COLUMNS = 2;
/** A column does not get narrower than this: below it stops being a column and becomes a strip. */
const MIN_COLUMN_WIDTH = 48;
/** Offset between nesting levels in the gutter: the bracket of a nested block is shifted by it. */
const ROW_GROUP_STEP = 14;
/**
 * Side of the "−/＋" box in the gutter. The gutter width is computed from it too.
 * MUST MATCH `--size-icon-md`, which draws the box: the gutter width is computed here in pixels, and a CSS token
 * cannot be read while rendering.
 */
const ROW_GROUP_BOX = 16;
/** The bracket is drawn through the CENTRE of the box: a line beside it reads as a separate drawing. */
const ROW_GROUP_LINE = Math.floor(ROW_GROUP_BOX / 2);
/** Keyboard step for the column width. */
const WIDTH_STEP = 16;

/**
 * MARK THE CELLS - by selection or by fill.
 * ONE function for both places where the grid paints: during a gesture and after every commit (scrolling changes the
 * set of drawn rows, and the attributes leave with the old nodes).
 * `fill` - indexes of the columns the value will land in. When not `null`, the FILL is painted: only these columns,
 * with no frame around the perimeter. A perimeter would lie here: columns of another nature inside the rectangle do
 * not change.
 */
function paintCells(
  root: HTMLElement,
  rect: CtbCellRect | null,
  anchor: CtbCellPoint | null,
  fill: ReadonlySet<number> | null,
): void {
  const cells = root.querySelectorAll<HTMLElement>('[data-ctb-cell]');
  for (const cell of cells) {
    const row = Number(cell.dataset.ctbRow);
    const column = Number(cell.dataset.ctbColumn);
    const inside =
      rect !== null
      && row >= rect.top
      && row <= rect.bottom
      && (fill === null ? column >= rect.left && column <= rect.right : fill.has(column));
    if (!inside) {
      cell.removeAttribute('data-ctb-cell-in-range');
      cell.removeAttribute('data-ctb-cell-edge');
      cell.removeAttribute('data-ctb-cell-anchor');
      cell.removeAttribute('data-ctb-cell-fill');
      cell.removeAttribute('data-ctb-cell-fill-source');
      continue;
    }
    if (fill !== null) {
      cell.removeAttribute('data-ctb-cell-in-range');
      cell.removeAttribute('data-ctb-cell-edge');
      cell.removeAttribute('data-ctb-cell-anchor');
      cell.setAttribute('data-ctb-cell-fill', '');
      if (anchor !== null && anchor.row === row && anchor.column === column) {
        cell.setAttribute('data-ctb-cell-fill-source', '');
      } else {
        cell.removeAttribute('data-ctb-cell-fill-source');
      }
      continue;
    }
    cell.removeAttribute('data-ctb-cell-fill');
    cell.removeAttribute('data-ctb-cell-fill-source');
    cell.setAttribute('data-ctb-cell-in-range', '');
    const edges = ctbCellEdgeToken(ctbCellEdges(rect, row, column));
    if (edges === '') cell.removeAttribute('data-ctb-cell-edge');
    else cell.setAttribute('data-ctb-cell-edge', edges);
    if (anchor !== null && anchor.row === row && anchor.column === column) {
      cell.setAttribute('data-ctb-cell-anchor', '');
    } else {
      cell.removeAttribute('data-ctb-cell-anchor');
    }
  }
}

interface Viewport {
  readonly scrollTop: number;
  readonly scrollLeft: number;
  readonly clientHeight: number;
  readonly clientWidth: number;
}

const EMPTY_VIEWPORT: Viewport = { scrollTop: 0, scrollLeft: 0, clientHeight: 0, clientWidth: 0 };

/**
 * Accumulated left edges of the columns: `offsets[i]` is where the i-th one starts. The last element is the full
 * width.
 */
function columnOffsets(columns: readonly CtbGridColumn[]): number[] {
  const offsets = [0];
  for (const column of columns) offsets.push(offsets[offsets.length - 1] + column.width);
  return offsets;
}

/**
 * THE WIDTH SHORTAGE IS SPREAD OVER THE COLUMNS THAT DECLARED A MINIMUM (`min`) - the mirror of `grows`.
 * In proportion to the RESERVE (`width - min`), not equally: with equal shares a column with a small reserve would hit
 * its minimum and return the shortage, while a column with a large one would stay wider than needed.
 * The rounding remainder goes to the LAST column with an open reserve. Otherwise the sum of widths differs from the
 * window by two or three pixels and the table gets exactly the scrollbar this is meant to remove.
 */
function shrinkToMinimums(
  columns: readonly CtbGridColumn[],
  deficit: number,
): readonly CtbGridColumn[] {
  const room = columns.map((c) => (typeof c.min === 'number' ? Math.max(0, c.width - c.min) : 0));
  const total = room.reduce((sum, r) => sum + r, 0);
  if (total === 0 || deficit <= 0) return columns;

  /* SHRINKING MAKES SENSE ONLY WHEN IT REMOVES THE SCROLLBAR COMPLETELY. With a very wide set, shrinking everything to
     its minimum would give narrow unreadable columns AND THE SAME scrollbar. Such a grid stays as it is: its problem
     is the number of columns, solved by collapsing them. */
  if (total < deficit) return columns;

  const take = Math.min(deficit, total);
  const shares = room.map((r) => (r === 0 ? 0 : Math.min(r, Math.floor((r / total) * take))));
  let left = take - shares.reduce((sum, s) => sum + s, 0);
  for (let i = shares.length - 1; i >= 0 && left > 0; i -= 1) {
    const spare = room[i] - shares[i];
    const extra = Math.min(spare, left);
    shares[i] += extra;
    left -= extra;
  }
  return columns.map((c, i) => (shares[i] === 0 ? c : { ...c, width: c.width - shares[i] }));
}

/**
 * CELL TEXT IS CUT WITH AN ELLIPSIS, NOT ACROSS A GLYPH.
 * A cell is a flex container (alignment and edit controls) and declares `text-overflow: ellipsis`. But that does not
 * work on a BARE TEXT NODE: text inside flex becomes an anonymous element, which cannot be styled, so the value ends
 * mid-word with nothing to show that it was cut.
 * ONLY a string or a number is wrapped: an element passed by the caller (an icon, a badge, a button) stays as it is -
 * a second clipping layer on top would cut the button.
 */
function cellBody(content: ReactNode): ReactNode {
  return typeof content === 'string' || typeof content === 'number' ? (
    <span className={styles.cellText}>{content}</span>
  ) : (
    content
  );
}

/** Which rows to draw. The start snaps to the step - otherwise there is a re-render for every row passed. */
function rowRange(total: number, rowHeight: number, view: Viewport): { first: number; last: number } {
  if (total === 0) return { first: 0, last: -1 };
  if (view.clientHeight <= 0) return { first: 0, last: Math.min(total, OVERSCAN_ROWS * 2) - 1 };
  const visible = Math.ceil(view.clientHeight / rowHeight);
  const raw = Math.max(0, Math.floor(view.scrollTop / rowHeight) - OVERSCAN_ROWS);
  const first = Math.min(Math.floor(raw / STEP_ROWS) * STEP_ROWS, Math.max(0, total - 1));
  const last = Math.min(total - 1, first + visible + OVERSCAN_ROWS * 2);
  return { first, last };
}

/**
 * Which columns to draw. Frozen ones are not virtualised: they are always on the screen.
 * `count` - the bound of the VIRTUALISED part: columns pinned to the right edge lie after it and are always drawn,
 * like the frozen ones on the left. Counted together with the others, they would drop out of the window.
 */
function columnRange(
  offsets: readonly number[],
  frozen: number,
  count: number,
  view: Viewport,
): { first: number; last: number } {
  if (count <= frozen) return { first: frozen, last: frozen - 1 };
  if (view.clientWidth <= 0) return { first: frozen, last: count - 1 };
  const frozenWidth = offsets[Math.min(frozen, count)];
  const from = view.scrollLeft + frozenWidth;
  const to = view.scrollLeft + view.clientWidth;
  let first = frozen;
  let last = count - 1;
  for (let i = frozen; i < count; i += 1) {
    if (offsets[i + 1] > from) { first = i; break; }
    first = i + 1;
  }
  for (let i = first; i < count; i += 1) {
    last = i;
    if (offsets[i] > to) break;
  }
  return {
    first: Math.max(frozen, first - OVERSCAN_COLUMNS),
    last: Math.min(count - 1, last + OVERSCAN_COLUMNS),
  };
}

/** A grid track: either a column in its place or a spacer instead of an invisible part. */
interface GridTrack {
  readonly key: string;
  readonly width: number;
  /** `null` - a spacer: it holds the width and announces nothing. */
  readonly column: CtbGridColumn | null;
  /** Place of the column among the VISIBLE ones: `aria-colindex` and selection coordinates are counted by it. */
  readonly index: number;
}

/** Group strip: neighbouring tracks of one group merge into one box. */
interface GridBand {
  readonly key: string;
  readonly span: number;
  readonly group: CtbGridColumnGroup | null;
  readonly index: number;
  /** The box stands over frozen columns and so does not leave with the canvas. */
  readonly frozen: boolean;
  /** The same at the other edge: the box stands over columns pinned to the right edge. */
  readonly frozenEnd: boolean;
  /**
   * The box that names the group. A continuation (behind the freeze border or a spacer) carries only the bracket: a
   * label repeated twice reads as two different groups.
   */
  readonly lead: boolean;
  /**
   * Bracket insets inside the box, in pixels: it is drawn ONLY over what disappears on collapse. `null` - nothing to
   * draw: all columns in this part of the group stay (or the group is already collapsed).
   */
  readonly bracket: { readonly start: number; readonly end: number } | null;
}

/**
 * A GROUP BOX DOES NOT CROSS THE FREEZE BORDER. Frozen columns stay on the screen and the label over them must stay
 * too: otherwise scrolling right takes the group label away while its columns remain under someone else's header.
 */
function bandCells(
  tracks: readonly GridTrack[],
  groups: ReadonlyMap<string, CtbGridColumnGroup>,
  frozen: number,
  endStart: number,
): GridBand[] {
  const band: GridBand[] = [];
  /** Tracks of each box - they show which part of it disappears on collapse. */
  const widths = new Map<number, GridTrack[]>();
  for (const track of tracks) {
    const group = track.column?.groupId === undefined ? null : groups.get(track.column.groupId) ?? null;
    const isFrozen = track.column !== null && track.index < frozen;
    const isFrozenEnd = track.column !== null && track.index >= endStart;
    const last = band[band.length - 1];
    if (
      last !== undefined
      && last.group !== null
      && last.group === group
      && last.frozen === isFrozen
      && last.frozenEnd === isFrozenEnd
    ) {
      band[band.length - 1] = { ...last, span: last.span + 1 };
      widths.get(band.length - 1)?.push(track);
      continue;
    }
    band.push({
      key: `${group?.id ?? 'gap'}:${track.key}`,
      span: 1,
      group,
      index: track.index,
      frozen: isFrozen,
      frozenEnd: isFrozenEnd,
      lead: false,
      bracket: null,
    });
    widths.set(band.length - 1, [track]);
  }
  /* THE BRACKET IS DRAWN OVER WHAT WILL DISAPPEAR. Leading and trailing columns that stay on collapse are subtracted:
     a bracket over a remaining column promises to remove what is not removed. A collapsed group has nothing left to
     remove, so there is no bracket and "＋" stands alone. */
  const boxes = band.map((box, i) => {
    const tracks = widths.get(i) ?? [];
    if (box.group === null) return box;
    let start = 0;
    let end = 0;
    let from = 0;
    let to = tracks.length - 1;
    while (from <= to && tracks[from].column?.stays === true) { start += tracks[from].width; from += 1; }
    while (to >= from && tracks[to].column?.stays === true) { end += tracks[to].width; to -= 1; }
    return { ...box, bracket: from > to ? null : { start, end } };
  });

  /* THE GROUP IS NAMED BY THE BOX THAT HAS THE BRACKET, not by the first one. The group box is split by the freeze
     border: columns that do NOT disappear stay on the left, those that do are on the right, and the box with the label
     must stand over what they remove. A collapsed group has no bracket in either half - there the first one names it,
     otherwise there would be nowhere to press "＋". */
  const lead = new Map<string, number>();
  boxes.forEach((box, i) => {
    if (box.group === null) return;
    const current = lead.get(box.group.id);
    if (current === undefined) { lead.set(box.group.id, i); return; }
    if (boxes[current].bracket === null && box.bracket !== null) lead.set(box.group.id, i);
  });
  return boxes.map((box, i) => ({
    ...box,
    lead: box.group !== null && lead.get(box.group.id) === i,
  }));
}

export function CtbGrid({
  columns,
  rows,
  pinnedRows,
  pinnedGroup,
  ariaLabel,
  rowHeight = CTB_TABLE_ROW_HEIGHT,
  frozenColumnIds,
  frozenEndColumnIds,
  columnGroups,
  onColumnGroupToggle,
  rowGroups,
  onRowGroupToggle,
  hiddenColumns,
  onHiddenColumnsChange,
  onColumnWidthChange,
  sortDescriptor = null,
  onSortChange,
  selectedId = null,
  onSelect,
  cellSelection = false,
  rowSelectable,
  onCellSelectionChange,
  onCellFill,
  onCellFillPreview,
  autoHeight = false,
  rowAttributes,
  emptyContent,
  className,
}: CtbGridProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const guideRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<Viewport>(EMPTY_VIEWPORT);

  /* HIDDEN COLUMNS ARE REMOVED HERE, not in the consumer. The consumer passes the whole set and the list of removed
     ones - only then does the grid know WHERE the gap is and can show the seam that brings them back. */
  const hidden = new Set(hiddenColumns ?? []);
  const shown = columns.filter((c) => !hidden.has(c.id));
  /** `seams[i]` - columns hidden right before the i-th visible one; the last element is the hidden tail. */
  const seams: string[][] = Array.from({ length: shown.length + 1 }, () => []);
  let seen = 0;
  for (const column of columns) {
    if (hidden.has(column.id)) seams[seen].push(column.id);
    else seen += 1;
  }

  // The LEADING RUN of visible columns listed by name is frozen: freezing follows names, not places, so it survives
  // hiding and restoring a column.
  const frozenNames = new Set(frozenColumnIds ?? []);
  let frozen = 0;
  while (frozen < shown.length && frozenNames.has(shown[frozen].id)) frozen += 1;
  /* THE TRAILING RUN - THE SAME BY NAME FROM THE OTHER END. Counted from the end of the visible run and stops at the
     left freeze border: one column cannot be pinned to both edges, and when the lists overlap the left one wins, since
     it holds the record name. */
  const frozenEndNames = new Set(frozenEndColumnIds ?? []);
  let frozenEnd = 0;
  while (
    frozenEnd < shown.length - frozen
    && frozenEndNames.has(shown[shown.length - 1 - frozenEnd].id)
  ) frozenEnd += 1;
  /* WITH HEIGHT BY CONTENT THERE IS NO WINDOW: all rows are drawn. There is no scroll area of its own here, and a
     window computed from someone else's scrolling would show emptiness. */
  const rowsRange = autoHeight ? { first: 0, last: rows.length - 1 } : rowRange(rows.length, rowHeight, view);
  /* THE NESTING GUTTER is the leading grid track, not an overlay. An overlay would be a second source of geometry:
     rows are virtualised, move on both axes and have sticky columns, and it would have to repeat all that. As a track
     it moves with the row by itself.
     The width follows the DEEPEST block. No blocks - no gutter, and it takes no width. IT ALSO EXISTS WHEN THE PINNED
     BLOCK COLLAPSES: otherwise, once grouping is removed, there would be nowhere to draw its box and nothing to expand
     it with. */
  const gutter =
    rowGroups === undefined || rowGroups.length === 0
      ? (pinnedGroup === undefined ? 0 : ROW_GROUP_BOX + 8)
      : Math.max(...rowGroups.map((g) => g.level)) * ROW_GROUP_STEP + ROW_GROUP_BOX + 8;

  /* THE REMAINING WIDTH GOES TO THE DECLARED COLUMN (`grows`), not to an empty tail. The tail stays for grids that
     declare nothing.
     Computed BEFORE `offsets`: column virtualisation, the canvas width and freezing rest on them, and stretching a
     column later in the markup would create a second geometry that drifts from the first. */
  const naturalOffsets = columnOffsets(shown);
  const natural = naturalOffsets[naturalOffsets.length - 1];
  const available = Math.max(0, view.clientWidth - gutter);
  const slack = Math.max(0, available - natural);
  const growIndex = shown.findIndex((c) => c.grows === true);
  /* TWO SIDES OF ONE CALCULATION, BOTH BEFORE `offsets`. The rest goes to the declared column (`grows`), the shortage
     to the columns that declared a minimum (`min`). When the window gets narrower (a panel opens), columns give up
     width instead of silently leaving the visible area; none goes below its minimum, and no width is rewritten. */
  const visible = slack > 0 && growIndex >= 0
    ? shown.map((c, i) => (i === growIndex ? { ...c, width: c.width + slack } : c))
    : available > 0 && natural > available
      ? shrinkToMinimums(shown, natural - available)
      : shown;
  const offsets = columnOffsets(visible);
  const totalWidth = offsets[offsets.length - 1];
  /** The first column pinned to the right edge. When there are none, the bound equals the end of the run. */
  const endStart = visible.length - frozenEnd;
  /** Width of the part pinned to the right edge: the visible strip for everything else is narrower by it. */
  const frozenEndWidth = totalWidth - offsets[endStart];

  // The column window is computed in COLUMN coordinates: the gutter takes its share of the visible width and is not
  // part of them.
  const colsRange = columnRange(
    offsets,
    frozen,
    endStart,
    gutter === 0 ? view : { ...view, clientWidth: Math.max(0, view.clientWidth - gutter) },
  );
  const groups = new Map((columnGroups ?? []).map((g) => [g.id, g]));

  /* THE GEOMETRY IS MEASURED ON THE ONLY SCROLL AREA and stored in state AS A WHOLE. The window cannot be computed
     while rendering: only the previous frame is available there. */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const read = (): void => {
      const next: Viewport = {
        scrollTop: root.scrollTop,
        scrollLeft: root.scrollLeft,
        clientHeight: root.clientHeight,
        clientWidth: root.clientWidth,
      };
      setView((cur) =>
        cur.scrollTop === next.scrollTop
        && cur.scrollLeft === next.scrollLeft
        && cur.clientHeight === next.clientHeight
        && cur.clientWidth === next.clientWidth
          ? cur
          : next,
      );
    };
    root.addEventListener('scroll', read, { passive: true });
    const resize = new ResizeObserver(read);
    resize.observe(root);
    read();
    return () => {
      root.removeEventListener('scroll', read);
      resize.disconnect();
    };
  }, []);

  // --- cell cursor: the same pure arithmetic as in CtbTable and the same painting on the DOM ---
  /* The column geometry lives in a ref because the key handler reads it: it scrolls the cursor into view, and the
     needed row may not be drawn at all, so it has to be computed, not searched for in the markup. */
  const offsetsRef = useRef<readonly number[]>(offsets);
  const frozenRef = useRef(frozen);
  /** The bound of the part pinned on the right and its width - read by the same key handler. */
  const endStartRef = useRef(endStart);
  const frozenEndWidthRef = useRef(frozenEndWidth);
  /** The gutter width lives in a ref for the same reason as the column geometry: the key handler reads it. */
  const gutterRef = useRef(gutter);
  const cursorRef = useRef<CtbCellCursor | null>(null);
  const paintedRef = useRef<CtbCellRect | null>(null);
  const gridRef = useRef<{ rowIds: readonly string[]; columnIds: readonly string[] }>({ rowIds: [], columnIds: [] });
  const onRangeRef = useRef(onCellSelectionChange);
  /** Fill groups by the indexes of VISIBLE columns - read by the gesture handler, not by the render. */
  const fillGroupsRef = useRef<readonly (string | undefined)[]>([]);
  const onFillRef = useRef(onCellFill);
  const onFillPreviewRef = useRef(onCellFillPreview);
  /** Whether a fill is in progress and from which group. `null` - an ordinary selection. */
  const fillRef = useRef<{ source: CtbCellPoint; group: string } | null>(null);

  useEffect(() => {
    if (!cellSelection) return;
    const root = rootRef.current;
    if (!root) return;
    let dragging = false;

    /** Columns of the rectangle that accept the filled value: the same group as the source. */
    const fillColumns = (rect: CtbCellRect, group: string): Set<number> => {
      const columns = new Set<number>();
      const groups = fillGroupsRef.current;
      for (let c = rect.left; c <= rect.right; c += 1) if (groups[c] === group) columns.add(c);
      return columns;
    };

    const paint = (next: CtbCellRect | null, anchor: CtbCellPoint | null): void => {
      const fill = fillRef.current;
      paintCells(
        root,
        next,
        anchor,
        fill === null || next === null ? null : fillColumns(next, fill.group),
      );
      paintedRef.current = next;
    };

    const emit = (): void => {
      const notify = onRangeRef.current;
      if (notify === undefined) return;
      const cursor = cursorRef.current;
      if (cursor === null) { notify(null); return; }
      const rect = ctbCellRect(cursor);
      const { rowIds, columnIds } = gridRef.current;
      notify({
        rowIds: rowIds.slice(rect.top, rect.bottom + 1),
        columnIds: columnIds.slice(rect.left, rect.right + 1),
      });
    };

    const apply = (next: CtbCellCursor | null, notify: boolean): void => {
      cursorRef.current = next;
      paint(next === null ? null : ctbCellRect(next), next?.anchor ?? null);
      if (notify) emit();
    };

    const locate = (target: EventTarget | null): CtbCellPoint | null => {
      if (!(target instanceof Element)) return null;
      const cell = target.closest<HTMLElement>('[data-ctb-cell]');
      if (cell === null) return null;
      return { row: Number(cell.dataset.ctbRow), column: Number(cell.dataset.ctbColumn) };
    };

    /** What the fill covers right now, BY NAME. `null` - there is nothing to drag from. */
    const fillPayload = (): CtbGridCellFill | null => {
      const cursor = cursorRef.current;
      const fill = fillRef.current;
      if (cursor === null || fill === null) return null;
      const rect = ctbCellRect(cursor);
      const { rowIds, columnIds } = gridRef.current;
      const source = { rowId: rowIds[fill.source.row], columnId: columnIds[fill.source.column] };
      if (source.rowId === undefined || source.columnId === undefined) return null;
      return {
        source,
        rowIds: rowIds.slice(rect.top, rect.bottom + 1),
        columnIds: [...fillColumns(rect, fill.group)].map((c) => columnIds[c]),
      };
    };

    const emitFillPreview = (): void => onFillPreviewRef.current?.(fillPayload());

    /* A FILL IS CAUGHT IN THE CAPTURE PHASE, an ordinary selection in the bubble phase.
       Otherwise the gesture would not work in cells with a control (a list, a record picker): it listens to the press
       ON ITSELF, i.e. before the grid root, and the list would already be open. Capture goes from the top down, so the
       event can be stopped before the control sees it. Ctrl means dragging, not choosing: an ordinary press in this
       cell still belongs to the control. */
    const onFillDown = (event: PointerEvent): void => {
      if (event.button !== 0 || !event.ctrlKey || onFillRef.current === undefined) return;
      const point = locate(event.target);
      if (point === null) return;
      const group = fillGroupsRef.current[point.column];
      // A column without a fill group (a row number, a total, a comparison) cannot be a source: the gesture does not
      // start, and Ctrl+click stays an ordinary selection.
      if (group === undefined) return;
      event.preventDefault();
      event.stopPropagation();
      fillRef.current = { source: point, group };
      root.setAttribute('data-ctb-cell-filling', '');
      apply({ anchor: point, focus: point }, false);
      emitFillPreview();
    };

    /**
     * SWALLOW THE CLICK THAT FOLLOWS THE GESTURE. After the button is released the browser sends `click` - to the
     * source cell or to the row if the pointer moved to another one. Where a click on a cell OPENS an editor, a fill
     * would end with an open input over what has just been filled.
     * The listener is removed on the next tick so that it does not swallow another press.
     */
    const swallowNextClick = (): void => {
      const swallow = (event: Event): void => {
        event.stopPropagation();
        event.preventDefault();
      };
      window.addEventListener('click', swallow, true);
      window.setTimeout(() => window.removeEventListener('click', swallow, true), 0);
    };

    const finishFill = (): void => {
      const payload = fillPayload();
      fillRef.current = null;
      root.removeAttribute('data-ctb-cell-filling');
      swallowNextClick();
      onFillPreviewRef.current?.(null);
      /* THE CURSOR IS CLEARED. The fill showed EXACTLY what would change; leaving an ordinary rectangle instead would
         draw a third figure with a third meaning. */
      apply(null, true);
      if (payload !== null) onFillRef.current?.(payload);
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      /* A CELL WITH A CONTROL BELONGS TO THE CONTROL (see `table-cell-control`). It gets no frame, and the previous
         selection is CLEARED: otherwise the user would edit here while a sum pops up elsewhere, next to numbers that
         were not touched. */
      const cell = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-ctb-cell]') : null;
      if (cell !== null && ctbCellHoldsControl(cell)) {
        if (cursorRef.current !== null) apply(null, true);
        return;
      }
      const point = locate(event.target);
      if (point === null) return;
      const current = cursorRef.current;
      dragging = true;
      root.setAttribute('data-ctb-cell-dragging', '');
      apply(event.shiftKey && current !== null ? { anchor: current.anchor, focus: point } : { anchor: point, focus: point }, false);
    };

    const onPointerOver = (event: PointerEvent): void => {
      const filling = fillRef.current !== null;
      if (!dragging && !filling) return;
      const current = cursorRef.current;
      if (current === null) return;
      const point = locate(event.target);
      if (point === null) return;
      if (point.row === current.focus.row && point.column === current.focus.column) return;
      apply({ anchor: current.anchor, focus: point }, false);
      // The amount of change is shown WHILE DRAGGING, not after. Only geometry goes out, one small surface computes
      // over it, and the table is not rebuilt.
      if (filling) emitFillPreview();
    };

    const onPointerUp = (): void => {
      if (fillRef.current !== null) { finishFill(); return; }
      if (!dragging) return;
      dragging = false;
      root.removeAttribute('data-ctb-cell-dragging');
      emit();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      /* KEYS IN THE HEADER BELONG TO THE HEADER. Arrows on the width handle change the width instead of moving the
         cell cursor, and Escape on a header button does not clear the selection. The grid listener is native and
         stands on its root, so a React handler's `stopPropagation` does not reach it - it has to be checked here, at
         the source. */
      if (event.target instanceof Element && event.target.closest('[data-ctb-grid-head]') !== null) return;
      /* KEYS IN AN OPEN EDITOR BELONG TO THE EDITOR - the same rule as for the header.
         The grid listener is NATIVE and stands on its root, so it sees the key before React. By clearing the selection
         on Escape and stopping propagation it would keep the editor's handler from running AT ALL: the field stays
         open, a click elsewhere blurs it, and the value just cancelled gets saved. The same interception would keep
         arrows and Home/End from moving the caret INSIDE a number. */
      if (
        event.target instanceof Element &&
        event.target.closest('input, textarea, [data-ctb-cell-overlay]') !== null
      ) {
        return;
      }
      const current = cursorRef.current;
      if (event.key === 'Escape') {
        if (current === null) return;
        event.stopPropagation();
        apply(null, true);
        return;
      }
      if (current === null) return;
      if (!CTB_CELL_CURSOR_KEYS.includes(event.key)) return;
      const bounds = { rows: gridRef.current.rowIds.length, columns: gridRef.current.columnIds.length };
      const next = ctbCellCursorAfterKey(current, event.key, event.shiftKey, bounds);
      event.preventDefault();
      event.stopPropagation();
      if (next === null) return;
      apply(next, true);
      // The grid itself scrolls the cursor into view: rows and columns are computed, not searched for in the markup -
      // the needed row may not be drawn at all.
      const root_ = root;
      const top = next.focus.row * rowHeight;
      if (top < root_.scrollTop) root_.scrollTop = top;
      else if (top + rowHeight > root_.scrollTop + root_.clientHeight) root_.scrollTop = top + rowHeight - root_.clientHeight;
      // A column pinned to the right edge is visible at any scroll position - nothing to scroll to.
      if (next.focus.column >= endStartRef.current) return;
      const left = offsetsRef.current[next.focus.column] ?? 0;
      // The right edge of a column lies on the canvas AFTER the gutter and is shifted by its width. The left edge is
      // compared with the frozen part, and there the gutter cancels out on both sides.
      const right = (offsetsRef.current[next.focus.column + 1] ?? left) + gutterRef.current;
      const frozenWidth = offsetsRef.current[frozenRef.current] ?? 0;
      // The visible strip ends NOT at the window edge but at the pinned part: a column scrolled under it would be
      // covered by it.
      const visibleEnd = root_.clientWidth - frozenEndWidthRef.current;
      if (left - frozenWidth < root_.scrollLeft) root_.scrollLeft = Math.max(0, left - frozenWidth);
      else if (right > root_.scrollLeft + visibleEnd) root_.scrollLeft = right - visibleEnd;
    };

    root.addEventListener('pointerdown', onFillDown, true);
    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointerover', onPointerOver);
    root.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      root.removeEventListener('pointerdown', onFillDown, true);
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerup', onPointerUp);
      root.removeAttribute('data-ctb-cell-dragging');
      root.removeAttribute('data-ctb-cell-filling');
      fillRef.current = null;
      cursorRef.current = null;
      paintedRef.current = null;
    };
  }, [cellSelection, rowHeight]);

  // The grid and the frame match the markup after EVERY commit: scrolling changes the set of drawn rows, and
  // attributes set by hand disappear with the old elements.
  useEffect(() => {
    onRangeRef.current = onCellSelectionChange;
    onFillRef.current = onCellFill;
    onFillPreviewRef.current = onCellFillPreview;
    offsetsRef.current = offsets;
    frozenRef.current = frozen;
    endStartRef.current = endStart;
    frozenEndWidthRef.current = frozenEndWidth;
    gutterRef.current = gutter;
    fillGroupsRef.current = visible.map((c) => c.fillGroup);
    if (!cellSelection) return;
    gridRef.current = { rowIds: rows.map((r) => r.id), columnIds: visible.map((c) => c.id) };
    const root = rootRef.current;
    if (!root) return;
    const cursor = cursorRef.current;
    const clamped = cursor === null
      ? null
      : ctbClampCursor(cursor, { rows: rows.length, columns: visible.length });
    cursorRef.current = clamped;
    const rect = clamped === null ? null : ctbCellRect(clamped);
    // A fill paints only its own columns, as during the gesture: scrolling draws more rows, and they must get the same
    // marks as their neighbours.
    const fill = fillRef.current;
    let fillColumns: Set<number> | null = null;
    if (fill !== null && rect !== null) {
      fillColumns = new Set<number>();
      for (let c = rect.left; c <= rect.right; c += 1) {
        if (visible[c]?.fillGroup === fill.group) fillColumns.add(c);
      }
    }
    paintCells(root, rect, clamped?.anchor ?? null, fillColumns);
    paintedRef.current = rect;
  });

  /** Tracks of the drawn columns: frozen, left spacer, visible, right spacer, pinned on the right. */
  const drawn = visible.slice(colsRange.first, colsRange.last + 1);
  const before = offsets[colsRange.first] - offsets[frozen];
  // The right spacer reaches THE PINNED PART, not the end of the run: pinned columns are drawn themselves and take no
  // width from the spacer. An empty window (all columns pinned) - the spacer holds everything in between.
  const after = offsets[endStart] - offsets[Math.max(colsRange.last + 1, frozen)];
  /* TAIL TO THE EDGE. Column widths are NUMBERS, so their sum may be smaller than the window, and the header, row
     lines and selection would end in the middle of empty space.
     The tail is an EMPTY track that takes the rest: columns keep their widths and the table is drawn to the edge. It
     is not a column: no data, no number, no header, and it does not count in `aria-colcount`. */
  const tail = Math.max(0, view.clientWidth - gutter - totalWidth);
  const layout: GridTrack[] = [
    ...visible.slice(0, frozen).map((column, index) => ({ key: column.id, width: column.width, column, index })),
    ...(before > 0 ? [{ key: '__before', width: before, column: null, index: -1 }] : []),
    ...drawn.map((column, index) => ({
      key: column.id,
      width: column.width,
      column,
      index: colsRange.first + index,
    })),
    ...(after > 0 ? [{ key: '__after', width: after, column: null, index: -1 }] : []),
    ...visible.slice(endStart).map((column, index) => ({
      key: column.id,
      width: column.width,
      column,
      index: endStart + index,
    })),
    ...(tail > 0 ? [{ key: '__tail', width: tail, column: null, index: -1 }] : []),
  ];
  const tracks = [...(gutter > 0 ? [`${gutter}px`] : []), ...layout.map((t) => `${t.width}px`)].join(' ');
  const band = columnGroups === undefined ? [] : bandCells(layout, groups, frozen, endStart);
  /** Screen start of a frozen column: the gutter stands before all of them and shifts each by its width. */
  const frozenStart = (index: number): number => offsets[index] + gutter;
  /**
   * Distance of a pinned column from the right edge: the sum of widths of those pinned to the right of it. The gutter
   * is on the left and is not part of it.
   */
  const frozenEndOffset = (index: number): number => totalWidth - offsets[index + 1];
  /**
   * WHAT KEEPS A COLUMN ON THE SCREEN - one function for all three places where a cell is drawn (header, row, pinned
   * row), so that they cannot diverge.
   */
  const cellStick = (index: number): CSSProperties | undefined =>
    index < frozen
      ? ({ '--ctb-grid-frozen-start': `${frozenStart(index)}px` } as CSSProperties)
      : index >= endStart
        ? ({ '--ctb-grid-frozen-end': `${frozenEndOffset(index)}px` } as CSSProperties)
        : undefined;
  /** The gutter counts as the first column, so the numbers of the others start from two. */
  const colShift = gutter > 0 ? 1 : 0;

  /* A RULE AT THE END OF A GROUP - a vertical line where one group ends and the next begins. Without it a total of one
     year stands right next to the first month of the next, and dozens of columns read as one strip.
     ONE LINE PER BORDER, not between all columns: the grid has no vertical lines on purpose, they break a table into
     boxes. This one stands exactly where the group box in the strip above the header ends, so it repeats what is
     already said. */
  const groupEdges = visible.map((column, index) => {
    const next = visible[index + 1];
    if (next === undefined) return false;
    return (column.groupId ?? '') !== (next.groupId ?? '');
  });

  /* WHAT IS DRAWN IN THE GUTTER IS COMPUTED ONLY FOR THE DRAWN ROWS. A block may hold hundreds of rows while a few
     dozen are drawn: walking the whole block would pay for the invisible on every render. */
  const gutterLines = new Map<number, { id: string; level: number; edge: string }[]>();
  const gutterBoxes = new Map<number, CtbGridRowGroup[]>();
  for (const group of rowGroups ?? []) {
    if (group.headRow >= rowsRange.first && group.headRow <= rowsRange.last) {
      gutterBoxes.set(group.headRow, [...(gutterBoxes.get(group.headRow) ?? []), group]);
    }
    if (group.collapsed === true || group.to < group.from) continue;
    for (let i = Math.max(group.from, rowsRange.first); i <= Math.min(group.to, rowsRange.last); i += 1) {
      const edge = [i === group.from ? 'top' : '', i === group.to ? 'bottom' : ''].filter(Boolean).join(' ');
      gutterLines.set(i, [...(gutterLines.get(i) ?? []), { id: group.id, level: group.level, edge }]);
    }
  }

  /**
   * The gutter cell of a row: brackets of the blocks that cover it, and the box of the block whose head it is.
   * THE BRACKET CORNERS POINT RIGHT, AT THEIR OWN ROWS - as in the horizontal strip, only turned with the axis.
   * IT IS A REAL CELL, NOT DECORATION. Marked `presentation`, it would leave the "−/＋" box as a button lying in a row
   * without a cell: reachable by Tab but not by moving through the cells of the table. So the gutter is part of the
   * column count and numbering.
   */
  const gutterCell = (rowIndex: number | null, role: 'gridcell' | 'columnheader', label?: string): ReactNode =>
    gutter === 0 ? null : (
      <div
        key="__gutter"
        role={role}
        aria-colindex={1}
        aria-label={label}
        className={styles.gutter}
        data-ctb-grid-gutter={rowIndex === null ? undefined : String(rowIndex)}
      >
        {rowIndex === null
          ? null
          : (gutterLines.get(rowIndex) ?? []).map((mark) => (
              <span
                key={mark.id}
                className={styles.gutterLine}
                aria-hidden="true"
                data-edge={mark.edge === '' ? undefined : mark.edge}
                data-ctb-grid-row-bracket={mark.id}
                style={{ insetInlineStart: `${mark.level * ROW_GROUP_STEP + ROW_GROUP_LINE}px` }}
              />
            ))}
        {rowIndex === null || onRowGroupToggle === undefined
          ? null
          : (gutterBoxes.get(rowIndex) ?? []).map((group) => (
              <button
                key={group.id}
                type="button"
                className={styles.gutterToggle}
                style={{ insetInlineStart: `${group.level * ROW_GROUP_STEP}px` }}
                aria-expanded={group.collapsed !== true}
                data-ctb-grid-row-group-toggle={group.id}
                title={
                  group.collapsed === true
                    ? t(`Expand "${group.label}": show its rows`, `Развернуть "${group.label}": показать его строки`)
                    : t(`Collapse "${group.label}": take its rows off the screen`, `Свернуть "${group.label}": убрать его строки с экрана`)
                }
                aria-label={
                  group.collapsed === true ? t(`Expand "${group.label}"`, `Развернуть "${group.label}"`) : t(`Collapse "${group.label}"`, `Свернуть "${group.label}"`)
                }
                /* A click on the box is not a click on the row: otherwise collapsing a block would also change the
                   selected record. */
                onClick={(event) => {
                  event.stopPropagation();
                  onRowGroupToggle(group.id);
                }}
              >
                <CtbIcon name={group.collapsed === true ? 'plus' : 'minus'} size="sm" decorative />
              </button>
            ))}
      </div>
    );

  /**
   * GUTTER OF THE FIRST PINNED ROW - with the "−/＋" box. The same element, icon and place as for row blocks: there is
   * one collapse gesture in the grid.
   */
  const pinnedGutter = (group: NonNullable<CtbGridProps['pinnedGroup']>): ReactNode =>
    gutter === 0 ? null : (
      <div key="__gutter" role="gridcell" aria-colindex={1} className={styles.gutter}>
        <button
          type="button"
          className={styles.gutterToggle}
          style={{ insetInlineStart: '0px' }}
          aria-expanded={!group.collapsed}
          data-ctb-grid-pinned-toggle={group.collapsed ? 'collapsed' : 'expanded'}
          title={
            group.collapsed
              ? t(`Expand "${group.label}": show the hidden rows`, `Развернуть "${group.label}": показать скрытые строки`)
              : t(`Collapse "${group.label}": take its rows off the screen`, `Свернуть "${group.label}": убрать его строки с экрана`)
          }
          aria-label={group.collapsed ? t(`Expand "${group.label}"`, `Развернуть "${group.label}"`) : t(`Collapse "${group.label}"`, `Свернуть "${group.label}"`)}
          /* The click belongs to the box: a pinned row is clickable like any other, and one press would do two things. */
          onClick={(event) => {
            event.stopPropagation();
            group.onToggle();
          }}
        >
          <CtbIcon name={group.collapsed ? 'plus' : 'minus'} size="sm" decorative />
        </button>
      </div>
    );

  /* THE WIDTH IS DRAGGED BY A GUIDE LINE, NOT BY THE COLUMN. Re-rendering the grid on every mouse move costs tens of
     milliseconds per frame on a large sheet. So during the gesture ONE line moves (as in Excel), and the width goes
     out once, on release. The floating window (`CtbFloatingWindow`) works differently on purpose: there one CSS
     variable changes on every move, not a table. */
  const dragRef = useRef<{ id: string; startX: number; startWidth: number; width: number; base: number } | null>(null);
  /**
   * Remove the gesture listeners without reporting anything. Needed on unmount: the grid is gone while the window
   * still listens.
   */
  const dragDetachRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragDetachRef.current?.(), []);

  const startResize = (event: ReactPointerEvent<HTMLDivElement>, column: CtbGridColumn, index: number): void => {
    if (event.button !== 0 || onColumnWidthChange === undefined) return;
    event.preventDefault();
    const root = rootRef.current;
    const guide = guideRef.current;
    if (root === null || guide === null) return;
    // A frozen column's screen edge is fixed relative to scrolling: it does not leave with the canvas. The gutter
    // stands before all columns, so the edge of each is shifted by its width.
    // For a column pinned to the right the edge is counted FROM THE RIGHT EDGE OF THE WINDOW, not from the start of
    // the canvas: a guide computed from the canvas would be off the screen.
    const base =
      index >= endStart
        ? root.scrollLeft + root.clientWidth - frozenEndOffset(index)
        : (index < frozen ? root.scrollLeft : 0) + offsets[index + 1] + gutter;
    dragRef.current = { id: column.id, startX: event.clientX, startWidth: column.width, width: column.width, base };
    guide.style.insetInlineStart = `${base}px`;
    guide.dataset.ctbGridGuide = 'on';
    root.setAttribute('data-ctb-grid-resizing', '');

    const move = (moveEvent: PointerEvent): void => {
      const state = dragRef.current;
      if (state === null) return;
      state.width = Math.max(MIN_COLUMN_WIDTH, Math.round(state.startWidth + (moveEvent.clientX - state.startX)));
      guide.style.insetInlineStart = `${state.base + (state.width - state.startWidth)}px`;
    };
    const detach = (): void => {
      dragRef.current = null;
      dragDetachRef.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finish);
      delete guide.dataset.ctbGridGuide;
      root.removeAttribute('data-ctb-grid-resizing');
    };
    const emit = onColumnWidthChange;
    function finish(): void {
      const state = dragRef.current;
      detach();
      if (state !== null && state.width !== state.startWidth) emit(state.id, state.width);
    }
    dragDetachRef.current = detach;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finish);
  };

  const resizeKey = (event: ReactKeyboardEvent<HTMLDivElement>, column: CtbGridColumn): void => {
    /* DELETE HIDES THE COLUMN - THE KEYBOARD WAY TO DO WHAT A DOUBLE CLICK DOES, which is a mouse gesture by nature. A
       separate tab stop per column would cost more than it fixes, and the width handle already belongs to this column
       and already takes focus. */
    if (onHiddenColumnsChange !== undefined && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      hide(column.id);
      return;
    }
    if (onColumnWidthChange === undefined) return;
    const step = event.key === 'ArrowRight' ? WIDTH_STEP : event.key === 'ArrowLeft' ? -WIDTH_STEP : 0;
    if (step === 0) return;
    event.preventDefault();
    onColumnWidthChange(column.id, Math.max(MIN_COLUMN_WIDTH, column.width + step));
  };

  const hide = (id: string): void => onHiddenColumnsChange?.([...(hiddenColumns ?? []), id]);
  const show = (ids: readonly string[]): void =>
    onHiddenColumnsChange?.((hiddenColumns ?? []).filter((c) => !ids.includes(c)));

  /**
   * SEAM IN PLACE OF HIDDEN COLUMNS. A table with removed columns looks exactly like a table that never had them, and
   * a missing column would be noticed only by a wrong total. Excel draws a double line there; here it also brings the
   * hidden columns back when pressed.
   */
  const seam = (ids: readonly string[], side: 'start' | 'end'): ReactNode =>
    ids.length === 0 ? null : (
      <button
        type="button"
        className={styles.seam}
        data-side={side}
        data-ctb-grid-seam={ids.join(' ')}
        title={t(`Show hidden columns: ${ids.join(', ')}`, `Показать скрытые колонки: ${ids.join(', ')}`)}
        aria-label={t(`Show hidden columns (${ids.length}): ${ids.join(', ')}`, `Показать скрытые колонки (${ids.length}): ${ids.join(', ')}`)}
        onClick={(event) => {
          // A click on the seam belongs to the SEAM. Otherwise the second click of a double click would reach the
          // header, and restoring the neighbouring column would hide this one.
          event.stopPropagation();
          show(ids);
        }}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {/* HOW MANY COLUMNS ARE BEHIND THE SEAM - AS A NUMBER, right on it. A separate line above the table would
            appear and disappear, and the table would jump on every hiding. */}
        <span className={styles.seamCount} aria-hidden="true">−{ids.length}</span>
      </button>
    );

  const headCell = (column: CtbGridColumn, index: number): ReactNode => (
    <div
      key={column.id}
      role="columnheader"
      aria-colindex={index + 1 + colShift}
      className={styles.headCell}
      data-align={column.align ?? 'start'}
      data-frozen={index < frozen ? 'true' : undefined}
      data-frozen-edge={index === frozen - 1 ? 'true' : undefined}
      data-frozen-end={index >= endStart ? 'true' : undefined}
      data-frozen-end-edge={index === endStart && frozenEnd > 0 ? 'true' : undefined}
      data-group-edge={groupEdges[index] ? 'true' : undefined}
      data-ctb-grid-column={column.id}
      data-tone={column.tone}
      /* A COLUMN IS HIDDEN BY A DOUBLE CLICK ON ITS HEADER. A button in the header corner lies on top of the name in a
         narrow column, and a separate row for controls is height that ALL columns pay for an icon needed rarely. The
         gesture takes no space and is named by the header tooltip. */
      title={onHiddenColumnsChange ? t(`${column.label} · double-click hides the column, its values stay in place`, `${column.label} · двойной щелчок скрывает колонку, величины остаются на месте`) : undefined}
      /* The header REACTS TO A PRESS, so the text under the pointer is not selected: a double click would otherwise
         highlight a word, and the column would leave together with the highlight. */
      data-hideable={onHiddenColumnsChange ? 'true' : undefined}
      /* The seam stands ON TOP of the header, at its very edge, and without padding the name of the neighbouring
         column is pressed against it, which reads as a shifted label. The padding exists only where there is a seam. */
      /* A SEAM BEFORE A COLUMN PINNED AT THE END MOVES WITH THE CONTENT INSTEAD OF HANGING ON THAT COLUMN. A seam
         stands at the START of the column before which its neighbours are hidden. On a pinned column it would be
         pinned too, and "−5" would hang at the right edge over whatever columns have moved under it, reading as their
         value. So it is drawn at the END of the last scrolling column. */
      data-seam-start={
        onHiddenColumnsChange && seams[index].length > 0 && !(frozenEnd > 0 && index === endStart)
          ? 'true'
          : undefined
      }
      data-seam-end={
        onHiddenColumnsChange
        && ((index === visible.length - 1 && seams[visible.length].length > 0)
          || (frozenEnd > 0 && index === endStart - 1 && seams[endStart].length > 0))
          ? 'true'
          : undefined
      }
      onDoubleClick={onHiddenColumnsChange ? () => hide(column.id) : undefined}
      style={cellStick(index)}
    >
      {onHiddenColumnsChange && !(frozenEnd > 0 && index === endStart) ? seam(seams[index], 'start') : null}
      <span className={column.labelHidden ? styles.srOnly : styles.headLabel}>
        {column.label}
        {column.info !== undefined && !column.labelHidden ? (
          <span className={styles.headInfo} data-ctb-column-info={column.id}>
            {column.info}
          </span>
        ) : null}
      </span>
      {column.count !== undefined && !column.labelHidden ? (
        /* The marker is the same as in `CtbTable`: the markup must not depend on which primitive drew the table. */
        <span className={styles.headCount} data-ctb-column-count={column.id}>
          {column.count}
        </span>
      ) : null}
      {/* THE SORT HANDLE IS A BUTTON OF ITS OWN, not a click on the header: a double click there already hides the
          column.
          The direction goes "ascending → descending", with NO THIRD state ("not sorted") on purpose: the default order
          belongs to the surface, and the grid does not know it.
          The direction sign is drawn ONLY on the sorted column; on the others the handle appears on hover and focus,
          so that the header does not turn into a row of arrows. */}
      {onSortChange && column.allowsSorting ? (
        <button
          type="button"
          className={styles.headSort}
          data-ctb-grid-sort={column.id}
          data-direction={sortDescriptor?.column === column.id ? sortDescriptor.direction : undefined}
          aria-label={
            sortDescriptor?.column === column.id
              ? sortDescriptor.direction === 'ascending'
                ? t(`Sorted by "${column.label}", ascending`, `Сортировка по "${column.label}" - по возрастанию`)
                : t(`Sorted by "${column.label}", descending`, `Сортировка по "${column.label}" - по убыванию`)
              : t(`Sort by "${column.label}"`, `Сортировать по "${column.label}"`)
          }
          onClick={(event) => {
            // The click belongs to the HANDLE: otherwise it reaches the header and takes part in a double click, and
            // sorting would run twice on the way to hiding the column.
            event.stopPropagation();
            onSortChange({
              column: column.id,
              direction:
                sortDescriptor?.column === column.id && sortDescriptor.direction === 'ascending'
                  ? 'descending'
                  : 'ascending',
            });
          }}
          onDoubleClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <span aria-hidden="true">
            {sortDescriptor?.column === column.id && sortDescriptor.direction === 'descending' ? '↓' : '↑'}
          </span>
        </button>
      ) : null}
      {onColumnWidthChange ? (
        <div
          role="separator"
          aria-orientation="vertical"
          tabIndex={0}
          className={styles.headResize}
          data-ctb-grid-resize={column.id}
          aria-label={
            onHiddenColumnsChange
              ? t(`Width of column "${column.label}" · Delete hides the column`, `Ширина колонки "${column.label}" · Delete скрывает колонку`)
              : t(`Width of column "${column.label}"`, `Ширина колонки "${column.label}"`)
          }
          aria-valuenow={column.width}
          aria-valuemin={MIN_COLUMN_WIDTH}
          title={t('Drag to change the width · double-click restores the original', 'Потяните, чтобы изменить ширину · двойной щелчок вернёт исходную')}
          onPointerDown={(event) => startResize(event, column, index)}
          onDoubleClick={(event) => {
            // A double click ON THE EDGE restores the width instead of hiding the column: it does not reach the
            // header.
            event.stopPropagation();
            onColumnWidthChange(column.id, null);
          }}
          onKeyDown={(event) => resizeKey(event, column)}
        />
      ) : null}
      {onHiddenColumnsChange && index === visible.length - 1 ? seam(seams[visible.length], 'end') : null}
      {/* The seam taken off the pinned strip: it is drawn at the end of the last SCROLLING column. */}
      {onHiddenColumnsChange && frozenEnd > 0 && index === endStart - 1 ? seam(seams[endStart], 'end') : null}
    </div>
  );

  /**
   * The group box over its columns: the label, the "−/＋" sign and the bracket that leads to the edge of the group.
   */
  const bandCell = ({
    key,
    span,
    group,
    index,
    frozen: isFrozen,
    frozenEnd: isFrozenEnd,
    lead,
    bracket,
  }: GridBand): ReactNode => {
    const toggle = lead ? onColumnGroupToggle : undefined;
    return (
      <div
        key={key}
        role="columnheader"
        aria-colindex={index + 1 + colShift}
        aria-colspan={span}
        className={styles.bandCell}
        style={{
          gridColumn: `span ${span}`,
          ...(isFrozen ? ({ '--ctb-grid-frozen-start': `${frozenStart(index)}px` } as CSSProperties) : {}),
          /* A box over the pinned part is positioned by its LAST column: its distance from the right edge is that of
             the box. */
          ...(isFrozenEnd
            ? ({ '--ctb-grid-frozen-end': `${frozenEndOffset(index + span - 1)}px` } as CSSProperties)
            : {}),
        }}
        data-frozen={isFrozen ? 'true' : undefined}
        data-frozen-end={isFrozenEnd ? 'true' : undefined}
        data-ctb-grid-group={group?.id}
      >
        {group === null || !lead ? null : toggle === undefined ? (
          <span className={styles.bandLabel}>{group.label}</span>
        ) : (
          <button
            type="button"
            className={styles.bandToggle}
            aria-expanded={group.collapsed !== true}
            data-ctb-grid-group-toggle={group.id}
            title={
              group.collapsed === true
                ? t(`Expand "${group.label}": show its columns`, `Развернуть "${group.label}": показать её колонки`)
                : t(`Collapse "${group.label}": take its columns off the screen`, `Свернуть "${group.label}": убрать её колонки с экрана`)
            }
            onClick={() => toggle(group.id)}
          >
            <span className={styles.bandSign} aria-hidden="true">
              <CtbIcon name={group.collapsed === true ? 'plus' : 'minus'} size="sm" decorative />
            </span>
            <span className={styles.bandLabel}>{group.label}</span>
          </button>
        )}
        {/* The bracket is the same as in Excel's outline and covers EXACTLY what will disappear. */}
        {group === null || bracket === null ? null : (
          <span
            className={styles.bandBracket}
            aria-hidden="true"
            style={{ insetInlineStart: `${bracket.start}px`, insetInlineEnd: `${bracket.end}px` }}
          />
        )}
      </div>
    );
  };

  const cell = (
    row: CtbGridRowData,
    rowIndex: number,
    column: CtbGridColumn,
    index: number,
    selectable: boolean,
  ): ReactNode => (
    <div
      key={column.id}
      /* THE CELL THAT NAMES THE ROW IS DECLARED `rowheader`, as in `CtbTable`. Without it the row has no name for
         assistive technology and reads as a set of cells. The markup must not depend on which primitive drew the
         table. */
      role={column.isRowHeader ? 'rowheader' : 'gridcell'}
      aria-colindex={index + 1 + colShift}
      className={styles.cell}
      data-align={column.align ?? 'start'}
      data-row-header={column.isRowHeader ? 'true' : undefined}
      data-frozen={index < frozen ? 'true' : undefined}
      data-frozen-edge={index === frozen - 1 ? 'true' : undefined}
      data-frozen-end={index >= endStart ? 'true' : undefined}
      data-frozen-end-edge={index === endStart && frozenEnd > 0 ? 'true' : undefined}
      data-group-edge={groupEdges[index] ? 'true' : undefined}
      /* Not part of selection - NOT A CELL FOR THE CURSOR AT ALL: without these marks neither a click, nor a drag, nor
         the frame painting finds it. Keeping the coordinates but not painting would give two answers to one question. */
      data-ctb-cell={selectable ? '' : undefined}
      data-ctb-row={selectable ? rowIndex : undefined}
      data-ctb-column={selectable ? index : undefined}
      data-ctb-grid-cell-column={column.id}
      data-tone={column.tone}
      style={cellStick(index)}
    >
      {cellBody(row[column.id])}
    </div>
  );

  const visibleRows: ReactNode[] = [];
  const headRows = band.length > 0 ? 2 : 1;
  for (let i = rowsRange.first; i <= rowsRange.last; i += 1) {
    const row = rows[i];
    if (row === undefined) continue;
    const selectable = rowSelectable?.(row) ?? true;
    visibleRows.push(
      <div
        key={row.id}
        role="row"
        aria-rowindex={i + 1 + headRows}
        className={styles.row}
        style={{ insetBlockStart: `${i * rowHeight}px`, blockSize: `${rowHeight}px`, gridTemplateColumns: tracks }}
        data-selected={selectedId === row.id ? 'true' : undefined}
        onClick={onSelect ? () => onSelect(row.id) : undefined}
        {...(rowAttributes?.(row) ?? {})}
      >
        {gutterCell(i, 'gridcell')}
        {layout.map((track) =>
          track.column === null
            ? <div key={track.key} aria-hidden="true" />
            : cell(row, i, track.column, track.index, selectable),
        )}
      </div>,
    );
  }

  return (
    <div
      ref={rootRef}
      role="grid"
      aria-label={ariaLabel}
      aria-rowcount={rows.length + headRows + (rows.length > 0 ? (pinnedRows?.length ?? 0) : 0)}
      aria-colcount={visible.length + colShift}
      className={[styles.grid, className].filter(Boolean).join(' ')}
      /* With height by content the grid leaves the height to its content and has no scrolling of its own: it stands in
         the flow and scrolls with everything else. */
      data-ctb-grid-auto-height={autoHeight ? '' : undefined}
      data-ctb="grid"
      /* The mark is for STYLING: where a cursor walks over cells, a cell without it is computed and must look
         different. Without the mark the rule cannot tell it from a grid with no selection at all. */
      data-ctb-cell-selection={cellSelection ? '' : undefined}
      tabIndex={0}
    >
      {/* The wrappers are marked `presentation` so as not to break the "grid → row" link: otherwise an intermediate
          `div` stands between them and assistive technology no longer sees rows as rows.
          The canvas holds the FULL width of the set, the body the full height. They keep the scrollbars at their true
          length: dozens of rows are drawn, the whole list is scrolled. */}
      <div
        role="presentation"
        className={styles.canvas}
        style={{ inlineSize: `${totalWidth + gutter + tail}px` }}
      >
        {/* The group strip and the header stick TOGETHER: apart, they would show a group label over someone else's
            columns. */}
        <div role="presentation" className={styles.headStack} data-ctb-grid-head="">
          {band.length > 0 ? (
            <div
              role="row"
              aria-rowindex={1}
              className={styles.band}
              style={{
                gridTemplateColumns: tracks,
                // Width of the frozen part - the group label sticks to it so as not to hide under it. The gutter is
                // included: it stands before the frozen columns and never leaves.
                '--ctb-grid-frozen-width': `${offsets[frozen] + gutter}px`,
              } as CSSProperties}
            >
              {gutterCell(null, 'columnheader')}
              {band.map((box) => bandCell(box))}
            </div>
          ) : null}
          <div role="row" aria-rowindex={headRows} className={styles.head} style={{ gridTemplateColumns: tracks }}>
            {/* The gutter column is NAMED by the header: without a name, moving through cells announces "column 1" and
                nothing else. The group strip above does not repeat it. */}
            {gutterCell(null, 'columnheader', t('Row blocks', 'Блоки строк'))}
            {layout.map((track) =>
              track.column === null
                ? <div key={track.key} aria-hidden="true" />
                : headCell(track.column, track.index),
            )}
          </div>
        </div>
        {rows.length === 0 ? (
          <div className={styles.state}>{emptyContent ?? t('No data', 'Нет данных')}</div>
        ) : (
          <div role="presentation" className={styles.body} style={{ blockSize: `${rows.length * rowHeight}px` }}>
            {visibleRows}
          </div>
        )}
        {/* PINNED ROW. Its cells have no `data-ctb-cell`: it is computed and must not be selected - a total added to
            its own summands counts the same amounts twice. */}
        {rows.length === 0
          ? null
          : (pinnedRows ?? []).map((pinned, pinnedIndex) => (
              <div
                key={pinned.id}
                role="row"
                aria-rowindex={rows.length + headRows + pinnedIndex + 1}
                className={styles.pinnedRow}
                /* A pinned row is RECOGNISED BY MARKUP, not by class: a CSS module class is hashed, and a test looking
                   for it by name would test its own guess about the build. */
                data-ctb="grid-pinned-row"
                /* The first pinned row carries the strong line that separates computed from entered. `:first-of-type`
                   cannot be used: other `div`s stand before it in the canvas, and the first "of that type" is the
                   header. */
                data-pinned-first={pinnedIndex === 0 ? '' : undefined}
                style={{
                  blockSize: `${rowHeight}px`,
                  gridTemplateColumns: tracks,
                  // There may be several pinned rows: each sticks above those below it.
                  insetBlockEnd: `${((pinnedRows?.length ?? 1) - 1 - pinnedIndex) * rowHeight}px`,
                }}
                /* Clickable like any row: what the click does is up to the consumer, but silence where other rows
                   respond looks broken. */
                onClick={onSelect ? () => onSelect(pinned.id) : undefined}
                {...(rowAttributes?.(pinned) ?? {})}
              >
                {pinnedIndex === 0 && pinnedGroup !== undefined
                  ? pinnedGutter(pinnedGroup)
                  : gutterCell(null, 'gridcell')}
                {layout.map((track) =>
                  track.column === null ? (
                    <div key={track.key} aria-hidden="true" />
                  ) : (
                    <div
                      key={track.column.id}
                      role="gridcell"
                      aria-colindex={track.index + 1 + colShift}
                      className={styles.cell}
                      data-align={track.column.align ?? 'start'}
                      data-tone={track.column.tone}
                      data-frozen={track.index < frozen ? 'true' : undefined}
                      data-frozen-edge={track.index === frozen - 1 ? 'true' : undefined}
                      data-frozen-end={track.index >= endStart ? 'true' : undefined}
                      data-frozen-end-edge={track.index === endStart && frozenEnd > 0 ? 'true' : undefined}
                      data-group-edge={groupEdges[track.index] ? 'true' : undefined}
                      style={cellStick(track.index)}
                    >
                      {pinned[track.column.id]}
                    </div>
                  ),
                )}
              </div>
            ))}
        {/* The width guide. It always exists and is silent until dragged: creating it on the fly would mean searching
            for it in the markup during the gesture. */}
        <div ref={guideRef} role="presentation" className={styles.guide} />
      </div>
    </div>
  );
}

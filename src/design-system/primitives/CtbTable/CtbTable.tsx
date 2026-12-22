// CtbTable - CANDIDATE primitive. React Aria table semantics (no TanStack).
// Generic, data-driven; no business adapters, no editing, no pagination.
// Visual rules: strong heading text + one strong line under the heading row,
// almost-invisible row separators, no vertical grid lines, no outer frame,
// no zebra, no card wrapper. Horizontal overflow scrolls.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import {
  Table as AriaTable,
  TableHeader as AriaTableHeader,
  Column as AriaColumn,
  TableBody as AriaTableBody,
  Row as AriaRow,
  Cell as AriaCell,
} from 'react-aria-components';
import type { SortDescriptor, Selection } from 'react-aria-components';
import { t } from '../../../i18n';
import { CtbIcon } from '../CtbIcon';
import { ctbTableRowSpacers, ctbTableRowWindow, ctbTableRowsSignature } from './table-window';
import type { CtbTableRowWindow } from './table-window';
import {
  CTB_COLUMN_SPACER_LEFT,
  CTB_COLUMN_SPACER_RIGHT,
  ctbColumnWidthPx,
  ctbColumnWindow,
} from './table-columns';
import {
  CTB_CELL_CURSOR_KEYS,
  ctbCellCursorAfterKey,
  ctbCellEdgeToken,
  ctbCellEdges,
  ctbCellRect,
  ctbClampCursor,
} from './table-cell-selection';
import type { CtbCellCursor, CtbCellPoint, CtbCellRect, CtbGridBounds } from './table-cell-selection';
import { ctbCellHoldsControl } from './table-cell-control';
import { ctbMoveBorder } from './table-resize';
import styles from './CtbTable.module.css';

export interface CtbTableColumn {
  id: string;
  label: string;
  allowsSorting?: boolean;
  isRowHeader?: boolean;
  width?: string;
  align?: 'start' | 'end';
  /**
   * Keep `label` as the column's accessible name but stop it being painted, so the column is sized by `width`
   * instead of by its text. For icon-only action columns: assistive technology still announces the column, the
   * header is never empty, and no second header is introduced. Default false - existing columns are unaffected.
   */
  labelHidden?: boolean;
  /**
   * Let this column's HEADER wrap onto a second line. Default false: a header stays on one line, which is what keeps a
   * scrolling register scannable.
   * It exists for the opposite sizing intent - a table whose tracks are flexible (`minmax(px, fr)`) so it FITS its
   * container instead of scrolling sideways. There a one-line header is a floor: a two-word header would hold ~150px
   * open in a track that has 100px to give, and the text would spill over its neighbour. Wrapping lowers that floor to
   * the longest single word. Per COLUMN, not per table: only the long headers need it.
   */
  labelWrap?: boolean;
  /**
   * COLUMN GROUP: one label above neighbouring columns, e.g. "Actual" over "Tokens · At API price · Paid". Repeating
   * the word in every column name makes it read many times in a row and breaks headers into several lines.
   * Columns of one group stand next to each other. Above them is one strip: the label is in the first column, the line
   * under it runs through all of them. React Aria Table has no nested columns (a column is a leaf), so the strip is
   * drawn inside the headers themselves, not as a separate header row. The group name is also part of the accessible
   * name of each column. A table with groups aligns all column names to the bottom of the header, so that they stand
   * on one line.
   */
  group?: string;
  /**
   * A quiet NUMBER next to the column name: how many of what it counts there are.
   * It replaces a separate summary line above the table, which takes a whole strip of height and stands far from what
   * it counts. It is only a COUNT of records, not an assessment.
   */
  count?: ReactNode;
  /** With `onColumnWidthsChange`: this column keeps its declared width, e.g. a column with one icon. */
  fixed?: boolean;
}
export type CtbTableRowData = { id: string } & Record<string, ReactNode>;
export interface CtbTableSort {
  column: string;
  direction: 'ascending' | 'descending';
}
export type CtbTableSelection = 'all' | Set<string>;

/**
 * SELECTED RANGE - a rectangle named by ids, not coordinates.
 * Ids on purpose: a row index is its place in the DRAWN set and changes with scrolling, filtering or sorting. Whatever
 * a consumer computes over the range must be computed over records, not over places on the screen.
 */
export interface CtbTableCellRange {
  readonly rowIds: readonly string[];
  readonly columnIds: readonly string[];
}

export interface CtbTableProps {
  columns: CtbTableColumn[];
  rows: CtbTableRowData[];
  ariaLabel: string;
  sortDescriptor?: CtbTableSort;
  onSortChange?: (sort: CtbTableSort) => void;
  selectionMode?: 'none' | 'single' | 'multiple';
  selectedKeys?: CtbTableSelection;
  onSelectionChange?: (keys: CtbTableSelection) => void;
  status?: 'ready' | 'loading' | 'error';
  emptyContent?: ReactNode;
  loadingContent?: ReactNode;
  errorContent?: ReactNode;
  className?: string;
  /**
   * OPT-IN (default false): fixed column header + vertical scrolling ONLY inside the body rowgroup.
   *
   * Still exactly one React Aria Table, one collection, one column model, one header - the body rowgroup simply
   * becomes the single vertical scroll viewport instead of the outer wrapper. Header and body share ONE column
   * track computation via CSS subgrid, so they cannot drift. Callers must give the table a bounded height
   * (e.g. a `minmax(0, 1fr)` grid row); the header takes `auto`, the body takes the rest.
   *
   * Left false for every existing consumer, whose whole-table scroll behaviour is unchanged.
   */
  bodyScroll?: boolean;
  /** Accessible name for the body scroll viewport. Only used with `bodyScroll`. */
  bodyScrollLabel?: string;
  /**
   * Optional stable data attributes for one row, e.g. `{ 'data-x-record': row.id }`.
   *
   * A row is one record, and a consumer needs to address that record - for automation, for a test, for a
   * scoped selector. Cells cannot carry it: a fact spans several cells, so hanging the hook on one of them
   * would silently narrow what "the row" means. Returned keys are spread onto the row element as-is; the
   * table itself reads none of them and holds no opinion about their naming.
   */
  rowAttributes?: (row: CtbTableRowData) => Record<string, string> | undefined;
  /**
   * ROW WINDOW: draw not the whole set at once but a portion, adding more while scrolling. When omitted, everything is
   * drawn; works ONLY together with `bodyScroll`, because the scrolling element has to be measured.
   * Why: React Aria rebuilds the whole collection on EVERY re-render, about 1.5 s for 515 rows × 11 columns, and that
   * is paid for a click on a row or an opened editor. Turning off row selection or `bodyScroll` changes almost
   * nothing: the volume is the cause.
   * THIS IS NOT PAGINATION (which this primitive does not have): the list is one and continuous, and rows appear by
   * themselves before the bottom is reached. The cost: the browser's search (Ctrl+F) and the End key see only what is
   * drawn.
   */
  windowRows?: number;
  /**
   * OPT-IN (default false): SELECTING A RECTANGLE OF CELLS with the mouse (drag), Shift+click and Shift+arrows, with
   * one frame around the range, as in Excel.
   * A SECOND SELECTION MODEL ON ONE TABLE, kept apart on purpose. `selectionMode` selects a RECORD (the row whose card
   * opens); the cell cursor selects an AREA OF VALUES. The cursor SLEEPS until the grid is touched: before the first
   * click on a cell the table behaves as usual, and the cell cursor never resets the row selection.
   * THE STATE LIVES IN A REF AND THE FRAME IS PAINTED ON THE DOM. This is a condition for it to work at all: any
   * re-render of a large register costs seconds (see `windowRows`), while a drag changes the range dozens of times per
   * second.
   */
  cellSelection?: boolean;
  /**
   * What is selected, by row and column ids. `null` - the selection is cleared.
   * Called when the GESTURE ENDS (mouse button released, key pressed), not for every cell passed: one drag crosses
   * hundreds of cells, and calling the consumer for each would bring back the very re-render that painting on the DOM
   * avoids.
   */
  onCellSelectionChange?: (range: CtbTableCellRange | null) => void;
  /**
   * HOW MANY LEADING COLUMNS STAY IN PLACE under horizontal scrolling. None by default. In a table with dozens of
   * columns the name of the row must not leave the screen.
   * Works ONLY together with `bodyScroll` and only when the frozen columns declare a `width`: the offset of each next
   * one is the sum of the previous widths and cannot be derived from `auto`. A column without a width stops the
   * freezing at itself.
   */
  frozenColumns?: number;
  /**
   * ROW VIRTUALISATION: draw only the visible rows and REMOVE the rest. When omitted, the table draws everything it
   * was given and rows keep their own height.
   * It is switched on by declaring a ROW HEIGHT: to know which rows are visible and how far to shift the rest, the
   * height of a row not drawn yet is needed, and there is nowhere else to get it from.
   * THE PRICE: a row no longer stretches for its content, and only those who need virtualisation should pay it. In
   * registers with two-line cells a common fixed height would cut the second line in half. It is for a register with
   * hundreds of rows in ONE continuous list; a paginated one gains nothing from it.
   * Works together with `bodyScroll` and `windowRows`: the first gives the scrolling, the second the minimum window
   * size.
   */
  rowHeight?: number;
  /**
   * COLUMN VIRTUALISATION: draw only the visible columns and replace the rest with two spacers of the same total
   * width. The second factor of the cost: the row window limits rows, but a wide table still renders several times
   * more cells than are visible.
   * Requires EVERY column to declare its width in pixels: the position of a column is the sum of the previous widths,
   * and `auto` or `1fr` cannot be added up. Otherwise no window is built and the table draws everything. Frozen
   * columns are never virtualised: they are always on the screen.
   */
  columnWindow?: boolean;
  /**
   * OPT-IN: COLUMN WIDTHS ARE SET BY HAND, by dragging the edge of a header (or with the arrow keys on it). Works ONLY with
   * `bodyScroll`.
   * THE TABLE THEN ALWAYS FITS ITS PLACE and does not scroll sideways: an edge is a border between two neighbours, and what
   * one gains the other loses. Long values are cut with an ellipsis, so put the whole value on the cell's `title`.
   * The table keeps no widths. It reports the measured widths in pixels by column id when the gesture ENDS; the consumer
   * stores them and gives them back as `width`, best as shares (`minmax(0, 120fr)`), so that they survive another window
   * size. `null`: a double click on an edge asks for the default widths.
   */
  onColumnWidthsChange?: (widths: Readonly<Record<string, number>> | null) => void;
  /**
   * OPT-IN (default false), with `bodyScroll`: the table is exactly as wide as its place, one row is one line, and what does
   * not fit ends with an ellipsis. It needs columns that may shrink (`minmax(0, 1fr)`). `onColumnWidthsChange` implies it.
   */
  fitWidth?: boolean;
}

/**
 * Offsets of the frozen columns: `left` for each, the sum of the declared widths of the previous ones. No second
 * column model: the same `width` that already defines the grid tracks.
 * The sum is done in `calc`, not in numbers: a width is a CSS string (`220px`, `minmax(96px, 1.3fr)`), and parsing it
 * into pixels would mean an own CSS parser for something the browser does itself. `null` at a position - a column with
 * no declared width: the freezing stops there, because the offset of all the next ones is unknown.
 */
export function ctbFrozenOffsets(columns: CtbTableColumn[], count: number): (string | null)[] {
  const offsets: (string | null)[] = [];
  const widths: string[] = [];
  for (let i = 0; i < Math.min(count, columns.length); i += 1) {
    offsets.push(widths.length === 0 ? '0px' : `calc(${widths.join(' + ')})`);
    const width = columns[i].width;
    if (width === undefined) {
      // No width - nothing more to compute. This column is still frozen (its offset is known), the next ones are not.
      for (let j = i + 1; j < Math.min(count, columns.length); j += 1) offsets.push(null);
      return offsets;
    }
    widths.push(width);
  }
  return offsets;
}

/**
 * PAINT THE RANGE touching only what changed: the previous rectangle is cleared, the new one is lit.
 * A cell is addressed by its PLACE: the row carries its number in an attribute, the column is the order of the cell in
 * the row. `<tr>` is made from the same `columns` as the header, so the n-th cell of a row is the n-th column. The
 * header is not part of a selection: data is selected, not labels.
 */
function ctbPaintCellSelection(
  root: HTMLElement,
  previous: CtbCellRect | null,
  next: CtbCellRect | null,
  anchor: CtbCellPoint | null,
): void {
  const rowEls = new Map<number, HTMLElement>();
  for (const el of root.querySelectorAll<HTMLElement>('tbody > tr[data-ctb-row-index]')) {
    rowEls.set(Number(el.dataset.ctbRowIndex), el);
  }
  const walk = (rect: CtbCellRect, visit: (cell: Element, row: number, column: number) => void): void => {
    for (let row = rect.top; row <= rect.bottom; row += 1) {
      const rowEl = rowEls.get(row);
      if (rowEl === undefined) continue; // the row is not drawn (row window) - nothing to paint
      for (let column = rect.left; column <= rect.right; column += 1) {
        const cell = rowEl.children[column];
        if (cell !== undefined) visit(cell, row, column);
      }
    }
  };
  if (previous !== null) {
    walk(previous, (cell) => {
      cell.removeAttribute('data-ctb-cell-in-range');
      cell.removeAttribute('data-ctb-cell-edge');
      cell.removeAttribute('data-ctb-cell-anchor');
    });
  }
  if (next !== null) {
    walk(next, (cell, row, column) => {
      cell.setAttribute('data-ctb-cell-in-range', '');
      const edges = ctbCellEdgeToken(ctbCellEdges(next, row, column));
      if (edges !== '') cell.setAttribute('data-ctb-cell-edge', edges);
    });
    // THE ANCHOR IS VISIBLE SEPARATELY, like the active cell in Excel: inside the range but not filled. Without it the
    // area is visible, but not where it grows from and where the next input goes.
    if (anchor !== null) {
      const cell = rowEls.get(anchor.row)?.children[anchor.column];
      if (cell !== undefined) cell.setAttribute('data-ctb-cell-anchor', '');
    }
  }
}

/**
 * ONE derived column-track string, generated from the SAME `columns` the header and body already render - never
 * a second column model and never a per-consumer template in CSS. A column keeps its declared `width`; the rest
 * stay content-sized (`auto`), which is what `table-layout: auto` did before.
 */
function columnTracks(columns: CtbTableColumn[]): string {
  return columns.map((col) => col.width ?? 'auto').join(' ');
}

function toSelection(sel: CtbTableSelection | undefined): Selection | undefined {
  if (sel === undefined) return undefined;
  return sel === 'all' ? 'all' : new Set(sel);
}

export function CtbTable({
  columns,
  rows,
  ariaLabel,
  sortDescriptor,
  onSortChange,
  selectionMode = 'none',
  selectedKeys,
  onSelectionChange,
  status = 'ready',
  emptyContent,
  loadingContent,
  errorContent,
  className,
  bodyScroll = false,
  bodyScrollLabel,
  rowAttributes,
  windowRows,
  cellSelection = false,
  onCellSelectionChange,
  frozenColumns = 0,
  rowHeight: declaredRowHeight,
  columnWindow = false,
  onColumnWidthsChange,
  fitWidth = false,
}: CtbTableProps) {
  const all = status === 'ready' ? rows : [];
  const rootRef = useRef<HTMLDivElement>(null);

  // --- MOVING row window (see `table-window.ts`) ---
  /** A declared row height means virtualisation is requested. Without it the window cannot be computed. */
  const rowHeight = declaredRowHeight !== undefined && declaredRowHeight > 0 ? declaredRowHeight : 0;
  const windowed = bodyScroll && windowRows !== undefined && windowRows > 0 && rowHeight > 0;
  const page = windowRows ?? 0;
  /* The window is stored WHOLE, start and size. It is computed where real sizes exist (in the scroll listener), not
     while rendering: reading `clientHeight` during a render reads the previous frame. */
  const [rowWindow, setRowWindow] = useState<CtbTableRowWindow>({ first: 0, count: page });
  /* The window returns to the start when the SET changes (another filter, another query) or the portion SIZE changes.
     The previous value is kept in STATE, not in a ref: this is the canonical React way to "adjust state when an input
     changes", and it survives a discarded render, which writing to a ref does not guarantee. */
  const resetKey = `${ctbTableRowsSignature(all)}|${page}`;
  const [lastResetKey, setLastResetKey] = useState(resetKey);
  if (windowed && lastResetKey !== resetKey) {
    setLastResetKey(resetKey);
    setRowWindow({ first: 0, count: page });
  }

  // The window is clamped to the set on EVERY render: the set may have shrunk under it, and the stored start would
  // show nothing.
  const shown: CtbTableRowWindow = windowed
    ? {
        first: Math.max(0, Math.min(rowWindow.first, Math.max(0, all.length - rowWindow.count))),
        count: Math.min(rowWindow.count, all.length),
      }
    : { first: 0, count: all.length };
  const items = windowed ? all.slice(shown.first, shown.first + shown.count) : all;
  const spacers = ctbTableRowSpacers(all.length, shown, rowHeight);

  // --- COLUMN WINDOW (see `table-columns.ts`) ---
  /* The measured horizontal geometry is stored, not a ready window: the window is derived from it while rendering, so
     it has exactly one source. Zero width means "not measured yet", and then everything is drawn. */
  const [viewport, setViewport] = useState({ scrollLeft: 0, clientWidth: 0 });
  const columnWidths = columns.map((col) => ctbColumnWidthPx(col.width));
  const columnWin =
    bodyScroll && columnWindow
      ? ctbColumnWindow(columnWidths, frozenColumns, viewport.scrollLeft, viewport.clientWidth)
      : null;

  /**
   * The columns that are ACTUALLY drawn: frozen, left spacer, visible, right spacer. Below this point `columns` is not
   * used at all - not in the grid tracks, the header or the cells: there is one column model, and this is it.
   */
  const drawnColumns: CtbTableColumn[] =
    columnWin === null
      ? columns
      : [
          ...columns.slice(0, Math.min(frozenColumns, columns.length)),
          ...(columnWin.before > 0
            ? [{
                id: CTB_COLUMN_SPACER_LEFT,
                label: t('Columns to the left of the visible area', 'Колонки левее видимой области'),
                labelHidden: true,
                width: `${columnWin.before}px`,
              } as CtbTableColumn]
            : []),
          ...columns.slice(columnWin.first, columnWin.last + 1),
          ...(columnWin.after > 0
            ? [{
                id: CTB_COLUMN_SPACER_RIGHT,
                label: t('Columns to the right of the visible area', 'Колонки правее видимой области'),
                labelHidden: true,
                width: `${columnWin.after}px`,
              } as CtbTableColumn]
            : []),
        ];

  // Edges of column groups: "start" is the first column of a group (it holds the label), "end" is the last. Computed
  // from the columns drawn now: with a column window the first visible column of the group holds the label. React Aria
  // caches headers per column, and a group edge can change while the column itself stays the same (its neighbour was
  // removed), so the edges go into the header's `dependencies` as a string.
  const groupEdges = new Map<string, string>();
  drawnColumns.forEach((col, i) => {
    if (!col.group) return;
    const prev = drawnColumns[i - 1]?.group;
    const next = drawnColumns[i + 1]?.group;
    groupEdges.set(col.id, [prev !== col.group ? 'start' : '', next !== col.group ? 'end' : ''].filter(Boolean).join(' ') || 'middle');
  });
  const groupKey = [...groupEdges].map(([id, edge]) => `${id}:${edge}`).join('|');

  /* The scrollbar is not measured: there is ONE scroll area, the wrapper, so the header and the body share the same
     scrollbar and their tracks cannot diverge. */

  // In opt-in mode the body rowgroup IS the scroll viewport, so it should carry an accessible name. React Aria's
  // TableBody does not forward aria-label to the <tbody>, so it is applied to the real element after render -
  // naming the existing rowgroup, never adding a second element or a duplicate role. React Aria builds its
  // collection in a first pass and emits the real <tbody> in a second internal commit that does not re-render
  // this component, so the name is applied as soon as the element appears and the observer then disconnects -
  // it watches only for that one element, never rows or cells, and never runs again.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const apply = (): boolean => {
      const tbody = root.querySelector('tbody');
      if (!tbody) return false;
      if (bodyScroll && bodyScrollLabel) tbody.setAttribute('aria-label', bodyScrollLabel);
      else tbody.removeAttribute('aria-label');
      return true;
    };
    if (apply()) return;
    const observer = new MutationObserver(() => { if (apply()) observer.disconnect(); });
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [bodyScroll, bodyScrollLabel]);

  /* Loading more on scroll. The WRAPPER is listened to: it is the only scroll area. The check also runs right after
     every addition: one portion may not fill a tall screen, and an unfilled window produces no scroll events, so
     loading would stop for good. */
  useEffect(() => {
    if (!windowed && !columnWindow) return;
    const root = rootRef.current;
    if (!root) return;

    let resize: ResizeObserver | null = null;

    const evaluate = (): void => {
      if (windowed) {
        const next = ctbTableRowWindow(all.length, page, rowHeight, {
          scrollTop: root.scrollTop,
          clientHeight: root.clientHeight,
          scrollHeight: root.scrollHeight,
        });
        // Compared by value: the window is recalculated on every scroll frame, and returning a new object with the
        // same numbers would re-render the table for nothing.
        setRowWindow((cur) => (cur.first === next.first && cur.count === next.count ? cur : next));
      }
      if (columnWindow) {
        // The horizontal geometry is measured on the same element: one scroll area for both axes.
        const scrollLeft = root.scrollLeft;
        const clientWidth = root.clientWidth;
        setViewport((cur) =>
          cur.scrollLeft === scrollLeft && cur.clientWidth === clientWidth ? cur : { scrollLeft, clientWidth },
        );
      }
    };

    root.addEventListener('scroll', evaluate, { passive: true });
    /* A GROWING AREA is as good a reason to draw more as scrolling, and without an observer it is lost. While the
       drawn portion is shorter than the visible part there is nothing to scroll and no scroll events, so the list
       freezes at the first portion WITHOUT a scrollbar. This happens whenever the first measurement hits zero height:
       a table in a dialog or on a hidden tab is mounted before it is shown. */
    resize = new ResizeObserver(evaluate);
    resize.observe(root);
    evaluate();
    window.addEventListener('resize', evaluate);
    return () => {
      root.removeEventListener('scroll', evaluate);
      resize?.disconnect();
      window.removeEventListener('resize', evaluate);
    };
  }, [windowed, columnWindow, page, rowHeight, all.length]);

  /* HOW MANY ROWS THERE REALLY ARE. Only a part is drawn, and assistive technology must know the full number. The
     attribute goes on the existing table; `+1` is the header row, which is a grid row too. */
  useEffect(() => {
    const table = rootRef.current?.querySelector('table');
    if (!table) return;
    // The attribute is also REMOVED. Left over from the previous mode, it would announce the length of another set.
    if (windowed) table.setAttribute('aria-rowcount', String(all.length + 1));
    else table.removeAttribute('aria-rowcount');
  }, [windowed, all.length, items.length]);

  /* --- CELL CURSOR (`cellSelection`) ---
     Everything below works ONLY with `cellSelection` and rests on three decisions that are easy to take for oddities
     and "fix":
     1. THE LISTENERS ARE NATIVE, not React handlers. An interactive cell stops events so that a click on it does not
     move the row selection (including `pointerdown`). React listens on the application ROOT, so a native listener on
     the table wrapper gets the event BEFORE React reaches its handlers, and the cell cursor sees cells that are silent
     for React. A cell's own `onClick` keeps working, because the cursor cancels nothing.
     2. NOTHING IS PUT INTO STATE. A re-render of this table costs seconds (see `windowRows`), and a drag changes the
     range dozens of times per second.
     3. REPAINTING ON EVERY COMMIT. React may rebuild the rows under us (the window drew a portion, new data came), and
     attributes set by hand disappear with the elements. The only way to stay in step with the DOM is to paint again
     after every commit, not only on an event. */
  const cursorRef = useRef<CtbCellCursor | null>(null);
  const paintedRef = useRef<CtbCellRect | null>(null);
  const gridRef = useRef<{ rowIds: readonly string[]; columnIds: readonly string[] }>({ rowIds: [], columnIds: [] });
  const onRangeRef = useRef(onCellSelectionChange);

  useEffect(() => {
    if (!cellSelection) return;
    const root = rootRef.current;
    if (!root) return;

    let dragging = false;

    const bounds = (): CtbGridBounds => ({
      rows: gridRef.current.rowIds.length,
      columns: gridRef.current.columnIds.length,
    });

    const emit = (): void => {
      const notify = onRangeRef.current;
      if (notify === undefined) return;
      const cursor = cursorRef.current;
      if (cursor === null) {
        notify(null);
        return;
      }
      const rect = ctbCellRect(cursor);
      const { rowIds, columnIds } = gridRef.current;
      notify({
        rowIds: rowIds.slice(rect.top, rect.bottom + 1),
        columnIds: columnIds.slice(rect.left, rect.right + 1),
      });
    };

    const apply = (next: CtbCellCursor | null, notify: boolean): void => {
      cursorRef.current = next;
      const rect = next === null ? null : ctbCellRect(next);
      ctbPaintCellSelection(root, paintedRef.current, rect, next?.anchor ?? null);
      paintedRef.current = rect;
      if (notify) emit();
    };

    /** Where the cell under the pointer is. `null` - not a data cell (a header, an empty state). */
    const locate = (target: EventTarget | null): CtbCellPoint | null => {
      if (!(target instanceof Element)) return null;
      const cell = target.closest('th, td');
      const rowEl = cell?.parentElement;
      if (!cell || !(rowEl instanceof HTMLElement) || rowEl.dataset.ctbRowIndex === undefined) return null;
      const column = [...rowEl.children].indexOf(cell);
      if (column < 0) return null;
      return { row: Number(rowEl.dataset.ctbRowIndex), column };
    };

    const reveal = (point: CtbCellPoint): void => {
      const rowEl = root.querySelector<HTMLElement>(`tbody > tr[data-ctb-row-index="${point.row}"]`);
      const cell = rowEl?.children[point.column];
      // With dozens of columns the far ones are outside the visible area, and without scrolling the user would press
      // an arrow into nothing. jsdom has no such method.
      if (cell instanceof HTMLElement && typeof cell.scrollIntoView === 'function') {
        cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.button !== 0) return;
      /* A CELL WITH A CONTROL BELONGS TO THE CONTROL (see `table-cell-control`): people press in it, they do not
         outline it. The previous selection is cleared: a frame left away from the action reads as foreign.
         Asked ONLY OF A DATA CELL, with the same check as `locate`: sorting and filters live in the header, and
         pressing them does not concern the selection. */
      const point = locate(event.target);
      if (point !== null && event.target instanceof Element) {
        const held = event.target.closest('th, td');
        if (held !== null && ctbCellHoldsControl(held)) {
          if (cursorRef.current !== null) apply(null, true);
          return;
        }
      }
      if (point === null) return;
      const current = cursorRef.current;
      // Shift+click EXTENDS from the previous anchor: a range is set by two clicks at its ends, without holding the
      // button across half of the table.
      const next: CtbCellCursor =
        event.shiftKey && current !== null
          ? { anchor: current.anchor, focus: point }
          : { anchor: point, focus: point };
      dragging = true;
      // No text selection while dragging: otherwise a drag over numbers leaves highlighted text behind it.
      root.setAttribute('data-ctb-cell-dragging', '');
      apply(next, false);
    };

    // `pointerover`, not `pointermove`: the event comes on ENTERING a new element, i.e. once per cell crossed instead
    // of once per pixel.
    const onPointerOver = (event: PointerEvent): void => {
      if (!dragging) return;
      const current = cursorRef.current;
      if (current === null) return;
      const point = locate(event.target);
      if (point === null) return;
      if (point.row === current.focus.row && point.column === current.focus.column) return;
      apply({ anchor: current.anchor, focus: point }, false);
    };

    // The WINDOW is listened to: the button may be released outside the table, and an unfinished drag would keep
    // following the pointer without a pressed button.
    const onPointerUp = (): void => {
      if (!dragging) return;
      dragging = false;
      root.removeAttribute('data-ctb-cell-dragging');
      emit();
    };

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      /* KEYS IN A FIELD BELONG TO THE FIELD. The listener is native and stands on the table root: it sees the key
         before React and, by stopping propagation, would cancel the handler of an open editor - Escape would not
         cancel the value and arrows would not move the caret inside it. */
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
      // THE CURSOR SLEEPS UNTIL IT IS WOKEN. Otherwise arrows would stop moving the row selection in every register
      // with this mode on, before the grid was touched at all.
      if (current === null) return;
      if (!CTB_CELL_CURSOR_KEYS.includes(event.key)) return;
      const next = ctbCellCursorAfterKey(current, event.key, event.shiftKey, bounds());
      // The key is taken EVEN at the edge: otherwise an arrow down on the last row would go to the table, and the row
      // selection would jump instead of the cursor staying where it is.
      event.preventDefault();
      event.stopPropagation();
      if (next === null) return;
      apply(next, true);
      reveal(next.focus);
    };

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointerover', onPointerOver);
    root.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      root.removeEventListener('pointerdown', onPointerDown);
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerup', onPointerUp);
      root.removeAttribute('data-ctb-cell-dragging');
      // The mode was switched off or the table unmounted - the frame goes with it instead of staying on the cells.
      ctbPaintCellSelection(root, paintedRef.current, null, null);
      cursorRef.current = null;
      paintedRef.current = null;
    };
  }, [cellSelection]);

  // No dependency list ON PURPOSE: the grid and the frame must match the DOM after EVERY commit, not only when
  // something we thought of listing has changed.
  useEffect(() => {
    onRangeRef.current = onCellSelectionChange;
    if (!cellSelection) return;
    gridRef.current = { rowIds: items.map((row) => row.id), columnIds: columns.map((col) => col.id) };
    const root = rootRef.current;
    if (!root) return;
    const cursor = cursorRef.current;
    // The set may have shrunk under the cursor (another filter or grouping): a selection outside it would name rows
    // that no longer exist.
    const clamped =
      cursor === null ? null : ctbClampCursor(cursor, { rows: items.length, columns: columns.length });
    cursorRef.current = clamped;
    const rect = clamped === null ? null : ctbCellRect(clamped);
    ctbPaintCellSelection(root, paintedRef.current, rect, clamped?.anchor ?? null);
    paintedRef.current = rect;
  });

  /**
   * Frozen columns: the offset of each and a mark on the last one, which draws the edge. Computed from the same
   * `columns` that define the grid tracks. A column with no declared width stops the freezing at itself: its own
   * offset is known, the next ones are not.
   */
  const columnIndex = new Map(drawnColumns.map((col, i) => [col.id, i]));
  const frozen = bodyScroll && frozenColumns > 0 ? ctbFrozenOffsets(drawnColumns, frozenColumns) : [];
  const lastFrozen = frozen.reduce((last, offset, i) => (offset === null ? last : i), -1);

  /** Attributes of a frozen cell - the same for the header and the data cell: it is one column. */
  const frozenProps = (index: number): Record<string, unknown> => {
    const offset = frozen[index];
    if (offset === undefined || offset === null) return {};
    return {
      'data-ctb-frozen': '',
      ...(index === lastFrozen ? { 'data-ctb-frozen-edge': '' } : {}),
      style: { '--ctb-frozen-start': offset } as CSSProperties,
    };
  };

  /* --- COLUMN WIDTHS BY HAND (`onColumnWidthsChange`) ---
     While the edge is dragged the tracks are written straight to the DOM: a re-render of a large register costs seconds, and
     a drag changes the widths dozens of times per second. Before the widths are reported, the tracks are put back, so that
     React finds what it left there. */
  const resizable = bodyScroll && onColumnWidthsChange !== undefined;
  const measured = (): { table: HTMLElement; widths: number[] } | null => {
    const table = rootRef.current?.querySelector<HTMLElement>('[data-ctb="table"]');
    if (!table) return null;
    return { table, widths: [...table.querySelectorAll<HTMLElement>('thead th')].map((th) => th.getBoundingClientRect().width) };
  };
  const reportWidths = (widths: readonly number[]) =>
    onColumnWidthsChange?.(Object.fromEntries(drawnColumns.flatMap((col, i) => (col.fixed ? [] : [[col.id, Math.round(widths[i])]]))));
  const onEdgeDown = (event: ReactPointerEvent<HTMLElement>, index: number) => {
    // The header is a button that sorts: a drag of its edge must not reach it.
    event.stopPropagation();
    const start = measured();
    if (event.button !== 0 || start === null) return;
    event.preventDefault();
    const edge = event.currentTarget;
    const from = event.clientX;
    const before = start.table.style.getPropertyValue('--ctb-table-cols');
    let widths = start.widths;
    edge.setPointerCapture(event.pointerId);
    edge.setAttribute('data-dragging', '');
    const move = (e: PointerEvent) => {
      widths = ctbMoveBorder(start.widths, index, e.clientX - from);
      start.table.style.setProperty('--ctb-table-cols', widths.map((w) => `${w}px`).join(' '));
    };
    const end = (e: PointerEvent) => {
      edge.removeEventListener('pointermove', move);
      edge.removeEventListener('pointerup', end);
      edge.removeEventListener('pointercancel', end);
      edge.removeAttribute('data-dragging');
      start.table.style.setProperty('--ctb-table-cols', before);
      if (e.type === 'pointerup' && widths !== start.widths) reportWidths(widths);
    };
    edge.addEventListener('pointermove', move);
    edge.addEventListener('pointerup', end);
    edge.addEventListener('pointercancel', end);
  };
  /* On the way DOWN, from the wrapper: React Aria takes the arrows of a header cell in the same phase to move the focus, and
     on the way up nothing would be left of them. */
  const onEdgeKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    const id = event.target instanceof HTMLElement ? event.target.dataset.ctbEdge : undefined;
    const index = drawnColumns.findIndex((col) => col.id === id);
    if (index < 0) return;
    event.preventDefault();
    event.stopPropagation();
    const now = measured();
    if (now !== null) reportWidths(ctbMoveBorder(now.widths, index, event.key === 'ArrowLeft' ? -16 : 16));
  };
  /** An edge stands between two columns that may both change. */
  const hasEdge = (index: number) => resizable && drawnColumns[index]?.fixed !== true && drawnColumns[index + 1] !== undefined && drawnColumns[index + 1].fixed !== true;

  /**
   * The place of a row in the DRAWN set - the cell cursor finds a cell by it without asking React. Built ONLY in its
   * own mode: a table without it must not pay for a map over hundreds of rows on every render.
   */
  const rowIndex = cellSelection ? new Map(items.map((row, index) => [row.id, index])) : null;

  const renderState = (): ReactNode => {
    if (status === 'loading') return loadingContent ?? t('Loading…', 'Загрузка…');
    if (status === 'error') return errorContent ?? t('Loading failed', 'Ошибка загрузки');
    return emptyContent ?? t('No data', 'Нет данных');
  };

  return (
    <div
      ref={rootRef}
      className={[styles.scroll, className].filter(Boolean).join(' ')}
      data-body-scroll={bodyScroll ? 'true' : undefined}
      // Virtualisation mark: only this one switches on the fixed row height. A register that is not virtualised keeps
      // its two-line cells untouched.
      data-ctb-fixed-rows={windowed ? '' : undefined}
      data-ctb-fit={resizable || (bodyScroll && fitWidth) ? '' : undefined}
      onKeyDownCapture={resizable ? onEdgeKey : undefined}
    >
      <AriaTable
        aria-label={ariaLabel}
        data-ctb="table"
        data-ctb-grouped={groupEdges.size ? '' : undefined}
        className={styles.table}
        // The ONLY source of tracks for BOTH row groups (subgrid reads it from here). Set only in its own mode, so an
        // ordinary table keeps the native `table-layout: auto`.
        style={
          bodyScroll
            ? ({
                '--ctb-table-cols': columnTracks(drawnColumns),
                // WINDOW SPACERS: the place of rows that are not drawn now. They keep the scrollbar length right -
                // without them a list of five hundred rows would claim to be sixty rows tall.
                '--ctb-rows-before': `${spacers.before}px`,
                '--ctb-rows-after': `${spacers.after}px`,
              } as CSSProperties)
            : undefined
        }
        selectionMode={selectionMode}
        selectedKeys={toSelection(selectedKeys)}
        onSelectionChange={(keys: Selection) =>
          onSelectionChange?.(keys === 'all' ? 'all' : new Set([...keys].map(String)))
        }
        sortDescriptor={
          sortDescriptor
            ? { column: sortDescriptor.column, direction: sortDescriptor.direction }
            : undefined
        }
        onSortChange={(desc: SortDescriptor) =>
          onSortChange?.({ column: String(desc.column), direction: desc.direction ?? 'ascending' })
        }
      >
        <AriaTableHeader columns={drawnColumns} dependencies={[groupKey, resizable ? drawnColumns : null]}>
          {(col: CtbTableColumn) => (
            <AriaColumn
              id={col.id}
              isRowHeader={col.isRowHeader}
              allowsSorting={col.allowsSorting}
              className={styles.columnHeader}
              data-align={col.align ?? 'start'}
              data-label-wrap={col.labelWrap ? 'true' : undefined}
              data-group={col.group ? groupEdges.get(col.id) : undefined}
              // In grid mode the declared `width` IS the column's grid TRACK (see `columnTracks`), so putting it
              // on the header cell as well would be a second, weaker copy of the same fact - and an invalid one
              // for any track value that is not a plain length (`minmax(96px, 1.3fr)`). Native table mode keeps
              // it, because there the header cell is the only place a column width can be stated.
              style={!bodyScroll && col.width ? { width: col.width } : undefined}
              {...frozenProps(columnIndex.get(col.id) ?? -1)}
            >
              {({ allowsSorting, sortDirection }) => (
                <>
                {col.group ? (
                  <span className={styles.columnGroup}>
                    {/* The label is visible on the first column of the group; on the others it is only in the
                        accessible name. */}
                    <span className={groupEdges.get(col.id)?.includes('start') ? undefined : styles.srOnlyLabel}>{col.group}</span>{' '}
                  </span>
                ) : null}
                {/* In a table with edges the name takes the focus of the header: React Aria gives it to the first element that
                    can have one, and without this the edge would get it and Enter would stop sorting. */}
                <span className={styles.columnStack} {...(resizable ? { role: 'presentation', tabIndex: -1 } : {})}>
                  {/* TWO LINES: the name on top, the count under it. On one line the count takes track width from the
                      name, and narrow columns break into syllables. The name comes first because columns with a count
                      are usually a MINORITY: a count on top would push their names to the second line while the others
                      stay on the first, and the names would no longer stand in one row. */}
                <span className={styles.columnInner}>
                  {col.labelHidden ? <span className={styles.srOnlyLabel}>{col.label}</span> : col.label}
                  {allowsSorting ? (
                    <CtbIcon
                      name={
                        sortDirection === 'ascending'
                          ? 'chevron-up'
                          : sortDirection === 'descending'
                            ? 'chevron-down'
                            : 'sort'
                      }
                      size="sm"
                      className={styles.sortIcon}
                    />
                  ) : null}
                </span>
                  {col.count !== undefined && !col.labelHidden ? (
                    <span className={styles.columnCount} data-ctb-column-count={col.id}>
                      {col.count}
                    </span>
                  ) : null}
                </span>
                {hasEdge(columnIndex.get(col.id) ?? -1) ? (
                  <span
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={t(`Width of the column: ${col.label}`, `Ширина колонки: ${col.label}`)}
                    title={t('Drag to change the width, double click for the default', 'Потяните, чтобы изменить ширину; двойной щелчок вернёт как было')}
                    tabIndex={0}
                    className={styles.edge}
                    data-ctb-edge={col.id}
                    onPointerDown={(event) => onEdgeDown(event, columnIndex.get(col.id) ?? -1)}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      onColumnWidthsChange?.(null);
                    }}
                  />
                ) : null}
                </>
              )}
            </AriaColumn>
          )}
        </AriaTableHeader>
        {/* `dependencies` ARE REQUIRED. React Aria caches row content by id and does not rebuild it when something
            outside the render function changes. The column set changes exactly like that (the column window follows
            the scroll), and without this list the header gets the new set while the rows keep the old one; React Aria
            then throws "Cell count must match column count" and the whole application goes down. */}
        <AriaTableBody
          items={items}
          dependencies={[drawnColumns]}
          renderEmptyState={() => <div className={styles.state}>{renderState()}</div>}
        >
          {(row: CtbTableRowData) => (
            <AriaRow
              id={row.id}
              columns={drawnColumns}
              className={styles.row}
              data-ctb-row-index={rowIndex?.get(row.id)}
              {...(rowAttributes?.(row) ?? {})}
            >
              {(col: CtbTableColumn) => (
                <AriaCell
                  className={styles.cell}
                  data-align={col.align ?? 'start'}
                  {...frozenProps(columnIndex.get(col.id) ?? -1)}
                >
                  {row[col.id]}
                </AriaCell>
              )}
            </AriaRow>
          )}
        </AriaTableBody>
      </AriaTable>
    </div>
  );
}

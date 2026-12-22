// WIDTHS OF THE COLUMNS SET BY HAND. The rule: dragging an edge moves the border between two neighbours, so the sum stays the
// same and the table never grows wider than its place. Pure arithmetic; the pointer is handled in `CtbTable`.

/** A column narrower than this cannot be grabbed back. */
export const CTB_COLUMN_MIN = 44;

/** Move the border after the column `index` by `dx` pixels. What one neighbour gains the other loses. */
export function ctbMoveBorder(widths: readonly number[], index: number, dx: number, min: number = CTB_COLUMN_MIN): number[] {
  const next = [...widths];
  const left = widths[index];
  const right = widths[index + 1];
  if (left === undefined || right === undefined) return next;
  // A column that is already narrower keeps its width: the limit stops a drag, it does not push anyone.
  const from = Math.min(min - left, 0);
  const to = Math.max(right - min, 0);
  const move = Math.round(Math.min(to, Math.max(from, dx)));
  next[index] = left + move;
  next[index + 1] = right - move;
  return next;
}

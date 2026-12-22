// Column widths of the list. Kept in this browser as pixels and used as shares, so the table fits a window of any size.

export type Widths = Readonly<Record<string, number>>;
const KEY = 'kanban-list-widths';
/** The narrowest window on which the short columns still get their full width. */
const ENOUGH = 1240;

export function parseWidths(text: string | null): Widths | null {
  try {
    const raw = JSON.parse(text ?? 'null') as unknown;
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const good = Object.entries(raw).filter((e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0);
    return good.length ? Object.fromEntries(good) : null;
  } catch {
    return null;
  }
}

/**
 * The width of a column as a grid track. By default a short column takes its pixels, or the same part of a narrower window,
 * and `null` means a share of the rest. Once the person has moved an edge, every column is a share of the whole.
 */
export function trackOf(id: string, px: number | null, share: number | undefined, widths: Widths | null): string {
  if (widths !== null && id !== 'menu') return `minmax(0, ${widths[id] ?? px ?? 200}fr)`;
  if (px === null) return `minmax(0, ${share ?? 1}fr)`;
  return id === 'menu' ? `${px}px` : `min(${px}px, ${Math.round((px / ENOUGH) * 1000) / 10}%)`;
}

export function readWidths(): Widths | null {
  try {
    return parseWidths(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

export function writeWidths(widths: Widths | null): void {
  try {
    if (widths === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(widths));
  } catch {
    /* a convenience, not data */
  }
}

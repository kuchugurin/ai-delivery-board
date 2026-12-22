// How the list looks in this browser: column widths, kept as pixels and used as shares, so the table fits a window of any size,
// and the groups a person has folded.

export type Widths = Readonly<Record<string, number>>;
const KEY = 'kanban-list-widths';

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
 * The width of a column as a grid track. By default a short column takes its pixels (a narrow window shows fewer of them),
 * and `null` means a share of the rest. Once the person has moved an edge, every column is a share of the whole.
 */
export function trackOf(id: string, px: number | null, share: number | undefined, widths: Widths | null): string {
  if (widths !== null && id !== 'menu') return `minmax(0, ${widths[id] ?? px ?? 200}fr)`;
  if (px === null) return `minmax(0, ${share ?? 1}fr)`;
  return `${px}px`;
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

// Folded groups of the list, by their key ("stage:release").
const CLOSED_KEY = 'kanban-list-closed';

export function readClosed(): ReadonlySet<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function writeClosed(closed: ReadonlySet<string>): void {
  try {
    localStorage.setItem(CLOSED_KEY, JSON.stringify([...closed]));
  } catch {
    /* a convenience, not data */
  }
}

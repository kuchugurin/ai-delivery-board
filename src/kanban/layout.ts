// Where the tiles of a sheet stand. A person puts a tile anywhere and gives it any size, and it is exactly there: empty places stay empty.
// Tiles do not lie on one another: whoever is in the way goes aside or down, as far as needed and no further, and everybody else stands still.
// Pure functions; the sheet itself is CostsCanvas.tsx.

/** In columns and rows of the sheet. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
export interface Place extends Box {
  readonly id: string;
}
export type Layout = readonly Place[];
export type Side = 'left' | 'right' | 'top' | 'bottom';

export const COLUMNS = 24;
export const MIN_W = 4;
export const MIN_H = 3;
export const MAX_H = 40;
/** Nobody works that far down: a place beyond it is a mistake in what was kept. */
const MAX_Y = 1000;

export const heightOf = (m: Layout): number => Math.max(0, ...m.map((p) => p.y + p.h));
const between = (n: number, least: number, most: number): number => Math.min(most, Math.max(least, n));
const shared = (a: number, aSize: number, b: number, bSize: number): number => Math.max(0, Math.min(a + aSize, b + bSize) - Math.max(a, b));
const overlap = (a: Box, b: Box): number => shared(a.x, a.w, b.x, b.w) * shared(a.y, a.h, b.y, b.h);

/** Rows of tiles as they are written down: a height, and the tiles with their widths. The widths of a row are brought to the whole of it. */
export function rows(...list: readonly (readonly [number, readonly (readonly [string, number])[]])[]): Layout {
  let y = 0;
  return list.flatMap(([h, tiles]) => {
    if (tiles.length === 0) return [];
    const whole = tiles.reduce((n, [, w]) => n + w, 0);
    let before = 0;
    const row = tiles.map(([id, w]): Place => {
      const x = Math.round((before / whole) * COLUMNS);
      before += w;
      return { id, x, y, w: Math.round((before / whole) * COLUMNS) - x, h };
    });
    y += h;
    return row;
  });
}

/** One large tile, and small ones in a column beside it. */
export const beside = ([id, w]: readonly [string, number], h: number, small: readonly string[]): Layout => [{ id, x: 0, y: 0, w, h: h * small.length }, ...small.map((s, i) => ({ id: s, x: w, y: i * h, w: COLUMNS - w, h }))];
/** The second part stands under the first one. */
export const under = (top: Layout, bottom: Layout): Layout => [...top, ...bottom.map((p) => ({ ...p, y: p.y + heightOf(top) }))];

const isPlace = (p: Box): boolean => [p.x, p.y, p.w, p.h].every(Number.isInteger) && p.x >= 0 && p.y >= 0 && p.y <= MAX_Y && p.w >= MIN_W && p.h >= MIN_H && p.h <= MAX_H && p.x + p.w <= COLUMNS;
/** Every tile is within the sheet, and none lies on another. */
export const isGood = (m: Layout): boolean => m.every(isPlace) && !m.some((a, i) => m.slice(i + 1).some((b) => overlap(a, b) > 0));

/** The order of reading: from the top, and from the left in a row. */
export const inOrder = (m: Layout): Layout => [...m].sort((a, b) => a.y - b.y || a.x - b.x);

/** One after another from the top: who would lie on those that already stand goes down under them. */
function settle(first: Layout, others: Layout): Layout {
  const done = [...first];
  for (const p of inOrder(others)) {
    let y = p.y;
    for (;;) {
      const below = Math.max(...done.filter((d) => overlap(d, { ...p, y }) > 0).map((d) => d.y + d.h), y);
      if (below === y) break;
      y = below;
    }
    done.push({ ...p, y });
  }
  return done;
}
/** In the order they had, and the same object when nothing has changed. */
function likeBefore(m: Layout, now: Layout): Layout {
  const list = m.map((p) => {
    const n = now.find((x) => x.id === p.id) ?? p;
    return n.x === p.x && n.y === p.y && n.w === p.w && n.h === p.h ? p : n;
  });
  return list.every((p, i) => p === m[i]) ? m : list;
}

/**
 * `me` stands here now, and the others make way. Whoever is under it goes aside, if there is room right beside it, or to the place that `me` has
 * left, if it was half covered and fits there: so two tiles change places. Everybody else goes down.
 */
function giveWay(m: Layout, me: Place, left: Box | null): Layout {
  const others = m.filter((p) => p.id !== me.id);
  const stand = [me, ...others.filter((p) => overlap(p, me) === 0)];
  const down: Place[] = [];
  for (const p of others.filter((x) => overlap(x, me) > 0).sort((a, b) => overlap(b, me) - overlap(a, me))) {
    const aside = [me.x - p.w, me.x + me.w].map((x) => ({ ...p, x })).sort((a, b) => Math.abs(a.x - p.x) - Math.abs(b.x - p.x));
    const half = left !== null && overlap(p, me) * 2 >= Math.min(p.w * p.h, me.w * me.h);
    const to = [...aside, ...(half ? [{ ...p, x: left.x, y: left.y }] : [])].find((a) => isPlace(a) && [...stand, ...others].every((q) => q.id === p.id || overlap(a, q) === 0));
    (to ? stand : down).push(to ?? p);
  }
  return likeBefore(m, settle([me], [...stand.slice(1), ...down]));
}

/** The tile stands here now. */
export function moveTo(m: Layout, id: string, x: number, y: number): Layout {
  const from = m.find((p) => p.id === id);
  return from ? giveWay(m, { ...from, x: between(Math.round(x), 0, COLUMNS - from.w), y: between(Math.round(y), 0, MAX_Y) }, from) : m;
}

/** These sides of the tile are moved by `dx` columns and `dy` rows; the opposite ones stand still. */
export function resize(m: Layout, id: string, sides: readonly Side[], dx: number, dy: number): Layout {
  const from = m.find((p) => p.id === id);
  if (!from) return m;
  let { x, y, w, h } = from;
  const [right, bottom] = [x + w, y + h];
  if (sides.includes('right')) w = between(w + Math.round(dx), MIN_W, COLUMNS - x);
  if (sides.includes('bottom')) h = between(h + Math.round(dy), MIN_H, MAX_H);
  if (sides.includes('left')) {
    x = between(x + Math.round(dx), 0, right - MIN_W);
    w = right - x;
  }
  if (sides.includes('top')) {
    y = between(y + Math.round(dy), Math.max(0, bottom - MAX_H), bottom - MIN_H);
    h = bottom - y;
  }
  return giveWay(m, { id, x, y, w, h }, null);
}

/** A narrow window: the same tiles in the same order, one or two side by side, each as high as it needs. */
export function stacked(m: Layout, side: 1 | 2, need: (id: string) => number = (id) => m.find((p) => p.id === id)?.h ?? MIN_H, alone: (id: string) => boolean = () => false): Layout {
  const lines: Place[][] = [];
  for (const p of inOrder(m)) {
    const line = lines.at(-1);
    if (line && line.length < side && !alone(p.id) && !line.some((x) => alone(x.id))) line.push(p);
    else lines.push([p]);
  }
  return rows(...lines.map((line) => [Math.max(...line.map((p) => need(p.id))), line.map((p) => [p.id, 1] as const)] as const));
}

// ---------------------------------------------------------------------------------------------- what the browser remembers

const keyOf = (name: string) => `kanban-tiles-${name}`;

/** What somebody has laid out; `null`: nothing that can be used. A tile that was not there yet stands under the others, one that is gone is left out. */
export function parseLayout(text: string | null, start: Layout): Layout | null {
  try {
    const raw = JSON.parse(text ?? 'null') as unknown;
    if (!Array.isArray(raw)) return null;
    const kept = raw.map((p: Place): Place => ({ id: p.id, x: p.x, y: p.y, w: p.w, h: p.h })).filter((p) => start.some((s) => s.id === p.id));
    if (kept.length === 0 || new Set(kept.map((p) => p.id)).size !== kept.length || !isGood(kept)) return null;
    const added = start.filter((s) => !kept.some((p) => p.id === s.id));
    const top = Math.min(...added.map((p) => p.y));
    return under(kept, added.map((p) => ({ ...p, y: p.y - top })));
  } catch {
    return null;
  }
}

export function readLayout(name: string, start: Layout): Layout | null {
  try {
    return parseLayout(localStorage.getItem(keyOf(name)), start);
  } catch {
    return null;
  }
}

export function writeLayout(name: string, m: Layout | null): void {
  try {
    if (m === null) localStorage.removeItem(keyOf(name));
    else localStorage.setItem(keyOf(name), JSON.stringify(m));
  } catch {
    /* a convenience, not data */
  }
}

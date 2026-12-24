// The sheet of tiles: a tile stands exactly where a person has put it, nobody lies on anybody, and what was laid out is found again.
import { describe, expect, it } from 'vitest';
import { COLUMNS, MAX_H, MIN_H, MIN_W, beside, heightOf, inOrder, isGood, moveTo, parseLayout, resize, rows, stacked, under } from '../src/kanban/layout';
import type { Layout, Side } from '../src/kanban/layout';

const SHEET = rows([6, [['a', 3], ['b', 3], ['c', 3], ['d', 3]]], [7, [['e', 3], ['f', 6], ['g', 3]]], [6, [['h', 4], ['i', 4], ['j', 4]]]);
const at = (m: Layout, id: string) => {
  const p = m.find((x) => x.id === id);
  return p ? [p.x, p.y, p.w, p.h] : null;
};
const moved = (was: Layout, now: Layout) => now.filter((p) => String(at(was, p.id)) !== String(at(now, p.id))).map((p) => p.id);
const SIDES: readonly (readonly Side[])[] = [['left'], ['right'], ['top'], ['bottom'], ['left', 'top'], ['right', 'top'], ['left', 'bottom'], ['right', 'bottom']];

describe('a sheet of tiles', () => {
  it('is written in rows, and every row takes the whole width', () => {
    expect(isGood(SHEET)).toBe(true);
    expect(rows([4, [['x', 3], ['y', 3], ['z', 3]]]).map((p) => p.w)).toEqual([8, 8, 8]);
    expect(rows([4, [['x', 5], ['y', 2], ['z', 4]]], [3, []], [3, [['q', 1]]]).filter((p) => p.y === 0).reduce((n, p) => n + p.w, 0)).toBe(COLUMNS);
  });

  it('a tile is put on an empty place, and nobody else moves', () => {
    const m = moveTo(SHEET, 'a', 9, 25);
    expect([at(m, 'a'), moved(SHEET, m)]).toEqual([[9, 25, 6, 6], ['a']]); // under everything, and where it stood is empty
    const again = moveTo(m, 'j', 0, 0);
    expect([at(again, 'j'), at(again, 'e'), at(again, 'b')]).toEqual([[0, 0, 8, 6], at(SHEET, 'e'), [6, 6, 6, 6]]); // wider than the empty place: "b" gives way
  });

  it('a tile put on another of its size changes places with it', () => {
    const m = moveTo(SHEET, 'a', 18, 0);
    expect([at(m, 'a'), at(m, 'd'), moved(SHEET, m)]).toEqual([at(SHEET, 'd'), at(SHEET, 'a'), ['a', 'd']]);
    expect(moveTo(m, 'a', 0, 0)).toEqual(SHEET);
    expect([moveTo(SHEET, 'a', 0, 0), moveTo(SHEET, 'nobody', 3, 3)]).toEqual([SHEET, SHEET]);
  });

  it('a narrow tile is put before a wide one: that one goes aside, not down', () => {
    const m = rows([12, [['chart', 16], ['month', 8]]], [8, [['x', 12], ['y', 12]]]);
    const now = moveTo(m, 'month', 0, 0);
    expect([at(now, 'month'), at(now, 'chart'), at(now, 'x')]).toEqual([[0, 0, 8, 12], [8, 0, 16, 12], at(m, 'x')]);
    expect(moveTo(now, 'month', 16, 0)).toEqual(m);
    // In a row with room to spare a tile that grows moves its neighbour along.
    const loose = resize(m, 'month', ['left'], 3, 0);
    expect(at(resize(loose, 'chart', ['right'], -4, 0), 'chart')).toEqual([0, 0, 12, 12]);
    expect(at(resize(resize(m, 'chart', ['right'], -6, 0), 'month', ['left'], -9, 0), 'chart')).toEqual([0, 12, 10, 12]);
    expect(at(resize([{ id: 'p', x: 0, y: 0, w: 6, h: 5 }, { id: 'q', x: 6, y: 0, w: 6, h: 5 }], 'p', ['right'], 4, 0), 'q')).toEqual([10, 0, 6, 5]);
  });

  it('nobody jumps over the sheet because an edge is pulled', () => {
    const m: Layout = [{ id: 'up', x: 0, y: 0, w: 6, h: 12 }, { id: 'mid', x: 6, y: 0, w: 12, h: 9 }, { id: 'low', x: 0, y: 12, w: 12, h: 8 }];
    expect(at(resize(m, 'low', ['top'], 0, -2), 'up')).toEqual([0, 20, 6, 12]); // there is room at the right end of the sheet, but not beside it
  });

  it('who is in the way and has no room aside goes down, and no further than needed', () => {
    const m = resize(SHEET, 'a', ['right', 'bottom'], 2, 3);
    expect(at(m, 'a')).toEqual([0, 0, 8, 9]);
    expect([at(m, 'b'), at(m, 'e'), at(m, 'c'), at(m, 'd'), at(m, 'g')]).toEqual([[6, 9, 6, 6], [0, 9, 6, 7], at(SHEET, 'c'), at(SHEET, 'd'), at(SHEET, 'g')]);
    expect(isGood(m)).toBe(true);
  });

  it('is pulled by any side, and the opposite one stands still', () => {
    expect(at(resize(SHEET, 'f', ['left'], 3, 0), 'f')).toEqual([9, 6, 9, 7]);
    expect(at(resize(SHEET, 'f', ['top'], 0, 2), 'f')).toEqual([6, 8, 12, 5]);
    expect(at(resize(SHEET, 'f', ['left', 'top'], -2, -1), 'f')).toEqual([4, 5, 14, 8]);
    expect(moved(SHEET, resize(SHEET, 'f', ['left', 'right'], 0, 0))).toEqual([]);
  });

  it('does not leave the sheet, and does not become smaller than can be read', () => {
    expect([at(moveTo(SHEET, 'f', 99, -5), 'f'), at(moveTo(SHEET, 'f', -9, 6), 'f')]).toEqual([[12, 0, 12, 7], [0, 6, 12, 7]]);
    for (const sides of SIDES) for (const by of [-99, 99]) {
      const [x = -1, y = -1, w = 0, h = 0] = at(resize(SHEET, 'f', sides, by, by), 'f') ?? [];
      expect([x >= 0, y >= 0, w >= MIN_W, x + w <= COLUMNS, h >= MIN_H, h <= MAX_H]).toEqual(Array(6).fill(true));
    }
  });

  it('after any three thousand actions every tile is where it was put, and nobody lies on anybody', () => {
    let seed = 7;
    const any = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    let m: Layout = SHEET;
    let changed = 0;
    for (let i = 0; i < 3000; i += 1) {
      const id = m[any(m.length)]?.id ?? '';
      const was = m;
      const [, , w = 0] = at(m, id) ?? [];
      const [x, y] = [any(COLUMNS - w + 1), any(30)];
      const move = any(3) > 0;
      m = move ? moveTo(m, id, x, y) : resize(m, id, SIDES[any(8)] ?? [], any(9) - 4, any(9) - 4);
      if (m !== was) changed += 1;
      if (!isGood(m) || (move && String(at(m, id)?.slice(0, 2)) !== String([x, y]))) throw new Error(`after action ${i}: ${JSON.stringify(m)}`);
    }
    expect(changed).toBeGreaterThan(2000);
    expect(m.map((p) => p.id)).toEqual(SHEET.map((p) => p.id));
  });

  it('in a narrow window keeps the order, one or two side by side', () => {
    const one = stacked(SHEET, 1);
    expect(one.map((p) => p.id).join('')).toBe('abcdefghij');
    expect(one.every((p) => p.w === COLUMNS)).toBe(true);
    const two = stacked(SHEET, 2);
    expect([isGood(one), isGood(two), heightOf(two)]).toEqual([true, true, 6 + 6 + 7 + 7 + 6]);
    expect(heightOf(stacked(SHEET, 1, (id) => (id === 'a' ? 5 : 3)))).toBe(5 + 9 * 3);
  });

  it('may have a large tile with small ones beside it, and in a narrow window that one stands alone', () => {
    const m = under(beside(['big', 16], 3, ['a', 'b', 'c']), rows([6, [['d', 6], ['e', 6]]]));
    expect([isGood(m), heightOf(m)]).toEqual([true, 15]);
    const two = stacked(m, 2, () => 6, (id) => id === 'big');
    expect(two.find((p) => p.id === 'big')).toMatchObject({ w: COLUMNS, y: 0 });
    expect(two.filter((p) => p.y === 6).map((p) => p.id)).toEqual(['a', 'b']);
  });
});

describe('what is remembered', () => {
  it('is found again, with its empty places', () => {
    const mine = moveTo(SHEET, 'a', 9, 25);
    expect(parseLayout(JSON.stringify(mine), SHEET)).toEqual(mine);
  });

  it('outlives a new tile and a tile that is gone', () => {
    const mine = moveTo(SHEET, 'a', 9, 25);
    const more = parseLayout(JSON.stringify(mine), [...SHEET, { id: 'new', x: 4, y: 3, w: 8, h: 5 }]) as Layout;
    expect([more.slice(0, -1), at(more, 'new')]).toEqual([mine, [4, 31, 8, 5]]);
    expect(parseLayout(JSON.stringify(mine), SHEET.slice(1))).toEqual(mine.slice(1));
  });

  it('is not used when it is broken', () => {
    const cases = ['', 'null', '{}', '[1]', '[]', JSON.stringify([...SHEET, SHEET[0]]), ...[{ x: 0 }, { w: 1 }, { y: 0.5 }, { h: 1e9 }, { y: 1e9 }, { x: -1 }].map((x) => JSON.stringify(SHEET.map((p) => ({ ...p, ...x }))))];
    expect(cases.map((x) => parseLayout(x, SHEET))).toEqual(cases.map(() => null));
    expect(parseLayout(null, SHEET)).toBe(null);
    expect(inOrder(SHEET)).toEqual(SHEET);
  });
});

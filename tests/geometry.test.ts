// The card window opens at the right edge whatever happened to the browser window, and stays where the person has put it.
import { describe, expect, it } from 'vitest';
import { HEAD_HEIGHT, PANEL_MAX, PANEL_MIN, PANEL_WIDTH, docked, inside, widthOf } from '../src/kanban/geometry';

describe('the card window', () => {
  it('stands at the right edge of a window of any size', () => {
    const gaps = [1280, 1536, 1916, 3440].map((width) => {
      const g = docked({ width, height: 900 }, PANEL_WIDTH);
      expect(g.width).toBe(PANEL_WIDTH);
      // The search in the right corner stays in reach.
      expect(g.y).toBeGreaterThan(HEAD_HEIGHT);
      return width - g.x - g.width;
    });
    expect(new Set(gaps).size).toBe(1);
    expect(gaps[0]).toBeLessThan(30);
  });

  it('narrows in a narrow window and does not leave it', () => {
    const g = docked({ width: 420, height: 700 }, PANEL_WIDTH);
    expect(g.x).toBeGreaterThanOrEqual(0);
    expect(g.x + g.width).toBeLessThanOrEqual(420);
  });

  it('placed by hand it stays, and a smaller browser window only pushes it back inside', () => {
    const placed = { x: 900, y: 300, width: 600, height: 500 };
    expect(inside({ width: 1916, height: 940 }, placed)).toEqual(placed);
    expect(inside({ width: 1000, height: 600 }, placed)).toEqual({ x: 400, y: 100, width: 600, height: 500 });
  });

  it('a stored width is used only if a window can have it', () => {
    expect([widthOf('700'), widthOf(null), widthOf('x'), widthOf(String(PANEL_MIN - 1)), widthOf(String(PANEL_MAX + 1))]).toEqual([700, PANEL_WIDTH, PANEL_WIDTH, PANEL_WIDTH, PANEL_WIDTH]);
  });
});

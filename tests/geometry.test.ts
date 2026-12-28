// The card window opens in the middle whatever happened to the browser window, and stays where the person has put it.
import { describe, expect, it } from 'vitest';
import { HEAD_HEIGHT, PANEL_MAX, PANEL_MIN, PANEL_WIDTH, centred, inside, widthOf } from '../src/kanban/geometry';

describe('the card window', () => {
  it('stands in the middle of a window of any size, below the tabs and the search', () => {
    for (const width of [1280, 1536, 1916, 3440]) {
      const g = centred({ width, height: 900 }, PANEL_WIDTH);
      expect(g.width).toBe(PANEL_WIDTH);
      expect(Math.abs(g.x - (width - g.x - g.width))).toBeLessThanOrEqual(1);
      expect(g.y).toBeGreaterThan(HEAD_HEIGHT);
    }
  });

  it('narrows in a narrow window and does not leave it', () => {
    const g = centred({ width: 420, height: 700 }, PANEL_WIDTH);
    expect(g.x).toBeGreaterThanOrEqual(0);
    expect(g.x + g.width).toBeLessThanOrEqual(420);
  });

  it('is whole on a low screen too, such as a phone on its side: its last line is the decision', () => {
    for (const [width, height] of [[844, 390], [667, 375], [1280, 400], [360, 300]] as const) {
      const g = centred({ width, height }, PANEL_WIDTH);
      expect([g.y >= 0, g.y + g.height <= height, g.height >= Math.min(320, height)], `${width}x${height}`).toEqual([true, true, true]);
    }
    // Where there is room, it does not go over the tabs.
    expect(centred({ width: 1280, height: 520 }, PANEL_WIDTH).y).toBe(centred({ width: 1280, height: 900 }, PANEL_WIDTH).y);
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

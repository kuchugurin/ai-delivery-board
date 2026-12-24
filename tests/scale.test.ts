import { describe, expect, it } from 'vitest';
import { bucketName, bucketShort, named, ticksOf } from '../src/kanban/scale';

describe('the scales of the chart', () => {
  it('the sums at its side are round, and none stands higher than the highest column', () => {
    expect([0, -1, Number.NaN].map(ticksOf)).toEqual([[], [], []]);
    expect(ticksOf(202)).toEqual([50, 100, 150, 200]);
    expect(ticksOf(300)).toEqual([100, 200, 300]);
    expect(ticksOf(0.04).map((x) => Number(x.toFixed(4)))).toEqual([0.01, 0.02, 0.03, 0.04]);
    for (let max = 0.013; max < 5e9; max *= 1.37) {
      const ticks = ticksOf(max);
      expect(ticks.at(-1)).toBeLessThanOrEqual(max * 1.000001);
      // The last one is not far from the top.
      expect(ticks.at(-1)).toBeGreaterThan(max * 0.66);
      expect(ticks.length).toBeGreaterThanOrEqual(2);
      expect(ticks.length).toBeLessThanOrEqual(5);
    }
  });

  it('days are written under the columns as far as there is room, and the last one always', () => {
    expect(named(5, 1000)).toEqual([0, 1, 2, 3, 4]);
    expect(named(30, 640)).toEqual([2, 5, 8, 11, 14, 17, 20, 23, 26, 29]);
    expect(named(30, 0)).toEqual([29]);
    expect(named(0, 500)).toEqual([]);
  });

  it('a column is called by its day, its week or its month', () => {
    expect([bucketName('day', '2026-12-05'), bucketName('week', '2026-11-30'), bucketName('month', '2026-12-01')]).toEqual(['5 Dec', '30 Nov - 6 Dec', 'Dec 2026']);
    expect([bucketShort('week', '2026-11-30'), bucketShort('month', '2026-12-01')]).toEqual(['30 Nov', 'Dec']);
  });
});

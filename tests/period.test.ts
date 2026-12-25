// The time that is looked at, and the one it is compared with.
import { describe, expect, it } from 'vitest';
import { comparedWith, isFilled, periodOf } from '../src/domain/period';

const [FROM, TO] = ['2025-01-15', '2026-03-31'];
const said = (asked: string, to = TO) => ((x) => [x.from, x.was?.from ?? null, x.was?.to ?? null])(periodOf(asked, to, FROM));

describe('a period', () => {
  it('of so many days ends today, and stands beside as many days before it', () => {
    expect(said('7')).toEqual(['2026-03-25', '2026-03-18', '2026-03-24']);
    expect(said('30')).toEqual(['2026-03-02', '2026-01-31', '2026-03-01']);
  });

  it('of the calendar begins with its first day, and is compared with as many days of the one before', () => {
    expect(said('month', '2026-03-10')).toEqual(['2026-03-01', '2026-02-01', '2026-02-10']);
    expect(said('quarter', '2026-05-02')).toEqual(['2026-04-01', '2026-01-01', '2026-02-01']);
    expect(said('half', '2026-07-01')).toEqual(['2026-07-01', '2026-01-01', '2026-01-01']);
    expect(said('year', '2026-01-03')).toEqual(['2026-01-01', '2025-01-01', '2025-01-03']);
  });

  it('is never compared with its own days, when the one before was shorter', () => {
    expect(said('month')).toEqual(['2026-03-01', '2026-02-01', '2026-02-28']);
    expect(said('year', '2024-12-31')).toEqual(['2024-01-01', '2023-01-01', '2023-12-31']);
  });

  it('is all the time for everything else, and that is compared with nothing', () => {
    for (const asked of ['0', '', 'decade', '-5', '31']) expect(said(asked)).toEqual([FROM, null, null]);
    expect(periodOf('0', TO, null).from).toBe(TO);
  });

  it('is compared only with a time that the work filled: after a half empty one everything looks like growth', () => {
    const march = periodOf('month', '2026-03-10', null);
    for (const first of ['2024-05-01', '2026-02-01', '2026-02-02']) expect(comparedWith(march, first)).toEqual({ from: '2026-02-01', to: '2026-02-10' });
    for (const first of ['2026-02-03', '2026-02-10', '2026-03-01', null]) expect(comparedWith(march, first)).toBeNull();
    // A tenth of a year is more than a tenth of a week.
    expect([isFilled({ from: '2025-01-01', to: '2025-12-31' }, '2025-02-06'), isFilled({ from: '2025-01-01', to: '2025-12-31' }, '2025-02-07')]).toEqual([true, false]);
    expect(comparedWith(periodOf('0', TO, FROM), FROM)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { beachSections, crossings, withinWidth } from './beach-sections';
import type { Pt } from './data';

describe('South Beach section measurements (#1218)', () => {
  it('closes the sand polygon but leaves the survey line open, counting a vertex only once', () => {
    const points: Pt[] = [[0, -1], [8, -1], [7, 0], [6, 1], [2, 1]];
    expect(crossings(points, 0)).toEqual([7]);
    expect(crossings(points, 0, true)).toEqual([1, 7]);
    expect(crossings(points, 2, true)).toEqual([]);
  });

  it('treats both ends of the five metre width tolerance as inclusive', () => {
    expect([-5.01, -5, 0, 5, 5.01].map(withinWidth)).toEqual([false, true, true, true, false]);
  });

  it('tracks the Atlantic CUSP edge at each control independently of the dune-side width error', () => {
    const rows = beachSections();
    expect(rows.map((r) => [r.id, r.target])).toEqual([['sb-25.775', 103], ['sb-25.780', 134], ['sb-25.790', 112]]);
    for (const row of rows) {
      expect(Math.abs(row.cuspDelta), row.id).toBeLessThanOrEqual(2);
      expect(row.error).toBeCloseTo(row.eastDelta - row.westDelta, 2);
      expect(row.photo).toBeGreaterThan(0);
    }
  });
});

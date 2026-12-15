import { describe, expect, it } from 'vitest';
import { curvedRows, roundRing } from './smooth-outline';

/** The largest turn (degrees) between consecutive edges of a closed ring. */
function sharpest(ring: readonly (readonly [number, number])[]): number {
  let most = 0;
  for (let i = 0; i < ring.length; i++) {
    const [a, b, c] = [ring[(i + ring.length - 1) % ring.length]!, ring[i]!, ring[(i + 1) % ring.length]!];
    const t = Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
    most = Math.max(most, Math.abs((t * 180) / Math.PI));
  }
  return most;
}

describe('smooth Miami ground outlines (Lummus Park hard edges)', () => {
  it('rounds a lawn corner into short turns, staying within reach of the traced corner and never outside the shape', () => {
    const square: [number, number][] = [[0, 0], [40, 0], [40, 40], [0, 40]];
    const round = roundRing(square);
    expect(sharpest(square)).toBe(90);
    expect(sharpest(round)).toBeLessThanOrEqual(30);
    for (const [x, z] of round) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(40);
      expect(z).toBeGreaterThanOrEqual(0);
      expect(z).toBeLessThanOrEqual(40);
    }
    // The corner moves in at most a few metres (an arc 9 m along each edge).
    const nearest = Math.min(...round.map(([x, z]) => Math.hypot(x, z)));
    expect(nearest).toBeLessThan(4);
  });

  it('leaves an already curved trace alone', () => {
    const circle = Array.from({ length: 36 }, (_, i): [number, number] => [Math.cos((i / 36) * 2 * Math.PI) * 20, Math.sin((i / 36) * 2 * Math.PI) * 20]);
    expect(roundRing(circle)).toEqual(circle);
  });

  it("bends a walk through its kinks: rows meet edge to edge, each piece's turn small, the curve near the data's points", () => {
    // A zig-zag walk 6 m wide (Lummus Park's serpentine is traced as straight runs between nodes).
    const pts = [0, 0, 20, 0, 35, 12, 55, 12, 70, 0];
    const xz = Float64Array.from(pts);
    const [first, last] = [0, pts.length / 2 - 1];
    const pieces = [0, 1, 2, 3].map((p) => curvedRows(xz, p, first, last, 3));
    for (let p = 0; p + 1 < pieces.length; p++) expect(pieces[p]!.at(-1)).toEqual(pieces[p + 1]![0]);
    const centre = pieces.flatMap((rows, p) => rows.slice(p ? 1 : 0).map(([l, r]) => [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2] as const));
    // Within a couple of metres of every traced point (the arcs cut inside the corners).
    for (let i = 0; i < pts.length; i += 2) expect(Math.min(...centre.map(([x, z]) => Math.hypot(x - pts[i]!, z - pts[i + 1]!)))).toBeLessThan(2);
    let worst = 0;
    for (let i = 1; i + 1 < centre.length; i++) {
      const [a, b, c] = [centre[i - 1]!, centre[i]!, centre[i + 1]!];
      const t = Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
      worst = Math.max(worst, Math.abs((t * 180) / Math.PI));
    }
    // The straight trace turns ~37-39 degrees at each node.
    expect(worst).toBeLessThan(12);
    // Every row is the walk's full width.
    for (const rows of pieces) for (const [l, r] of rows) expect(Math.hypot(l[0] - r[0], l[1] - r[1])).toBeCloseTo(6, 6);
  });

  it('draws a straight walk as one piece', () => {
    expect(curvedRows(Float64Array.from([0, 0, 10, 0, 30, 0]), 0, 0, 2, 1)).toHaveLength(2);
  });
});

import { edgeFrames, type EdgeFrame } from './tower-record';

type Pt = [number, number];

// The surveyed east edge runs from south to north, left to right from the pool.
export const seasonsBlade = (width: number) => width * 0.28;

/** The east photograph shows a narrow white blade about a third of the way
 * across the elevation. Its head and the rectangular screen sit INSIDE the
 * LiDAR roof window. Same parts for the tower batch and the hero bake. */
export function seasonsRoof(ring: readonly (readonly [number, number])[], deck: number, top: number) {
  const east = edgeFrames(ring).reduce((a, b) => a.nx > b.nx ? a : b);
  const width = east.len;
  const blade = seasonsBlade(width);
  const roof = (u0: number, u1: number, back: number, depth: number, y0: number, y1: number, finish: string) =>
    ({ outline: seasonsBox(east, u0, u1, -back - depth, -back), y0, y1, finish });
  return [
    roof(blade + 1, width - 1, 2, 18, deck, top - 0.8, '#89a8b3'),
    roof(blade - 0.85, blade + 0.85, 0, 7, deck, top, '#e1dcd0'),
    roof(0.6, width - 0.6, 0.15, 0.85, top - 1.95, top - 0.95, '#dce1df'),
    ...[0.6, width - 1.4].map(u => roof(u, u + 0.8, 0.15, 0.85, deck, top - 1.95, '#dce1df')),
  ];
}

export function seasonsBox(f: EdgeFrame, u0: number, u1: number, o0: number, o1: number): Pt[] {
  const p = (u: number, o: number): Pt => [f.ax + f.dx * u + f.nx * o, f.az + f.dz * u + f.nz * o];
  return [p(u0, o0), p(u1, o0), p(u1, o1), p(u0, o1)];
}

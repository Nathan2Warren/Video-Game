import { miamiToWorld } from './frame';

/** The open switchbacks in the slot west of the tank. Each flight /
 * landing is one walk plane. The three edges that meet the decks use
 * the packed decimetre heights of those decks. The short middle landing
 * is the existing west bridge at 16.8 m. */
export const FROST_STAIRS = [
  // left, right, start z, end z, bottom, top
  [-5649.55, -5647.35, -1102, -1126, 4, 10.9],
  [-5649.55, -5640.85, -1126, -1128.6, 10.9, 10.9],
  [-5642.45, -5640.85, -1126, -1122, 10.9, 10.9],
  [-5647.35, -5645.05, -1126, -1115.5, 10.9, 16.8],
  [-5645.05, -5642.65, -1115.5, -1129, 16.8, 24.1],
  [-5645.05, -5641.5, -1129, -1131.6, 24.1, 24.1],
] as const;

/** An upward-wound strip for Rapier. Using the pitch through the tread
 * noses keeps the visual steps within one riser without a collider per
 * tread. Only the part containing Frost's plinth owns these surfaces. */
export function frostStairMesh(base: number, vertex: (x: number, y: number, z: number) => void, tri: (i: number, j: number, k: number) => void): void {
  const point = (x: number, z: number, h: number) => {
    const w = miamiToWorld(x, z);
    vertex(w.x, base + h, w.z);
  };
  let i = 0;
  for (const [left, right, start, end, low, high] of FROST_STAIRS) {
    const [a, b] = end < start ? [left, right] : [right, left];
    point(a, start, low);
    point(b, start, low);
    point(b, end, high);
    point(a, end, high);
    tri(i, i + 1, i + 2);
    tri(i, i + 2, i + 3);
    i += 4;
  }
}

import type { ZonePiece } from '../../physics';
import { miamiToWorld } from './frame';
import { beachColliderPieces } from './stations';

/**
 * Coral limestone seats beside the sand courts. These quadratic curves are estimates in packet metres,
 * south to north, just east of the 6 m wide walks w293375998 and w293376003. End each run before the
 * next lamp and break well clear of the walkovers at 7th and 8th. See docs/miami/approximations.md.
 */
const arcs = [
  [[109.36, -175.2], [107.86, -181], [107.06, -186.5]],
  [[106.4, -194.8], [105, -199.2], [104.6, -203.5]],
  [[101.02, -229.01], [100.92, -236.1], [99.6, -243.12]],
  [[99.1, -248.3], [98.13, -255.15], [98.01, -262.15]],
  [[97.09, -268.25], [97.42, -275.4], [96.05, -282.65]],
  [[95.45, -288.81], [95.56, -295.43], [94.28, -302.45]],
  [[93.97, -308.42], [92.68, -316.05], [95.02, -320.56]],
  [[97.4, -326.25], [101.16, -333.61], [103.12, -339.08]],
  [[114.73, -362.73], [119.38, -369], [120.62, -375.14]],
  [[122.45, -380.24], [126.13, -387.11], [126.47, -394.75]],
  [[127.62, -400.92], [130.03, -407.92], [129.73, -414.09]],
] as const;

export const LUMMUS_WALL_HEIGHT = 0.58;
export const LUMMUS_WALL_HALF = 0.28;

/** Short chords shared by the stone courses, the coping and the collision boxes. */
export const LUMMUS_WALLS = arcs.map(([a, b, c]) => {
  const n = Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 1.9);
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, u = 1 - t;
    return {
      x: u * u * a[0] + 2 * u * t * b[0] + t * t * c[0],
      z: u * u * a[1] + 2 * u * t * b[1] + t * t * c[1],
    };
  });
});

/** Lift each chord at its own midpoint. A small overlap covers the mitres between turns. */
export function lummusWallPieces(): ZonePiece[] {
  return beachColliderPieces(LUMMUS_WALLS.flatMap(run => run.slice(1).map((b, i) => {
    const a = run[i]!;
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
    const dx = b.x - a.x, dz = b.z - a.z;
    const mid = miamiToWorld(x, z);
    const turn = Math.atan2(-dz, dx) / 2;
    const half = (LUMMUS_WALL_HEIGHT + 0.08) / 2;
    const boxes = [
      mid.x, LUMMUS_WALL_HEIGHT - half, mid.z, Math.hypot(dx, dz) / 2 + 0.02, half, LUMMUS_WALL_HALF,
      0, Math.sin(turn), 0, Math.cos(turn), 1,
    ];
    return { x, z, boxes };
  })));
}

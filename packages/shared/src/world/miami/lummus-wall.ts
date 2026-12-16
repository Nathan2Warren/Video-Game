import type { ZonePiece } from '../../physics';
import { miamiToWorld } from './frame';
import { beachColliderPieces } from './stations';

/**
 * Coral limestone seats beside the sand courts. These quadratic curves are estimates in packet metres,
 * south to north, just east of the 5 m wide walks w293375998 and w293376003. End each run before the
 * next lamp and break well clear of the walkovers at 7th and 8th. See docs/miami/approximations.md.
 */
const arcs = [
  [[109.1, -175.2], [107.6, -181], [106.8, -186.5]],
  [[105.9, -194.8], [104.5, -199.2], [104.1, -203.5]],
  [[100.52, -229.01], [100.42, -236.1], [99.1, -243.12]],
  [[98.6, -248.3], [97.63, -255.15], [97.51, -262.15]],
  [[96.59, -268.25], [96.92, -275.4], [95.55, -282.65]],
  [[94.95, -288.81], [95.06, -295.43], [93.78, -302.45]],
  [[93.47, -308.42], [92.18, -316.05], [94.52, -320.56]],
  [[96.9, -326.25], [100.66, -333.61], [102.62, -339.08]],
  [[114.23, -362.73], [118.88, -369], [120.12, -375.14]],
  [[121.95, -380.24], [125.63, -387.11], [125.97, -394.75]],
  [[127.12, -400.92], [129.53, -407.92], [129.23, -414.09]],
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

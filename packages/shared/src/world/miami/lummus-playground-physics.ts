import type { ZonePiece } from '../../physics';
import { miamiToWorld } from './frame';
import { LUMMUS_PLAYGROUND } from './lummus-playground-data';
import { beachColliderPieces } from './stations';

/** One ground lift per playground fixture. The deck and chute can be walked on.
 * Leave the space between the swing supports open and keep the ropes decorative. */
export function playgroundPieces(): ZonePiece[] {
  return beachColliderPieces(LUMMUS_PLAYGROUND.equipment.map(({ part, x, z }) => {
    const w = miamiToWorld(x, z);
    const boxes: number[] = [];
    const box = (dx: number, dy: number, dz: number, hx: number, hy: number, hz: number, pitch = 0, floor = false) => {
      boxes.push(w.x + dx, dy, w.z + dz, hx, hy, hz, Math.sin(pitch / 2), 0, 0, Math.cos(pitch / 2), floor ? 1 : 0);
    };
    if (part === 'slide') {
      box(0, 0.74, 0, 1, 0.81, 1, 0, true);
      box(0, 0.78, 2.6, 0.345, 0.05, Math.hypot(3.2, 1.45) / 2, Math.atan2(1.45, 3.2), true);
      const roof = LUMMUS_PLAYGROUND.towerHeight;
      for (const dx of [-0.9, 0.9]) for (const dz of [-0.9, 0.9]) box(dx, roof / 2, dz, 0.06, roof / 2, 0.06);
      box(0, roof + 0.3, 0, 1.1, 0.3, 1.1);
    } else if (part === 'swings') {
      for (const dx of [-2.2, 2.2]) for (const dz of [-0.9, 0.9]) box(dx, 1.2, dz / 2, 0.06, 1.275, 0.06, -dz * 0.36);
      box(0, 2.4, 0, 2.25, 0.06, 0.06);
    } else {
      box(0, 0.865, 0, 1.13, 0.96, 1.13, 0, true);
    }
    return { x, z, boxes };
  }));
}

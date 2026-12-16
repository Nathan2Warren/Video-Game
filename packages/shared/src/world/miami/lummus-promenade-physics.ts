import type { ZonePiece } from '../../physics';
import { miamiToLocal, miamiToWorld } from './frame';
import { LUMMUS_COURT_POSTS } from './lummus-courts';
import { LUMMUS_BENCHES, LUMMUS_ENTRIES, NINTH_SHADE as shade, shadeLocal } from './lummus-promenade-data';
import { beachColliderPieces } from './stations';

/** The frame is level. Lift the beams and posts from one centre, with buried feet.
 * The open bays and both ends of the central aisle have no collision. */
function shadeBoxes(): number[] {
  const boxes: number[] = [];
  const s = Math.sin(shade.yaw / 2), c = Math.cos(shade.yaw / 2);
  function box(u: number, v: number, bottom: number, top: number, hw: number, hd: number, floor = false) {
    const site = shadeLocal(u, v);
    const p = miamiToWorld(site.x, site.z);
    boxes.push(p.x, (bottom + top) / 2, p.z, hw, (top - bottom) / 2, hd, 0, s, 0, c, floor ? 1 : 0);
  }
  for (const v of shade.rails) {
    for (const u of shade.posts) box(u, v, -0.24, shade.beam, 0.25, 0.25);
    box(0, v, shade.beam, shade.beam + 0.32, 7.87, 0.2);
  }
  for (const u of shade.seats) box(u, shade.seatZ, -0.24, 0.49, 1.52, 0.29, true);
  for (let i = -6; i <= 6; i++) box(i * 1.23, 0, shade.beam + 0.32, shade.beam + 0.55, 0.125, 3.52);
  return boxes;
}

/** Each post, marker and bench lifts independently with the same ground sample as its mesh.
 * A net is soft. Only its padded uprights obstruct players passing between the courts. */
export function promenadePieces(): ZonePiece[] {
  const postHalfHeight = 2.5 / 2;
  const markerHalfHeight = 1.08, embed = 0.05;
  return beachColliderPieces([
    { x: shade.x, z: shade.z, boxes: shadeBoxes() },
    ...LUMMUS_COURT_POSTS.map(({ x, z }) => ({
      ...miamiToLocal(x, z), boxes: [x, postHalfHeight, z, 0.1, postHalfHeight, 0.1, 0, 0, 0, 1, 0],
    })),
    ...LUMMUS_ENTRIES.map(([, x, z]) => {
      const w = miamiToWorld(x, z);
      return { x, z, boxes: [w.x, markerHalfHeight - embed, w.z, 0.15, markerHalfHeight, 0.53, 0, 0, 0, 1, 0] };
    }),
    ...LUMMUS_BENCHES.map(([x, z, yaw]) => {
      const w = miamiToWorld(x, z);
      const s = Math.sin(yaw / 2), c = Math.cos(yaw / 2);
      return { x, z, boxes: [
        w.x, 0.19, w.z, 1.04, 0.28, 0.31, 0, s, 0, c, 1,
        w.x - Math.sin(yaw) * 0.25, 0.71, w.z - Math.cos(yaw) * 0.25, 1.04, 0.24, 0.065, 0, s, 0, c, 0,
      ] };
    }),
  ]);
}

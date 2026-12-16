import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { RIVER_YARDS, type MarinaBoat } from '@game/shared/miami-crossings-code';

/** Dry storage at the repair yard. Work from the actual river-facing parcel edge,
 * with both bows pointing out across the quay. A negative phase disables the heave and light. */
export function riverYard(field: MiamiGroundField | null): MarinaBoat[] {
  const yard = RIVER_YARDS.find(([id]) => id === 'w1363671585')![1];
  const a = yard[5]!, b = yard[6]!;
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const length = Math.hypot(dx, dz);
  const ux = dx / length, uz = dz / length;
  return (['boat-speedboat', 'boat-rib'] as const).map((model, i) => {
    const along = 11 + i * 6;
    const { x, z } = miamiToWorld(a[0] + ux * along + uz * 10, a[1] + uz * along - ux * 10);
    return {
      id: `cradle:${model}`, model, x, z, yaw: Math.atan2(uz, -ux),
      y: miamiGroundY(x, z, field) + 0.85, scale: 1, phase: -1, tint: i ? 0xff8b45 : 0xd5edf3,
    };
  });
}

type Box = (w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, color: number, glow: number) => void;

/** Two steel crossframes with rubber-topped bunks and a pair of longitudinal rails, in the fixture draw. */
export function cradle(boat: MarinaBoat, add: Box): void {
  const c = Math.cos(boat.yaw), s = Math.sin(boat.yaw);
  const steel = 0x27516b;
  const half = boat.model === 'boat-rib' ? 0.4 : 0.75;
  const box = (across: number, up: number, along: number, w: number, h: number, d: number, color = steel) =>
    add(w, h, d, boat.x + across * c + along * s, boat.y + up, boat.z - across * s + along * c, boat.yaw, color, 0);
  for (const side of [-1, 1]) {
    box(side * (half + 0.28), -0.47, 0, 0.14, 0.15, 4.2);
    const station = side * 1.7;
    box(0, -0.32, station, 2 * (half + 0.4), 0.15, 0.2);
    for (const end of [-1, 1]) {
      box(end * (half + 0.28), -0.74, station, 0.25, 0.48, 0.38);
      box(end * half, 0.05, station, 0.14, 0.7, 0.17, 0xe08732);
      box(end * half, 0.44, station, 0.25, 0.16, 0.85, 0x252a31);
    }
  }
}

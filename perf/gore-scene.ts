import { zombieLook, type PedSnapshot } from '../packages/shared/src';
import type { Room } from '../packages/server/src/room';

/** Controlled actors on the real room's snapshot stream. No live AI decisions in the camera comparison. */
export function cohort(count: number): PedSnapshot[] {
  return Array.from({ length: count }, (_, i) => ({
    id: 31000 + i, x: 6.5 + ((i % 6) - 2.5) * 0.92, z: 30 - Math.floor(i / 6) * 1.28,
    y: 0, yaw: Math.PI, look: i === 0 ? 16 : zombieLook(16), running: false, health: 100, down: false,
  }));
}

export function strike(room: Room, actor: PedSnapshot, shooter: number, offset = 0) {
  const { id, x, z } = actor;
  room.combat.addShot({ shooter, target: id, head: false, from: [x + offset, 1.11, z + 2], to: [x + offset, 1.11, z] });
}

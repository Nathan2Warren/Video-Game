import { TICK_DT } from '../constants';
import type { InputCommand } from '../input';
import { Buttons, stepPlayer } from '../movement';
import { PLAYER_RADIUS } from '../physics';
import { poolSurfaceAt } from '../pools';
import type { Simulation, SimPlayer } from '../sim';
import { PRONE_SPEED } from '../stance';
import { WATER_LEVEL } from '../water';
import { slideBarricades } from './barricades';

type Feet = Pick<SimPlayer, 'x' | 'y' | 'z'>;
export const patientRotation = { x: 0, y: 0, z: 0, w: 1 };
export const patientBody = { x: PLAYER_RADIUS, y: 0.62, z: PLAYER_RADIUS };

export function patientFloor(sim: Simulation, at: Feet, tolerance = 0.32): number | null {
  const hit = sim.physics.raycast(at.x, at.y + 0.35, at.z, 0, -1, 0, tolerance + 0.35, () => true);
  if (!hit) return null;
  const y = at.y + 0.35 - hit.t;
  return y < (poolSurfaceAt(at.x, at.z) ?? WATER_LEVEL) ? null : y;
}

/** A drag is transactional. Advance neither capsule if either sweep or its landing fails. */
export function sweepDrag(sim: Simulation, from: Feet, dx: number, dz: number): Feet | null {
  const x = from.x + dx, z = from.z + dz;
  const y = patientFloor(sim, { x, y: from.y, z }, 0.18);
  if (y === null || Math.abs(y - from.y) > 0.18) return null;
  const [tx, tz] = slideBarricades(sim.physics.barricades, from.x, from.y, from.z, x, z, PLAYER_RADIUS, 1.6);
  if (Math.abs(x - tx) + Math.abs(z - tz) > 1e-5) return null;
  if (sim.physics.sweepAir(-1, patientBody, from.x, from.y + 0.76, from.z, patientRotation, dx, y - from.y, dz)) return null;
  return { x, y, z };
}

/** A patient never enters normal locomotion. Prediction and the server use the same
 * supported sweep as a drag, with no vault, fall, swimming or vehicle transition. */
export function crawlPatient(sim: Simulation, id: number, input: InputCommand): void {
  const p = sim.players.get(id);
  if (!p) return;
  p.yaw = input.yaw;
  if (input.moveX || input.moveZ) {
    const step = stepPlayer(p, { ...input, buttons: Buttons.Aim }, TICK_DT, 1, PRONE_SPEED);
    const dx = step.x - p.x, dz = step.z - p.z;
    const next = sweepDrag(sim, p, dx, dz) ??
      (dx && dz ? sweepDrag(sim, p, dx, 0) ?? sweepDrag(sim, p, 0, dz) : null);
    if (next && (!sim.movementBounds || sim.movementBounds(next.x, next.z))) {
      p.vx = (next.x - p.x) / TICK_DT;
      p.vz = (next.z - p.z) / TICK_DT;
      Object.assign(p, next);
      sim.physics.placeCharacter(id, p.x, p.y, p.z);
      return;
    }
  }
  p.vx = p.vz = 0;
}

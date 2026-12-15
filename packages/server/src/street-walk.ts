import { PLAYER_RADIUS, slideBarricades, type Simulation } from '@game/shared';
import type { Barricades } from './barricades';
import { floor, type Feet } from './rescue-ground';

const upright = { x: 0, y: 0, z: 0, w: 1 };
const walker = { x: PLAYER_RADIUS, y: 0.65, z: PLAYER_RADIUS };

/** Check a flat street segment against live panels, vehicles, geometry and gaps in dry support. */
export function streetWalk(sim: Simulation, panels: Barricades, a: Feet, b: Feet, vehicle: number): boolean {
  const dx = b.x - a.x, dz = b.z - a.z;
  const [x, z] = slideBarricades(panels.panels, a.x, 0, a.z, b.x, b.z, PLAYER_RADIUS, 1.6);
  if (Math.abs(x - b.x) + Math.abs(z - b.z) > 0.001 ||
      sim.physics.sweepAir(vehicle || -1, walker, a.x, 0.83, a.z, upright, dx, 0, dz)) return false;
  const steps = Math.ceil(Math.hypot(dx, dz));
  for (let i = 0; i < steps; i++) {
    if (floor(sim, { x: a.x + dx * i / steps, y: 0, z: a.z + dz * i / steps }, 0.2) === null) return false;
  }
  return true;
}

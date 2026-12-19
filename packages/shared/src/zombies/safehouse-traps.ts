import type { Simulation } from '../sim';
import { crossingBarricade, type Barricade } from './barricades';
import { FLAME_TRAP_RANGE, type FieldGear } from './fortifications';

type Point = Pick<FieldGear, 'x' | 'y' | 'z'>;

/** Only a real ceiling tile counts. A parked truck or foliage overhead cannot carry a turret. */
export function ceilingY(sim: Simulation, p: Point, reach = 7.4): number | undefined {
  const hit = sim.physics.raycast(p.x, p.y + 0.1, p.z, 0, 1, 0, reach, () => true);
  if (hit?.chunk === undefined) return;
  const chunk = sim.destruction.chunk(hit.chunk);
  if (chunk && (chunk.kind === 'roof' || chunk.kind === 'slab')) return Math.fround(p.y + 0.1 + hit.t);
}

/** Keep the centre line of the jet and the visible flames on the same side of cover. */
export function flameReach(sim: Simulation, panels: readonly Barricade[], g: Point & { yaw: number }): number {
  const dx = -Math.sin(g.yaw), dz = -Math.cos(g.yaw);
  const ray = sim.physics.raycast(g.x, g.y + 0.85, g.z, dx, 0, dz, FLAME_TRAP_RANGE);
  const reach = ray?.t ?? FLAME_TRAP_RANGE;
  const panel = crossingBarricade(panels, g, g.x + dx * reach, g.y, g.z + dz * reach, reach);
  if (!panel) return reach;
  const sin = Math.sin(panel.yaw), cos = Math.cos(panel.yaw);
  return Math.abs(((g.x - panel.x) * sin + (g.z - panel.z) * cos) / (dx * sin + dz * cos));
}

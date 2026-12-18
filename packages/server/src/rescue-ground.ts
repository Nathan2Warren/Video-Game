import {
  airborne, dismountRide, inWater, isAircraft, isRiding, patientBody as body, patientFloor as floor, patientRotation as upright,
  unset, type Simulation, type SimPlayer,
} from '@game/shared';
import type { Barricades } from './barricades';

export { patientFloor as floor, sweepDrag } from '@game/shared';
export type Feet = Pick<SimPlayer, 'x' | 'y' | 'z'>;

export function reachable(sim: Simulation, panels: Barricades, a: Feet, b: Feet): boolean {
  if (panels.blocked(a, b)) return false;
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  return len < 0.01 || !sim.physics.raycast(a.x, a.y + 0.85, a.z, dx / len, dy / len, dz / len, len);
}

/** Search outward from the seat or last supported feet, keeping the actual body on dry ground. */
export function placePatient(sim: Simulation, panels: Barricades, id: number, p: SimPlayer): boolean {
  const v = sim.vehicles.get(p.vehicle);
  if (inWater(p) || (v && isAircraft(v) && airborne(v))) return false;
  const origin = { x: p.x, y: p.y, z: p.z };
  if (v) sim.exitVehicle(id);
  if (isRiding(p)) dismountRide(p, sim.rides);
  for (let ring = 0; ring <= 12; ring++) {
    const count = Math.max(1, ring * 6);
    for (let i = 0; i < count; i++) {
      const angle = i * Math.PI * 2 / count;
      const x = origin.x + Math.sin(angle) * ring / 4, z = origin.z + Math.cos(angle) * ring / 4;
      const y = floor(sim, { x, y: origin.y, z }, v ? 1.8 : 0.65);
      if (y === null || Math.hypot(x - origin.x, y - origin.y, z - origin.z) > 3) continue;
      if (sim.physics.airBlocked(-1, body, x, y + 0.76, z, upright)) continue;
      if (panels.blocked(origin, { x, y, z }) || panels.overlaps(x, y, z)) continue;
      const len = Math.hypot(x - origin.x, z - origin.z);
      if (len && sim.physics.raycast(origin.x, y + 0.8, origin.z, (x - origin.x) / len, 0, (z - origin.z) / len, len, v?.id)) continue;
      unset(p, 'mode'); unset(p, 'move'); unset(p, 'side');
      sim.setPlayer(id, { x, y, z, yaw: p.yaw, vehicle: 0, vx: 0, vz: 0, down: false, health: 0 });
      return true;
    }
  }
  return false;
}

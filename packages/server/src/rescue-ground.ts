import {
  airborne, dismountRide, inWater, isAircraft, isRiding, PHARMACY, PLAYER_RADIUS, poolSurfaceAt,
  slideBarricades, unset, WATER_LEVEL, ZOMBIE_ZONE, type Simulation, type SimPlayer,
} from '@game/shared';
import type { Barricades } from './barricades';

export type Feet = Pick<SimPlayer, 'x' | 'y' | 'z'>;
const upright = { x: 0, y: 0, z: 0, w: 1 };
const body = { x: PLAYER_RADIUS, y: 0.62, z: PLAYER_RADIUS };

export function floor(sim: Simulation, at: Feet, tolerance = 0.32): number | null {
  const hit = sim.physics.raycast(at.x, at.y + 0.35, at.z, 0, -1, 0, tolerance + 0.35, () => true);
  if (!hit) return null;
  const y = at.y + 0.35 - hit.t;
  return y < (poolSurfaceAt(at.x, at.z) ?? WATER_LEVEL) ? null : y;
}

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

/** A drag is transactional. Advance neither capsule if either sweep or its landing fails. */
export function sweepDrag(sim: Simulation, from: Feet, dx: number, dz: number): Feet | null {
  const x = from.x + dx, z = from.z + dz;
  const y = floor(sim, { x, y: from.y, z }, 0.18);
  if (y === null || Math.abs(y - from.y) > 0.18) return null;
  const [tx, tz] = slideBarricades(sim.physics.barricades, from.x, from.y, from.z, x, z, PLAYER_RADIUS, 1.6);
  if (Math.abs(x - tx) + Math.abs(z - tz) > 1e-5) return null;
  if (sim.physics.sweepAir(-1, body, from.x, from.y + 0.76, from.z, upright, dx, y - from.y, dz)) return null;
  return { x, y, z };
}

// Walk the east avenue, enter through the open ground-floor doorway and turn to the cabinet.
const path = [ZOMBIE_ZONE, { x: 26, z: -216 }, { x: 26, z: -247.75 }, { x: PHARMACY.x, z: -247.75 }, PHARMACY];
export class MedicineRoute {
  private geometry = '';
  private blocked = false;
  private mount = -1;

  constructor(private readonly sim: Simulation, private readonly panels: Barricades) {}

  reset(): void {
    this.geometry = '';
  }

  backup(): boolean {
    const d = this.sim.destruction;
    const key = d.order.length + '/' + this.sim.walls.broken.size + '/' + this.sim.props.knocked.size + '/' + this.panels.revision;
    if (this.geometry !== key) {
      this.geometry = key;
      this.blocked = !this.open();
    }
    return this.blocked;
  }

  private open(): boolean {
    const d = this.sim.destruction;
    const pharmacy = d.buildings.find(b => b.id === 'deco-e1');
    if (!pharmacy) return false;
    // The actual ground remains even after the shop vanishes. Anchor the unit to its nearest ground-floor wall.
    if (this.mount < 0) {
      let best = Infinity;
      for (let i = pharmacy.first; i < pharmacy.first + pharmacy.count; i++) {
        const c = d.chunk(i)!;
        if (c.storey || c.y < 0.4 || c.y > 2.4 || c.hy < 0.4) continue;
        const distance = Math.hypot(Math.max(0, Math.abs(PHARMACY.x - c.x) - c.hx), Math.max(0, Math.abs(PHARMACY.z - c.z) - c.hz));
        if (distance < best) { best = distance; this.mount = i; }
      }
    }
    if (this.mount < 0 || !d.isAlive(this.mount) || floor(this.sim, PHARMACY) === null) return false;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!, b = path[i]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
      const [tx, tz] = slideBarricades(this.panels.panels.filter(p => !p.socket), a.x, 0, a.z, b.x, b.z, PLAYER_RADIUS, 1.6);
      if (Math.abs(tx - b.x) + Math.abs(tz - b.z) > 0.001) return false;
      for (const offset of [-PLAYER_RADIUS, 0, PLAYER_RADIUS]) {
        if (this.sim.physics.raycast(a.x - dz * offset, 0.85, a.z + dx * offset, dx, 0, dz, len, () => true)) return false;
      }
      for (let t = 0; t < len; t += 1) {
        if (floor(this.sim, { x: a.x + dx * t, z: a.z + dz * t, y: 0 }) === null) return false;
      }
    }
    return true;
  }
}

export function nearMedicineRoute(x: number, z: number, radius: number): boolean {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    if (Math.hypot(Math.max(0, Math.min(a.x, b.x) - x, x - Math.max(a.x, b.x)),
      Math.max(0, Math.min(a.z, b.z) - z, z - Math.max(a.z, b.z))) < radius + PLAYER_RADIUS) return true;
  }
  return false;
}

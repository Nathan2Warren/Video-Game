import { ceilingY, flameReach, OIL_RADIUS, TICK_HZ, type FieldGear, type Simulation } from '@game/shared';
import type { Barricades } from './barricades';
import { reachable, type Feet } from './rescue-ground';
import type { Zombie } from './zombies';

export const ceilingSupported = (sim: Simulation, g: Feet): boolean => {
  // Check all four bolts even across tile boundaries, including after partial collapse.
  for (const x of [-0.23, 0.23]) for (const z of [-0.23, 0.23]) {
    const y = ceilingY(sim, { x: g.x + x, z: g.z + z, y: g.y - 0.9 }, 1);
    if (y === undefined || Math.abs(y - g.y) > 0.08) return false;
  }
  return true;
};

/** Check the climb corridor on the final approach, including a strip placed mid-climb. */
export function climbGuarded(gear: readonly FieldGear[], entry: Feet, landing: Feet): boolean {
  for (const g of gear) {
    if (g.kind !== 'climbSpikes' || g.packed || Math.abs(g.y - landing.y) > 0.3) continue;
    if (Math.abs(g.x - landing.x) > 3.6 || Math.abs(g.z - landing.z) > 3.6) continue;
    const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
    // The route from the top of the pile to the landing is at most 2.14 m.
    for (let i = 0; i <= 6; i++) {
      const x = landing.x - g.x + (entry.x - landing.x) * i / 6;
      const z = landing.z - g.z + (entry.z - landing.z) * i / 6;
      if (Math.abs(c * x - s * z) <= 1.45 && Math.abs(s * x + c * z) <= 0.5) return true;
    }
  }
  return false;
}

const grounded = (z: Zombie, tick: number) => z.health > 0 && (z.returnUntil ?? 0) <= tick && !z.falling && !z.lift;

/** Oil and tripwire use a single state transition on the wire. Timers advance only during fights. */
export class SafehouseTraps {
  private readonly ends = new WeakMap<FieldGear, number>();

  constructor(private sim: Simulation, private panels: Barricades, private living: readonly Zombie[],
    private gear: readonly FieldGear[], private damage: (id: number, amount: number, tick: number, owner: number) => void,
    private consume: (item: FieldGear) => void) {}

  trigger(g: FieldGear, clock: number): void {
    this.ends.set(g, clock + (g.kind === 'oil' ? 6 : 4) * TICK_HZ);
    this.consume(g);
  }

  timed(g: FieldGear, tick: number, clock: number): void {
    if (g.remaining === 1) {
      const end = this.ends.get(g)!;
      if (clock >= end) return this.consume(g);
      if (g.kind !== 'oil' || (end - clock) % (TICK_HZ / 2)) return;
      for (const z of this.living) {
        if (grounded(z, tick) && Math.abs(z.y - g.y) < 0.6 && (z.x - g.x) ** 2 + (z.z - g.z) ** 2 <= OIL_RADIUS ** 2 &&
            reachable(this.sim, this.panels, g, z)) this.damage(z.id, 30, tick, g.owner);
      }
    } else if (g.kind === 'tripwire' && (tick + g.id) % 3 === 0) {
      const c = Math.cos(g.yaw), s = Math.sin(g.yaw);
      for (const z of this.living) {
        if (!grounded(z, tick) || Math.abs(z.y - g.y) > 0.45) continue;
        const x = z.x - g.x, depth = z.z - g.z;
        if (Math.abs(c * x - s * depth) < 1.4 && Math.abs(s * x + c * depth) < 0.44 &&
            reachable(this.sim, this.panels, g, z)) return this.trigger(g, clock);
      }
    }
  }

  /** Even counts are ready, odd counts sustain the jet for half a second after the burst. */
  spray(g: FieldGear, tick: number, clock: number): void {
    if ((clock + g.id) % (TICK_HZ / 2)) return;
    if (g.remaining % 2) return this.consume(g);
    const sin = Math.sin(g.yaw), cos = Math.cos(g.yaw);
    let reach: number | undefined;
    const exposed = (p: Feet): boolean => {
      const x = g.x - p.x, z = g.z - p.z, forward = x * sin + z * cos;
      if (Math.abs(p.y - g.y) > 0.75 || forward < 0 || Math.abs(x * cos - z * sin) > 0.3 + forward * 0.18) return false;
      reach ??= flameReach(this.sim, this.panels.panels, g);
      return forward <= reach && reachable(this.sim, this.panels, g, p);
    };
    let firing = false;
    for (const z of this.living) {
      if (!grounded(z, tick) || !exposed(z)) continue;
      this.damage(z.id, 55, tick, g.owner);
      firing = true;
    }
    if (!firing) return;
    for (const oil of this.gear) {
      if (oil.kind === 'oil' && oil.remaining === 2 && !oil.packed && exposed(oil)) this.trigger(oil, clock);
    }
    this.consume(g);
  }
}

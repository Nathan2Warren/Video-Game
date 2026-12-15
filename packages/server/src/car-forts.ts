import {
  BODY_HIT, cabinExit, cabinHead, carCabin, CAR_REACH, fromCarFrame, GUARD_HIT, GUARD_HP, isDead,
  landShape, paneLevel, PLATE_HP, seatWindow, SHATTERED, streetCar, toCarFrame, VEHICLE_HEALTH,
  withPane, ZOMBIE_HIT_TICKS, ZOMBIE_LUNGE_TICKS, ZOMBIE_REACH, ZombieNotice,
  type CarFort, type CareOrder, type FortState, type Simulation, type VehicleState, type ZombieWaves,
} from '@game/shared';
import type { Barricades } from './barricades';
import type { Feet } from './rescue-ground';
import type { Zombie, ZombieHost } from './zombies';

type Offer = NonNullable<FortState['offer']>;
interface Windup { vehicle: number; generation: number; occupant: number; seat: number; pane: number }

const speed = (v: VehicleState) => Math.hypot(v.speed, v.lateral, v.vy ?? 0);
function gap(v: VehicleState, p: Feet): number {
  const [x, y, z] = toCarFrame(v, p.x, p.y, p.z);
  const shape = landShape(v);
  return Math.hypot(Math.max(0, Math.abs(x) - shape.halfWidth), y, Math.max(0, Math.abs(z) - shape.halfLength));
}

/** Server-only fittings. Vehicle IDs are reused by traffic, including in-place replacements. */
export class CarForts {
  escort = false;
  readonly fitted = new Map<number, CarFort>();
  readonly offers = new Map<number, Offer>();
  private readonly generations = new Map<number, number>();
  private next = 1;
  private readonly swings = new Map<number, Windup>();

  constructor(private sim: Simulation, private panels: Barricades, private waves: ZombieWaves, private host: ZombieHost) {}

  private generation(id: number): number {
    let g = this.generations.get(id);
    if (!g) this.generations.set(id, g = this.next++);
    return g;
  }

  remove(id: number): void {
    if (!this.generations.delete(id)) return;
    if (this.fitted.delete(id)) this.waves.revision++;
    for (const [who, offer] of this.offers) if (offer.id === id) this.offers.delete(who);
  }

  reset(): void {
    this.fitted.clear();
    this.offers.clear();
    this.swings.clear();
    this.generations.clear();
  }

  private empty(v: VehicleState): boolean {
    if (!streetCar(v, this.escort) || this.sim.reservedSeat?.id === v.id || v.driver || v.occupant ||
        v.ai || v.slumped || this.host.burning?.(v.id) || speed(v) >= 0.5) return false;
    for (const p of this.sim.players.values()) if (p.vehicle === v.id) return false;
    return true;
  }

  update(tick: number, standing: Set<number>): void {
    for (const id of this.fitted.keys()) {
      const v = this.sim.vehicles.get(id);
      if (!v || !streetCar(v, this.escort)) this.remove(id);
    }
    // Scan only at prompt cadence. Acceptance, each hold tick and every strike check live geometry.
    if (tick % 6) return;
    this.offers.clear();
    for (const id of standing) {
      const p = this.sim.players.get(id)!;
      if (!p || p.vehicle || p.down || p.mode || isDead(p)) continue;
      let best = CAR_REACH;
      let car: VehicleState | undefined;
      for (const v of this.sim.vehicles.values()) {
        if (Math.abs(p.x - v.x) > 5 || Math.abs(p.z - v.z) > 5 || !this.empty(v)) continue;
        const distance = gap(v, p);
        if (distance <= best) { best = distance; car = v; }
      }
      if (car) this.offers.set(id, { id: car.id, generation: this.generation(car.id), health: Math.ceil(car.health ?? VEHICLE_HEALTH) });
    }
  }

  validate(p: Feet, q: CareOrder): number {
    const v = this.sim.vehicles.get(q.target);
    if (!v || this.generations.get(q.target) !== q.generation) return ZombieNotice.TargetChanged;
    if (!this.empty(v)) return ZombieNotice.CarBusy;
    const dx = v.x - p.x, dz = v.z - p.z;
    const d = Math.hypot(dx, dz);
    if (!d || gap(v, p) > CAR_REACH || Math.abs(p.y - v.y) > 0.7 || this.panels.blocked(p, v) ||
        this.sim.physics.raycast(p.x, p.y + 0.85, p.z, dx / d, 0, dz / d, d, v.id)) return ZombieNotice.OutOfReach;
    const f = this.fitted.get(v.id);
    if (!f && this.fitted.size >= 255) return ZombieNotice.AlreadyFitted;
    const ok = q.care === 'plate' ? (f?.buffer ?? -1) < 0 :
      q.care === 'refit' ? f?.guard === 0 : (f?.guard ?? -1) < 0;
    return ok ? 0 : ZombieNotice.AlreadyFitted;
  }

  fit(q: CareOrder): void {
    const f = this.fitted.get(q.target) ?? { id: q.target, guard: -1, buffer: -1 };
    if (q.care === 'plate') f.buffer = PLATE_HP;
    else f.guard = GUARD_HP;
    this.fitted.set(q.target, f);
  }

  absorb(id: number, amount: number): number {
    const f = this.fitted.get(id);
    if (!f || f.buffer <= 0 || amount <= 0) return amount;
    const used = Math.min(amount, f.buffer);
    f.buffer -= used;
    this.waves.revision++;
    return amount - used;
  }

  /** Trace back from each seated head to the attacker. Reject the roof, pillars,
   * opposite side, obstructions and neighbours behind someone else's window. */
  private nearest(z: Zombie, v: VehicleState): Windup | undefined {
    if (!streetCar(v, this.escort) || speed(v) >= 3 || this.host.burning?.(v.id) || Math.abs(z.y - v.y) > 0.6) return;
    const c = carCabin(v);
    let best = Infinity;
    let chosen: Windup | undefined;
    for (const [id, p] of this.sim.players) {
      if (p.vehicle !== v.id || isDead(p)) continue;
      const seat = p.seat ?? 0;
      const [x, y, depth] = fromCarFrame(v, ...cabinHead(c, seat));
      const dx = z.x - x, dy = z.y + (c.belt + c.roof) / 2 - y, dz = z.z - depth;
      const d = Math.hypot(dx, dy, dz);
      if (d >= best || d < 0.01 || d > ZOMBIE_REACH + 1) continue;
      const exit = cabinExit(c, v, seat, [dx / d, dy / d, dz / d]);
      if (!exit || exit.pane !== seatWindow(seat) || d < exit.t || d - exit.t > ZOMBIE_REACH) continue;
      if (this.panels.blocked(z, { x, y: v.y, z: depth }) ||
          this.sim.physics.raycast(x, y, depth, dx / d, dy / d, dz / d, d, v.id)) continue;
      best = d;
      chosen = { vehicle: v.id, generation: this.generation(v.id), occupant: id, seat, pane: exit.pane };
    }
    return chosen;
  }

  forget(id: number): void { this.swings.delete(id); }

  resolve(z: Zombie, tick: number, bite: (id: number) => void): boolean {
    const start = this.swings.get(z.id);
    if (!start) return false;
    if (!z.biteAt) { this.forget(z.id); return false; }
    if (tick < z.biteAt) return true;
    this.forget(z.id);
    z.biteAt = 0;
    z.nextBite = tick + ZOMBIE_HIT_TICKS;
    const v = this.sim.vehicles.get(start.vehicle);
    if (!v) return true;
    const end = this.nearest(z, v);
    if (!end || end.generation !== start.generation || end.occupant !== start.occupant || end.seat !== start.seat) return true;
    const f = this.fitted.get(v.id);
    const guard = Math.max(0, f?.guard ?? 0);
    if (!guard && paneLevel(v.glass, start.pane) === SHATTERED) {
      bite(start.occupant);
      return true;
    }
    if (f && guard) f.guard = Math.max(0, guard - GUARD_HIT);
    if (guard < GUARD_HIT) v.glass = withPane(v.glass, start.pane, SHATTERED);
    this.host.carImpact?.(v.id, BODY_HIT, tick);
    this.waves.revision++;
    return true;
  }

  /** Stop short of the hull, including during recovery. A fast car can escape. */
  approach(z: Zombie, id: number, tick: number): boolean {
    const v = this.sim.vehicles.get(this.sim.players.get(id)?.vehicle ?? 0);
    if (!v || !streetCar(v, this.escort) || speed(v) >= 3) return false;
    if (z.nextBite > tick && gap(v, z) < 0.28) return true;
    const target = this.nearest(z, v);
    if (!target) return gap(v, z) < 0.28;
    z.yaw = Math.atan2(z.x - v.x, z.z - v.z);
    if (!z.biteAt && tick >= z.nextBite) {
      this.swings.set(z.id, target);
      z.biteAt = tick + ZOMBIE_LUNGE_TICKS;
    }
    return true;
  }
}

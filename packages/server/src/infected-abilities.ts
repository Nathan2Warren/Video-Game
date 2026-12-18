import {
  infectedInput, mireInput,
  isDead,
  MAX_INFECTED_ZONES,
  MessageType,
  TICK_DT,
  TICK_HZ,
  VAULT_CROUCH_TICKS,
  VAULT_FLIGHT_TICKS,
  ZOMBIE_STOMP_RADIUS,
  zombieBite,
  type InfectedAction,
  type InfectedMark,
  type InfectedRole,
  type InfectedStateMessage,
  type InfectedStrain,
  type InfectedZone,
  type InputCommand,
  type SimPlayer,
} from '@game/shared';
import type { Prey, Zombie } from './zombies';

type Point = { x: number; y: number; z: number };
interface Host {
  players: ReadonlyMap<number, SimPlayer>;
  playing(id: number, tick: number): boolean;
  clear(a: Point, b: Point): boolean;
  move(z: Zombie, x: number, depth: number, tick: number): boolean;
  strike(id: number, amount: number, tick: number): void;
}

const RANGE: Partial<Record<InfectedStrain, number>> = { vault: 4.8, hitch: 3.6, reeler: 9, ram: 8, bloom: 3, seep: 10 };
const HOLD = { pin: 34, ride: 49, pull: 44, carry: 24 };
const RESIST = 60;
const RUSH_SPEED = 7.15;
const LEAP_TICKS = 25;
const VAULT_APEX = 2; // metres above the walking surface
const VAULT_CONTACT = 0.85;
const GRAB_REACH = 1.25;
const dist = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.z - b.z);
const facing = (a: Point, b: Point): number => Math.atan2(a.x - b.x, a.z - b.z);
const SPEED: Partial<Record<InfectedStrain, number>> = { vault: 1.14, hitch: 1.14, seep: 0.88, guard: 0.9, brute: 0.8 };
const HEALTH: Partial<Record<InfectedStrain, number>> = { bloom: 0.8, hitch: 0.85, ram: 1.6, sleeper: 1.5, drifter: 1.5, muffler: 1.2, collector: 1.6 };
export const infectedHealth = (strain: InfectedStrain): number => HEALTH[strain] ?? 1;

/** Short-lived effects owned by the room. Only role changes, marked players and static areas cross the wire. */
export class InfectedAbilities {
  private readonly roles = new Map<number, InfectedRole>();
  private readonly ready = new Map<number, number>();
  /** Horizontal distance fixed during the crouch so the landing can be dodged. */
  private readonly vaultTravel = new Map<number, number>();
  private readonly flights = new Map<number, number>();
  private readonly holds = new Map<number, InfectedRole>();
  private readonly freeUntil = new Map<number, number>();
  private readonly marks = new Map<number, InfectedMark>();
  private readonly zones = new Set<InfectedZone>();
  private readonly warnings = new Map<number, InfectedZone>();
  private changed = false;

  constructor(private readonly host: Host) {}

  reset(): void {
    this.changed ||= !!(this.roles.size || this.zones.size || this.marks.size);
    this.roles.clear();
    this.ready.clear();
    this.zones.clear();
    this.warnings.clear();
    this.holds.clear();
    this.flights.clear();
    this.vaultTravel.clear();
    this.marks.clear();
    this.freeUntil.clear();
  }

  /** New and resumed clients also get a baseline, even if nobody changed roles this tick. */
  flush(ids: Iterable<number>, joiners: ReadonlySet<number>, send: (id: number, m: InfectedStateMessage) => void): void {
    if (!this.changed && !joiners.size) return;
    const m: InfectedStateMessage = {
      type: MessageType.InfectedState,
      infected: [...this.roles.values()].map((r) => ({ ...r })),
      zones: [...this.zones],
      marks: [...this.marks.values()],
    };
    for (const id of ids) if (this.changed || joiners.has(id)) send(id, m);
    this.changed = false;
  }

  spawn(z: Zombie, tick: number): void {
    const { strain, id } = z;
    if (strain === 'ordinary') return;
    const action = strain === 'sleeper' ? 'rest' : strain === 'drifter' ? 'wander' : strain === 'courier' || strain === 'collector' ? 'flee' : 'idle';
    this.roles.set(id, { id, strain, action, until: action === 'idle' ? 0 : tick + (action === 'flee' ? 75 : 180), victim: 0, aim: 0 });
    this.ready.set(id, tick + 18);
    this.changed = true;
  }

  bonus(id: number): number {
    const strain = this.roles.get(id)?.strain;
    return strain === 'courier' ? 25 : strain === 'collector' ? 50 : 0;
  }

  private set(role: InfectedRole, action: InfectedAction, until = 0, victim = 0, aim = 0): void {
    if (role.action === 'leap') this.flights.delete(role.id);
    if (role.strain === 'vault' && action !== 'leap') this.vaultTravel.delete(role.id);
    if (this.holds.get(role.victim) === role) this.holds.delete(role.victim);
    const warning = this.warnings.get(role.id);
    if (warning) {
      this.zones.delete(warning);
      this.warnings.delete(role.id);
    }
    Object.assign(role, { action, until, victim, aim });
    this.changed = true;
  }

  /** Travel and hit volumes share this arc. Aim at the warned landing point even if the player dodges. */
  lift(id: number, tick: number): number {
    if (this.vaultTravel.has(id)) {
      const r = this.roles.get(id)!;
      if (r.action !== 'leap') return 0;
      const t = 1 - (r.until - tick) / VAULT_FLIGHT_TICKS;
      return t > 0 && t < 1 ? VAULT_APEX * 4 * t * (1 - t) : 0;
    }
    const flight = this.flights.get(id);
    if (!flight) return 0;
    const elapsed = tick + LEAP_TICKS - this.roles.get(id)!.until;
    const t = elapsed / flight;
    return t > 0 && t < 1 ? Math.min(0.75, flight * 0.045) * 4 * t * (1 - t) : 0;
  }

  running(id: number): boolean {
    const action = this.roles.get(id)?.action;
    return action === 'rush' || action === 'rage' || action === 'leap' || action === 'carry' || action === 'flee';
  }

  /** Only uncommitted infected can be drawn to an optional objective. */
  idle(id: number): boolean {
    return this.roles.get(id)?.action === 'idle';
  }

  /** Neighbours yield to sleepers and to a committed warning, flight, charge or hold. */
  committed(id: number): boolean {
    const role = this.roles.get(id);
    return !!role && (role.action === 'rest' || role.action === 'windup' || !!role.victim);
  }

  /** The existing Brute animation and impact stay on the normal bite timer. */
  stomp(z: Zombie, victim: number): void {
    const role = this.roles.get(z.id);
    if (role) this.set(role, z.biteAt ? 'windup' : 'idle', z.biteAt, victim, z.yaw);
  }

  /** A Siege Brute calls a shockwave onto a fixed patch of ground. Keep its
   * ordinary orange stomp at close range and use the red warning for this attack. */
  shockwave(z: Zombie, target: Prey | undefined, gap: number, tick: number, wave: number): boolean {
    const role = this.roles.get(z.id);
    if (!role || role.strain !== 'brute') return false;
    if (role.action === 'call') {
      if (tick < role.until) return true;
      const area = this.warnings.get(z.id);
      if (area && this.host.clear(z, area)) {
        for (const [id, p] of this.host.players) {
          if (dist(area, p) <= area.r && this.onFoot(id, tick) && this.host.clear(area, p)) {
            this.host.strike(id, zombieBite(wave), tick);
          }
        }
      }
      this.release(role, tick);
      z.nextBite = tick + TICK_HZ;
      return true;
    }
    if (gap <= ZOMBIE_STOMP_RADIUS || gap > 14 || target?.kind !== 'player' || z.falling ||
        tick < z.nextBite || tick < (z.returnUntil ?? 0) || tick < (this.ready.get(z.id) ?? 0) ||
        !this.onFoot(target.id, tick) || !this.host.clear(z, target)) return false;
    // Never deal damage without a visible warning, even if every zone slot is full.
    const area = this.zone('warning', target, ZOMBIE_STOMP_RADIUS, tick, tick + Math.round(1.5 * TICK_HZ));
    if (!area) return false;
    z.yaw = facing(z, target);
    this.set(role, 'call', area.end, target.id, z.yaw);
    this.warnings.set(z.id, area);
    return true;
  }

  private release(role: InfectedRole, tick: number): void {
    this.set(role, 'idle');
    this.ready.set(role.id, tick + 120);
  }

  /** Any hit breaks a hold. A knockdown, lost legs or removal also cancels a pending attack. */
  interrupt(id: number, tick: number, force: boolean): void {
    const r = this.roles.get(id);
    if (r && r.action !== 'idle' && (force || this.holds.get(r.victim) === r)) this.release(r, tick);
  }

  forget(id: number): void {
    const r = this.roles.get(id);
    if (!r) return;
    this.set(r, 'idle');
    this.roles.delete(id);
    this.ready.delete(id);
  }

  defeated(z: Zombie, tick: number): void {
    if (z.strain === 'bloom' && this.roles.has(z.id)) this.pulse('bloom', z, 4, tick);
    this.forget(z.id);
  }

  private onFoot(id: number, tick: number): boolean {
    const p = this.host.players.get(id);
    return !!p && this.host.playing(id, tick) && !isDead(p) && !p.vehicle && !p.mode && !p.ride && !p.down && !p.pilot && !p.jack;
  }

  removePlayer(id: number): void {
    for (const r of this.roles.values()) if (r.victim === id && r.strain !== 'brute') this.set(r, 'idle');
    if (this.marks.delete(id)) this.changed = true;
    this.freeUntil.delete(id);
  }

  input(id: number, input: InputCommand, tick: number): InputCommand {
    const hold = this.holds.get(id);
    if (hold && this.onFoot(id, tick)) return infectedInput(input, hold, tick);
    const mark = this.marks.get(id);
    return mark?.kind === 'mire' && tick < mark.end && this.onFoot(id, tick) ? mireInput(input) : input;
  }

  private zone(kind: InfectedZone['kind'], p: Point, r: number, start: number, end: number): InfectedZone | undefined {
    if (this.zones.size >= MAX_INFECTED_ZONES) return;
    const area = { kind, x: p.x, y: p.y, z: p.z, r, start, end };
    this.zones.add(area);
    this.changed = true;
    return area;
  }

  private pulse(kind: 'bloom' | 'mire', at: Point, radius: number, tick: number): void {
    this.zone(kind, at, radius, tick, tick + 20);
    for (const [id, p] of this.host.players) {
      if (dist(p, at) > radius || !this.onFoot(id, tick) || !this.host.clear(at, p)) continue;
      this.marks.set(id, { id, kind, end: tick + (kind === 'bloom' ? 105 : 42) });
      this.changed = true;
    }
  }

  advance(tick: number): void {
    for (const area of this.zones) {
      if (area.end > tick) continue;
      this.zones.delete(area);
      this.changed = true;
    }
    for (const [id, m] of this.marks) {
      if (m.end > tick && this.host.playing(id, tick)) continue;
      this.marks.delete(id);
      this.changed = true;
    }
    for (const r of this.roles.values()) {
      if (r.victim && r.strain !== 'brute' && !this.onFoot(r.victim, tick)) this.release(r, tick);
    }
    for (const [id, until] of this.freeUntil) if (tick >= until) this.freeUntil.delete(id);
    if (tick % 15 || !this.zones.size) return;
    for (const [id, p] of this.host.players) {
      if (!this.onFoot(id, tick)) continue;
      for (const area of this.zones) {
        if (area.kind === 'seep' && dist(area, p) <= area.r && this.host.clear(area, p)) {
          this.host.strike(id, 5, tick);
          break; // Overlapping pools do not stack.
        }
      }
    }
  }

  marked(id: number): boolean {
    return this.marks.get(id)?.kind === 'bloom';
  }

  speed(z: Zombie, target: number): number {
    const speed = SPEED[z.strain] ?? 1;
    if (z.strain === 'muffler') return speed;
    if (this.marked(target)) return speed * 1.4;
    for (const zone of this.zones) if (zone.kind === 'rattle' && dist(zone, z) <= zone.r) return speed * 1.4;
    return speed;
  }

  /** A fixed direction until impact lets a survivor dodge. No teleporting the victim or passing through cover. */
  private step(z: Zombie, yaw: number, speed: number, tick: number): boolean {
    z.yaw = yaw;
    return this.host.move(z, z.x - Math.sin(yaw) * speed * TICK_DT, z.z - Math.cos(yaw) * speed * TICK_DT, tick);
  }

  private grab(z: Zombie, r: InfectedRole, p: SimPlayer, type: keyof typeof HOLD, tick: number, wave: number): void {
    const id = r.victim;
    if (this.holds.has(id) || this.freeUntil.has(id) || !this.host.clear(z, p)) return this.release(r, tick);
    if (type !== 'pull') this.host.strike(id, Math.min(30, 6 + wave), tick);
    if (!this.onFoot(id, tick)) return this.release(r, tick);
    this.set(r, type, tick + HOLD[type], id, type === 'pull' ? facing(p, z) : r.aim);
    this.holds.set(id, r);
    this.freeUntil.set(id, tick + RESIST);
  }

  private resolve(z: Zombie, r: InfectedRole, tick: number, wave: number): void {
    const p = this.host.players.get(r.victim);
    if (!p || !this.onFoot(r.victim, tick)) return this.release(r, tick);
    const gap = dist(z, p);
    if (r.action === 'windup') {
      if (tick < r.until) return;
      if (r.strain === 'seep') {
        const pool = this.warnings.get(r.id);
        if (pool && this.host.clear(z, pool)) this.zone('seep', pool, pool.r, tick, tick + 105);
      } else if (r.strain === 'vault') {
        this.set(r, 'leap', tick + VAULT_FLIGHT_TICKS, r.victim, r.aim);
        return;
      } else if (r.strain === 'bloom') this.pulse('bloom', z, 4, tick);
      else if (r.strain === 'reeler') {
        if (gap <= 10 && gap > 1.25) return this.grab(z, r, p, 'pull', tick, wave);
      } else {
        const rush = r.strain === 'ram';
        this.set(r, rush ? 'rush' : 'leap', tick + (rush ? 35 : LEAP_TICKS), r.victim, r.aim);
        if (!rush && gap > GRAB_REACH) {
          const flight = Math.ceil((gap - GRAB_REACH) / (RUSH_SPEED * TICK_DT));
          this.flights.set(z.id, Math.min(LEAP_TICKS, flight));
        }
        return;
      }
      return this.release(r, tick);
    }
    if (r.strain === 'vault' && r.action === 'leap') {
      const travel = this.vaultTravel.get(z.id) ?? 0;
      if (!this.step(z, r.aim, travel / (VAULT_FLIGHT_TICKS * TICK_DT), tick)) return this.release(r, tick);
      if (tick < r.until) return;
      // Only contact on landing pins. A close target still gets the full takeoff and arc.
      if (dist(z, p) > VAULT_CONTACT || Math.abs(z.y - p.y) > VAULT_CONTACT) return this.release(r, tick);
      return this.grab(z, r, p, 'pin', tick, wave);
    }
    if (tick >= r.until) return this.release(r, tick);
    if (r.action === 'leap' || r.action === 'rush') {
      if (gap <= GRAB_REACH) return this.grab(z, r, p, r.strain === 'ram' ? 'carry' : 'ride', tick, wave);
      if (!this.step(z, r.aim, RUSH_SPEED, tick)) this.release(r, tick);
      return;
    }
    if ((r.action === 'pull' ? gap <= 1.25 || gap > 10 : gap > 2.2) || !this.host.clear(z, p)) return this.release(r, tick);
    this.freeUntil.set(r.victim, tick + RESIST);
    if ((r.action === 'ride' || r.action === 'carry') && gap > 0.6) {
      if (!this.step(z, facing(z, p), Math.min(7.2, (gap - 0.6) / TICK_DT), tick)) this.release(r, tick);
    }
  }

  /** True when an ability takes over the normal chase or bite this tick. */
  act(z: Zombie, target: Prey, gap: number, tick: number, wave: number, closing = false): boolean {
    const r = this.roles.get(z.id);
    if (!r || r.strain === 'brute' || (z.crawling && r.strain !== 'mire')) return false;
    if (r.victim) {
      this.resolve(z, r, tick, wave);
      z.nextBite = tick + 12;
      return true;
    }
    if (r.action === 'rest' || r.action === 'wander' || r.action === 'flee') {
      const carrier = r.action === 'flee';
      if (closing || tick >= r.until || (!carrier && (gap < 4 || z.health < z.maxHealth))) {
        this.set(r, carrier ? 'idle' : 'rage', carrier ? 0 : tick + 120);
      } else {
        if (carrier) this.step(z, facing(target, z), 3.8, tick);
        if (r.action === 'wander') this.step(z, z.id + tick * 0.017, 1, tick);
        return true;
      }
    }
    if (r.action === 'call' || r.action === 'rage') {
      if (tick >= r.until) this.set(r, 'idle');
      else if (r.action === 'rage' && gap > 1.05 && this.step(z, facing(z, target), RUSH_SPEED, tick)) return true;
    }
    if (tick < (this.ready.get(z.id) ?? 0)) return false;
    if (r.strain === 'rattle') {
      this.zone('rattle', z, 10, tick, tick + 60);
      this.set(r, 'call', tick + 25);
      this.ready.set(z.id, tick + 150);
    }
    if (r.strain === 'mire' && gap <= 2.5) {
      this.pulse('mire', z, 2.5, tick);
      this.ready.set(z.id, tick + 90);
    }
    const range = RANGE[r.strain];
    if (!range || gap > range || target.kind !== 'player' || !this.onFoot(target.id, tick) || !this.host.clear(z, target)) return false;
    const duration = r.strain === 'vault' ? VAULT_CROUCH_TICKS : r.strain === 'seep' ? 32 : r.strain === 'bloom' ? 30 : 24;
    z.yaw = facing(z, target);
    z.biteAt = 0;
    this.set(r, 'windup', tick + duration, target.id, z.yaw);
    if (r.strain === 'vault') this.vaultTravel.set(z.id, Math.max(0, gap - 0.5));
    if (r.strain === 'seep' || r.strain === 'bloom') {
      const seep = r.strain === 'seep';
      const warning = this.zone('warning', seep ? target : z, seep ? 2.3 : 4, tick, r.until);
      if (warning) this.warnings.set(r.id, warning);
      else this.release(r, tick);
    }
    return true;
  }
}

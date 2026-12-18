import {
  createRng, isDead, isFalling, isRiding, POWER_KINDS, POWER_LIFETIME, POWER_LIMIT, POWER_REACH, POWER_TICKS, TICK_HZ,
  type PowerKind, type PowerPickup, type PowerState, type Simulation, type ZombieWaves,
} from '@game/shared';
import type { Barricades } from './barricades';
import { floor, reachable, type Feet } from './rescue-ground';

/** Squad pickups. Only the server rolls drops, tests contact and advances effect deadlines. */
export class PowerUps {
  private readonly pickups: PowerPickup[] = [];
  private readonly effects = new Map<PowerKind, number>();
  private last: PowerState['last'];
  private nextId = 1;
  private nextRoll = 0;

  constructor(
    private readonly sim: Simulation,
    private readonly panels: Barricades,
    private readonly waves: ZombieWaves,
    private readonly activate: (kind: PowerKind, tick: number) => void,
    private readonly rng = createRng(61),
  ) {}

  reset(): void {
    this.pickups.length = 0;
    this.effects.clear();
    this.last = undefined;
    this.nextRoll = 0;
  }

  active(kind: PowerKind, tick: number): boolean {
    return tick < (this.effects.get(kind) ?? 0);
  }

  /** A burst of kills gets at most one pickup. Use a separate stream from the wave and ammo rolls. */
  roll(at: Feet, tick: number): void {
    if (tick < this.nextRoll || this.pickups.length >= POWER_LIMIT || this.rng.next() >= 0.05) return;
    this.place(POWER_KINDS[this.rng.int(0, POWER_KINDS.length)]!, at, tick);
  }

  place(kind: PowerKind, at: Feet, tick: number): void {
    if (this.pickups.length >= POWER_LIMIT) return;
    const y = floor(this.sim, at, 1.5);
    if (y === null || this.panels.overlaps(at.x, y, at.z)) return;
    this.pickups.push({ id: this.nextId++, kind, x: at.x, y, z: at.z, expiresAt: tick + POWER_LIFETIME });
    this.nextRoll = tick + 4 * TICK_HZ;
    this.waves.revision++;
  }

  private touching(drop: PowerPickup, standing: ReadonlySet<number>): boolean {
    for (const id of standing) {
      const p = this.sim.players.get(id);
      if (!p || isDead(p) || p.down || p.vehicle || isRiding(p) || isFalling(p)) continue;
      if (Math.abs(p.y - drop.y) > 0.65 || Math.hypot(p.x - drop.x, p.z - drop.z) > POWER_REACH) continue;
      if (reachable(this.sim, this.panels, p, drop)) return true;
    }
    return false;
  }

  step(tick: number, standing: ReadonlySet<number>): void {
    if (this.last && tick >= this.last.until) {
      this.last = undefined;
      this.waves.revision++;
    }
    for (const [kind, until] of this.effects) {
      if (tick < until) continue;
      this.effects.delete(kind);
      this.waves.revision++;
    }
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const drop = this.pickups[i]!;
      const expired = tick >= drop.expiresAt;
      if (!expired && (tick <= drop.expiresAt - POWER_LIFETIME || !this.touching(drop, standing))) continue;
      this.pickups.splice(i, 1);
      this.waves.revision++;
      if (expired) continue;
      const { kind, id } = drop;
      this.last = { id, kind, until: tick + 8 * TICK_HZ };
      const duration = POWER_TICKS[kind];
      if (duration) this.effects.set(kind, tick + duration);
      else this.activate(kind, tick);
    }
  }

  state(): PowerState | undefined {
    if (!this.pickups.length && !this.effects.size && !this.last) return;
    return {
      pickups: this.pickups.slice(),
      effects: Array.from(this.effects, ([kind, until]) => ({ kind, until })),
      ...(this.last ? { last: this.last } : {}),
    };
  }
}

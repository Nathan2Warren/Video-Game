import {
  PLAYER_RADIUS, TICK_HZ, ZOMBIE_DESPAWN_FAR, ZOMBIE_SPAWN_FAR, ZOMBIE_SPAWN_NEAR,
  type Simulation, type WalkNode, type ZombieStateMessage,
} from '@game/shared';
import type { Barricades } from './barricades';
import { floor, type Feet } from './rescue-ground';
import { streetWalk } from './street-walk';
import type { Zombie } from './zombies';

type Trail = NonNullable<ZombieStateMessage['trail']>;
type Point = Pick<Feet, 'x' | 'z'>;
type Survivor = Point & { id: number };
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const upright = { x: 0, y: 0, z: 0, w: 1 };
const body = { x: PLAYER_RADIUS, y: 0.75, z: PLAYER_RADIUS };

/** A queued body retains its crowd reservation and role. It has no hitbox or snapshot until placed. */
export class ZombieReturns {
  readonly queue: Zombie[] = [];
  trail: Trail | undefined;
  private retryAt = 0;
  private warn: Trail | undefined;
  private street: Feet | undefined;
  private stalledSpawn = false;

  constructor(private readonly sim: Simulation, private readonly nodes: readonly WalkNode[],
    private readonly panels: Barricades, private readonly fallen: Set<number>,
    private readonly aim: (id: number) => number | undefined,
    private readonly unsafe: (p: Feet, tick: number) => boolean) {}

  reset(): void {
    this.queue.length = 0;
    this.trail = this.warn = this.street = undefined;
    this.retryAt = 0;
    this.stalledSpawn = false;
  }

  /** Never use a driver's steering angle as their camera. In uncertain views require solid cover. */
  hidden(at: Feet): boolean {
    for (const [id, p] of this.sim.players) {
      if (this.fallen.has(id)) continue;
      const d = gap(at, p);
      // Even High draws infected only to 90 m. Leave another 60 m for the chase camera.
      if (d >= ZOMBIE_DESPAWN_FAR) continue;
      if (d < 8) return false;
      const yaw = this.aim(id);
      const dx = at.x - p.x, dz = at.z - p.z;
      if (yaw !== undefined && !p.vehicle && p.health !== 0 &&
          dx * Math.sin(yaw) + dz * Math.cos(yaw) > 0.5 * d) continue;
      for (const height of [1.6, 3.5]) {
        for (const side of [-1, 0, 1]) {
          const x = dx + side * dz / d, z = dz - side * dx / d;
          const y = at.y + 1.9 - p.y - height;
          const len = Math.hypot(x, y, z);
          if (!this.sim.physics.raycast(p.x, p.y + height, p.z, x / len, y / len, z / len, len - 1, p.vehicle || undefined)) return false;
        }
      }
    }
    return true;
  }

  private supported(p: Feet, tick: number): boolean {
    return !this.panels.overlaps(p.x, p.y, p.z) && !this.unsafe(p, tick) &&
      floor(this.sim, p, 0.18) !== null &&
      !this.sim.physics.airBlocked(-1, body, p.x, p.y + 0.86, p.z, upright);
  }

  /** Keep the path check bounded to the direct approach and the two connecting streets. */
  private connects(a: Feet, b: Feet, vehicle: number): boolean {
    const walk = (from: Feet, to: Feet) => streetWalk(this.sim, this.panels, from, to, vehicle);
    if (walk(a, b)) return true;
    for (const via of [{ x: a.x, y: 0, z: b.z }, { x: b.x, y: 0, z: a.z }]) {
      if (walk(a, via) && walk(via, b)) return true;
    }
    return false;
  }

  private candidates(up: Survivor[]) {
    const options: { at: Feet; distance: number; id: number }[] = [];
    let nearest = Infinity;
    for (const n of this.nodes) {
      if (!n.edges.length) continue;
      let distance = Infinity, id = 0;
      for (const p of up) {
        const d = gap(n, p);
        if (d < distance) { distance = d; id = p.id; }
      }
      if (!id) continue;
      nearest = Math.min(nearest, distance);
      // A fallback street can only need another corner within 70 m of it.
      if (distance <= nearest + ZOMBIE_SPAWN_FAR * 2) options.push({ at: { x: n.x, y: 0, z: n.z }, distance, id });
    }
    return options.filter(o => o.distance <= nearest + ZOMBIE_SPAWN_FAR * 2).sort((a, b) => a.distance - b.distance);
  }

  spawnResult(placed: boolean): void {
    this.stalledSpawn = !placed;
  }

  /** At most one search per interval for the entire crowd. A failed search spends nothing. */
  next(tick: number, up: Survivor[], living: Zombie[]): Zombie | undefined {
    if (tick < this.retryAt || (!this.queue.length && !this.stalledSpawn)) return;
    this.retryAt = tick + 15;
    const options = this.candidates(up);
    this.street = undefined;
    let tried = 0;
    for (const { at, distance, id } of options) {
      if (distance < ZOMBIE_SPAWN_NEAR) continue;
      if (distance > ZOMBIE_SPAWN_FAR) break;
      const player = this.sim.players.get(id)!;
      if (Math.abs(player.y) > (player.vehicle ? 1.8 : 0.35) || !this.hidden(at) ||
          living.some(z => gap(z, at) < 1.2) || !this.supported(at, tick)) continue;
      if (++tried > 8) break;
      if (!this.connects(at, { x: player.x, y: 0, z: player.z }, player.vehicle)) continue;
      const z = this.queue.shift();
      if (!z) return;
      const until = tick + 2 * TICK_HZ;
      this.warn = { kind: 'return', x: at.x, z: at.z, until };
      this.retryAt = tick + 6;
      Object.assign(z, at, { yaw: Math.atan2(at.x - player.x, at.z - player.z), nextBite: until,
        lure: 0, lureUntil: 0, skirt: 0, stranded: undefined, returnUntil: until });
      return z;
    }
    // A street marker must itself have a connected, usable approach in the release band.
    let checks = 0;
    for (const { at } of options.slice(0, 8)) {
      if (!this.supported(at, tick)) continue;
      for (const { at: other } of options) {
        const d = gap(at, other);
        if (d < ZOMBIE_SPAWN_NEAR || d > ZOMBIE_SPAWN_FAR) continue;
        if (++checks > 24) return;
        if (!this.supported(other, tick) || !this.connects(at, other, 0)) continue;
        this.street = at;
        return;
      }
    }
    return;
  }

  update(tick: number, left: number, rising: readonly { at: number }[]): boolean {
    let next: Trail | undefined;
    if (left && this.warn && tick < this.warn.until) next = this.warn;
    else if (left && left === rising.length) next = { kind: 'rise', x: 0, z: 0, until: rising[0]!.at };
    else if (this.queue.length || this.stalledSpawn) {
      next = this.street ? { kind: 'street', x: this.street.x, z: this.street.z, until: 0 }
        : { kind: 'pending', x: 0, z: 0, until: 0 };
    }
    const old = this.trail;
    this.trail = next;
    return next?.kind !== old?.kind || next?.x !== old?.x || next?.z !== old?.z || next?.until !== old?.until;
  }
}

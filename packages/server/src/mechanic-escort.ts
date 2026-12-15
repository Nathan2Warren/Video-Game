import {
  createVehicle, CROSSING_RADIUS, CROSSING_VAN, MECHANIC, TICK_HZ, VAN_START, ZOMBIE_ALLY_ID_END,
  type CrossingCommand, type CrossingState, type PedSnapshot, type Simulation, type SimPlayer, type VehicleState,
} from '@game/shared';
import { floor, reachable, type Feet } from './rescue-ground';
import type { Zombies } from './zombies';

const upright = { x: 0, y: 0, z: 0, w: 1 };
const body = { x: 0.28, y: 0.53, z: 0.28 };
export const gap = (a: Feet, b: Feet) => Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y);
export const MECHANIC_ID = ZOMBIE_ALLY_ID_END - 1;
const stopped = (v: VehicleState) => Math.hypot(v.speed, v.lateral, v.vy ?? 0) < 0.15;

/** The civilian uses the pedestrian snapshot stream and a real passenger seat. */
export class MechanicEscort {
  job: CrossingState['job'] = 'quiet';
  leader = 0;
  van = false;
  private lastNear = 0;
  private lastBite = 0;
  private spawned = false;
  readonly actor: PedSnapshot = { ...MECHANIC, id: MECHANIC_ID, look: 3, yaw: 0, health: 100, serverHeight: true, running: false, down: false };

  constructor(private sim: Simulation, private game: Zombies) {}

  reset(): void {
    this.sim.reservedSeat = null;
    if (this.spawned) this.sim.removeVehicle(CROSSING_VAN);
    this.spawned = this.van = false;
    this.job = 'quiet';
    this.leader = this.lastNear = this.lastBite = 0;
    Object.assign(this.actor, MECHANIC, { running: false, health: 100 });
  }

  get onFoot(): boolean {
    return this.job === 'waiting' || this.job === 'follow' || this.job === 'stay';
  }

  hurt(amount: number): boolean {
    if (!this.onFoot) return false;
    this.actor.health = Math.max(0, this.actor.health - amount);
    if (this.actor.health) return false;
    this.job = 'lost';
    this.leader = 0;
    this.game.waves.revision++;
    return true;
  }

  private clear(p: Feet, skip = -1): boolean {
    return floor(this.sim, p) !== null && !this.game.barricades.overlaps(p.x, p.y, p.z) &&
      !this.sim.physics.airBlocked(skip, body, p.x, p.y + 0.82, p.z, upright);
  }

  private exit(v: VehicleState): Feet | undefined {
    for (const side of [1, -1]) {
      const x = v.x + side * Math.cos(v.yaw) * 2, z = v.z - side * Math.sin(v.yaw) * 2;
      const y = floor(this.sim, { x, y: v.y, z }, 1.1);
      if (y === null || !this.clear({ x, y, z }) || this.game.near(x, z, 1)) continue;
      if (this.sim.physics.sweepAir(v.id, body, v.x, y + 0.82, v.z, upright, x - v.x, 0, z - v.z)) continue;
      if ([...this.sim.players.values()].some(p => !p.vehicle && gap(p, { x, y, z }) < 0.75)) continue;
      return { x, y, z };
    }
    return;
  }

  private canBoard(v: VehicleState): boolean {
    const a = this.actor;
    return stopped(v) && gap(a, v) < 3 && !!this.sim.freeSeat(v, a.x, a.z) &&
      !this.game.barricades.blocked(a, v) &&
      !this.sim.physics.sweepAir(v.id, body, a.x, a.y + 0.82, a.z, upright, v.x - a.x, 0, v.z - a.z);
  }

  offer(id: number, p: SimPlayer): CrossingCommand | null {
    if (this.leader && this.leader !== id) return null;
    const v = this.van ? this.sim.vehicles.get(CROSSING_VAN) : undefined;
    if (this.job === 'riding') return v && stopped(v) && (p.vehicle === v.id || gap(v, p) <= 3) && this.exit(v) ? 'exit' : null;
    if (p.vehicle || !this.onFoot || gap(this.actor, p) > (this.job === 'waiting' ? 1.6 : 3) ||
        !reachable(this.sim, this.game.barricades, p, this.actor)) return null;
    if (this.job === 'waiting') return 'help';
    if (v && this.canBoard(v)) return 'board';
    return this.job === 'follow' ? 'wait' : 'follow';
  }

  act(id: number, action: CrossingCommand, tick: number): void {
    if (action === 'help') {
      const { x, z } = VAN_START;
      const shape = { x: 1.12, y: 1.25, z: 3.1 };
      if (!this.spawned && !this.sim.vehicles.has(CROSSING_VAN) && floor(this.sim, VAN_START) !== null &&
          !this.sim.physics.airBlocked(-1, shape, x, 1.4, z, upright) &&
          ![...this.sim.players.values()].some(p => Math.abs(p.x - x) < 1.5 && Math.abs(p.z - z) < 3.5) &&
          !this.game.near(x, z, 3.5)) {
        this.sim.setVehicle(createVehicle(CROSSING_VAN, x, z, 0));
        this.spawned = this.van = true;
      }
    } else if (action === 'exit') {
      const v = this.sim.vehicles.get(CROSSING_VAN);
      const at = v && this.exit(v);
      if (!at) return;
      Object.assign(this.actor, at);
      this.sim.reservedSeat = null;
    }
    if (action === 'board') this.sim.reservedSeat = { id: CROSSING_VAN, seat: 1 };
    this.job = action === 'board' ? 'riding' : action === 'wait' ? 'stay' : 'follow';
    this.leader = action === 'wait' ? 0 : id;
    this.lastNear = tick;
  }

  finish(): void {
    if (this.job !== 'safe' && this.job !== 'lost') this.job = 'missed';
    this.leader = 0;
    this.sim.reservedSeat = null;
  }

  step(tick: number, pickup: Feet, away: Set<number>): void {
    const w = this.game.waves, a = this.actor;
    if (this.job === 'quiet' && ((w.wave === 1 && w.phase === 'breather') || w.wave === 2)) {
      this.job = this.clear(a) ? 'waiting' : 'missed';
    }
    if (this.job === 'waiting' && ((w.wave === 2 && w.phase === 'breather') || w.wave > 2)) this.job = 'missed';
    const v = this.sim.vehicles.get(CROSSING_VAN);
    if (this.van && (!v || v.wrecked || v.crushed || (v.health ?? 1) <= 0)) {
      this.van = false;
      if (this.job === 'riding') {
        this.sim.reservedSeat = null;
        const at = v && this.exit(v);
        if (at) Object.assign(a, at);
        this.job = at ? 'stay' : 'lost';
        this.leader = 0;
      }
    }
    const p = this.sim.players.get(this.leader);
    if (p && this.game.isPlaying(this.leader) && !away.has(this.leader) && gap(this.job === 'riding' && v ? v : a, p) < 15) {
      this.lastNear = tick;
    } else if (this.leader && tick - this.lastNear >= 5 * TICK_HZ) {
      this.leader = 0;
      if (this.job === 'follow') this.job = 'stay';
    }
    if (!this.onFoot) return;
    a.running = false;
    if (this.job !== 'waiting' && w.wave >= 4 && gap(a, pickup) <= CROSSING_RADIUS && this.clear(a)) {
      this.job = 'safe';
      this.leader = 0;
      return;
    }
    if (tick - this.lastBite >= TICK_HZ && w.phase === 'wave' && this.game.near(a.x, a.z, 1.2)) {
      for (const z of this.game.zombies.values()) {
        if (z.health <= 0 || z.downUntil > tick || gap(a, z) > 1.2 || !reachable(this.sim, this.game.barricades, a, z)) continue;
        this.lastBite = tick;
        if (this.hurt(20)) return;
        break;
      }
    }
    if (this.job !== 'follow' || !p || away.has(this.leader) || !this.game.isPlaying(this.leader)) return;
    const dx = p.x - a.x, dz = p.z - a.z;
    const distance = Math.hypot(dx, dz);
    if (distance < (p.vehicle ? 2.4 : 1.3)) return;
    const move = 5 / TICK_HZ / distance;
    const x = a.x + dx * move, z = a.z + dz * move;
    const y = floor(this.sim, { x, y: a.y, z }, 0.38);
    if (y === null || !this.clear({ x, y, z }) || this.game.barricades.blocked(a, { x, y, z }) ||
        this.sim.physics.sweepAir(-1, body, a.x, a.y + 0.82, a.z, upright, x - a.x, y - a.y, z - a.z)) {
      this.job = 'stay';
      this.leader = 0;
      return;
    }
    Object.assign(a, { x, y, z, yaw: Math.atan2(-dx, -dz), running: true });
  }
}

import { isDead, PLAYER_RADIUS, TICK_HZ, type PlayerSnapshot } from '@game/shared';
import { floor, type Feet } from './rescue-ground';
import type { Room } from './room';

interface Waiting {
  preview: PlayerSnapshot;
  ready: boolean;
  retryAt: number;
}

const body = { x: PLAYER_RADIUS, y: 0.72, z: PLAYER_RADIUS };
const upright = { x: 0, y: 0, z: 0, w: 1 };

/** Only a connecting client sees its provisional spawn. No physics body, combat or points until ready. */
export class SurvivalEntry {
  readonly waiting = new Map<number, Waiting>();

  hold(room: Room, id: number): void {
    const preview = room.snapshotPlayers().find(p => p.id === id)!;
    this.waiting.set(id, { preview, ready: false, retryAt: 0 });
    room.sim.removePlayer(id);
  }

  snapshot(id: number, active: PlayerSnapshot[]): PlayerSnapshot[] {
    const pending = this.waiting.get(id);
    return pending ? [...active, pending.preview] : active;
  }

  /** Retry a blocked late arrival, but never let a loading client rescue an already wiped squad. */
  step(room: Room): void {
    if (!this.waiting.size) return;
    const game = room.zombies;
    const phase = game.waves.phase;
    if (phase === 'over') return;
    const late = phase === 'wave' || phase === 'breather';
    for (const [id, pending] of this.waiting) {
      if (!pending.ready || room.tick < pending.retryAt) continue;
      const at = late ? this.nearSquad(room) : pending.preview;
      if (!at) {
        pending.retryAt = room.tick + TICK_HZ / 2;
        continue;
      }
      room.sim.setPlayer(id, { x: at.x, y: at.y, z: at.z, yaw: pending.preview.yaw, vx: 0, vz: 0, vehicle: 0 });
      this.waiting.delete(id);
      if (late) game.care.enter(id, room.tick + 1);
    }
  }

  private nearSquad(room: Room): Feet | undefined {
    const { sim, zombies } = room;
    for (const [id, p] of sim.players) {
      if (!zombies.isPlaying(id) || isDead(p) || zombies.care.pending(id)) continue;
      for (const r of [2, 4, 7, 10]) {
        for (let i = 0; i < 8; i++) {
          const x = p.x + r * Math.cos(i * Math.PI / 4), z = p.z + r * Math.sin(i * Math.PI / 4);
          const y = floor(sim, { x, y: p.y, z }, p.vehicle ? 1.8 : 0.4);
          if (y === null || zombies.near(x, z, 3) || zombies.barricades.overlaps(x, y, z) ||
              !zombies.safeEntry(x, z, room.tick) || sim.physics.airBlocked(-1, body, x, y + 0.84, z, upright)) continue;
          if (zombies.barricades.blocked(p, { x, y, z }) || sim.physics.sweepAir(p.vehicle || -1, body,
            p.x, y + 0.84, p.z, upright, x - p.x, 0, z - p.z)) continue;
          if ([...sim.players.values()].some(other => Math.hypot(x - other.x, z - other.z) < 1.2)) continue;
          return { x, y, z };
        }
      }
    }
    return;
  }
}

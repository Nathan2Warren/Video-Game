import {
  bagHauling, FERRY_COOLDOWN_S, FERRY_DOCKS, FERRY_FADE_TICKS, ferryBoarding, isDead, isDown, MessageType, TICK_HZ,
  type FerryDock, type FerrySpot, type FerryTripMessage,
} from '@game/shared';
import type { Room } from './room';

interface Trip {
  spot: FerrySpot;
  message: FerryTripMessage;
  sent: boolean;
}

/** Room-owned water taxis. Only pending passengers need a tick. A reconnect keeps the same passenger id. */
export class Ferries {
  private readonly pending = new Map<number, Trip>();
  private readonly nextUse = new Map<number, number>();

  constructor(private readonly room: Room) {}

  get active(): boolean {
    return this.pending.size > 0;
  }

  riding(id: number): boolean {
    return this.active && this.pending.has(id);
  }

  /** The live carriers are dogs and smuggled packages. The truck pays immediately and no longer uses Carry. */
  private boarding(id: number) {
    const room = this.room;
    const p = room.state(id);
    if (!p || p.vehicle !== 0 || p.mode || p.ride || p.pilot || p.jack || isDead(p) || isDown(p)) return null;
    const at = ferryBoarding(p);
    if (!at || room.casino.isInside(id) || room.towers.roomOf(id) || room.banks.some((bank) => bank.isInside(id))) return null;
    if (room.dogs.carrying(id) || room.smuggling.carried(id) || bagHauling(room.fishMarket.bag(id)) || room.police.view(id, room.tick).stars) return null;
    return at;
  }

  /** Only a successful booking consumes Use. No destination or position comes from the client. */
  use(id: number): boolean {
    const room = this.room;
    if (this.riding(id) || room.tick < (this.nextUse.get(id) ?? 0)) return false;
    const at = this.boarding(id);
    if (!at || !room.miami.present) return false;
    const to = FERRY_DOCKS.findIndex((dock) => dock.id === at.spot.to);
    const message = { type: MessageType.FerryTrip, from: FERRY_DOCKS.indexOf(at.dock), to, arriveTick: room.tick + FERRY_FADE_TICKS } as const;
    this.pending.set(id, { spot: at.spot, message, sent: false });
    const p = room.state(id)!;
    p.vx = p.vz = 0;
    return true;
  }

  /** Prefill during the fade through the zone's normal budget. Each dock counts once, even for a full boat. */
  *destinations(): Generator<FerryDock['arrival']> {
    let seen = 0;
    for (const { message } of this.pending.values()) {
      const dock = FERRY_DOCKS[message.to]!;
      if (!dock.zone || (seen & (1 << message.to))) continue;
      seen |= 1 << message.to;
      yield dock.arrival;
    }
  }

  /** Outside the tick, through the normal private event dispatcher. */
  flush(send: (id: number, message: FerryTripMessage) => void): void {
    for (const [id, trip] of this.pending) {
      if (trip.sent) continue;
      send(id, trip.message);
      trip.sent = true;
    }
  }

  resume(id: number): void {
    const trip = this.pending.get(id);
    if (trip) trip.sent = false;
  }

  step(): void {
    const room = this.room;
    // One capped wake per destination for the whole batch. Waiting on a failed load never strands a player forever.
    type Landing = { occupied: { x: number; z: number }[]; blocked: Set<string> };
    let arrivals: Map<FerryDock, Landing | null> | undefined;
    for (const [id, { spot, message }] of this.pending) {
      if (this.boarding(id)?.spot !== spot || room.tick - message.arriveTick >= 10 * TICK_HZ) {
        this.pending.delete(id);
        continue;
      }
      if (room.tick < message.arriveTick) continue;
      const dock = FERRY_DOCKS[message.to]!;
      const at = dock.arrival;
      arrivals ??= new Map();
      if (!arrivals.has(dock)) {
        const ready = !dock.zone || room.miami.wakeFor(at.x, at.z, true);
        // A player waiting at the place link occupies the first arrival position.
        // Check bystanders once per dock. Keep the same list for this tick's other riders.
        arrivals.set(dock, ready ? {
          occupied: [...room.sim.players.values()].filter((p) => Math.abs(p.y) < 2 && Math.hypot(p.x - at.x, p.z - at.z) < 4),
          blocked: new Set(),
        } : null);
      }
      const landed = arrivals.get(dock);
      if (!landed) continue;
      // A straight eight-person line would run 8.4 m away from the landing. Fold the 1.2 m spacing into three
      // rows on the walkway so everyone stays within 3 m of it, including riders with the same id modulo eight.
      const slot = (id - 1) % 8;
      const x = at.x + Math.sign(at.x - dock.boarding[0].x) * (slot % 3) * 1.2;
      const z = at.z + [0, 1.1, -1.1][Math.floor(slot / 3)]!;
      const stand = room.clearSpot({ x, z, yaw: at.yaw }, (sx, sz) => {
        if (Math.hypot(sx - at.x, sz - at.z) > 3 ||
            !dock.deck.some((d) => sx > d.west + 0.3 && sx < d.east - 0.3 && sz > d.north + 0.3 && sz < d.south - 0.3)) return false;
        // Each of the fixed candidates gets at most one crowd scan this tick.
        // Even a spot rejected by standingAt cannot become free within this step.
        const key = sx + ',' + sz;
        if (landed.blocked.has(key)) return false;
        landed.blocked.add(key);
        return landed.occupied.every((other) => Math.hypot(sx - other.x, sz - other.z) >= 1);
      });
      if (!stand) continue;
      landed.occupied.push(stand);
      Object.assign(room.state(id)!, { x: stand.x, y: stand.y, z: stand.z, yaw: stand.yaw, vx: 0, vz: 0 });
      room.sim.physics.placeCharacter(id, stand.x, stand.y, stand.z);
      this.pending.delete(id);
      this.nextUse.set(id, room.tick + FERRY_COOLDOWN_S * TICK_HZ);
    }
  }

  remove(id: number): void {
    this.pending.delete(id);
    this.nextUse.delete(id);
  }

  dispose(): void {
    this.pending.clear();
    this.nextUse.clear();
  }
}

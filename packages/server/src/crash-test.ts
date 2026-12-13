import { CRASH_TEST, ejectsOccupants, isDead, TICK_DT, TICK_HZ, type InputCommand, type Simulation, type VehicleState } from '@game/shared';

/**
 * The first car comes this long after they first touch the controls (turn or move): until then their world may still be
 * loading, which on a slow machine takes longer than any fixed wait.
 */
const FIRST_TICKS = 4 * TICK_HZ;
/** Then one every this often, while they stand on the mark. */
const EVERY_TICKS = 10 * TICK_HZ;
/** On the mark: within this across the runway (m) and along it (m either way), where a throw ends. */
const ON_MARK_ACROSS = 3;
const ON_MARK_ALONG = 30;
/** The car starts this far up the runway from them (m), coming at this speed (m/s, about 35 mph; a driverless car coasts down a little before it gets there). */
const RUN_UP = 14;
const SPEED = 14;
/** Once it has hit them the car brakes this hard (m/s², a driver standing on the pedal), rather than run them over again. */
const BRAKE = 9;
/** The car goes back to its parking spot this long after it was sent, if nobody has got in. */
const RETURN_TICKS = 7 * TICK_HZ;

/**
 * The crash-test place link (shared crash-test.ts): every EVERY_TICKS a driverless car is sent down the runway at each
 * player who arrived by the link and still stands on the mark (on that strip of the runway, so they get one again after
 * getting up from the last throw), on foot and on their feet. The car is the nearest parked
 * one, and it goes back to where it was parked a few seconds later. Only players who asked for it by the link are sent
 * one; nobody else standing there is.
 */
export class CrashTest {
  /** The players who came by the link, and the tick their next car is due (0 until they first turn or move). */
  private readonly due = new Map<number, number>();
  /** Which way each one faced on arriving, until they first touch the controls (turn the camera or move). */
  private readonly arrived = new Map<number, number>();
  /** The car out on a run, who it was sent at, and when it goes back. */
  private out: { id: number; target: number; back: number } | null = null;

  constructor(private readonly sim: Simulation) {}

  join(id: number): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    this.due.set(id, 0);
    this.arrived.set(id, p.yaw);
  }

  /** A player's newest input: the first that turns the camera or moves them starts their cars coming. */
  input(id: number, input: InputCommand | undefined): void {
    const yaw = this.arrived.get(id);
    if (yaw === undefined || !input) return;
    if (input.moveX || input.moveZ || Math.abs(Math.sin(input.yaw - yaw)) > 0.05 || Math.cos(input.yaw - yaw) < 0) this.arrived.delete(id);
  }

  remove(id: number): void {
    this.due.delete(id);
    this.arrived.delete(id);
  }

  step(tick: number): void {
    if (this.out && tick >= this.out.back) this.park(this.out.id);
    if (this.out) this.brake(this.out.id, this.out.target);
    if (!this.due.size) return;
    for (const [id, at] of this.due) {
      const p = this.sim.players.get(id);
      if (!p) {
        this.remove(id);
        continue;
      }
      if (at === 0) {
        if (this.arrived.has(id)) continue;
        this.due.set(id, tick + FIRST_TICKS);
        continue;
      }
      if (tick < at) continue;
      this.due.set(id, tick + EVERY_TICKS);
      if (p.vehicle || isDead(p) || p.down || p.mode !== undefined || Math.abs(p.x - CRASH_TEST.x) > ON_MARK_ACROSS || Math.abs(p.z - CRASH_TEST.z) > ON_MARK_ALONG) continue;
      const car = this.pick();
      if (!car) continue;
      // Down the runway (yaw 0 heads -Z) from RUN_UP up it, straight at them.
      const z = p.z + RUN_UP;
      this.sim.setVehicle({ ...car, x: p.x, y: Math.fround(this.sim.physics.carGround(p.x, z).y), z, yaw: 0, speed: SPEED, lateral: 0, spin: 0 });
      this.sim.physics.placeBox(car.id, p.x, z, 0);
      this.out = { id: car.id, target: id, back: tick + RETURN_TICKS };
    }
  }

  /**
   * The car already out on a run, else the nearest parked car nobody is in, wherever it is: an ordinary car, not armour
   * or a boat. (The runway has none parked by it; one from across the bridge is put back where it was afterwards.)
   */
  private pick(): VehicleState | null {
    const out = this.out ? this.sim.vehicles.get(this.out.id) : undefined;
    if (out && !out.driver && !out.wrecked) return out;
    let best: VehicleState | null = null;
    let bestD = Infinity;
    for (const v of this.sim.vehicles.values()) {
      if (v.driver || v.wrecked || !this.sim.spawns.has(v.id) || !ejectsOccupants(v)) continue;
      const d = Math.hypot(v.x - CRASH_TEST.x, v.z - CRASH_TEST.z);
      if (d < bestD) [best, bestD] = [v, d];
    }
    return best;
  }

  /** The car out on a run brakes once it has knocked its target down (or gone past them). Nobody at its wheel only. */
  private brake(id: number, target: number): void {
    const v = this.sim.vehicles.get(id);
    const p = this.sim.players.get(target);
    if (!v || v.driver || !v.speed || (p && !p.down && v.z > p.z - 3)) return;
    v.speed = Math.sign(v.speed) * Math.max(0, Math.abs(v.speed) - BRAKE * TICK_DT);
  }

  /** Back to its parking spot, unless someone has taken it (then it's theirs). */
  private park(id: number): void {
    this.out = null;
    const v = this.sim.vehicles.get(id);
    if (!v || v.driver || v.wrecked) return;
    const fresh = this.sim.respawnVehicle(id);
    if (fresh) this.sim.replaceVehicle(fresh);
  }
}

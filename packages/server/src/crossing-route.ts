import {
  BACKUP_PICKUP, CAUSEWAY, createVehicle, LeafPhase, LIFT_BOOTH, PICKUP, TICK_HZ, type Bridge, type Simulation,
} from '@game/shared';
import { floor, type Feet } from './rescue-ground';
import type { Zombies } from './zombies';

const cruiser = 0xebfe;
const west = -3.8;
const body = { x: 2.6, y: 0.66, z: 1.1 };
const rotation = { x: 0, y: 0, z: 0, w: 1 };

/** Only the actual south deck can be held. Never interrupt a scheduled cycle or a committed boat. */
export class CrossingRoute {
  backup = false;
  booth = false;
  roadblock = 0;
  impact = 0;
  private tried = false;
  private shifted = false;
  private bridge: number;
  private validated = false;

  constructor(private sim: Simulation, private game: Zombies) {
    this.bridge = sim.physics.bridges.findIndex(b => b.name === CAUSEWAY.name && b.north === CAUSEWAY.north);
  }

  reset(): void {
    if (this.roadblock) {
      this.sim.locked.delete(cruiser);
      this.sim.removeVehicle(cruiser);
    }
    this.roadblock = this.impact = 0;
    this.backup = this.booth = this.tried = this.shifted = this.validated = false;
  }

  get pickup(): Feet { return this.backup ? BACKUP_PICKUP : PICKUP; }

  private get active(): boolean {
    const w = this.game.waves;
    return w.wave >= 4 && w.wave <= 5 && (w.phase === 'wave' || w.phase === 'breather');
  }

  hold(b: Bridge, tall: boolean): boolean {
    if (!this.active || this.backup || b !== this.sim.physics.bridges[this.bridge]) return false;
    if (tall) this.backup = true;
    return !this.backup && this.sim.bridgeStates[this.bridge]?.phase === LeafPhase.Closed;
  }

  private valid(): boolean {
    // Sample both ends and both leaves, avoiding the expansion joint between them.
    for (const x of [-7, 7]) for (const z of [-151, -125, -110, -102, -82, -61]) {
      const y = this.sim.physics.roadAt(x, z);
      if (floor(this.sim, { x, y, z }, 0.5) === null || this.game.barricades.overlaps(x, y, z)) return false;
    }
    return [PICKUP, { ...PICKUP, x: -5 }, { ...PICKUP, x: 5 }, { ...PICKUP, z: -44 }].every(p => floor(this.sim, p) !== null);
  }

  step(): void {
    if (!this.active) {
      this.booth = false;
      this.impact = 0;
      return;
    }
    const bridge = this.sim.bridgeStates[this.bridge];
    if (!bridge || (bridge.phase !== LeafPhase.Closed && this.game.waves.wave === 5)) this.backup = true;
    if (!this.backup && !this.validated && bridge?.phase === LeafPhase.Closed) {
      this.validated = true;
      this.backup = !this.valid();
    }
    this.booth = !this.backup && floor(this.sim, LIFT_BOOTH) !== null &&
      !this.sim.physics.airBlocked(-1, { x: 0.25, y: 0.55, z: 0.25 }, LIFT_BOOTH.x, 0.82, LIFT_BOOTH.z, rotation);
    if (this.backup || this.tried || !this.validated) return;
    this.tried = true;
    if (this.sim.vehicles.has(cruiser) || !this.clear(0, 0)) return;
    const car = createVehicle(cruiser, 0, LIFT_BOOTH.z, Math.PI / 2);
    car.police = true;
    this.sim.setVehicle(car);
    this.sim.locked.add(cruiser);
    this.roadblock = cruiser;
  }

  private clear(x: number, dx: number): boolean {
    const z = LIFT_BOOTH.z;
    for (const p of this.sim.players.values()) {
      if (p.vehicle === cruiser || (Math.abs(p.z - z) < 1.85 && p.x >= x + dx - 3.3 && p.x <= x + 3.3)) return false;
    }
    for (const offset of [-2, 0, 2]) {
      const at = { x: x + dx + offset, y: 0, z };
      if (floor(this.sim, at) === null || this.game.barricades.overlaps(at.x, 0, z)) return false;
    }
    return !this.sim.physics.airBlocked(cruiser, body, x + dx, 0.86, z, rotation) &&
      (!dx || !this.sim.physics.sweepAir(cruiser, body, x, 0.86, z, rotation, dx, 0, 0));
  }

  /** Only the scheduled Brute's real planted stomp can open the centre. */
  warn(at: Feet, tick: number): number {
    if (this.game.waves.wave !== 5 || this.backup || !this.roadblock || this.shifted ||
        Math.hypot(at.x, at.z - LIFT_BOOTH.z) > 5 || !this.canShift()) return 0;
    this.impact = tick + 2 * TICK_HZ;
    this.game.waves.revision++;
    return this.impact;
  }

  private canShift(): boolean {
    const car = this.sim.vehicles.get(cruiser);
    return !!car && !car.driver && !car.occupant && !car.wrecked && !car.crushed && !car.ai && !car.slumped &&
      Math.hypot(car.x, car.z - LIFT_BOOTH.z, car.speed, car.lateral, car.yaw - Math.PI / 2) < 0.25 &&
      this.clear(car.x, west - car.x);
  }

  stomp(tick: number): void {
    if (!this.impact || tick !== this.impact) return;
    this.impact = 0;
    this.game.waves.revision++;
    if (!this.canShift()) return;
    const car = this.sim.vehicles.get(cruiser)!;
    car.x = west;
    this.sim.setVehicle(car);
    this.shifted = true;
  }
}

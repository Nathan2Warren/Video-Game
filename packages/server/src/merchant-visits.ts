import {
  MERCHANT_INTERVAL, MERCHANT_SITES, MerchantVan, TICK_HZ, VAN_HALF, ZOMBIE_ZONE,
  type MerchantState, type Simulation, type ZombieWaves,
} from '@game/shared';
import type { Barricades } from './barricades';
import { floor, type Feet } from './rescue-ground';
import { streetWalk } from './street-walk';

const upright = { x: 0, y: 0, z: 0, w: 1 };
const plaza = { ...ZOMBIE_ZONE, y: 0 };
type Stop = typeof MERCHANT_SITES[number];

/** Only check the street grid when dispatching. The van cannot block a clear or reserve a spawn. */
export class MerchantVisits {
  state: MerchantState | undefined;
  private readonly van: MerchantVan;
  private previous = -1;
  private retryAt = 0;

  constructor(private readonly sim: Simulation, private readonly panels: Barricades,
    private readonly waves: ZombieWaves, private readonly occupants: () => Feet[],
    private readonly unsafe: (site: Stop, tick: number) => boolean) {
    this.van = new MerchantVan(sim.physics);
  }

  private accessible(site: Stop, tick: number, people: Feet[]): boolean {
    const { x, y, z, avenue } = site;
    if (this.unsafe(site, tick) || this.panels.overlaps(x, y, z, 3.2) ||
        this.sim.physics.airBlocked(-1, VAN_HALF, x, y + VAN_HALF.y + 0.12, z, upright)) return false;
    const inside = (p: Feet) => Math.abs(p.y - y) < 3 && Math.abs(p.x - x) < VAN_HALF.x + 0.6 && Math.abs(p.z - z) < VAN_HALF.z + 0.6;
    for (const p of this.sim.players.values()) if (inside(p)) return false;
    if (people.some(inside)) return false;
    for (const dx of [-1, 1]) for (const dz of [-2.5, 2.5]) {
      if (floor(this.sim, { x: x + dx, y, z: z + dz }, 0.2) === null) return false;
    }
    // Walk from the start plaza along the cross street and avenue. Try the edge of the
    // intersection as well, so parking on the start marker can't cancel every visit.
    const street = { x: avenue, y, z };
    if (!streetWalk(this.sim, this.panels, street, site, 0)) return false;
    for (const offset of [0, Math.sign(z - plaza.z) * 3.5]) {
      const start = { ...plaza, z: plaza.z + offset };
      const corner = { ...start, x: avenue };
      if ((avenue === plaza.x || streetWalk(this.sim, this.panels, start, corner, 0)) &&
          streetWalk(this.sim, this.panels, corner, street, 0)) return true;
    }
    return false;
  }

  arrive(tick: number, starting: boolean): void {
    if (!starting && (!this.retryAt || tick < this.retryAt)) return;
    const visit = this.waves.wave;
    // A restored or advanced wave can skip the normal second-wave departure.
    if (this.state && visit !== this.state.visit && visit !== this.state.visit + 1) this.depart();
    this.retryAt = 0;
    if (visit % MERCHANT_INTERVAL || this.state) return;
    const people = this.occupants();
    for (let n = 0; n < MERCHANT_SITES.length; n++) {
      const site = (this.previous + 1 + n) % MERCHANT_SITES.length;
      if (site === this.previous || !this.accessible(MERCHANT_SITES[site]!, tick, people)) continue;
      this.previous = site;
      this.state = { site, visit, sold: 0 };
      this.van.park(site);
      this.waves.revision++;
      return;
    }
    // Traffic may be transient. Retry during the arrival wave only, never extend a visit.
    this.retryAt = tick + 5 * TICK_HZ;
  }

  depart(): void {
    this.retryAt = 0;
    if (!this.state) return;
    this.van.park();
    this.state = undefined;
    this.waves.revision++;
  }

  reset(): void {
    this.depart();
    this.previous = -1;
  }
}

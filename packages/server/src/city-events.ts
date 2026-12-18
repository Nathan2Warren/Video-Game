import {
  CITY_EVENT_KINDS, CITY_EVENT_RADIUS, CITY_EVENT_TRAVEL, CITY_POWER_SECONDS, TICK_HZ,
  atSupplyFloor, cityEventSite, dropWave, hordeWave, isDead,
  type CityEventKind, type CityEventSite, type CityEventState, type Simulation, type ZombieWaves,
} from '@game/shared';
import type { Barricades } from './barricades';
import { selectCityEventSite } from './city-event-sites';
import { streetWalk } from './street-walk';

/** Side trips run on the room clock, independently of wave quotas and spawn RNG. */
export class CityEvents {
  state: CityEventState | undefined;
  powerUntil = 0;
  companion = false;
  private nextWave = 2;
  private cursor = 0;
  private previousSite = 0;

  constructor(private readonly sim: Simulation, private readonly panels: Barricades,
    private readonly waves: ZombieWaves, private readonly unsafe: (site: CityEventSite, tick: number) => boolean,
    private readonly award: (kind: CityEventKind, id: number, site: CityEventSite, tick: number) => boolean) {}

  reset(): void {
    this.state = undefined;
    this.powerUntil = 0;
    this.companion = false;
    this.nextWave = 2;
    this.cursor = this.previousSite = 0;
  }

  /** Only break in on a quiet wave opening. A missed slot defers the same reward. */
  start(tick: number, up: readonly { x: number; z: number }[]): void {
    const { wave, runId } = this.waves;
    if (!runId || wave < this.nextWave || this.state || dropWave(wave) || hordeWave(wave, runId)) return;
    const site = selectCityEventSite(this.sim, up, runId * 17 + wave * 7,
      s => this.unsafe(s, tick) || this.panels.overlaps(s.x, s.y, s.z, 1.4), this.previousSite);
    if (!site) return;

    // Start each run on a different reward. Power only helps once the grid starts failing.
    const first = (runId - 1) % (CITY_EVENT_KINDS.length - 1);
    let kind: CityEventKind;
    do {
      kind = CITY_EVENT_KINDS[(first + this.cursor++) % CITY_EVENT_KINDS.length]!;
    } while (kind === 'survivor' && this.companion);
    this.state = { kind, site: site.id, expiresAt: tick + CITY_EVENT_TRAVEL };
    this.previousSite = site.id;
    this.nextWave = wave + 3;
    this.waves.revision++;
  }

  update(tick: number, standing: ReadonlySet<number>): void {
    if (this.powerUntil && tick >= this.powerUntil) {
      this.powerUntil = 0;
      this.waves.revision++;
    }
    const event = this.state;
    if (!event) return;
    if (tick >= event.expiresAt) {
      this.state = undefined;
      this.waves.revision++;
      return;
    }
    if (event.claimedBy !== undefined) return;
    const site = cityEventSite(event.site)!;
    for (const id of standing) {
      const p = this.sim.players.get(id);
      if (!p || isDead(p) || !atSupplyFloor(p) || Math.hypot(p.x - site.x, p.z - site.z) > CITY_EVENT_RADIUS) continue;
      if (this.unsafe(site, tick) || !streetWalk(this.sim, this.panels, p, site, 0)) continue;
      const salvaged = this.award(event.kind, id, site, tick);
      if (event.kind === 'power') this.powerUntil = tick + CITY_POWER_SECONDS * TICK_HZ;
      if (event.kind === 'survivor') this.companion = true;
      this.state = { ...event, claimedBy: id, expiresAt: tick + 5 * TICK_HZ, ...(salvaged ? { salvaged } : {}) };
      this.waves.revision++;
      return;
    }
  }
}

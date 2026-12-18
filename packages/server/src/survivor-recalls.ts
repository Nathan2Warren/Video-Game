import { RECALL_INTERVAL, RECALL_SITES, TICK_HZ, type RecallSite, type ZombieWaves } from '@game/shared';
import type { RecallSites } from './recall-sites';
import type { Feet } from './rescue-ground';

/** A site reserves its teammate for the duration of the hold. Unclaimed points
 * can offer the same person so either route works for a two-player squad. */
export class SurvivorRecalls {
  private readonly placed: RecallSite[] = [];
  private readonly spent = new Set<number>();
  private retryAt = 0;

  constructor(private readonly waves: ZombieWaves, private readonly sites: RecallSites,
    private readonly fallen: ReadonlySet<number>, private readonly away: ReadonlySet<number>,
    private readonly restore: (id: number, at: Feet, tick: number) => boolean) {}

  reset(): void {
    this.placed.length = 0;
    this.spent.clear();
    this.retryAt = 0;
  }

  update(tick: number, standing: ReadonlySet<number>, drop?: Feet): void {
    if (this.waves.wave % RECALL_INTERVAL || !this.waves.wave || this.placed.length >= RECALL_SITES || tick < this.retryAt) return;
    this.retryAt = tick + 2 * TICK_HZ;
    const more = this.sites.place(tick, this.waves.wave, standing, this.placed, drop);
    if (!more.length) return;
    this.placed.push(...more);
    this.waves.revision++;
  }

  /** Offer separate teammates when possible, in elimination order. */
  private next(site: number): number {
    const index = this.placed.filter(s => s.id < site && !s.player && !this.spent.has(s.id)).length;
    let first = 0, eligible = 0;
    for (const id of this.fallen) {
      if (this.away.has(id) || this.placed.some(s => s.player === id)) continue;
      if (!first) first = id;
      if (eligible++ === index) return id;
    }
    return first;
  }

  state(): RecallSite[] | undefined {
    if (!this.placed.length) return;
    const open = this.waves.phase === 'wave';
    const points = this.placed.filter(s => !this.spent.has(s.id) && (open || (this.waves.phase === 'breather' && s.player)));
    if (points.length) return points.map(s => ({ ...s, player: s.player || this.next(s.id) }));
  }

  /** Once the wave clears only existing reservations remain valid. */
  target(site: number, wave: number, continuing: boolean): RecallSite | undefined {
    if (wave !== this.waves.wave || this.spent.has(site)) return;
    const point = this.placed.find(s => s.id === site);
    if (!point) return;
    if (continuing) {
      if (point.player && this.fallen.has(point.player) && !this.away.has(point.player)) return point;
    } else if (this.waves.phase === 'wave' && !point.player && this.next(site)) return point;
  }

  reserve(site: number): void {
    this.placed.find(s => s.id === site)!.player = this.next(site);
  }

  recipient(site: number): number {
    return this.placed.find(s => s.id === site)?.player ?? 0;
  }

  release(site: number): void {
    const point = this.placed.find(s => s.id === site);
    if (point) point.player = 0;
  }

  complete(site: number, tick: number): boolean {
    const point = this.placed.find(s => s.id === site)!;
    const at = this.sites.spawn(point, tick);
    if (!at || !this.restore(point.player, at, tick)) return false;
    this.spent.add(site);
    return true;
  }
}

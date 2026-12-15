import { TICK_HZ, zombieRainAt, zombieWeatherBlend, type ZombiePhase, type ZombieStateMessage } from '@game/shared';

type City = NonNullable<ZombieStateMessage['city']>;
export interface Strike {
  tick: number;
  thunder: number;
  seed: number;
  bearing: number;
}

/** A local integer hash, independent of the game's PRNG and frame rate. */
export function hash(seed: number): number {
  seed = Math.imul(seed ^ (seed >>> 16), 0x7feb352d);
  seed = Math.imul(seed ^ (seed >>> 15), 0x846ca68b);
  return ((seed ^ (seed >>> 16)) >>> 0) / 4294967296;
}

export function strikeAt(city: City, index: number): Strike {
  const close = city.stage === 'storm';
  const seed = Math.imul(city.runId, 91815541) ^ Math.imul(index, 374761393) ^ (close ? 0x73746f72 : 0x67726964);
  const offset = (close ? 2 : 12) + index * (close ? 15 : 30) + (index ? hash(seed) * (close ? 4 : 6) : 0);
  const tick = city.stageTick + Math.round(offset * TICK_HZ);
  const delay = close && !index ? 2 : (close ? 1 : 4) + hash(seed + 1) * 2;
  return { tick, thunder: tick + Math.round(delay * TICK_HZ), seed, bearing: (hash(seed + 2) - 0.5) * 1.65 };
}

/** Only crossings arm thunder. Missing a strike never adds one to the next fight. */
export class StormClock {
  rain = 0;
  cloud = 0;
  wind = 0;
  flash = 0;
  bolt: Strike | undefined;
  thunder = false;
  rumble = false;
  caption = '';
  private next: Strike | undefined;
  private index = 0;
  private last = -1;
  private until = 0;
  private city: City | undefined;
  private frontStart = 0;

  // Clouds arrive before the rain and recede to thin cover during the final drizzle.
  private frontAt(city: City, tick: number): number {
    const target = city.stage === 'outbreak' ? 0 : city.stage === 'isolation' ? 0.15 : 1;
    return this.frontStart + (target - this.frontStart) * zombieWeatherBlend(city, tick);
  }

  update(city: City | undefined, phase: ZombiePhase, tick: number): void {
    this.thunder = this.rumble = false;
    this.flash = 0;
    if (!city || city !== this.city || phase === 'over') {
      this.next = this.bolt = undefined;
      this.caption = '';
      this.until = 0;
      if (!city) {
        this.city = undefined;
        this.rain = this.wind = this.cloud = 0;
        return;
      }
      if (phase === 'over' && this.city === city) return;
      // A quick clear can interrupt the dry cloud build. Sample at the transition, not the last frame.
      this.frontStart = this.city?.runId === city.runId ? this.frontAt(this.city, city.stageTick)
        : city.stage === 'outbreak' || city.stage === 'evacuation' ? 0 : 1;
      this.city = city;
      this.last = city.baseline ? tick : city.stageTick;
      const close = city.stage === 'storm';
      if (close || city.stage === 'grid-failure') {
        this.index = Math.max(0, Math.floor(((this.last - city.stageTick) / TICK_HZ - (close ? 2 : 12)) / (close ? 15 : 30)));
        this.next = strikeAt(city, this.index);
        if (this.next.tick <= this.last) this.next = strikeAt(city, ++this.index);
      }
    }
    const age = (tick - city.stageTick) / TICK_HZ;
    this.rain = zombieRainAt(city, tick);
    const front = this.frontAt(city, tick);
    this.cloud = Math.min(1, front * 0.67 + this.rain * 0.42);
    this.wind = front * 0.26 + this.rain * 0.74;
    if (phase === 'over') return;
    if (tick >= this.until) this.caption = '';
    if (this.next && tick >= this.next.tick) {
      if (phase === 'wave' && tick - this.next.tick < TICK_HZ * 0.5) this.bolt = this.next;
      // A backgrounded tab can miss many strikes. Skip straight to the current interval.
      const close = city.stage === 'storm';
      this.index = Math.max(this.index + 1, Math.floor((age - (close ? 2 : 12)) / (close ? 15 : 30)));
      this.next = strikeAt(city, this.index);
      if (this.next.tick <= tick) this.next = strikeAt(city, ++this.index);
    }
    if (this.bolt) {
      const since = Math.max(0, tick - this.bolt.tick) / TICK_HZ;
      this.flash = Math.max(0, 1 - since / 0.36) ** 2;
      if (tick >= this.bolt.thunder) {
        this.thunder = tick - this.bolt.thunder < TICK_HZ * 0.5;
        this.bolt = undefined;
      }
    }
    const low = city.stageTick + 5.5 * TICK_HZ;
    this.rumble = city.stage === 'rolling-blackouts' && this.last < low && tick >= low && tick < low + TICK_HZ;
    if (this.thunder || this.rumble) {
      this.caption = this.rumble ? 'Distant rumble over the bay' : 'Thunder';
      this.until = tick + 1.6 * TICK_HZ;
    }
    this.last = Math.max(tick, this.last);
  }
}

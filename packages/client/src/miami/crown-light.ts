import { Color } from 'three/webgpu';
import { uniform } from 'three/tsl';
import { TICK_DT, type DayClock } from '@game/shared';
import { podiumHash, type NightProgram, type TowerEntry } from '@game/shared/miami-towers';

/** Hello carries the start hour and day length, not a date. Count dawns from room creation so the
 * two halves of a night agree across midnight. A frozen room keeps the first programme. */
export function nightNumber(clock: DayClock, tick: number): number {
  if (clock.length <= 0) return 0;
  const start = (clock.start - 6) / 24;
  return Math.floor(start + tick * TICK_DT / clock.length) - Math.floor(start);
}

export function programmeAt(key: string, day: number, schedule: readonly NightProgram[]): NightProgram {
  return schedule[(podiumHash(key) + day) % schedule.length]!;
}

/** One verified programmable exterior in the kit. The fixed architectural lights on other buildings
 * have no programme. Both uniforms live on the tile material, never on a building-specific clone. */
export class CrownLight {
  readonly even = uniform(new Color(0));
  readonly odd = uniform(new Color(0));
  private active: NightProgram | undefined;
  private index = 0;
  private source: TowerEntry | undefined;

  add(entry: TowerEntry): void {
    if (entry.night && entry.night !== 'windows') this.source = entry;
  }

  free(entry: TowerEntry): void {
    if (this.source !== entry) return;
    this.source = undefined;
    this.active = undefined;
    this.even.value.set(0);
    this.odd.value.set(0);
  }

  update(clock: DayClock, tick: number): void {
    const e = this.source;
    if (!e?.key || !e.night || e.night === 'windows') return;
    const p = programmeAt(e.key, nightNumber(clock, tick), e.night.schedule);
    // Room ticks keep moving in a fixed-hour Night room. Step through the authored colours
    // directly so the whole facade changes together, even for a player just entering the tile.
    const index = p.pattern === 'cycle' ? Math.floor(Math.max(0, tick) * TICK_DT / p.secondsPerColour) % p.colours.length : 0;
    if (this.active === p && this.index === index) return;
    this.active = p;
    this.index = index;
    this.even.value.set(p.colours[index]!);
    this.odd.value.set(p.colours[p.pattern === 'alternate' ? 1 : index]!);
  }
}

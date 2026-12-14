import { diningReach, MiamiZones, surfReach } from '@game/shared/miami-ambience';
import type { Bus } from '../audio/chain';
import { GULL_GAP } from '../audio/gulls';
import type { SoundBank } from '../audio/sound-bank';
import type { Listener } from '../audio/spatial';

/** Half-hour crossfades centred on dusk at 20:00 and dawn at 06:00. */
export const nightShare = (hour: number): number => Math.min(1, Math.max(0, (Math.abs(hour - 13) - 6.75) * 2));

/** Only the districts whose character changes overnight have two recordings. */
const BEDS = [
  ['beach', 'both'], ['drive', 'day'], ['drive', 'night'], ['towers', 'day'], ['towers', 'night'],
  ['marina', 'both'], ['islands', 'day'], ['islands', 'night'], ['bay', 'both'],
] as const;
const LIMIT = 3;
const FADE = 2;

interface Loop {
  src: AudioBufferSourceNode;
  gain: GainNode;
  target: number;
  fade: number;
}

interface Bed {
  zone: (typeof BEDS)[number][0];
  time: (typeof BEDS)[number][1];
  name: string;
  loop: Loop | null;
  loading: boolean;
  retryAt: number;
  weight: number;
}

function drop(bed: Bed): void {
  if (!bed.loop) return;
  const { src, gain } = bed.loop;
  src.stop();
  src.disconnect();
  gain.disconnect();
  bed.loop = null;
}

/**
 * Owned by the lazy Miami view. Count pending decodes against the three slots as well as playing loops. A bed
 * leaves the bank once its gain has faded away, and an import that outlives its listener never starts a source.
 */
export class MiamiAmbience {
  private readonly zones = new MiamiZones();
  private readonly beds: Bed[] = BEDS.map(([zone, time]) => ({
    zone, time, name: 'amb/miami-' + zone + (time === 'night' ? '-night' : ''),
    loop: null, loading: false, retryAt: 0, weight: 0,
  }));
  private disposed = false;
  private next = 0;
  private gullAt = 0;
  private share = 0;

  /** Only the debug overlay asks for this. */
  get playing(): string {
    return this.beds.filter((b) => b.loop).map((b) => b.name.slice('amb/miami-'.length)).join(', ');
  }

  private async load(bed: Bed, bank: Pick<SoundBank, 'decodeLoop'>, bus: Bus): Promise<void> {
    bed.loading = true;
    const buffer = await bank.decodeLoop(bed.name);
    bed.loading = false;
    if (this.disposed || !bed.weight) return;
    const { ctx } = bus;
    if (!buffer || buffer.numberOfChannels !== 1 || buffer.length * 4 > 4_000_000) {
      bed.retryAt = ctx.currentTime + 30;
      return;
    }
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain).connect(bus.dry);
    src.start();
    bed.loop = { src, gain, target: 0, fade: FADE };
  }

  /** Returns the portion of the city bed replaced by loaded Miami sounds. No background fetch while far away. */
  update(bus: Bus, bank: Pick<SoundBank, 'decodeLoop'>, at: Listener, hour: number, volume: number, gull: (at: Listener) => void): number {
    const now = bus.ctx.currentTime;
    if (this.disposed) return 0;
    if (now < this.next) return this.share;
    this.next = now + 0.1;
    const z = this.zones;
    z.sample(at.x, at.z);
    const night = nightShare(hour);
    // The recordings are district-wide, so how far each carries is decided here: surf thins out inland, and the
    // Drive's restaurant chatter is only heard beside a venue (the street hum underneath stays).
    const reach = { beach: z.beach ? surfReach(at.x, at.z) : 1, drive: z.drive ? diningReach(at.x, at.z) : 1 };
    for (const bed of this.beds) {
      const carry = bed.zone === 'beach' ? reach.beach : bed.zone === 'drive' ? reach.drive : 1;
      bed.weight = z[bed.zone] * carry * (bed.time === 'both' ? 1 : bed.time === 'night' ? night : 1 - night);
    }
    if (z.beach > 0.5 && now >= this.gullAt && night < 0.5) {
      if (this.gullAt && volume) gull(at);
      this.gullAt = now + GULL_GAP[0] + Math.random() * (GULL_GAP[1] - GULL_GAP[0]);
    }

    this.beds.sort((a, b) => b.weight - a.weight);
    let total = 0;
    let selected = 0;
    let occupied = 0;
    for (let i = 0; i < this.beds.length; i++) {
      const b = this.beds[i]!;
      total += b.weight;
      if (i >= LIMIT || b.weight < 0.001) b.weight = 0;
      selected += b.weight;
      if (!b.weight && b.loop && b.loop.gain.gain.value < 0.001) drop(b);
      if (b.loading || b.loop) occupied++;
    }
    // A fast move can leave all three slots fading out. Free the quietest outgoing voice first, at less
    // than 3 dB per 100 ms, so the next district need not wait for the entire two-second tails to decay.
    let retire: Bed | undefined;
    if (occupied === LIMIT && this.beds.some((b) => b.weight && !b.loop && !b.loading && now >= b.retryAt)) {
      for (const b of this.beds) {
        if (!b.weight && b.loop && (!retire || b.loop.gain.gain.value < retire.loop!.gain.gain.value)) retire = b;
      }
    }
    this.share = 0;
    for (const b of this.beds) {
      if (b.weight && !b.loop && !b.loading && occupied < LIMIT && now >= b.retryAt) {
        occupied++;
        void this.load(b, bank, bus);
      }
      if (!b.loop) continue;
      const share = selected ? b.weight * total / selected : 0;
      this.share += share;
      const target = volume * share;
      const fade = b === retire ? 0.32 : FADE;
      if (target !== b.loop.target || b.loop.fade !== fade) {
        b.loop.gain.gain.setTargetAtTime(target, now, fade);
        b.loop.fade = fade;
        b.loop.target = target;
      }
    }
    return this.share;
  }

  dispose(): void {
    this.disposed = true;
    for (const bed of this.beds) drop(bed);
  }
}

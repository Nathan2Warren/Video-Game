import { insideShop, SOCKETS, TICK_HZ, type Barricade, type FieldGear, type Socket } from '@game/shared';
import { Chain, type Bus } from './audio/chain';
import { placement, PROFILES, type Listener } from './audio/spatial';
import { bearingArrow } from './zombie-ui';

export function firstScrape(before: Barricade | undefined, panel: Barricade, l: Listener): boolean {
  const site = SOCKETS[(panel.socket ?? 0) - 1];
  return !!before && before.id === panel.id && before.socket === panel.socket && !before.hit && !!panel.hit &&
    before.hp > panel.hp && site?.kind === 'board' && insideShop(site.shop, l) &&
    Math.hypot(l.x - panel.x, l.y - panel.y, l.z - panel.z) <= 12;
}

interface Voice { source: AudioScheduledSourceNode; chain: Chain }
function stop(v: Voice) {
  v.source.onended = null;
  v.source.stop();
  v.source.disconnect();
  v.chain.dispose();
}

/** One nearby motor, one decoy call and one short timber scrape at most, routed through the FX mix. */
export class FortSound {
  private motor: Voice | undefined;
  private speaker: Voice | undefined;
  private chime: Voice | undefined;
  private alert = 0;
  private scrape: Voice | undefined;
  private bus: Bus | undefined;
  private window = 0;
  private start = -Infinity;
  private text = '';
  caption = '';

  age(panel: Barricade, tick: number): number {
    return panel.id === this.window ? (tick - this.start) / TICK_HZ : Infinity;
  }

  private connect(bus: Bus | undefined): void {
    if (bus === this.bus) return;
    this.silence();
    this.bus = bus;
  }

  /** Compare consecutive reliable messages, even when the board was built
   * and damaged between two frames. A baseline has no matching predecessor. */
  observe(bus: Bus | undefined, before: readonly Barricade[], panels: readonly Barricade[], tick: number,
    l: Listener, impact: (p: Barricade) => void): void {
    this.connect(bus);
    for (const p of panels) {
      if (!p.socket) continue;
      const prev = before.find(q => q.id === p.id && q.socket === p.socket);
      if (!prev || p.hp >= prev.hp || Math.hypot(l.x - p.x, l.y - p.y, l.z - p.z) > 20) continue;
      const first = firstScrape(prev, p, l);
      if (first && bus) this.play(bus, p, l);
      else if (!first) impact(p);
      if (first || tick >= this.start + TICK_HZ) {
        this.window = first ? p.id : 0;
        this.start = tick;
        this.text = bearingArrow(p.x - l.x, p.z - l.z, l.yaw) + (first ? ' Scraping at the window' : ' Barrier struck');
      }
    }
  }

  update(bus: Bus | undefined, mask: number, tick: number, l: Listener, gear?: readonly FieldGear[]): void {
    this.connect(bus);
    let speaker: FieldGear | undefined;
    let range = 24;
    if (gear) for (const g of gear) {
      if (g.kind !== 'speaker' || g.packed) continue;
      const d = Math.hypot(l.x - g.x, l.z - g.z, l.y - g.y);
      if (d < range) { range = d; speaker = g; }
    }
    if (speaker && bus) {
      // A short two-note call every three seconds, with silent space for squad voice.
      if (!this.speaker) {
        const source = bus.ctx.createBufferSource();
        const buffer = bus.ctx.createBuffer(1, 36000, 12000);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < 2160; i++) {
          const t = i / 12000, gain = Math.sin(Math.PI * i / 2160) ** 2;
          data[i] = gain * Math.sin(t * Math.PI * 880);
          data[i + 3000] = gain * Math.sin(t * Math.PI * 1320);
        }
        const chain = new Chain(bus, 0.1);
        source.buffer = buffer;
        source.loop = true;
        source.connect(chain.input);
        source.start();
        this.speaker = { source, chain };
      }
      this.speaker.chain.place(placement(l, speaker, PROFILES.voice), 0.07, 0.05);
    } else if (this.speaker) {
      stop(this.speaker);
      this.speaker = undefined;
    }
    let nearest: Socket | FieldGear | undefined;
    let distance = 25;
    let signal: FieldGear | undefined;
    if (gear) for (const g of gear) {
      if (g.packed || !g.remaining) continue;
      if (g.kind === 'genset') {
        const d = Math.hypot(l.x - g.x, l.z - g.z, l.y - g.y);
        if (d < distance) { distance = d; nearest = g; }
      }
      if (g.kind === 'alarm' || (!signal && g.kind === 'sensor')) signal = g;
    }
    if (signal && signal.id !== this.alert && bus) this.ring(bus, signal, l);
    this.alert = signal?.id ?? 0;
    for (let i = 0; mask >> i; i++) {
      if (!(mask & (1 << i))) continue;
      const pad = SOCKETS[i * 3 + 2]!;
      const d = Math.hypot(l.x - pad.x, l.z - pad.z, l.y);
      if (d < distance) { distance = d; nearest = pad; }
    }
    this.caption = tick < this.start + 2 * TICK_HZ ? this.text : speaker ?
      bearingArrow(speaker.x - l.x, speaker.z - l.z, l.yaw) + ' Decoy calling' : nearest ?
      bearingArrow(nearest.x - l.x, nearest.z - l.z, l.yaw) + ' Generator humming' : '';
    if (signal) this.caption = bearingArrow(signal.x - l.x, signal.z - l.z, l.yaw) +
      (signal.kind === 'alarm' ? ' Barricade breached' : ' Motion detected') + ' · ' +
      Math.round(Math.hypot(l.x - signal.x, l.z - signal.z)) + ' m';
    if (!nearest || !bus) {
      if (this.motor) stop(this.motor);
      this.motor = undefined;
      return;
    }
    if (!this.motor) {
      const source = bus.ctx.createOscillator();
      source.type = 'triangle';
      source.frequency.value = 93;
      const chain = new Chain(bus, 0.12);
      chain.input.gain.value = 0;
      source.connect(chain.input);
      source.start();
      this.motor = { source, chain };
    }
    this.motor.chain.place(placement(l, nearest, PROFILES.voice), 0.055, 0.05);
  }

  /** One short rising or falling two-note signal per activation, never a looping siren. */
  private ring(bus: Bus, g: FieldGear, l: Listener): void {
    if (this.chime) stop(this.chime);
    const { ctx } = bus;
    const source = ctx.createOscillator();
    const breach = g.kind === 'alarm';
    source.frequency.value = breach ? 820 : 650;
    source.frequency.setValueAtTime(breach ? 510 : 920, ctx.currentTime + 0.14);
    const chain = new Chain(bus, 0.05);
    chain.place(placement(l, g, PROFILES.voice), breach ? 0.12 : 0.07);
    chain.input.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.38);
    source.connect(chain.input);
    source.onended = () => {
      source.disconnect();
      chain.dispose();
      this.chime = undefined;
    };
    source.start();
    source.stop(ctx.currentTime + 0.4);
    this.chime = { source, chain };
  }

  private play(bus: Bus, p: Barricade, l: Listener) {
    if (this.scrape) stop(this.scrape);
    const { ctx } = bus;
    const source = ctx.createBufferSource();
    const buffer = ctx.createBuffer(1, 14400, 24000);
    const samples = buffer.getChannelData(0);
    // A short knock followed by uneven stick-slip friction on the boards.
    let seed = 437, grain = 0;
    for (let i = 0; i < samples.length; i++) {
      const t = i / 24000;
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      grain = 0.83 * grain + 0.17 * (seed / 0x80000000 - 1);
      samples[i] = Math.sin(820 * t) * Math.exp(-45 * t) * 0.7 +
        grain * Math.sin(t * Math.PI / 0.6) * (1 + 0.65 * Math.sin(170 * t + 95 * t * t));
    }
    const chain = new Chain(bus, 0.1, 0.18);
    chain.place(placement(l, p, PROFILES.impact), 0.47);
    source.buffer = buffer;
    source.connect(chain.input);
    source.onended = () => {
      source.disconnect();
      chain.dispose();
      this.scrape = undefined;
    };
    source.start();
    this.scrape = { source, chain };
  }

  private silence(): void {
    if (this.chime) stop(this.chime);
    this.alert = 0;
    this.chime = undefined;
    if (this.motor) stop(this.motor);
    if (this.scrape) stop(this.scrape);
    if (this.speaker) stop(this.speaker);
    this.motor = this.scrape = this.speaker = undefined;
  }

  reset(): void {
    this.silence();
    this.start = -Infinity;
    this.window = 0;
    this.caption = this.text = '';
    this.bus = undefined;
  }
}

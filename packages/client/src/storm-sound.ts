import type { Bus } from './audio/chain';
import type { StormClock } from './storm-clock';

/** Two reusable wind and rain beds. A soft high band gives way to separate
 * drops on the roof. Stage changes cancel the roll but keep the rain continuous. */
export class StormSound {
  private loops: { src: AudioBufferSourceNode; gain: GainNode }[] = [];
  private roll: AudioBufferSourceNode | undefined;
  private noise: AudioBuffer | undefined;
  private stage = -1;

  update(bus: Bus | undefined, clock: StormClock, stage: number, cover: boolean, submerged: boolean, duck: boolean, results: boolean): void {
    if (stage !== this.stage || results) {
      this.roll?.stop();
      this.roll = undefined;
      this.stage = stage;
    }
    if (!bus || !clock.wind || results) {
      if (this.loops.length) this.stop(results);
      return;
    }
    const ctx = bus.ctx;
    const now = ctx.currentTime;
    if (ctx.state !== 'running') return;
    if (!this.loops.length) {
      this.noise ??= this.buffer(ctx, false);
      for (const [i, buffer] of [this.noise, this.noise, this.buffer(ctx, true)].entries()) {
        const src = ctx.createBufferSource();
        src.buffer = buffer;
        src.loop = true;
        src.playbackRate.value = [0.63, 1, 0.92][i]!;
        const filter = ctx.createBiquadFilter();
        filter.type = i === 1 ? 'highpass' : 'lowpass';
        filter.frequency.value = [330, 950, 1950][i]!;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(bus.dry);
        src.start();
        this.loops.push({ src, gain });
      }
    }
    const scale = (submerged ? 0.05 : cover ? 0.36 : 1) * (duck ? 0.28 : 1);
    this.loops[0]!.gain.gain.setTargetAtTime(clock.wind * 0.115 * scale, now, 0.14);
    this.loops[1]!.gain.gain.setTargetAtTime(clock.rain * 0.049 * scale, now, 0.09);
    this.loops[2]!.gain.gain.setTargetAtTime(cover && !submerged ? clock.rain * (duck ? 0.038 : 0.12) : 0, now, 0.12);
    if (!clock.thunder && !clock.rumble) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    src.playbackRate.value = 0.67;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(clock.rumble ? 105 : 550, now);
    filter.frequency.exponentialRampToValueAtTime(78, now + 1.5);
    const gain = ctx.createGain();
    const peak = (clock.rumble ? 0.26 : 0.62) * scale;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + (clock.rumble ? 0.35 : 0.06));
    gain.gain.exponentialRampToValueAtTime(peak * 0.52, now + 0.62);
    gain.gain.linearRampToValueAtTime(peak * 0.74, now + 0.85);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.65);
    src.connect(filter).connect(gain).connect(bus.dry);
    src.start();
    this.roll = src;
  }

  private buffer(ctx: AudioContext, roof: boolean): AudioBuffer {
    const buffer = ctx.createBuffer(1, 64000, 16000);
    const data = buffer.getChannelData(0);
    let drop = 0;
    for (let i = 0; i < data.length; i++) {
      if (roof) drop = Math.random() < 0.003 ? Math.random() : drop * 0.992;
      data[i] = (Math.random() * 2 - 1) * (roof ? drop : 1);
    }
    return buffer;
  }

  stop(fade = false): void {
    for (const { src, gain } of this.loops) {
      const now = gain.context.currentTime;
      if (fade) gain.gain.setTargetAtTime(0, now, 0.2);
      src.stop(now + (fade ? 1 : 0));
    }
    this.loops.length = 0;
    this.roll?.stop();
    this.roll = undefined;
  }
}

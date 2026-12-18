import { TICK_HZ, type ZombieStateMessage } from '@game/shared';
import type { Bus } from './audio/chain';

/** A clock escapement strikes, then seats against the stop a few milliseconds later. */
function clockTick({ ctx, dry }: Bus): void {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, Math.ceil(0.055 * rate), rate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const strike = Math.sin(2 * Math.PI * 2640 * t) + 0.6 * Math.sin(2 * Math.PI * 4270 * t);
    const stop = Math.max(0, t - 0.009);
    samples[i] = 0.38 * strike * Math.exp(-460 * t) + 0.26 * Math.sin(2 * Math.PI * 1160 * stop) * Math.exp(-180 * stop);
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(dry);
  source.onended = () => source.disconnect();
  source.start();
}

/** Follow the HUD's server tick. Never replay a missed second or double-tick after a clock correction. */
export class WaveClock {
  private deadline = -1;
  private last = 4;

  update(state: ZombieStateMessage | null, tick: number, bus?: Bus): void {
    if (!state || (state.phase !== 'countdown' && state.phase !== 'breather')) {
      this.deadline = -1;
      return;
    }
    if (state.nextAt !== this.deadline) {
      this.deadline = state.nextAt;
      this.last = 4;
    }
    const left = Math.ceil((state.nextAt - tick) / TICK_HZ);
    if (left >= this.last) return;
    this.last = left;
    if (left > 0 && bus && bus.ctx.state === 'running') clockTick(bus);
  }
}

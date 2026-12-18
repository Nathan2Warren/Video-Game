import { expect, it, vi } from 'vitest';
import { TICK_HZ, type ZombieStateMessage } from '@game/shared';
import type { Bus } from './audio/chain';
import { WaveClock } from './wave-clock';

it('ticks on 3, 2 and 1 before each wave, once per second even with frame jitter', () => {
  const clock = new WaveClock();
  const start = vi.fn(), connect = vi.fn();
  const samples = new Float32Array(2640);
  const bus = { dry: {}, ctx: {
    state: 'running', sampleRate: 48000,
    createBuffer: () => ({ getChannelData: () => samples }),
    createBufferSource: () => ({ start, connect }),
  } } as unknown as Bus;
  const state = { phase: 'countdown', nextAt: 6 * TICK_HZ } as ZombieStateMessage;
  const show = (seconds: number) => clock.update(state, state.nextAt - seconds * TICK_HZ, bus);
  show(3.01);
  expect(start).not.toHaveBeenCalled();
  for (const seconds of [3, 2, 1]) {
    show(seconds);
    show(seconds + 0.01);
    show(seconds - 0.01);
    expect(start).toHaveBeenCalledTimes(4 - seconds);
  }
  expect(connect).toHaveBeenCalledWith(bus.dry);
  // The countdown should cut through the mix while leaving headroom for other effects.
  const peak = Math.max(...samples.map(Math.abs));
  expect(peak).toBeGreaterThan(0.5);
  expect(peak).toBeLessThan(0.65);
  show(0);
  state.phase = 'wave';
  show(2);
  expect(start).toHaveBeenCalledTimes(3);
  state.phase = 'breather';
  state.nextAt += 600;
  show(3);
  state.nextAt += 10 * TICK_HZ;
  show(10);
  show(3);
  show(1);
  expect(start).toHaveBeenCalledTimes(6);
  clock.update(state, state.nextAt, undefined);
});

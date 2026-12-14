import { describe, expect, it, vi } from 'vitest';
import { MIAMI_SPOTS, miamiToWorld } from '@game/shared';
import type { Bus } from '../audio/chain';
import { provideCoast } from './coast';
import { MiamiAmbience, nightShare } from './ambience';

provideCoast();

function audio() {
  const sources = new Set<object>();
  const gains = new Set<ReturnType<typeof createGain>>();
  const dry = {};
  const createGain = () => {
    const gain = {
      value: 0, target: 0, tau: 2,
      setTargetAtTime(target: number, _time: number, tau: number) {
        this.target = target;
        this.tau = tau;
      },
    };
    const node = { gain, connect(to: object) { expect(to).toBe(dry); }, disconnect() { gains.delete(node); } };
    gains.add(node);
    return node;
  };
  const ctx = {
    currentTime: 0,
    createGain,
    createBufferSource() {
      const node = {
        buffer: null, loop: false, connect(to: object) { return to; },
        start() { sources.add(node); }, stop() { sources.delete(node); }, disconnect() {},
      };
      return node;
    },
  };
  const bus = { ctx, dry, reverb: null } as unknown as Bus;
  const buffer = { length: 614400, numberOfChannels: 1 } as AudioBuffer;
  const bank = { decodeLoop: vi.fn(async (): Promise<AudioBuffer | null> => buffer) };
  const call = vi.fn();
  async function tick(mix: MiamiAmbience, at: { x: number; z: number }, hour = 14, level = 0.32) {
    const share = mix.update(bus, bank, { ...at, y: 0, yaw: 0 }, hour, level, call);
    await Promise.resolve();
    ctx.currentTime += 0.101;
    for (const { gain } of gains) gain.value += (gain.target - gain.value) * (1 - Math.exp(-0.101 / gain.tau));
    return share;
  }
  return { sources, gains, tick, bank, call, buffer };
}

describe('Miami district audio (#1516)', () => {
  it('crossfades over half an hour either side of day and night', () => {
    expect([0, 5.75, 6, 6.25, 14, 19.75, 20, 20.25, 22].map(nightShare)).toEqual([1, 1, 0.5, 0, 0, 0, 0.5, 1, 1]);
  });

  it('uses the master bus, follows volume, starts no sounds in town, and releases every node for five visits', async () => {
    const { sources, gains, tick, bank } = audio();
    for (let visit = 0; visit < 5; visit++) {
      const mix = new MiamiAmbience();
      await tick(mix, { x: 0, z: 0 });
      expect(sources.size).toBe(0);
      const hour = visit % 2 ? 22 : 14;
      expect(await tick(mix, MIAMI_SPOTS.brickell, hour)).toBe(0); // Decode before ducking the city.
      expect(await tick(mix, MIAMI_SPOTS.brickell, hour)).toBe(1);
      expect(mix.playing).toBe(hour === 22 ? 'towers-night' : 'towers');
      const gain = [...gains][0]!.gain;
      expect(gain.target).toBe(0.32);
      await tick(mix, MIAMI_SPOTS.brickell, hour, 0);
      expect(gain.target).toBe(0);
      mix.dispose();
      expect([sources.size, gains.size, mix.playing]).toEqual([0, 0, '']);
    }
    expect(bank.decodeLoop).toHaveBeenCalledTimes(5);
  });

  it('stays within three loops through a beach walk, dusk and departure, with no abrupt overall gain change', async () => {
    const { sources, gains, tick, call } = audio();
    const mix = new MiamiAmbience();
    let max = 0;
    let last = 0;
    for (let i = 0; i <= 450; i++) {
      const x = Math.min(375, 420 - i * 1.5);
      const share = await tick(mix, miamiToWorld(x, -540), i > 180 ? 20 : 14);
      const volume = [...gains].reduce((v, g) => v + g.gain.value, 0);
      expect(sources.size).toBeLessThanOrEqual(3);
      expect(gains.size).toBe(sources.size);
      expect(share).toBeLessThanOrEqual(1.001);
      if (last > 0.05) expect(Math.abs(20 * Math.log10(volume / last))).toBeLessThan(3);
      last = volume;
      max = Math.max(max, gains.size);
    }
    expect(max).toBe(3);
    expect(call).toHaveBeenCalled();
    for (let i = 0; i < 160; i++) await tick(mix, { x: 0, z: 0 });
    expect(gains.size + sources.size).toBe(0);
    mix.dispose();
  });

  it('makes room for a distant district promptly when all three slots are occupied', async () => {
    const { tick, gains } = audio();
    const mix = new MiamiAmbience();
    for (let i = 0; i < 65; i++) await tick(mix, { x: MIAMI_SPOTS.watsonIsland.x - 300, z: MIAMI_SPOTS.watsonIsland.z + 160 }, 20); // island shore: both island beds and the bay
    expect(gains.size).toBe(3);
    for (let i = 0; i < 20; i++) await tick(mix, MIAMI_SPOTS.brickell);
    expect(mix.playing).toContain('towers');
    expect(gains.size).toBeLessThanOrEqual(3);
    mix.dispose();
  });

  it('does not start stale decodes after teardown or silence the city if a loop fails', async () => {
    const { sources, gains, tick, bank, buffer } = audio();
    const mix = new MiamiAmbience();
    bank.decodeLoop.mockResolvedValueOnce(null);
    await tick(mix, MIAMI_SPOTS.brickell);
    expect(await tick(mix, MIAMI_SPOTS.brickell)).toBe(0);
    let finish!: (buffer: AudioBuffer) => void;
    bank.decodeLoop.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    await tick(mix, MIAMI_SPOTS.brickell, 22);
    mix.dispose();
    finish(buffer);
    await Promise.resolve();
    expect(gains.size + sources.size).toBe(0);
  });
});

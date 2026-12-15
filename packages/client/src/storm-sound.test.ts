import { describe, expect, it, vi } from 'vitest';
import type { Bus } from './audio/chain';
import { StormClock } from './storm-clock';
import { StormSound } from './storm-sound';

function mixer() {
  const value = () => ({
    value: 0, setTargetAtTime: vi.fn(), setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(),
  });
  const node = () => ({
    gain: value(), frequency: value(), playbackRate: value(),
    context: { currentTime: 7 }, connect: (to: unknown) => to, start: vi.fn(), stop: vi.fn(),
  });
  const gains: ReturnType<typeof node>[] = [], sources: ReturnType<typeof node>[] = [];
  const ctx = {
    currentTime: 7, state: 'running', createGain() { const n = node(); gains.push(n); return n; },
    createBufferSource() { const n = node(); sources.push(n); return n; },
    createBiquadFilter: node, createBuffer: () => ({ getChannelData: () => new Float32Array(128) }),
  };
  return { bus: { ctx, dry: node() } as unknown as Bus, gains, sources };
}

describe('storm FX', () => {
  it('ducks rain, muffles it inside a car or under a roof and fades the same beds at results', () => {
    const { bus, gains, sources } = mixer();
    const fx = new StormSound(), storm = new StormClock();
    storm.rain = storm.wind = 1;
    const mix = (cover: boolean, submerged: boolean, duck: boolean) => {
      fx.update(bus, storm, 15, cover, submerged, duck, false);
      return gains.map(g => g.gain.setTargetAtTime.mock.lastCall![0] as number);
    };
    const street = mix(false, false, false);
    expect(street[2]).toBe(0);
    const shelter = mix(true, false, false);
    expect(shelter[1]).toBeLessThan(street[1]!);
    expect(shelter[2]).toBeGreaterThan(0);
    expect(mix(true, false, true)[2]).toBeLessThan(shelter[2]!);
    expect(mix(true, true, false)[2]).toBe(0);
    expect(mix(false, false, false)).toEqual(street);
    expect(sources).toHaveLength(3);
    fx.update(bus, storm, 15, false, false, false, true);
    for (const source of sources) expect(source.stop).toHaveBeenCalledWith(8);
  });

  it('cancels the active thunder roll on transition, then stops every loop on exit', () => {
    const { bus, sources } = mixer();
    const fx = new StormSound(), storm = new StormClock();
    storm.rain = storm.wind = 1;
    storm.thunder = true;
    fx.update(bus, storm, 51, false, false, false, false);
    expect(sources).toHaveLength(4);
    storm.thunder = false;
    fx.update(bus, storm, 301, false, false, false, false);
    expect(sources[3]!.stop).toHaveBeenCalledTimes(1);
    expect(sources[0]!.stop).not.toHaveBeenCalled();
    fx.stop();
    for (const source of sources) expect(source.stop).toHaveBeenCalledTimes(1);
  });
});

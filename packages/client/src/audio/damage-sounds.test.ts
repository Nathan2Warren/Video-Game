import { describe, expect, it } from 'vitest';
import { DamageSounds } from './damage-sounds';
import { resolveGore } from '../gore';
import type { QualityTier } from '../quality';

const person = { source: 'n1@2', kind: 'ped', alive: true } as const;
const point = { x: 0, y: 1, z: 3 };

function fixture(tier: QualityTier = 'high', setting = 'full') {
  const history: { name: string; seed: number; level: number }[] = [];
  const ends: (() => void)[] = [];
  let now = 0;
  let ready = true;
  const fx = new DamageSounds(resolveGore(tier, '?gore=' + setting), () => now, (take, at, slot) => {
    if (!ready) return false;
    expect(at).toEqual(point);
    history.push({ name: take.name, seed: slot.seed, level: take.level });
    ends.push(slot.ended);
    slot.started(slot.ended);
    return true;
  });
  return { fx, history, end: () => ends.splice(0).forEach(f => f()), time: (t: number) => { now = t; }, load: (r: boolean) => { ready = r; } };
}

describe('damage sound admission', () => {
  for (const tier of ['low', 'medium', 'high'] as const) {
    it.each(['off', 'reduced', 'full', 'extreme'])('honors %s on ' + tier, setting => {
      const { fx, history } = fixture(tier, setting);
      for (let i = 0; i < 20; i++) {
        fx.hit({ ...person, source: String(i) }, point, i, i % 2 === 0);
        fx.contact('step', point);
        fx.contact('body', point);
      }
      const expected = setting === 'off' ? 0 : { low: 1, medium: 3, high: 5 }[tier];
      expect(history).toHaveLength(expected);
      expect(fx.counts.peak).toBe(expected);
      if (setting === 'reduced') expect(history.every(t => t.name === 'bullet-body' && t.level < 0.2)).toBe(true);
      fx.reset();
      expect(fx.counts).toMatchObject({ voices: 0, actors: 0, peak: 0 });
    });
  }

  it('uses independent life clocks, the group seed and actor variants, including exact boundaries', () => {
    const { fx, history, end, time } = fixture();
    const hit = (t: number) => { time(t); fx.hit(person, point, 31, true); end(); };
    hit(0);
    hit(0.099);
    expect(history.map(t => t.name)).toEqual(['bullet-body', 'burn-scream-m', 'step/concrete']);
    expect(history[0]!.seed).toBe(31);
    hit(0.1);
    hit(1.87);
    expect(fx.counts.played).toEqual({ impact: 3, cry: 1, fabric: 3 });
    hit(2);
    fx.hit({ ...person, source: 'n2@1', kind: 'infected' }, point, 13, false);
    expect(fx.counts.played).toMatchObject({ impact: 5, cry: 2, rasp: 1, wet: 1 });
  });

  it('cancels living voices on conversion and death and leaves no owned records on reuse', () => {
    const { fx, end, time } = fixture();
    fx.hit(person, point, 1, true);
    fx.silence(person.source);
    expect(fx.counts.voices).toBe(2);
    end();
    time(3);
    fx.hit({ ...person, alive: false }, point, 2, false);
    expect(fx.counts.played).toEqual({ impact: 2, cry: 1, fabric: 1 });
    fx.retire(person.source);
    expect(fx.counts.actors).toBe(0);
    fx.reset();
    end();
    expect(fx.counts.voices).toBe(0);
  });

  it('counts only admitted drips in a rolling second, with room for a foreground cue', () => {
    const { fx, time, load } = fixture('medium');
    load(false);
    fx.contact('drop', point);
    fx.hit(person, point, 2, true);
    expect(fx.counts.voices).toBe(0);
    load(true);
    fx.contact('drop', point);
    time(0.5);
    fx.contact('drop', point);
    fx.contact('piece', point);
    fx.contact('body', point);
    expect(fx.counts.played).toEqual({ drop: 2, body: 1 });
    const other = fixture();
    for (const t of [0, 0.5, 0.99, 1, 1.49, 1.5]) {
      other.time(t);
      other.fx.contact('drop', point);
      other.end();
    }
    expect(other.fx.counts.played.drop).toBe(4);
  });
});

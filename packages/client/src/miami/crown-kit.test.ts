import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { CROWN_KINDS, type NightProgram, type TowerEntry } from '@game/shared/miami-towers';
import { CROWN_TIER, rect } from '../skyline-towers';
import { crownPrisms } from './crown-kit';
import { CrownLight, nightNumber, programmeAt } from './crown-light';
import { ShaftBuilder, ShaftStyle, type ShaftPrism } from './shaft-kit';
import { shaftSkinGeometry } from './shaft-view';

const data = (file: string) => JSON.parse(readFileSync(new URL(`../../../../assets/miami/${file}.json`, import.meta.url), 'utf8'));
const towers = data('tower-table').towers as TowerEntry[];
const miami = towers.find((e) => e.key === 'miami-tower')!;
const clock = { start: 22, length: 2880 };
const day = clock.length * TICK_HZ;
const body = (): ShaftPrism => ({ rings: [rect(56, 32)], top: 200, from: 12, raised: false, faces: 'PPPP' });
const template = { ...miami.shafts![0]!, fromM: 12, roofM: 200 };

describe('MI8 crown surfaces and heights (#1423)', () => {
  for (const kind of CROWN_KINDS) it(`builds a closed ${kind} top in the skin batch`, () => {
    const tip = kind === 'spire' || kind === 'mast';
    const profile = { kind, ...(tip ? { riseM: 26, beacon: true } : {}) };
    const b = new ShaftBuilder();
    const shaft = body();
    const pieces = crownPrisms(shaft, 200, profile);
    expect(pieces.length).toBeGreaterThan(0);
    if (kind === 'flat') {
      expect(pieces.some((p) => p.well)).toBe(true);
      expect(pieces.some((p) => p.fans)).toBe(true);
      expect(shaft.roofWell).toHaveLength(4);
    }
    if (kind === 'stepped') expect(pieces.map((p) => p.top - p.from)).toEqual(Array(3).fill(CROWN_TIER));
    if (kind === 'sail' || kind === 'rounded') {
      expect(pieces[0]!.rings[0]).toEqual(shaft.rings[0]);
      for (let i = 1; i < pieces.length; i++) {
        expect(pieces[i]!.rings[0]).toEqual(pieces[i - 1]!.topRing);
        expect(pieces[i]!.from).toBeCloseTo(pieces[i - 1]!.top);
      }
    }
    b.crowned([body()], template, 3, 'demo', profile);
    const part = b.finish()!;
    const heights = part.position.filter((_, i) => i % 3 === 1);
    expect(Math.max(...heights)).toBe(203 + (tip ? 26 : 0));
    expect(heights.includes(203)).toBe(true);
    expect(part.position.every(Number.isFinite)).toBe(true);
    expect(part.index.length % 3).toBe(0);
    expect(Math.max(...part.index)).toBeLessThan(heights.length);
    if (kind === 'canted') {
      const ys = new Set<number>();
      for (let i = 0; i < heights.length; i++) {
        if (part.look[i * 4] !== ShaftStyle.Roof) continue;
        const x = part.position[i * 3]!;
        expect(heights[i]).toBeCloseTo(203 - (28 - x) * 0.46, 4);
        ys.add(heights[i]!);
      }
      expect(ys.size).toBe(2);
    }
    const geom = shaftSkinGeometry(part);
    expect(Object.keys(geom.attributes)).toHaveLength(7);
    geom.dispose();
  });

  it('uses recorded tier heights and rejects impossible stacks', () => {
    const tiersM = [13, 12, 9, 7];
    const pieces = crownPrisms(body(), 200, { kind: 'stepped', tiersM });
    expect(pieces.map((p) => p.top - p.from)).toEqual(tiersM);
    expect(pieces.at(-1)!.top).toBe(200);
    expect(() => crownPrisms(body(), 200, { kind: 'stepped', tiersM: [100, 60, 40] })).toThrow(/shaft/);
  });

  it('holds every shipped crown to its roof, preserves existing tops, and paints only the named landing surface', () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const pads: string[] = [], marked: string[] = [];
    let skins = 0, delta = 0, profiles = 0;
    for (const e of towers) {
      if (!e.shafts) continue;
      const b = d.ids.indexOf(e.id);
      const build = new ShaftBuilder();
      const stats = build.add(d, b, e, 0);
      skins += stats.triangles;
      const part = build.finish()!;
      const peak = Math.max(...part.position.filter((_, i) => i % 3 === 1));
      const plain = new ShaftBuilder();
      const before = plain.add(d, b, { ...e, crown: e.crown?.wave ? { wave: e.crown.wave } : {} }, 0);
      delta += stats.triangles - before.triangles;
      if (e.crown?.profile) {
        profiles++;
        const roof = Math.max(...e.shafts.map((s) => s.roofM));
        expect(peak, e.id).toBeCloseTo(roof + (e.crown.profile.riseM ?? 0), 3);
      } else {
        const unchanged = plain.finish()!;
        expect(peak, e.id).toBe(Math.max(...unchanged.position.filter((_, i) => i % 3 === 1)));
      }
      if (part.look3.some((n, i) => i % 4 === 0 && n < 0)) marked.push(e.key!);
      if (part.look.some((n, i) => i % 4 === 0 && n === ShaftStyle.Roof && part.look2[i]! > 1)) pads.push(e.key!);
    }
    expect(profiles).toBeGreaterThan(100);
    expect(pads).toEqual(['miami-tower']);
    expect(marked).toEqual(['miami-tower']);
    expect(skins).toBeLessThan(60000);
    expect(delta).toBeLessThan(10000);
  });
});

describe('room-synchronised night lighting', () => {
  it('cycles all Miami Tower rows together on every night, including fixed-hour rooms and late joins', () => {
    const palette = ['ff3023', '165aff', '12d53c', 'ffdc12'];
    const light = new CrownLight();
    light.add(miami);
    for (const room of [clock, { start: 22, length: 0 }]) {
      for (const start of [0, day, 2 * day, 3 * day]) {
        for (let i = 0; i <= palette.length; i++) {
          const tick = start + i * 8 * TICK_HZ;
          for (const at of [tick, tick + 8 * TICK_HZ - 1]) {
            const late = new CrownLight();
            late.add(structuredClone(miami));
            light.update(room, at);
            late.update({ ...room }, at);
            expect(light.even.value.getHexString()).toBe(palette[i % palette.length]);
            expect(light.odd.value).toEqual(light.even.value);
            expect(late.even.value).toEqual(light.even.value);
            expect(late.odd.value).toEqual(light.odd.value);
          }
        }
      }
    }
    light.free(miami);
    expect(light.even.value.getHex()).toBe(0);
    expect(light.odd.value.getHex()).toBe(0);
    light.add(miami);
    light.update(clock, 12 * TICK_HZ);
    expect(light.even.value.getHexString()).toBe(palette[1]);
  });

  it('still supports single and alternating programmes selected at dawn', () => {
    expect(nightNumber({ ...clock, length: 0 }, 900000)).toBe(0);
    expect(nightNumber(clock, day / 6)).toBe(0); // after midnight
    expect(nightNumber(clock, day / 2)).toBe(1);
    const schedule: NightProgram[] = [
      { pattern: 'single', colours: ['#ff3023'] },
      { pattern: 'alternate', colours: ['#ff3023', '#12d53c'] },
    ];
    const light = new CrownLight();
    light.add({ ...miami, night: { schedule } });
    for (const i of [0, 1]) {
      const p = programmeAt(miami.key!, i, schedule);
      light.update(clock, day * i);
      expect(light.even.value.getHexString()).toBe('ff3023');
      expect(light.odd.value.getHexString()).toBe(p.pattern === 'alternate' ? '12d53c' : 'ff3023');
    }
  });
});

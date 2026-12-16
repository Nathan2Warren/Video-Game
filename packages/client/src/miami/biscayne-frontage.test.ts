import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { ringArea2, type TowerEntry } from '@game/shared/miami-towers';
import { PodiumBuilder, WallStyle } from './podium-kit';
import { shaftPrisms, ShaftBuilder, ShaftDetailBuilder } from './shaft-kit';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const { towers } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] };
const met = towers.find(e => e.id === 'dt-w436126818')!;
const hotel = towers.find(e => e.id === 'dt-w204197048')!;
const garage = towers.find(e => e.id === 'dt-r5984014')!;

it('keeps Met 1’s surveyed wings, drum and setbacks while breaking up the balcony runs', () => {
  const b = d.ids.indexOf(met.id);
  const start = d.buildingPrism[b]!;
  const shaft = met.shafts![0]!;
  const prisms = shaftPrisms(d, b, shaft);
  const drum = d.prismTop[start + 1]!;
  expect(Math.max(...prisms.map(p => p.top))).toBeCloseTo(drum);
  for (const [i, [k]] of shaft.prisms.entries()) {
    const ring = prismRings(d, start + k)[0]!;
    const part = prisms[i]!;
    expect(part.top).toBeCloseTo(d.prismTop[start + k]!);
    expect(ringArea2(part.rings[0]!)).toBeCloseTo(ringArea2(ring), 3);
    expect(part.rings[0]).toEqual(expect.arrayContaining(ring));
    expect(part.faces.length).toBe(part.rings[0]!.length);
  }
  const wing = prisms[3]!;
  expect(wing.faces.split('F').length - 1).toBeGreaterThan(8);
  const blades = prisms.filter(p => p.finish && p.top > wing.top);
  expect(new Set(blades.map(p => p.top)).size).toBeGreaterThan(2);
  expect(blades.every(p => p.from === wing.from && p.top < drum)).toBe(true);
});

it('wraps the hotel’s terracotta bands below the measured roof, with the arched canopy below the first guest floor', () => {
  const b = d.ids.indexOf(hotel.id);
  const shaft = hotel.shafts![0]!;
  const pieces = shaftPrisms(d, b, shaft);
  const bands = pieces.filter(p => p.finish === shaft.colours.spandrel);
  expect(bands.filter(p => p.top === shaft.roofM)).toHaveLength(3);
  expect(bands.filter(p => p.from === shaft.fromM)).toHaveLength(5);
  expect(Math.max(...pieces.map(p => p.top))).toBeCloseTo(shaft.roofM);
  const { canopyTops } = new PodiumBuilder().add(d, b, hotel, 1.45);
  expect(canopyTops[0]).toBeGreaterThan(4.8);
  expect(canopyTops[0]).toBeLessThan(shaft.fromM);
});

it.each([true, false])('keeps all three fronts in the building cuts and budget, coarse=%s', coarse => {
  for (const e of [met, hotel, garage]) {
    const b = d.ids.indexOf(e.id);
    const builder = new PodiumBuilder({ coarse });
    const stats = builder.add(d, b, e, 1.7);
    const wall = builder.finish().get('wall')!;
    expect(wall.runs.get(b)).toEqual([0, wall.index.length]);
    if (e === garage) {
      expect(stats.triangles.glass).toBe(0);
      expect(wall.look.some((v, j) => j % 4 === 0 && v === WallStyle.Soffit && wall.look[j + 3]! > 1)).toBe(true);
    }
    const skins = new ShaftBuilder();
    const skin = skins.add(d, b, e, 1.7);
    if (e.shafts) expect(skins.finish()!.runs.get(b)).toEqual([0, 3 * skin.triangles]);
    const detail = new ShaftDetailBuilder({ coarse }).add(d, b, e, 1.7);
    const total = Object.values(stats.triangles).reduce((a, n) => a + n, 0) + skin.triangles + detail.triangles;
    expect(total, e.id).toBeLessThan(coarse ? 4500 : 5600);
  }
});

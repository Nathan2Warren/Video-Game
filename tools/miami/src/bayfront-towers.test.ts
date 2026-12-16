import { describe, expect, it } from 'vitest';
import { edgeFrames, shaftProvenance } from '../../../packages/shared/src/world/miami/tower-record';
import { loadTowerInputs, towerEntries, towerPrisms } from './towers';

const data = loadTowerInputs();
const towers = towerEntries(data);

function block(id: string) {
  const entries = towers.filter((e) => e.id === id);
  expect(entries, id).toHaveLength(1);
  const building = data.buildings.find((b) => b.id === id)!;
  const parts = data.parts.filter((p) => p.buildingId === id);
  const prisms = towerPrisms(data.blockout, data.blockout.ids.indexOf(id), building, parts, data.levelM, data.podiumRoofs);
  const entry = entries[0]!;
  const shaft = (part: string) => entry.shafts!.find((s) => s.part === part)!;
  return { entry, prisms, shaft };
}

describe('Biscayne Boulevard from Bayfront Park', () => {
  it('distinguishes the two office elevations on either side of 50 Biscayne', () => {
    const one = block('dt-w375937493').entry;
    const hundred = block('dt-w463472254').entry;
    expect(one.podium.tiers[0]).toMatchObject({ y1: 31.4, basis: 'interior' });
    expect(one.shafts).toMatchObject([{ use: 'office', roofM: 133.8, skin: 'fins', faces: [expect.stringContaining('F')] }]);
    expect(hundred.podium.kind).toBe('office');
    expect(hundred.shafts).toMatchObject([{ use: 'office', roofM: 105.9, skin: 'curtain' }]);
    for (const [tower, levels] of [[one, 39], [hundred, 30]] as const) {
      const s = tower.shafts![0]!;
      expect(Math.round(s.roofM / s.floorM)).toBe(levels);
    }
  });

  it('keeps both Vizcayne crowns on their own measured roofs, with one shared podium', () => {
    const { entry, prisms, shaft } = block('dt-w1105389913');
    expect(entry.shafts).toHaveLength(2);
    expect(entry.podium.tiers.filter((t) => t.y0 === 0)).toMatchObject([{ y1: 37.4, roof: 'pool', faces: expect.stringContaining('R') }]);
    expect(entry.podium.tiers.map((t) => [t.prism, t.y0, t.y1, t.roof])).toEqual([
      [0, 0, 37.4, 'pool'], [2, 37.4, 42.4, 'plain'], [3, 37.4, 42.4, 'plain'],
    ]);
    expect(entry.podium.canopies).toMatchObject([
      { tier: 0, edge: 11, text: '244', shape: 'flat' }, { tier: 0, edge: 6, text: '253', shape: 'glass' },
    ]);
    const owners = [...entry.podium.tiers.map((t) => t.prism), ...entry.shafts!.flatMap((s) => s.prisms.map(([k]) => k))];
    expect(owners.sort((a, b) => a - b)).toEqual(prisms.map((_, i) => i));
    const podium = data.parts.filter((p) => p.buildingId === entry.id && p.roofM && p.roofM < 45);
    expect(podium.map((p) => [p.id, p.roofM]).sort()).toEqual([
      ['pt-w1105389914', 37.35], ['pt-w1105389916', 42.42], ['pt-w1105389917', 42.39],
    ]);
    for (const [part, crown, roof, top] of [
      ['pt-w463472263', 'pt-w1105389918', 165.16, 168.32],
      ['pt-w463472270', 'pt-w1105389915', 164.95, 168.15],
    ] as const) {
      const s = shaft(part);
      expect(s).toMatchObject({ type: 'podium-setback', fromM: 37.4, skin: 'ribbon', rail: 'glass', use: 'residential' });
      expect(Math.round(s.roofM / s.floorM)).toBe(49);
      expect(Math.abs(s.roofM - roof)).toBeLessThan(0.1);
      expect(shaftProvenance(s, 'roofM')).toBe('measured');
      expect(s.prisms).toHaveLength(2);
      const walls = s.prisms.map(([k, from], i) => ({ part: prisms[k]!.part?.id, top: prisms[k]!.top, from, faces: s.faces[i] }));
      expect(walls.find((w) => w.part === part)).toMatchObject({ from: s.fromM, top: s.roofM, faces: 'FFFF' });
      const plant = walls.find((w) => w.part === crown)!;
      expect(plant.from).toBe(s.fromM); // Keep the untrimmed prism for the fallback massing.
      expect(plant.faces).toMatch(/^S+$/);
      expect(Math.abs(plant.top - top)).toBeLessThan(0.1);
    }
    const north = shaft('pt-w463472263');
    expect(shaft('pt-w463472270')).toMatchObject({ colours: north.colours, mullionM: north.mullionM, bandM: north.bandM, depthM: north.depthM });
  });

  it('gives 50 Biscayne its broad pale balconies above a pool deck and glazed colonnade facing the park', () => {
    const { entry, prisms, shaft } = block('dt-w587693106');
    const s = shaft('pt-w398246362');
    expect(entry.crown?.wave).toEqual({ facing: 90, colour: '#ff651e' });
    expect(entry.shafts).toHaveLength(1);
    expect(s).toMatchObject({
      type: 'chamfer-slab', skin: 'ribbon', rail: 'glass', use: 'residential', fromM: 33.3,
      colours: { frame: '#e9e5da', glass: '#7f9da8' },
    });
    expect(Math.round(s.roofM / s.floorM)).toBe(55);
    expect(Math.abs(s.roofM - 168.05)).toBeLessThan(0.1);
    expect(shaftProvenance(s, 'roofM')).toBe('measured');
    expect(s.bandM).toBeGreaterThan(block('dt-w1105389913').shaft('pt-w463472263').bandM);
    const [k] = s.prisms[0]!;
    const east = edgeFrames(prisms[k]!.ring).findIndex((f) => f.nx > 0.9 && f.len > 60);
    expect(s.faces[0]![east]).toBe('F');
    const front = entry.podium.canopies.find((c) => c.columns > 0)!;
    const tier = entry.podium.tiers[front.tier]!;
    expect(tier).toMatchObject({ y1: s.fromM, roof: 'pool' });
    expect(edgeFrames(prisms[tier.prism]!.ring)[front.edge]!.nx).toBeGreaterThan(0.9);
    expect(tier.uppers![front.edge]).toBe('g');
  });
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prismCap, prismRings, ringArea2 } from '../../../packages/shared/src/world/miami/blockout';
import { edgeFrames, type TowerEntry } from '../../../packages/shared/src/world/miami/tower-record';
import { readLocal } from './data';
import { loadTowerInputs, TOWER_TABLE_FILE } from './towers';

const data = loadTowerInputs();
const d = data.blockout;
const { towers } = JSON.parse(readFileSync(TOWER_TABLE_FILE, 'utf8')) as { towers: TowerEntry[] };
const { places } = readLocal<{ places: { buildingId: string; gameName: string }[] }>('places.json');

// Only ordinary street fronts from #1405. The compass bearing is the approach from Biscayne.
const fronts = [
  ['dt-w436126818', 88, 'L', 'residential', 'ribbon'],
  ['dt-w300267002', 268, 'L', 'office', 'punched'],
  ['dt-w435528257', 87, 'R', 'office', 'ribbon'],
  ['dt-w463472248', 87, 'L', 'hotel', 'punched'],
  ['dt-w204197048', 80, 'L', 'hotel', 'ribbon'],
  ['dt-r5984014', 268, 'S', undefined, undefined],
] as const;

describe('Biscayne Boulevard ordinary frontage (#1405 subset)', () => {
  for (const [id, facing, role, use, skin] of fronts) {
    it(`keeps ${id} on the surveyed block with its public face towards the boulevard`, () => {
      const building = data.buildings.find((b) => b.id === id)!;
      const entries = towers.filter((e) => e.id === id);
      expect(entries).toHaveLength(1);
      const { key, of, podium, shafts } = entries[0]!;
      expect(key).toBe(data.records.get(id)!.key);
      expect(of).toBeUndefined();
      const first = d.buildingPrism[d.ids.indexOf(id)]!;
      const [outline] = prismRings(d, first);
      for (const [x, z] of building.outline) {
        expect(Math.min(...outline!.map(([u, v]) => Math.hypot(u - x, v - z)))).toBeLessThan(0.5);
      }
      const front = podium.tiers[0]!;
      const edges = edgeFrames(outline!);
      const fromStreet = edges.findIndex((f, i) => Math.abs(f.facing - facing) < 2 && f.len > 20 && front.faces[i] === role);
      expect(fromStreet).toBeGreaterThanOrEqual(0);
      if (role === 'L') expect(podium.canopies).toContainEqual(expect.objectContaining({ edge: fromStreet }));
      const names = places.filter((p) => p.buildingId === id).map((p) => p.gameName);
      for (const { text } of [...podium.canopies, ...podium.signs]) {
        if (text && !/^\d+$/.test(text)) expect(names).toContain(text);
      }
      if (use) {
        const shaft = shafts![0]!;
        expect(shaft).toMatchObject({ use, skin });
        expect(Math.abs(shaft.roofM - (building.roofTopM ?? building.roofM))).toBeLessThan(0.5);
        if (use === 'residential') {
          expect(shaft.rail).toBe('glass');
          expect(shaft.faces.join('')).toContain('F');
        }
      }
    });
  }

  it('keeps the garage entries on the two access roads and the court open', () => {
    const { tiers, canopies } = towers.find((e) => e.id === 'dt-r5984014')!.podium;
    const faces = tiers[0]!.faces;
    // The two short edges bracketed by service-road endpoints. The long west walls face grass.
    expect([...faces].flatMap((role, i) => role === 'P' ? [i] : [])).toEqual([4, 14]);
    expect(canopies.map(c => c.edge)).toEqual([4, 14]);
    const rings = prismRings(d, d.buildingPrism[d.ids.indexOf('dt-r5984014')]!);
    expect(rings).toHaveLength(2);
    const { ring, tris } = prismCap(rings);
    let area2 = 0;
    for (let i = 0; i < tris.length; i += 3) {
      area2 += Math.abs(ringArea2([ring[tris[i]!]!, ring[tris[i + 1]!]!, ring[tris[i + 2]!]!]));
    }
    expect(area2).toBeCloseTo(Math.abs(ringArea2(rings[0]!)) - Math.abs(ringArea2(rings[1]!)), 2);
  });

  it('retains the existing garage and annex owners', () => {
    for (const [id, parent] of [['dt-w992801051', 'dt-w992801054'], ['dt-w463472247', 'dt-w463472254'], ['dt-w952486636', 'dt-w952486637']]) {
      expect(towers.find((e) => e.id === id)?.of).toBe(parent);
    }
  });
});

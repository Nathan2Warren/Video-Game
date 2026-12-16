import { describe, expect, it } from 'vitest';
import { readLocal } from './data';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { BayfrontBuilder, type Plan } from '../../../packages/shared/src/world/miami/bayfront-shapes';
import { MARKET_SIGNS, marketSteps } from '../../../packages/shared/src/world/miami/bayside-market';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { MIAMARINA_OUTLINE, MIAMARINA_PIERS } from '../../../packages/shared/src/world/miami/marina-data';
import { QUAY_LADDERS, QUAY_Y } from '../../../packages/shared/src/world/miami/bayside-quay';
import { navd88ToGameY } from '../../../packages/shared/src/world/miami/frame';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA),
  b = new BayfrontBuilder(d, null, true);
const sequence = marketSteps(b);
while (!sequence.next().done) {
  /* build every step */
}
const civic = readLocal<{
  footprints: { landmark: string; buildingId: string; roofM: number }[];
  landmarks: { key: string; gameName: string }[];
}>('civic.json');
const buildings = readLocal<{ items: { id: string; outline: Plan[] }[] }>('buildings.json').items;
const quay = readLocal<{ segments: { id: string; crest: number }[] }>('water/seawalls.json').segments.find(
  (r) => r.id === '6c-bayfront-092-001-cap'
)!;
const rows = civic.footprints.filter((f) => f.landmark === 'bayside-marketplace' && f.buildingId);
describe('Bayside civic controls', () => {
  it('keeps Rock Hard Cafe on the pavilion and Baysight Marketplace on the entrance', () => {
    const [entrance, pavilion] = MARKET_SIGNS;
    const hall = civic.landmarks.find((l) => l.key === 'bayside-marketplace')!.gameName;
    expect(entrance.replace(/ +/g, ' ')).toBe(hall.toUpperCase());
    expect(pavilion).toBe('Rock Hard Cafe');
  });
  it('takes all four owner footprints at their surveyed heights and includes each perimeter in the actual mesh', () => {
    expect(rows).toHaveLength(4);
    const vertices: Plan[] = [];
    let tris = 0;
    for (const batch of b.batches.values()) {
      tris += batch.indices.length / 3;
      for (let i = 0; i < batch.xyz.length; i += 3) {
        const { x, z } = miamiToLocal(batch.xyz[i]!, batch.xyz[i + 2]!);
        if (x < -5680 || x > -5190 || z < -547 || z > 258) throw new Error('Outside slice ' + [x, z]);
        vertices.push([x, z]);
      }
    }
    expect(tris).toBeLessThan(55000);
    for (const row of rows) {
      const { base, ring, height } = b.building(row.buildingId);
      expect(Math.abs(height - row.roofM)).toBeLessThan(0.5);
      const source = buildings.find((v) => v.id === row.buildingId)!;
      expect(ring).toHaveLength(source.outline.length);
      for (const [x, z] of source.outline) {
        expect(ring.some(([u, v]) => Math.hypot(x - u, z - v) < 0.5)).toBe(true);
        expect(vertices.some(([u, v]) => Math.hypot(x - u, z - v) < 0.5)).toBe(true);
      }
      const batch = [...b.batches.values()].find((p) => p.tile === d.buildingTile[d.ids.indexOf(row.buildingId)] && p.finish === 'stone')!;
      expect(batch.xyz.some((y, i) => i % 3 === 1 && Math.abs(y - base - row.roofM) < 0.5)).toBe(true);
    }
  });
  it('reuses the OSM marina and finger pier without scaling and uses the measured quay crest', () => {
    const land = readLocal<{ items: { osm: string; outline: Plan[] }[] }>('landuse.json').items;
    expect(MIAMARINA_OUTLINE).toEqual(land.find((x) => x.osm === 'w160029012')!.outline);
    expect(MIAMARINA_PIERS.find(([id]) => id === 'w958820158')![2]).toEqual(land.find((x) => x.osm === 'w958820158')!.outline);
    expect(Math.abs(QUAY_Y - navd88ToGameY(quay.crest))).toBeLessThan(0.1);
    for (const ladder of QUAY_LADDERS) {
      const p = miamiToLocal(ladder.x, ladder.z);
      expect(p.x >= -5680 && p.x <= -5190 && p.z >= -547 && p.z <= 258).toBe(true);
    }
    const name = civic.landmarks.find((l) => l.key === 'bayside-marketplace')!.gameName;
    expect(name).toBe('Baysight Marketplace');
    expect(readLocal<{ places: { gameName: string }[] }>('places.json').places.some((p) => p.gameName === name)).toBe(true);
  });
});

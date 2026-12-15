import { describe, expect, it } from 'vitest';
import { decodeBlockout } from './blockout';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { MIAMI_HERO_IDS } from './heroes';
import { heroPartsOf, recordRoofM } from './hero-solids';
import { miamiToLocal } from './frame';
import { lincolnParts, LINCOLN_OPEN } from './lincoln-site';
import { polySource } from './poly-source';

const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const id = 'sb-w589360337';

describe('Colonie Theatre and the pedestrian mall', () => {
  it('owns the survey lot, doors, marquee and illuminated vertical blade', () => {
    const f = MIAMI_HERO_FOOTPRINTS.find(f => f.id === id)!;
    const record = MIAMI_HERO_RECORDS.find(r => r.buildingId === id)!;
    expect(MIAMI_HERO_IDS.has(id)).toBe(true);
    expect(record.buildingId).toBe(id);
    expect(record.gameName).toBe('Colonie Theatre');
    expect(f.outline).toHaveLength(12);
    expect(f.roofM).toBe(11.47);
    expect(recordRoofM(record)).toBeCloseTo(f.roofM, 2);
    const front = record.faces!.filter(face => face.edge === 8 || face.edge === 9);
    expect(front).toHaveLength(2);
    for (const face of front) {
      expect(face.bays?.[0]?.windows).toContain('door');
      expect(face.features?.some(part => part.type === 'canopy' && part.neon)).toBe(true);
    }
    const blade = front.flatMap(face => face.features ?? []).find(part => part.type === 'fin');
    expect(blade?.sign).toMatchObject({ text: 'COLONIE', vertical: true });
    expect(blade?.sign?.glow).toBeGreaterThan(0);
    const solids = heroPartsOf({ records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS });
    expect(solids.filter(s => s.heroId === id).length).toBeGreaterThan(0);
  });

  it('swaps all eleven solid shade prisms for bounded, budgeted open site meshes', () => {
    expect(LINCOLN_OPEN.size).toBe(11);
    for (const key of [id, ...LINCOLN_OPEN]) {
      const i = data.ids.indexOf(key);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(polySource(data).destructible[i]).toBe(0);
    }
    const parts = lincolnParts(data, null);
    expect(parts.length).toBeGreaterThan(0);
    expect(new Set(parts.map(p => p.key)).size).toBe(parts.length);
    for (const part of parts) {
      expect(part.triangles).toBeGreaterThan(0);
      expect(part.triangles).toBeLessThanOrEqual(200);
      const a = miamiToLocal(part.box.west, part.box.north);
      const b = miamiToLocal(part.box.east, part.box.south);
      expect(a.x).toBeGreaterThanOrEqual(-960);
      expect(b.x).toBeLessThanOrEqual(-476);
      expect(a.z).toBeGreaterThanOrEqual(-1830);
      expect(b.z).toBeLessThanOrEqual(-1670);
    }
  });
});

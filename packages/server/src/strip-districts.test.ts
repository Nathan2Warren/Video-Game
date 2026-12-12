import { expect, it } from 'vitest';
import { CITY_WITH_BASE, Destruction, districtsOf, STRIP_BLOCKS, STRIP_ESTATES, STRIP_FLATS, STRIP_TOWERS } from '@game/shared';
import { withStripDistricts } from '../perf/strip-districts';

it('profiles just the Strip towers, estates and flats in place, without changing the city', () => {
  const targets = new Set([...STRIP_TOWERS, ...STRIP_ESTATES, ...STRIP_FLATS].map((b) => b.id));
  const layout = withStripDistricts(CITY_WITH_BASE);
  const districts = districtsOf(layout);
  expect(districts).toHaveLength(STRIP_BLOCKS.length);
  expect(districts.flatMap((d) => d.footprints.map((b) => b.id)).sort()).toEqual([...targets].sort());
  for (const [i, block] of STRIP_BLOCKS.entries()) {
    const district = districts.find((d) => d.name === `strip-block-${i + 1}`)!;
    expect(district.footprints.every((b) => block.north <= b.z && b.z <= block.south)).toBe(true);
  }
  for (const [i, b] of CITY_WITH_BASE.buildings.entries()) {
    if (targets.has(b.id)) {
      expect(b.district).toBeUndefined();
      expect(b.destructible).toBeFalsy();
      expect(layout.buildings[i]).toEqual({ ...b, destructible: true, district: expect.any(String) });
    } else {
      expect(layout.buildings[i]).toBe(b);
    }
  }
});

it('fails the profile instead of silently undercounting a missing building', () => {
  const missing = STRIP_TOWERS[0]!.id;
  const buildings = CITY_WITH_BASE.buildings.filter((b) => b.id !== missing);
  expect(() => withStripDistricts({ ...CITY_WITH_BASE, buildings })).toThrow(missing);
});

it('builds only the hit block and releases it after repair', () => {
  const layout = withStripDistricts(CITY_WITH_BASE);
  const d = new Destruction(layout);
  const tower = layout.buildings.find((b) => b.id === STRIP_TOWERS[0]!.id)!;
  expect(d.loadedChunks).toBe(d.chunks.length);
  const hit = d.near(tower.x - tower.w / 2, 1, tower.z, 3);
  expect(hit.length).toBeGreaterThan(0);
  expect(d.districts.filter((block) => d.built(block.name)).map((block) => block.name)).toEqual([tower.district]);
  const building = d.buildingOf(hit[0]!);
  expect(building.id).toBe(tower.id);
  expect(d.destroy(hit).length).toBeGreaterThan(0);
  expect(d.free(tower.district!)).toBeNull();
  d.restore(building.index);
  expect(d.free(tower.district!)).not.toBeNull();
  expect(d.loadedChunks).toBe(d.chunks.length);
});

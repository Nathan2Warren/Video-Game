import { expect, it } from 'vitest';
import { heroColliders, placeFacade, placeFootprint, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { PLACES } from '../../../packages/shared/src/world/places';
import { fourSeasons } from './four-seasons';
import { loadBuildings, readLocal } from './data';
import { heroFootprints } from './hero-footprints';

it('bakes all six measured plans, including the raised links and the upper roof control (#1282)', () => {
  const doc = readLocal<FacadeRecord>('facades/four-seasons.json');
  expect(doc).toEqual(fourSeasons());
  const r = placeFacade(doc);
  const { items, parts } = loadBuildings();
  const b = items.find(b => b.id === r.buildingId)!;
  expect(MIAMI_HERO_IDS.has(b.id)).toBe(true);
  expect(b.destructible).toBe(false);
  const fp = placeFootprint(heroFootprints(items).items.find(f => f.id === b.id)!);
  function samePlan(actual: [number, number][], source: [number, number][]) {
    expect(actual).toHaveLength(source.length);
    source.forEach(([x, z], i) => {
      const p = actual[i]!;
      expect(Math.hypot(x - p[0], z - p[1])).toBeLessThan(0.001);
    });
  }
  samePlan(fp.outline, b.outline);
  expect(fp.roofM).toBe(236.48);
  const survey = parts.filter(p => p.buildingId === b.id);
  expect(survey).toHaveLength(6);
  const solids = heroColliders(r, fp);
  for (const p of survey) {
    const volume = r.towerParts!.find(v => v.part === p.id)!;
    samePlan(volume.outline, p.outline);
    expect(volume.y0).toBe(p.minHeightM ?? 0);
    expect(volume.y1).toBe(p.roofM);
    const solid = solids.find(s => s.rings[0] === volume.outline)!;
    expect(solid.y1).toBe(p.roofM);
    if (p.minHeightM) expect(solid.y0).toBe(p.minHeightM);
  }
  expect(Math.max(...solids.map(s => s.y1))).toBe(236.735);
  expect(PLACES.find(p => p.id === r.key)?.name).toContain(r.gameName);
});

import { expect, it } from 'vitest';
import { heroColliders, placeFacade, placeFootprint, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { heroPartKey, shippedHeroParts } from '../../../packages/shared/src/world/miami/hero-solids';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { loadBuildings, readLocal } from './data';
import { heroFootprints } from './hero-footprints';
import { panoramaTower } from './panorama-tower';

it('keeps the surveyed podium and tower solid on their own outlines (#1283)', () => {
  const source = loadBuildings();
  const doc = readLocal<FacadeRecord>('facades/panorama-tower.json');
  expect(doc).toEqual(panoramaTower());
  const record = placeFacade(doc);
  const id = 'bk-w676817045';
  const building = source.items.find(b => b.id === id)!;
  const foot = placeFootprint(heroFootprints(source.items).items.find(b => b.id === id)!);
  const parts = ['pt-r13333747', 'pt-w918579004'].map(k => source.parts.find(p => p.id === k && p.buildingId === id)!);
  expect(parts.map(p => [p.roofM, p.levels])).toEqual([[58.66, 18], [251.96, 85]]);
  expect(record.floors).toBe(18);
  expect(record.volumes![0]!.floors).toBe(81);
  const point = ([x, z]: [number, number]) => [expect.closeTo(x, 6), expect.closeTo(z, 6)];
  expect(foot.outline).toEqual(building.outline.map(point));
  expect(MIAMI_HERO_IDS.has(id)).toBe(true);
  expect(building.destructible).toBe(false);
  expect(shippedHeroParts().find(p => p.key === heroPartKey(id))?.heroId).toBe(id);
  const solids = heroColliders(record, foot);
  const masses = solids.filter(s => s.kind === 'mass');
  expect(masses).toHaveLength(2);
  parts.forEach((survey, i) => {
    const volume = masses[i]!;
    // Relation and parent rings use different starting vertices.
    expect(volume.rings[0]).toHaveLength(survey.outline.length);
    expect(volume.rings[0]).toEqual(expect.arrayContaining(survey.outline.map(point)));
    expect(Math.abs(volume.y1 - survey.roofM!)).toBeLessThan(0.5);
  });
  expect(masses[0]!.y1).toBeCloseTo(masses[1]!.y0, 4);
  expect(Math.max(...solids.map(s => s.y1))).toBeCloseTo(252.04, 4);
});

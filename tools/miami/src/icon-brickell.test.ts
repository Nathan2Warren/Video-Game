import { expect, it } from 'vitest';
import { heroColliders, placeFacade, placeFootprint, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { MIAMI_PLACE_ROWS } from '../../../packages/shared/src/world/miami/place-list-data';
import { loadBuildings, readLocal, type MiamiLandmark } from './data';
import { heroFootprints } from './hero-footprints';
import { iconBrickell } from './icon-brickell';

it('keeps the surveyed Brickell Point plates, measured roof steps and independent published heights', () => {
  const source = loadBuildings();
  const footprints = heroFootprints(source.items).items;
  const rows = readLocal<{ items: MiamiLandmark[] }>('landmarks.json').items;
  const records = iconBrickell();
  expect(records).toHaveLength(5);
  const heights = new Map([
    ['bk-w296968438', 186.67], ['bk-w296968436', 183.65], ['bk-w296968437', 170.11],
    ['bk-w300220078', 45.53], ['bk-w436125027', 7.9],
  ]);
  expect(source.items.find(b => b.id === 'bk-w300220079')).toMatchObject({ roofM: 43.63, roofTopM: 170.11 });
  for (const r of records) {
    const id = r.buildingId;
    expect(readLocal<FacadeRecord>('facades/' + r.key + '.json')).toEqual(r);
    expect(MIAMI_HERO_IDS.has(id)).toBe(true);
    const b = source.items.find(b => b.id === id)!;
    const footprint = placeFootprint(footprints.find(f => f.id === id)!);
    const solids = heroColliders(placeFacade(r), footprint);
    expect(b.destructible).toBe(false);
    expect(Math.max(...solids.map(s => s.y1))).toBeCloseTo(heights.get(id)!, 3);
    const ring = solids.find(s => s.kind === 'mass')!.rings[0]!;
    expect(ring).toHaveLength(b.outline.length);
    for (const [x, z] of b.outline) expect(ring.some(([u, v]) => Math.hypot(x - u, z - v) < 0.01)).toBe(true);
  }
  for (const [key, gameName, floors, publishedHeightM, measuredRoofM] of [
    ['north-tower', 'Idol Brickell North', 58, 178.62, 186.67],
    ['south-tower', 'Idol Brickell South', 58, 178.62, 183.65],
    ['viceroy', 'The Double-U Miami', 50, 165.2, 165.39],
  ] as const) {
    const r = records.find(r => r.key === 'icon-brickell-' + key)!;
    const row = rows.find(l => l.key === r.key)!;
    expect(row).toMatchObject({ gameName, gameNamePending: null, status2026: 'completed', appearance: 'existing',
      publishedHeightM, measuredRoofM, buildingId: r.buildingId });
    expect(row.gameName).not.toBe(row.realName);
    expect(rows.filter(l => l.gameName === gameName)).toHaveLength(1);
    expect(MIAMI_PLACE_ROWS.some(p => p[3] === gameName)).toBe(true);
    expect(r).toMatchObject({ floors, gameName, wash: { strength: 0 } });
  }
});

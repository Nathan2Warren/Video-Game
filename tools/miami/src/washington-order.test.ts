import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { clubEntrance } from '../../../packages/shared/src/world/miami/club-entrance';
import { checkFacade, faceFrames, outlineArea, recordRoofM, volumeRoofM } from '../../../packages/shared/src/world/miami/deco-facade';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { resolveFacadeRecord } from './hero-footprints';
import { MIAMI_DATA_DIR, readLocal, type Pt } from './data';

const streets = readLocal<{ items: { id: string; name?: string; class: string; widthM: number; points: Pt[] }[] }>('streets.json');
const washington = streets.items.filter(s => s.name === 'Washington Avenue' && s.class === 'secondary');
const buildingRows = readLocal<{ items: { id: string; outline: Pt[]; roofM: number; roofTopM?: number }[] }>('buildings.json').items;
const facadeJson = (key: string) => readFileSync(join(MIAMI_DATA_DIR, 'facades', `${key}.json`), 'utf8');

it('orders the Washington Avenue sites from 10th to 17th and puts the clubs east of both carriageways', () => {
  const { items } = readLocal<{ items: { key: string; site: Pt }[] }>('landmarks.json');
  const sites = new Map(items.map((item) => [item.key, item.site]));
  const [, z] = sites.get('wolfsonian')!;
  const { places } = readLocal<{ places: { category: string; buildingId: string; z: number }[] }>('places.json');
  // Use the diner landmark when #1271 ships. Until then the two mapped diner storefronts share Twirl's lot.
  const dinerSite = sites.get('eleventh-street-diner');
  const diners = dinerSite ? [{ z: dinerSite[1] }] : places.filter((p) => p.buildingId === 'sb-w827412345' && p.category === 'diner');
  expect(diners.length).toBeGreaterThan(0);
  const north = ['miami-beach-police-hq', 'old-city-hall', 'm2', 'miami-beach-post-office', 'fillmore'];
  for (const diner of diners) {
    const zs = [z, sites.get('twist')![1], diner.z, ...north.map((key) => sites.get(key)![1])];
    for (let j = 1; j < zs.length; j++) expect(zs[j]!).toBeLessThan(zs[j - 1]!);
  }

  for (const key of ['wolfsonian', 'm2', 'twist', 'miami-beach-police-hq', 'miami-beach-post-office']) {
    const [x, z] = sites.get(key)!;
    const lanes: number[] = [];
    for (const { points } of washington) {
      for (let j = 1; j < points.length; j++) {
        const [ax, az] = points[j - 1]!;
        const [bx, bz] = points[j]!;
        if ((az > z) !== (bz > z)) lanes.push(ax + (bx - ax) * (z - az) / (bz - az));
      }
    }
    expect(lanes, key).toHaveLength(2);
    if (key.startsWith('miami-beach-')) expect(x, key).toBeLessThan(Math.min(...lanes));
    else expect(x, key).toBeGreaterThan(Math.max(...lanes));
  }
});

it.each([['m2', 'sb-w381111126', 'M3'], ['twist', 'sb-w827412345', 'TWIRL']])(
  '%s fits its measured outline and the entrance queues in the east sidewalk with a 1.5 m clear path',
  (key, id, text) => {
    const fp = buildingRows.find(b => b.id === id)!;
    const record = resolveFacadeRecord(facadeJson(key), fp.outline);
    expect(checkFacade(record, fp.outline, fp.roofM)).toEqual([]);
    expect(recordRoofM(record)).toBeCloseTo(fp.roofM, 1);
    const entry = record.entrance!;
    const face = faceFrames(fp.outline)[entry.edge]!;
    expect(face.nx).toBeLessThan(-0.9);
    const { door, queue } = clubEntrance(record, fp)!;
    const local = miamiToLocal(door.x, door.z);
    expect(Math.hypot(local.x - face.x - face.ux * entry.u, local.z - face.z - face.uz * entry.u)).toBeLessThan(0.3);
    const frontage = record.faces!.find(f => f.edge === entry.edge)!;
    const bay = frontage.bays!.findIndex(b => b.windows?.[0] === 'door');
    const start = frontage.bays!.slice(0, bay).reduce((u, b) => u + b.w, 0);
    expect(entry.u).toBeCloseTo(start + frontage.bays![bay]!.w / 2);
    expect(door.width).toBe(frontage.bays![bay]!.windowW);
    const features = frontage.features!;
    expect(features.some(f => 'sign' in f && f.sign?.text === text)).toBe(true);
    if (key === 'm2') {
      expect(volumeRoofM(record, record.volumes![0]!)).toBeCloseTo(fp.roofTopM!, 1);
      expect(features.some(f => f.type === 'canopy' && f.out >= 2.5 && f.u0 <= entry.u - entry.width / 2
        && f.u1 >= entry.u + entry.width / 2)).toBe(true);
    } else {
      expect(record.floors).toBe(2);
      expect(door.width).toBeLessThan(3);
    }
    const recipes = readLocal<{ sections: { id: string; streetIds: string[]; sidewalkWidthM: Pt }[] }>('street-furniture.json');
    const recipe = recipes.sections.find(s => s.id === 'streetscape-04')!;
    const depth = (recipe.sidewalkWidthM[0] + recipe.sidewalkWidthM[1]) / 2;
    expect(queue).toHaveLength(12);
    for (const [i, spot] of queue.entries()) {
      if (i) expect(Math.hypot(spot.x - queue[i - 1]!.x, spot.z - queue[i - 1]!.z)).toBeCloseTo(0.8);
      const p = miamiToLocal(spot.x, spot.z);
      const setbacks = washington.filter(s => recipe.streetIds.includes(s.id)).flatMap(({ points, widthM }) =>
        points.slice(1).flatMap(([bx, bz], j) => {
          const [ax, az] = points[j]!;
          const dx = bx - ax, dz = bz - az;
          const t = ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz);
          if (t < 0 || t > 1 || p.x < ax + t * dx) return [];
          return [Math.hypot(p.x - ax - t * dx, p.z - az - t * dz) - widthM / 2];
        }));
      const clearance = Math.min(...setbacks);
      expect(clearance - 0.4).toBeGreaterThanOrEqual(1.5);
      expect(clearance + 0.4).toBeLessThanOrEqual(depth);
    }
  },
);

it('keeps the same Twirl entrance and face treatment on the #1271 split', () => {
  const building = buildingRows.find(b => b.id === 'sb-w827412345')!;
  if (buildingRows.some(b => b.id === 'sb-w827412345-diner')) {
    expect(checkFacade(resolveFacadeRecord(facadeJson('twist'), building.outline), building.outline, building.roofM)).toEqual([]);
    return;
  }
  // #1271's north spur and the matching party-wall endpoint in packet metres (81f41b175).
  const split = { ...building, outline: [...building.outline.slice(2), [-32.64, -780.73] as Pt] };
  expect(Math.abs(outlineArea(split.outline))).toBeLessThan(Math.abs(outlineArea(building.outline)));
  const before = resolveFacadeRecord(facadeJson('twist'), building.outline);
  const after = resolveFacadeRecord(facadeJson('twist'), split.outline);
  expect(before.entrance!.edge).not.toBe(after.entrance!.edge);
  expect(after.faces![0]!.edge).toBe(after.entrance!.edge);
  expect(checkFacade(after, split.outline, split.roofM)).toEqual([]);
  expect(clubEntrance(before, building)).toEqual(clubEntrance(after, split));
});

it('reserves both facades from fabric and keeps the contained theatre outline out of blockout', () => {
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  expect(d.ids).not.toContain('sb-w1180472157');
  for (const id of ['sb-w381111126', 'sb-w827412345']) {
    expect(MIAMI_HERO_IDS.has(id)).toBe(true);
    expect(d.destructible[d.ids.indexOf(id)]).toBe(0);
  }
});

import { describe, expect, it } from 'vitest';
import { readLocal, type MiamiBuilding, type MiamiLandmarkRecord } from './data';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { blockoutColliderParts } from '../../../packages/shared/src/world/miami/blockout-physics';
import { MIAMI_HERO_IDS } from '../../../packages/shared/src/world/miami/heroes';
import { HERO_DISTRICTS } from '../../../packages/shared/src/world/miami/hero-records';
import {
  MIAMI_HEROES, checkFacade, faceFrames, heroColliders, placeFacade, placeFootprint,
  recordRoofM, shippedHeroParts, type FacadeRecord,
} from '../../../packages/shared/src/world/miami/hero-solids';
import { polySource } from '../../../packages/shared/src/world/miami/poly-source';

const key = 'lincoln-theatre', id = 'sb-w120105957';
const record = readLocal<FacadeRecord>('facades/lincoln-theatre.json');
const landmark = readLocal<{ items: MiamiLandmarkRecord[] }>('landmarks.json').items.find(r => r.key === key)!;
const b = readLocal<{ items: MiamiBuilding[] }>('buildings.json').items.find(r => r.id === id)!;
const fp = placeFootprint(b);
const r = placeFacade(record);
const front = record.faces!.find(face => face.edge === 16)!;
const solids = heroColliders(r, fp);

describe('Lincoln Theatre at 541 Lincoln Road (#1429)', () => {
  it('keeps the 20 OSM corners and the original mall-facing projecting bay between Pennsylvania and Drexel', async () => {
    expect(record).toMatchObject({ key, buildingId: id, frame: 'packet-local' });
    expect(b).toMatchObject({ osm: 'w120105957', footprintSource: 'osm', landmark: key, groundNavd88: 0.89 });
    expect(b.outline).toHaveLength(20);
    expect(checkFacade(r, fp.outline, b.roofM)).toEqual([]);
    const district = HERO_DISTRICTS.find(d => d.id === 'south-beach')!;
    const all = await district.load();
    const own = all.filter(e => e.record.key === key);
    expect(own).toHaveLength(1);
    expect(own[0]!.footprint.outline).toEqual(b.outline);
    expect(solids.find(s => s.kind === 'mass')!.rings[0]).toEqual(fp.outline);
    const [x, z] = landmark.site!;
    expect(x).toBeGreaterThan(-248);
    expect(x).toBeLessThan(-132);
    expect(z).toBeLessThan(-1757);
    expect(b.outline.every(([u, v]) => u > -248 && u < -132 && v > -1830 && v < -1757)).toBe(true);
    const face = faceFrames(fp.outline)[16]!;
    expect(face.nz).toBeGreaterThan(0.99);
    expect(face.length).toBeCloseTo(12.5, 1);
  });

  it('lands four levels on the measured roof with a three-tier stepped screen backing to the LiDAR high return', () => {
    expect(b).toMatchObject({ levels: 4, roofSource: 'lidar-2021', roofM: 18.87, roofTopM: 24.46 });
    expect(record.floors).toBe(b.levels);
    expect(recordRoofM(r)).toBeCloseTo(b.roofM, 2);
    const tiers = solids.filter(s => s.kind === 'pylon');
    expect(tiers).toHaveLength(3);
    expect(tiers.at(-1)!.y1).toBeCloseTo(b.roofTopM!, 2);
    const widths = tiers.map(s => {
      const [a, z] = s.rings[0]![0]!, [c, v] = s.rings[0]![1]!;
      return Math.hypot(c - a, v - z);
    });
    expect(widths[0]).toBeGreaterThan(widths[1]!);
    expect(widths[1]).toBeGreaterThan(widths[2]!);
    expect(widths[2]).toBeGreaterThanOrEqual(7.4);
    expect(record.windowPattern).toBe(landmark.facade!.windowPattern);
    // Exact sRGB equality is stronger than the 5-delta-E tolerance.
    const palette = [record.colours.wall, record.colours.trim];
    expect(palette).toEqual(['#EEE8D9', '#8B9B9C']);
    expect(palette).toEqual(landmark.facade!.coloursHex);
    expect(front.features!.find(f => f.type === 'pylon')?.colour).toBe('trim');
  });

  it('centres the former cinema doors under an illuminated marquee, with the historic name and only the lot’s parody retail sign', () => {
    expect(record.groundUse).toBe('shop');
    expect(front.service).toBe(false);
    expect(front.bays!.map(bay => bay.windows?.[0])).toEqual(['shopfront', 'shopfront', 'door', 'shopfront', 'shopfront']);
    expect(record.faces!.find(f => f.edge === 1)!.bays!.every(bay => bay.windows?.[0] === 'shopfront')).toBe(true);
    const canopy = front.features!.find(f => f.type === 'canopy')!;
    expect(canopy.neon).toBe('neon');
    expect((canopy.u0 + canopy.u1) / 2).toBeCloseTo(faceFrames(fp.outline)[16]!.length / 2, 2);
    expect(solids.some(s => s.kind === 'canopy' && s.y0 === canopy.y && s.y0 > 3)).toBe(true);
    const places = readLocal<{ places: { id: string; gameName: string; buildingId: string; floor: string }[] }>('places.json').places;
    const fashion = places.find(p => p.id === 'pl-f7b0edb81e')!;
    expect(fashion).toMatchObject({ buildingId: id, floor: 'ground' });
    expect(canopy.sign!.text).toBe(fashion.gameName);
    expect(record.gameName).toBe(landmark.gameName);
    const signs = record.faces!.flatMap(f => f.features ?? []).flatMap(f => 'sign' in f && f.sign ? [f.sign.text] : []);
    expect(signs.sort()).toEqual([fashion.gameName, record.gameName].sort());
    expect(front.features!.find(f => f.type === 'sign')!.sign.text).toBe(landmark.gameName);
  });

  it('replaces the fabric mass and polygon destruction with its own tile-local colliders', () => {
    const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const index = data.ids.indexOf(id);
    expect(index).toBeGreaterThanOrEqual(0);
    expect(MIAMI_HEROES).toContainEqual(expect.objectContaining({ key, buildingId: id }));
    expect(MIAMI_HERO_IDS.has(id)).toBe(true);
    expect(blockoutColliderParts(data).some(p => p.buildings.includes(index))).toBe(false);
    expect(polySource(data).destructible[index]).toBe(0);
    const parts = shippedHeroParts().filter(p => p.heroId === id);
    expect(parts.length).toBeGreaterThan(0);
    expect(parts.every(p => p.tile === data.buildingTile[index] && p.triangles > 0)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from '../../../packages/shared/src/world/military';
import { liveGroundField, withMiamiGround } from '../../../packages/shared/src/world/miami/ground';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_LISTED_PLACES, MIAMI_PLACE_ROWS, miamiListedPois } from '../../../packages/shared/src/world/miami/place-list';
import { baysOf, edgeFrames, podiumBayM, pointInRing, type TowerEntry } from '../../../packages/shared/src/world/miami/tower-record';
import { readLocal, type MiamiBuildingPart, type MiamiLandmarkRecord } from './data';
import { centroid, frontStreet, Walkable } from './place-list';

const id = 'dt-w1105389913';
const walk = new Walkable();
const block = walk.buildings.get(id)!;
const { parts } = readLocal<{ parts: MiamiBuildingPart[] }>('buildings.json');
const landmarks = readLocal<{ items: MiamiLandmarkRecord[] }>('landmarks.json').items;
const { podium } = readLocal<{ towers: TowerEntry[] }>('tower-table.json').towers.find((e) => e.id === id)!;
const pins = miamiListedPois(CITY_WITH_BASE);
const livePins = miamiListedPois(withMiamiGround(CITY_WITH_BASE, liveGroundField()));

describe.each([
  { side: 'North', partId: 'pt-w463472263', roofM: 165.16, address: '244 Biscayne Boulevard', edge: 11 },
  { side: 'South', partId: 'pt-w463472270', roofM: 164.95, address: '251-265 NE 2nd Street', edge: 6 },
])('Vizcayne $side', ({ side, partId, roofM, address, edge }) => {
  const key = `vizcayne-${side.toLowerCase()}-tower`;
  const link = `vizcaina-${side.toLowerCase()}-tower`;
  const gameName = `Vizcaína ${side} Tower`;
  const row = landmarks.find((r) => r.key === key)!;
  const part = parts.find((p) => p.id === partId)!;
  const street = frontStreet(address)!;

  it('uses its own 2021 LiDAR roof and shaft centroid at the registered frontage', () => {
    expect(row).toMatchObject({
      buildingId: id, partId, realAddress: address, siteSource: 'osm-footprint', measuredRoofM: roofM,
      measuredRoofYear: 2021, publishedHeightM: 164, yearBuilt: 2008, facade: { floors: 49 },
    });
    expect(part).toMatchObject({ buildingId: id, roofM, roofSource: 'lidar-2021' });
    expect(landmarks.filter((r) => r.partId === partId)).toHaveLength(1);
    const [x, z] = row.site!;
    expect(row.site).toEqual(centroid(part.outline).map((n) => +n.toFixed(2)));
    for (const { outline } of [block, part]) {
      expect(pointInRing(outline, x, z)).toBe(true);
      expect(outline.some(([a, b]) => walk.toStreet(a, b, street, 50) <= 45)).toBe(true);
    }
  });

  it('pins the parody name over the shaft and faces the doorway from its own street', () => {
    expect(row).toMatchObject({ gameName, gameNamePending: null, nameRule: 'brand' });
    expect(landmarks.filter((r) => r.gameName === gameName)).toHaveLength(1);
    const [, , , , name, , pin, stand, look] = MIAMI_PLACE_ROWS.find(([k]) => k === link)!;
    expect(name).toContain(`${gameName}, ${address}`);
    expect(pin).toEqual(row.site!.map((n) => +n.toFixed(1)));
    expect(pins.find((p) => p.id === link)).toMatchObject({ name: gameName, ...miamiToWorld(...pin) });
    expect(livePins.filter((p) => p.id === link)).toEqual([pins.find((p) => p.id === link)]);
    expect(MIAMI_LISTED_PLACES.find((p) => p.id === link)).toMatchObject({ ...miamiToWorld(...stand), look: miamiToWorld(...look) });
    expect(walk.clear(...stand)).toBe(true);
    expect(walk.streetNear(...stand)).toBe(street);
    const canopy = podium.canopies.find((c) => c.edge === edge && c.tier === 0)!;
    const f = edgeFrames(block.outline)[edge]!;
    const width = f.len / baysOf(f.len, podiumBayM(id));
    const center = (Math.floor((canopy.u0 + canopy.u1) / (2 * width)) + 0.5) * width;
    expect(Math.hypot(look[0] - f.ax - f.dx * center, look[1] - f.az - f.dz * center)).toBeLessThan(0.1);
  });
});

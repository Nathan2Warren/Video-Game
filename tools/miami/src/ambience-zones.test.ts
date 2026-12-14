import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { MIAMI_LANDS, miamiCentroid } from '../../../packages/shared/src/world/miami/lands';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_SPOTS } from '../../../packages/shared/src/world/miami/map-points';
import { DINING, MARINAS, OCEAN_DRIVE } from '../../../packages/shared/src/world/miami/ambience-data';
import { MiamiZones } from '../../../packages/shared/src/world/miami/ambience-zones';
import { DINING_HUM, diningReach, surfReach } from '../../../packages/shared/src/world/miami/ambience-reach';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data';
import { COAST_LANDINGS } from '../../../packages/shared/src/world/miami/crossings-data';
import { provideMiamiCoast } from '../../../packages/shared/src/world/miami/coast-provide';

provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);

it('uses every shipped marina and the Ocean Drive centreline in packet-local metres', () => {
  type Item = { class: string; name: string; outline: number[][]; points: [number, number][] };
  const rows = (file: string): Item[] => JSON.parse(readFileSync(new URL('../../../assets/miami/' + file, import.meta.url), 'utf8')).items;
  expect(MARINAS).toEqual(rows('landuse.json').filter((r) => r.class === 'marina').map((r) => r.outline));
  const road = rows('streets.json').filter((r) => r.name === 'Ocean Drive' && r.points[0]![1] < 0 && r.points.at(-1)![1] > -1400);
  road.sort((a, b) => a.points[0]![1] - b.points[0]![1]);
  expect(OCEAN_DRIVE).toEqual(road.flatMap((r, i) => r.points.slice(i ? 1 : 0)));
});

it('mixes the beach, the Drive, the bay, the towers, marina docks and residential islands in the current frame', () => {
  const star = miamiCentroid(MIAMI_LANDS.find((l) => l.name === 'Star Island')!)!;
  const zones = new MiamiZones();
  for (const [p, name] of [
    [MIAMI_SPOTS.lummusPark, 'beach'], [MIAMI_SPOTS.oceanDrive, 'drive'], [MIAMI_SPOTS.brickell, 'towers'],
    [MIAMI_SPOTS.downtown, 'towers'], [miamiToWorld(-710, 509), 'marina'], [miamiToWorld(-5249, -337), 'marina'],
    [star, 'islands'], [MIAMI_SPOTS.watsonIsland, 'islands'], [miamiToWorld(-2450, 1900), 'bay'],
  ] as const) {
    zones.sample(p.x, p.z);
    expect(zones[name], name).toBeGreaterThan(0.5);
    expect(Object.values(zones).reduce((a, b) => a + b)).toBeCloseTo(1);
  }
  zones.sample(0, 0);
  expect(Object.values(zones).every((w) => w === 0)).toBe(true);
});

it('keeps the city on Washington Avenue and hears the bay on the open MacArthur spans', () => {
  const zones = new MiamiZones();
  const washington = miamiToWorld(-115, -536);
  zones.sample(washington.x, washington.z);
  expect(Object.values(zones).every((w) => w === 0)).toBe(true);
  zones.sample(MIAMI_SPOTS.lummusPark.x, MIAMI_SPOTS.lummusPark.z);
  expect(zones.islands).toBe(0);
  // Westbound carriageway, 300 m and 4600 m from the eastern landing.
  for (const p of [miamiToWorld(-1248, 117), miamiToWorld(-4953, -1383)]) {
    zones.sample(p.x, p.z);
    expect(zones.bay).toBe(1);
  }
});

it('lists every ground-floor eating and drinking place beside Ocean Drive', () => {
  const places = JSON.parse(readFileSync(new URL('../../../assets/miami/places.json', import.meta.url), 'utf8')).places as { x: number; z: number; storefront: string; floor: string }[];
  const near = (x: number, z: number) => {
    let best = Infinity;
    for (let i = 0; i + 1 < OCEAN_DRIVE.length; i++) {
      const [ax, az] = OCEAN_DRIVE[i]!;
      const [bx, bz] = OCEAN_DRIVE[i + 1]!;
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az)));
    }
    return best;
  };
  const want = places
    .filter((p) => ['cafe', 'restaurant', 'fast-food', 'bar', 'club'].includes(p.storefront) && p.floor === 'ground' && near(p.x, p.z) < 100)
    .map((p) => [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10] as [number, number])
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  expect(DINING).toEqual(want);
});

it('hears surf only near the water and dining only beside a venue (user report 2026-12-14)', () => {
  // Lummus Park lawn is the surf's old reach; Ocean Drive is further inland still.
  const drive = miamiToWorld(110, -540);
  expect(surfReach(drive.x, drive.z)).toBe(0);
  const lawn = miamiToWorld(200, -540);
  expect(surfReach(lawn.x, lawn.z)).toBe(0);
  const wet = miamiToWorld(390, -540);
  expect(surfReach(wet.x, wet.z)).toBeGreaterThan(0.9);
  const [vx, vz] = DINING[0]!;
  const venue = miamiToWorld(vx, vz);
  expect(diningReach(venue.x, venue.z)).toBe(1);
  expect(diningReach(venue.x + 40, venue.z + 40)).toBeLessThanOrEqual(1);
  const far = miamiToWorld(0, -3000);
  expect(diningReach(far.x, far.z)).toBe(DINING_HUM);
});

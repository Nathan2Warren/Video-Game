import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { MIAMI_LANDS, miamiCentroid } from '../../../packages/shared/src/world/miami/lands';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_SPOTS } from '../../../packages/shared/src/world/miami/map-points';
import { MARINAS, OCEAN_DRIVE } from '../../../packages/shared/src/world/miami/ambience-data';
import { MiamiZones } from '../../../packages/shared/src/world/miami/ambience-zones';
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

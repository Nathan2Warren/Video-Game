import { expect, it } from 'vitest';
import { LUMMUS_DRESSING } from '../../../packages/shared/src/world/miami/lummus-data';
import {
  furnitureRect, MIAMI_FURNITURE_KINDS, MIAMI_FURNITURE_SPECS, rectDistance, rectsOverlap, segDistance,
} from '../../../packages/shared/src/world/miami/street-furniture';
import { MIAMI_LAMP_SPECS, MIAMI_LAMP_TYPES } from '../../../packages/shared/src/world/miami/street-lights';
import {
  MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, MIAMI_TRUNK_RADIUS, scrubSpread,
} from '../../../packages/shared/src/world/miami/street-trees';
import { readLocal } from './data';
import type { StreetFurniturePosesDoc } from './street-furniture';
import type { StreetLightsDoc } from './street-lights';
import type { StreetTreesDoc } from './street-trees';

// Pin the routes independently of the generators. Packet-local metres, from the 14th Place join to 17th.
const routes = [
  'w150750994', // South Beach Boardwalk
  'w267782871', 'w313194249', // 14th Place and its fork
  'w267785167', 'w100348836', 'w589931311', // 15th Street and sand crossings
  'w100353764', 'w589931303', // cycleway and crossing to the south of 16th
  'w589931271', 'w589931324', 'w589931296', 'w589931275', 'w589931318', // 16th loop and both exits
  'w355523133', 'w267785174', 'w150749449', // Lincoln Road approach, cycleway and crossing
  'w1103241736', 'w100347238', 'w267785176', // 17th Street cycleway and sand crossings
];
const streets = readLocal<{ items: { osm: string; points: [number, number][] }[] }>('streets.json').items;
// Restrict the long east-west cycleway to its coastal approach. Include room for neighbouring scrub.
const coastal = ([x, z]: [number, number, ...number[]]) => x > 255 && x < 475 && z > -1990 && z < -1280;
const trees = readLocal<StreetTreesDoc>('street-trees.json').trees.filter(coastal);
const lamps = readLocal<StreetLightsDoc>('street-lights.json').lamps.filter(coastal);
const furniture = readLocal<StreetFurniturePosesDoc>('street-furniture-poses.json').items
  .filter((row) => coastal(row) && !row[5])
  .map(([x, z, yaw, index]) => {
    const kind = MIAMI_FURNITURE_KINDS[index]!;
    const { halfX, halfZ } = MIAMI_FURNITURE_SPECS[kind];
    return { kind, item: furnitureRect(x, z, yaw, halfX, halfZ) };
  });
const halfWidth = 1.5;

it.each(['w100348836', 'w589931311', 'w589931303', 'w589931296', 'w589931318', 'w355523133', 'w150749449', 'w1103241736', 'w267785176'])(
  'marks both ends of %s with low lights and keeps its shower on the sand',
  osm => {
    const pts = streets.find(s => s.osm === osm)!.points;
    const [land, sea] = [pts[0]!, pts.at(-1)!].sort((a, b) => a[0] - b[0]);
    const { bollards, showers } = LUMMUS_DRESSING;
    for (const p of [land!, sea!]) {
      expect(bollards.filter((x, i) => i % 2 === 0 && Math.hypot(x - p[0], bollards[i + 1]! - p[1]) < 11).length).toBeGreaterThanOrEqual(2);
    }
    expect(showers.some((x, i) => i % 3 === 0 && Math.hypot(x - sea![0], showers[i + 1]! - sea![1]) < 11)).toBe(true);
  },
);

it('retains the mapped palm n8362771257 inside the 16th Street bend', () => {
  expect(trees.some(([x, z, , , , , , source]) => MIAMI_TREE_SOURCES[source] === 'mapped' && x === 335.2 && z === -1582.46)).toBe(true);
});

it.each(routes)('keeps a 3 m route clear of generated planting, posts and furniture on %s', (osm) => {
  const legs = streets.filter((s) => s.osm === osm);
  expect(legs).toHaveLength(osm === 'w589931271' ? 2 : 1);
  const conflicts = new Set<string>();
  for (const { points } of legs) {
    expect(points.length).toBeGreaterThan(1);
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1]!, [bx, bz] = points[i]!;
      const clear = (x: number, z: number) => segDistance(x, z, ax, az, bx, bz) - halfWidth;
      for (const [x, z, , species, height, , , source] of trees) {
        const origin = MIAMI_TREE_SOURCES[source]!;
        if (origin === 'mapped') continue;
        const kind = MIAMI_TREE_SPECIES[species]!;
        // Scrub-a reaches 5.40 m at 2.73 m high before horizontal scaling. Include non-solid trunks too.
        const radius = kind === 'seagrape' ? 1.98 * height * scrubSpread(origin) : MIAMI_TRUNK_RADIUS;
        if (clear(x, z) < radius) conflicts.add(`${kind} at ${x},${z}`);
      }
      for (const [x, z, , type, , , mapped] of lamps) {
        const radius = MIAMI_LAMP_SPECS[MIAMI_LAMP_TYPES[type]!].radius;
        if (!mapped && radius > 0 && clear(x, z) < radius) conflicts.add(`lamp at ${x},${z}`);
      }
      // A swept segment is a strip plus both end discs. Test the whole rotated footprint at turns.
      const yaw = Math.atan2(az - bz, bx - ax);
      const strip = furnitureRect((ax + bx) / 2, (az + bz) / 2, yaw, Math.hypot(bx - ax, bz - az) / 2, halfWidth);
      for (const { kind, item } of furniture) {
        if (rectsOverlap(strip, item) || rectDistance(item, ax, az) < halfWidth || rectDistance(item, bx, bz) < halfWidth) {
          conflicts.add(`${kind} at ${item.x},${item.z}`);
        }
      }
    }
  }
  expect([...conflicts]).toEqual([]);
});

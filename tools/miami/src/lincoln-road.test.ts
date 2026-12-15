import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlockout, ringArea2 } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { tileAt } from '../../../packages/shared/src/world/miami/grid';
import { lampRecordsOf } from '../../../packages/shared/src/world/miami/lamps-table';
import { LINCOLN_WEST_BLOCKS, lincolnWest } from '../../../packages/shared/src/world/miami/lincoln-road';
import { LINCOLN_WEST_WALK, placeLincolnPosts } from '../../../packages/shared/src/world/miami/lincoln-route';
import { MIAMI_DRIVABLE, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, insideRing, segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES } from '../../../packages/shared/src/world/miami/street-trees';
import { treeRecordsOf } from '../../../packages/shared/src/world/miami/trees-table';
import { MIAMI_DATA_DIR } from './data';

type Plan = [number, number];
type Feature = { osm: string; class: string; point?: Plan; outline?: Plan[] };
const source = <T>(name: string): T => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name + '.json'), 'utf8')) as T;
const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const mall = lincolnWest(data);
const west = ([x, z]: Plan) => x >= -943 && x <= -476 && z >= -1780 && z <= -1710;
const land = source<{ items: Feature[] }>('landuse').items.filter((item) => {
  const p = item.point ?? item.outline?.[0];
  return p && west(p);
});
const edges = (path: readonly Plan[]) => path.slice(1).map((p, i): [Plan, Plan] => [path[i]!, p]);
const route = edges(LINCOLN_WEST_WALK);
const inside = (ring: Plan[], [x, z]: Plan) => insideRing(Float64Array.from(ring.flat()), 0, ring.length, x, z);
const distance = (p: Plan, path: [Plan, Plan][]) => Math.min(...path.map(([a, b]) => segDistance(...p, ...a, ...b)));
const ringDistance = (p: Plan, ring: Plan[]) => distance(p, edges([...ring, ring[0]!]));
const sameShape = (a: Plan[], b: Plan[]) => a.every((p) => ringDistance(p, b) < 0.5) && b.every((p) => ringDistance(p, a) < 0.5);
const treeRows = source<{ trees: number[][] }>('street-trees').trees.filter((row) => west([row[0]!, row[1]!]));
const lampRows = source<{ lamps: number[][] }>('street-lights').lamps.filter((row) => west([row[0]!, row[1]!]));
const trees = treeRecordsOf(treeRows.map((row) => ({
  ...miamiToWorld(row[0]!, row[1]!), yaw: row[2]!, species: MIAMI_TREE_SPECIES[row[3]!]!, height: row[4]!,
  lean: row[5]!, leanYaw: row[6]!, source: MIAMI_TREE_SOURCES[row[7]!]!, solid: !!row[8],
})));
const lamps = lampRecordsOf(lampRows.map((row) => ({
  ...miamiToWorld(row[0]!, row[1]!), yaw: row[2]!, type: MIAMI_LAMP_TYPES[row[3]!]!,
  tint: MIAMI_LAMP_TINTS[row[4]!]!, span: row[5]!, mapped: !!row[6],
})));

function points(posts: typeof trees | typeof lamps): Plan[] {
  return Array.from(posts.x, (value, i): Plan => {
    const { x, z } = miamiToLocal(value, posts.z[i]!);
    return [x, z];
  });
}

const oldTrees = points(trees);
const oldPoles = points(lamps);
const trunks = points(placeLincolnPosts(trees));
const poles = points(placeLincolnPosts(lamps));

describe('Lincoln Road from Alton to Meridian (#1437)', () => {
  it('keeps both OSM footways pedestrian and only crosses the mapped avenues', () => {
    const streets = source<{ items: { osm: string; name?: string; class: string; points: Plan[] }[] }>('streets').items;
    const paths = streets.filter((s) => ['w425093890', 'w45126145'].includes(s.osm));
    expect(paths.map((s) => s.class)).toEqual(['footway', 'footway']);
    const side = ([x, z]: Plan, [a, b]: Plan, [c, d]: Plan) => (x - a) * (d - b) - (z - b) * (c - a);
    // The OSM segments are the graph input. Also inspect the shipping asphalt stream,
    // so a parallel car edge that never crosses the footway cannot escape this test.
    for (let i = 0; i < data.streetKind.length; i++) {
      if (data.streetKind[i] !== 0) continue;
      for (let j = data.streetStart[i]! + 1; j < data.streetStart[i + 1]!; j++) {
        const a = miamiToLocal(data.streetXz[2 * j - 2]!, data.streetXz[2 * j - 1]!);
        const b = miamiToLocal(data.streetXz[2 * j]!, data.streetXz[2 * j + 1]!);
        const left = Math.max(-932, Math.min(a.x, b.x));
        const right = Math.min(-482, Math.max(a.x, b.x));
        if (left >= right || Math.abs(b.x - a.x) < Math.abs(b.z - a.z)) continue;
        const x = (left + right) / 2;
        const z = a.z + (b.z - a.z) * (x - a.x) / (b.x - a.x);
        if (Math.abs(z + 1773.4 + x * 0.033) < 11) {
          expect(LINCOLN_WEST_BLOCKS.some((station) => Math.abs(station - x) < 5), [x, z].join(',')).toBe(true);
        }
      }
    }
    const crossings = new Set<string>();
    for (const street of streets) {
      if (!MIAMI_DRIVABLE.has(street.class)) continue;
      for (const [a, b] of edges(street.points)) {
        if (Math.max(a[0], b[0]) < -943 || Math.min(a[0], b[0]) > -476 || Math.min(a[1], b[1]) > -1729 || Math.max(a[1], b[1]) < -1749) continue;
        if (!route.some(([c, d]) => side(a, c, d) * side(b, c, d) <= 0 && side(c, a, b) * side(d, a, b) <= 0)) continue;
        expect(Math.abs(a[0] - b[0])).toBeLessThan(Math.abs(a[1] - b[1]));
        crossings.add(street.name ?? '');
      }
    }
    expect(crossings).toEqual(new Set(['Alton Road', 'Lenox Avenue', 'Michigan Avenue', 'Jefferson Avenue', 'Meridian Avenue']));
  });

  it('follows all 38 garden outlines and the round, long and triangular fountain perimeters', () => {
    for (const [kind, actual, n] of [['garden', mall.planters, 38], ['fountain', mall.fountains, 3]] as const) {
      const expected = land.filter((it) => it.class === kind && it.outline);
      expect(expected.length).toBe(n);
      expect(actual.length).toBe(n);
      for (const item of expected) expect(actual.filter((ring) => sameShape(item.outline!, ring)), item.osm).toHaveLength(1);
    }
    const area = mall.planters.reduce((sum, ring) => sum + Math.abs(ringArea2(ring)) / 2, 0);
    expect(Math.abs(area - 1538)).toBeLessThan(6);
  });

  it('retains the nine mapped trees, shade groves and palms, and gives each bed a pedestrian lamp', () => {
    const mapped = land.filter((it) => it.class === 'tree');
    expect(mapped).toHaveLength(9);
    for (const item of mapped) expect(trunks.some(([x, z]) => Math.hypot(x - item.point![0], z - item.point![1]) < 0.5)).toBe(true);
    expect(new Set(trees.species).size).toBeGreaterThanOrEqual(3);
    for (const bed of mall.planters) expect([...poles, ...mall.lamps].some((p) => inside(bed, p)), JSON.stringify(bed)).toBe(true);
  });

  it('keeps the original ownership tiles when relocating generated rows and never moves mapped records', () => {
    const tile = ([x, z]: Plan) => {
      const p = miamiToWorld(x, z);
      return tileAt(p.x, p.z);
    };
    expect(trunks.filter(([x, z], i) => x !== oldTrees[i]![0] || z !== oldTrees[i]![1])).toHaveLength(28);
    expect(poles.filter(([x, z], i) => x !== oldPoles[i]![0] || z !== oldPoles[i]![1])).toHaveLength(28);
    expect(mall.lamps).toHaveLength(10);
    expect(trunks.map(tile)).toEqual(oldTrees.map(tile));
    expect(poles.map(tile)).toEqual(oldPoles.map(tile));
    for (let i = 0; i < trunks.length; i++) if (trees.source[i] === 0) expect(trunks[i]).toEqual(oldTrees[i]);
    for (let i = 0; i < poles.length; i++) if (lamps.mapped[i]) expect(poles[i]).toEqual(oldPoles[i]);
    expect(points(placeLincolnPosts(trees))).toEqual(trunks);
    expect(points(placeLincolnPosts(lamps))).toEqual(poles);
  });

  it('leaves a continuous five metres between the Alton and Meridian kerbs', () => {
    const clear = (p: Plan, radius: number) => expect(distance(p, route), p.join(',')).toBeGreaterThanOrEqual(2.5 + radius);
    for (const ring of [...mall.planters, ...mall.fountains]) {
      for (const p of ring) clear(p, 0.115);
      for (const p of LINCOLN_WEST_WALK) expect(ringDistance(p, ring)).toBeGreaterThanOrEqual(2.615);
    }
    const furniture = source<{ items: Plan[] }>('street-furniture-poses').items;
    for (const [x, z] of furniture.filter(west)) clear([x, z], 1.5);
    for (const p of [...poles, ...trunks, ...mall.lamps, ...mall.bins]) clear(p, 0.3);
    for (const { x, z, yaw } of mall.benches) {
      for (const side of [-1, 1]) clear([x + Math.cos(yaw) * side * 0.85, z - Math.sin(yaw) * side * 0.85], 0.27);
    }
    for (const { x, z, yaw, w } of mall.shades) {
      for (const side of [-1, 1]) clear([x + Math.cos(yaw) * side * w * 0.36, z - Math.sin(yaw) * side * w * 0.36], 0.17);
    }
    for (const table of mall.tables) {
      clear([table.x, table.z], table.r);
      for (const seat of table.chairs) clear([seat.x, seat.z], 0.31);
    }
  });

  it('keeps overhead shade sheets clear of tree trunks, lamp poles and parasols', () => {
    for (const [x, z] of [...poles, ...trunks, ...mall.lamps]) {
      for (const s of mall.shades) {
        const xDistance = Math.abs((x - s.x) * Math.cos(s.yaw) - (z - s.z) * Math.sin(s.yaw));
        const zDistance = Math.abs((x - s.x) * Math.sin(s.yaw) + (z - s.z) * Math.cos(s.yaw));
        expect(Math.max(xDistance - s.w * 0.5, zDistance - s.d * 0.5)).toBeGreaterThan(0.17);
      }
      for (const t of mall.tables) expect(Math.hypot(x - t.x, z - t.z)).toBeGreaterThan(1.6);
    }
  });

  it('alternates planted and seated areas, with two and four seats facing unique table anchors', () => {
    expect(new Set(mall.tables.map((t) => t.id)).size).toBe(mall.tables.length);
    for (let block = 0; block < 4; ++block) {
      const within = (x: number) => x > LINCOLN_WEST_BLOCKS[block]! && x < LINCOLN_WEST_BLOCKS[block + 1]!;
      const tables = mall.tables.filter((t) => within(t.x));
      expect(new Set(tables.map((t) => t.chairs.length))).toEqual(new Set([2, 4]));
      expect(new Set(tables.map((t) => t.id.slice(0, t.id.lastIndexOf('-')))).size).toBe(1);
      expect(mall.planters.some((ring) => within(ring[0]![0]) && ring[0]![0] < tables[0]!.x)).toBe(true);
      expect(mall.planters.some((ring) => within(ring[0]![0]) && ring[0]![0] > tables[tables.length - 1]!.x)).toBe(true);
      for (const table of tables) {
        for (const seat of table.chairs) {
          expect(seat.x + Math.sin(seat.yaw) * (table.r + 0.32)).toBeCloseTo(table.x);
          expect(seat.z + Math.cos(seat.yaw) * (table.r + 0.32)).toBeCloseTo(table.z);
          for (const ring of [...mall.planters, ...mall.fountains]) {
            const p: Plan = [seat.x, seat.z];
            expect(inside(ring, p), table.id).toBe(false);
            expect(ringDistance(p, ring), table.id).toBeGreaterThan(0.31);
          }
        }
      }
    }
  });

  it('faces the mall from both sides of every block, using #1342 parody names only', () => {
    const places = source<{ places: { gameName: string; floor: string; x: number; z: number }[] }>('places').places;
    const names = new Set(places.filter((p) => p.floor === 'ground' && p.x >= -943 && p.x <= -476 && p.z >= -1830 && p.z <= -1670).map((p) => p.gameName));
    for (const shop of mall.shops) {
      expect(names.has(shop.name), shop.name).toBe(true);
      expect(Math.cos(shop.yaw) * (shop.z + 1773.4 + shop.x * 0.033)).toBeLessThan(-9);
      expect(['sb-w589360337', 'sb-w297682282', 'sb-r12268481']).not.toContain(shop.buildingId);
    }
    for (let block = 0; block < 4; ++block) {
      const signs = mall.shops.filter((s) => s.x > LINCOLN_WEST_BLOCKS[block]! && s.x < LINCOLN_WEST_BLOCKS[block + 1]!);
      expect(new Set(signs.map((s) => Math.sign(Math.cos(s.yaw))))).toEqual(new Set([-1, 1]));
    }
  });
});

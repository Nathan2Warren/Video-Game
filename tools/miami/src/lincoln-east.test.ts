import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeBlockout, ringArea2 } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { tileAt } from '../../../packages/shared/src/world/miami/grid';
import { lampRecordsOf } from '../../../packages/shared/src/world/miami/lamps-table';
import { LINCOLN_EAST_BLOCKS, lincolnEast } from '../../../packages/shared/src/world/miami/lincoln-east';
import { LINCOLN_EAST_WALK, placeLincolnPosts } from '../../../packages/shared/src/world/miami/lincoln-route';
import { MIAMI_DRIVABLE, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, insideRing, segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES } from '../../../packages/shared/src/world/miami/street-trees';
import { treeRecordsOf } from '../../../packages/shared/src/world/miami/trees-table';
import { MIAMI_DATA_DIR } from './data';

type Plan = [number, number];
type Feature = { osm: string; class: string; point?: Plan; outline?: Plan[] };
const source = <T>(name: string): T => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, name + '.json'), 'utf8')) as T;
const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const mall = lincolnEast(data);
const inSlice = ([x, z]: Plan) => x >= -476 && x <= 185 && z >= -1810 && z <= -1710;
const land = source<{ items: Feature[] }>('landuse').items.filter((item) => {
  const p = item.point ?? item.outline?.[0];
  return p && inSlice(p);
});
const edges = (path: readonly Plan[]) => path.slice(1).map((p, i): [Plan, Plan] => [path[i]!, p]);
const route = edges(LINCOLN_EAST_WALK);
const inside = (ring: Plan[], [x, z]: Plan) => insideRing(Float64Array.from(ring.flat()), 0, ring.length, x, z);
const distance = (p: Plan, path: [Plan, Plan][]) => Math.min(...path.map(([a, b]) => segDistance(...p, ...a, ...b)));
const ringDistance = (p: Plan, ring: Plan[]) => distance(p, edges([...ring, ring[0]!]));
const sameShape = (a: Plan[], b: Plan[]) => a.every((p) => ringDistance(p, b) < 0.5) && b.every((p) => ringDistance(p, a) < 0.5);
const treeRows = source<{ trees: number[][] }>('street-trees').trees.filter((row) => inSlice([row[0]!, row[1]!]));
const lampRows = source<{ lamps: number[][] }>('street-lights').lamps.filter((row) => inSlice([row[0]!, row[1]!]));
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

describe('Lincoln Road from Meridian to Collins (#1438)', () => {
  it('keeps the two mall footways car-free and both one-way pairs drivable east of Washington', () => {
    const streets = source<{ items: {
      osm: string; class: string; name?: string; oneway: string; widthM: number; points: Plan[];
    }[] }>('streets').items;
    const paths = streets.filter((s) => ['w425093890', 'w45126145'].includes(s.osm));
    expect(paths.map((s) => s.class)).toEqual(['footway', 'footway']);
    for (const [id, direction] of [
      ['w425043059', -1], ['w11165978', 1], ['w190675473', 1], ['w425042826', -1],
    ] as const) {
      const street = streets.find((s) => s.osm === id)!;
      expect(MIAMI_DRIVABLE.has(street.class)).toBe(true);
      expect(street).toMatchObject({ oneway: 'forward', widthM: 4.5 });
      expect(Math.sign(street.points.at(-1)![0] - street.points[0]![0])).toEqual(direction);
    }
    const sidewalks = mall.paving.filter((ring) => ring[0]![0] > 0);
    expect(sidewalks.length).toBeGreaterThanOrEqual(4);
    for (const ring of sidewalks) {
      expect(ring[0]![1] - ring[3]![1]).toBeCloseTo(2.5);
      expect(ring.every(([x]) => x > 0 && x < 175)).toBe(true);
    }
    const side = ([x, z]: Plan, [a, b]: Plan, [c, d]: Plan) => (x - a) * (d - b) - (z - b) * (c - a);
    // The OSM segments are the graph input. Also inspect the shipping asphalt stream,
    // so a parallel car edge that never crosses the footway cannot escape this test.
    for (let i = 0; i < data.streetKind.length; i++) {
      if (data.streetKind[i] !== 0) continue;
      for (let j = data.streetStart[i]! + 1; j < data.streetStart[i + 1]!; j++) {
        const a = miamiToLocal(data.streetXz[2 * j - 2]!, data.streetXz[2 * j - 1]!);
        const b = miamiToLocal(data.streetXz[2 * j]!, data.streetXz[2 * j + 1]!);
        const left = Math.max(-471, Math.min(a.x, b.x));
        const right = Math.min(-17, Math.max(a.x, b.x));
        if (left >= right || Math.abs(b.x - a.x) < Math.abs(b.z - a.z)) continue;
        const x = (left + right) / 2;
        const z = a.z + (b.z - a.z) * (x - a.x) / (b.x - a.x);
        if (Math.abs(z + 1773.4 + x * 0.033) < 11) {
          expect(LINCOLN_EAST_BLOCKS.some((station) => Math.abs(station - x) < 5), [x, z].join(',')).toBe(true);
        }
      }
    }
    const crossings = new Set<string>();
    for (const street of streets) {
      if (!MIAMI_DRIVABLE.has(street.class)) continue;
      for (const [a, b] of edges(street.points)) {
        if (Math.max(a[0], b[0]) < -476 || Math.min(a[0], b[0]) > -7 || Math.min(a[1], b[1]) > -1744 || Math.max(a[1], b[1]) < -1784) continue;
        if (!route.some(([c, d]) => side(a, c, d) * side(b, c, d) <= 0 && side(c, a, b) * side(d, a, b) <= 0)) continue;
        expect(Math.abs(a[0] - b[0])).toBeLessThan(Math.abs(a[1] - b[1]));
        crossings.add(street.name ?? '');
      }
    }
    expect([...crossings].sort()).toEqual(['Drexel Avenue', 'Meridian Avenue', 'Pennsylvania Avenue', 'Washington Avenue']);
  });

  it('matches the 32 mapped gardens and the three surveyed basin perimeters to half a metre', () => {
    const gardens = land.filter((item) => item.class === 'garden' && item.outline && item.outline[0]![0] < -7 && item.outline[0]![1] >= -1780);
    expect(gardens).toHaveLength(32);
    expect(mall.planters).toHaveLength(32);
    for (const item of gardens) expect(mall.planters.filter((ring) => sameShape(item.outline!, ring)), item.osm).toHaveLength(1);
    const area = mall.planters.reduce((sum, ring) => sum + Math.abs(ringArea2(ring)) / 2, 0);
    expect(Math.abs(area - 2462)).toBeLessThan(6);
    expect(mall.fountains).toHaveLength(4);
    for (const id of ['w564772306', 'w564772305', 'w765322244']) {
      const item = land.find((f) => f.osm === id)!;
      expect(mall.fountains.some((ring) => sameShape(item.outline!, ring)), id).toBe(true);
    }
    const [cx, cz] = land.find((f) => f.osm === 'n5647537226')!.point!;
    const basin = mall.fountains.find((ring) => inside(ring, [cx, cz]))!;
    for (const [x, z] of basin) expect(Math.hypot(x - cx, z - cz)).toBeCloseTo(1);
  });

  it('paves the full width of the theatre entry, with a terrace clear of its canopy', () => {
    const front: Plan[] = [[-241.69, -1777.52], [-235.45, -1777.72], [-229.2, -1777.92]];
    for (const p of front) expect(mall.paving.some((ring) => ringDistance(p, ring) < 0.02)).toBe(true);
    const tables = mall.tables.filter((t) => t.x > -242 && t.x < -212);
    expect(tables.length).toBeGreaterThanOrEqual(2);
    for (const table of tables) expect(table.z - 1.42).toBeGreaterThan(-1774.1);
  });

  it('retains 73 mapped mall trees and 32 street trees and lights each planted section', () => {
    const mapped = land.filter((it) => it.class === 'tree');
    const alongMall = mapped.filter(({ point: p }) => p![0] < -7 && p![1] >= -1780 && p![1] <= -1720);
    const alongStreet = mapped.filter(({ point: p }) => p![0] >= -7 && p![1] <= -1740);
    expect(alongMall).toHaveLength(73);
    expect(alongStreet).toHaveLength(32);
    for (const item of [...alongMall, ...alongStreet]) {
      expect(trunks.some(([x, z], i) => trees.source[i] === 0
        && Math.hypot(x - item.point![0], z - item.point![1]) < 0.5), item.osm).toBe(true);
    }
    expect(new Set(trees.species).size).toBeGreaterThanOrEqual(3);
    for (const bed of mall.planters) expect([...poles, ...mall.lamps].some((p) => inside(bed, p)), JSON.stringify(bed)).toBe(true);
  });

  it('keeps the original ownership tiles when relocating generated rows and never moves mapped records', () => {
    const tile = ([x, z]: Plan) => {
      const p = miamiToWorld(x, z);
      return tileAt(p.x, p.z);
    };
    expect(trunks.filter(([x, z], i) => x !== oldTrees[i]![0] || z !== oldTrees[i]![1])).toHaveLength(19);
    expect(poles.filter(([x, z], i) => x !== oldPoles[i]![0] || z !== oldPoles[i]![1])).toHaveLength(28);
    expect(mall.lamps).toHaveLength(8);
    expect(trunks.map(tile)).toEqual(oldTrees.map(tile));
    expect(poles.map(tile)).toEqual(oldPoles.map(tile));
    for (let i = 0; i < trunks.length; i++) if (trees.source[i] === 0) expect(trunks[i]).toEqual(oldTrees[i]);
    for (let i = 0; i < poles.length; i++) if (lamps.mapped[i]) expect(poles[i]).toEqual(oldPoles[i]);
    expect(points(placeLincolnPosts(trees))).toEqual(trunks);
    expect(points(placeLincolnPosts(lamps))).toEqual(poles);
  });

  it('leaves a continuous five metres between the Meridian and Washington kerbs', () => {
    const clear = (p: Plan, radius: number) => expect(distance(p, route), p.join(',')).toBeGreaterThanOrEqual(2.5 + radius);
    for (const ring of [...mall.planters, ...mall.fountains]) {
      for (const p of ring) clear(p, 0.115);
      for (const p of LINCOLN_EAST_WALK) expect(ringDistance(p, ring)).toBeGreaterThanOrEqual(2.615);
    }
    const furniture = source<{ items: Plan[] }>('street-furniture-poses').items;
    for (const [x, z] of furniture.filter(inSlice)) clear([x, z], 1.5);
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
    for (let block = 0; block < 3; ++block) {
      const within = (x: number) => x > LINCOLN_EAST_BLOCKS[block]! && x < LINCOLN_EAST_BLOCKS[block + 1]!;
      expect(mall.shades.some((s) => within(s.x))).toBe(true);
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
    const names = new Set(places.filter((p) => p.floor === 'ground' && p.x >= -476 && p.x <= -7 && p.z >= -1830 && p.z <= -1670).map((p) => p.gameName));
    for (const shop of mall.shops) {
      expect(names.has(shop.name), shop.name).toBe(true);
      expect(Math.cos(shop.yaw) * (shop.z + 1773.4 + shop.x * 0.033)).toBeLessThan(-9);
      expect(shop.buildingId).not.toBe('sb-w120105957');
    }
    for (let block = 0; block < 3; ++block) {
      const signs = mall.shops.filter((s) => s.x > LINCOLN_EAST_BLOCKS[block]! && s.x < LINCOLN_EAST_BLOCKS[block + 1]!);
      expect(new Set(signs.map((s) => Math.sign(Math.cos(s.yaw))))).toEqual(new Set([-1, 1]));
    }
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { insideLand } from '../block';
import { placeStart } from '../places';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { blockoutBuildingAt, blockoutTiles, bridgeHoles, decodeBlockout, decodeBlockoutTile, prismCap, prismRings, ringArea2 } from './blockout';
import { tileOf } from './grid';
import { blockoutColliderParts, BlockoutColliders, blockoutMeshes } from './blockout-physics';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { isMiamiHero, MIAMI_HERO_IDS, WALDORF_ID } from './heroes';
import { heroPartsOf } from './hero-solids';
import { miamiToWorld } from './frame';
import { MIAMI_LANDS } from './lands';

/** Ocean Drive at 8th Street (packet-local 80, -335). */
const OCEAN_DRIVE = miamiToWorld(80, -335);

beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const heroes = { records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS };

describe("real Miami's blockout (docs/MIAMI-ISLAND.md, MI3)", () => {
  it('decodes once, with every building, street and park consistent', () => {
    expect(decodeBlockout(MIAMI_BLOCKOUT_DATA)).toBe(d);
    expect(d.buildingPrism.length).toBe(d.ids.length + 1);
    expect(d.prismRing.length).toBe(d.prismTop.length + 1);
    for (let p = 0; p < d.prismTop.length; p++) {
      expect(d.prismTop[p]!).toBeGreaterThan(d.prismBottom[p]!);
      expect(d.prismRing[p + 1]! - d.prismRing[p]!).toBeGreaterThanOrEqual(1);
    }
    expect(d.streetStart.length).toBe(d.streetKind.length + 1);
    expect(d.useRing.length).toBe(d.useKind.length + 1);
  });

  it('flags every building destructible except the heroes and the solid Waldorf (#1574, #1288)', () => {
    expect(d.destructible.length).toBe(d.ids.length);
    d.ids.forEach((id, b) => expect(d.destructible[b], id).toBe(id === WALDORF_ID || MIAMI_HERO_IDS.has(id) ? 0 : 1));
    const solid = d.ids.filter((id) => id === WALDORF_ID || MIAMI_HERO_IDS.has(id));
    for (const id of solid) expect(d.destructible[d.ids.indexOf(id)]).toBe(0);
    expect(d.destructible.reduce((n, v) => n + v, 0)).toBe(d.ids.length - solid.length);
  });

  it('streams the nine Waldorf volumes together above the street-level podium (#1288)', () => {
    const b = d.ids.indexOf(WALDORF_ID);
    const podium = d.buildingPrism[b]!;
    const parts = blockoutColliderParts(d).filter((part) => part.buildings.includes(b));
    expect(parts).toHaveLength(2);
    expect(parts[0]!.prisms).toContain(podium);
    expect(parts[1]!.prisms.slice(0, 9)).toEqual(Array.from({ length: 9 }, (_, i) => podium + i + 1));
    for (const part of parts) expect(part.triangles).toBeLessThanOrEqual(200);
  });

  it('reads every tile independently in reverse order with the full decode’s global ids, cells and geometry', () => {
    const relative = (column: Uint32Array, first: number, end: number) =>
      column.slice(first, end + 1).map((v) => v - column[first]!);
    for (const [key, buildings] of [...blockoutTiles(d)].reverse()) {
      const { tx, tz } = tileOf(key);
      const tile = decodeBlockoutTile(MIAMI_BLOCKOUT_DATA, tx, tz)!;
      const b = buildings[0]!, end = b + buildings.length;
      expect(tile.firstBuilding).toBe(b);
      expect(tile.destructible).toEqual(d.destructible.subarray(b, end));
      expect(tile.ids).toEqual(d.ids.slice(b, end));
      expect(tile.buildingCell).toEqual(d.buildingCell.subarray(b, end));
      expect(tile.buildingTile).toEqual(d.buildingTile.subarray(b, end));
      expect([...tile.tileDistrict]).toEqual([[key, d.tileDistrict.get(key)]]);
      expect(tile.buildingPrism).toEqual(relative(d.buildingPrism, b, end));
      const p = d.buildingPrism[b]!, pe = d.buildingPrism[end]!;
      expect(tile.prismBottom).toEqual(d.prismBottom.subarray(p, pe));
      expect(tile.prismTop).toEqual(d.prismTop.subarray(p, pe));
      expect(tile.prismRing).toEqual(relative(d.prismRing, p, pe));
      const r = d.prismRing[p]!, re = d.prismRing[pe]!;
      expect(tile.ringStart).toEqual(relative(d.ringStart, r, re));
      expect(tile.xz).toEqual(d.xz.subarray(2 * d.ringStart[r]!, 2 * d.ringStart[re]!));
    }
  });

  it('needs neither earlier tiles nor street or land-use bytes for a single tile', () => {
    const { tx, tz } = tileOf(d.buildingTile.at(-1)!);
    const data = {
      ...MIAMI_BLOCKOUT_DATA,
      buildings: '////////' + MIAMI_BLOCKOUT_DATA.buildings.slice(8),
      cells: '////' + MIAMI_BLOCKOUT_DATA.cells.slice(4),
      streets: '', landuse: '',
    };
    expect(() => decodeBlockout(data)).toThrow(/Miami blockout/);
    const tile = decodeBlockoutTile(data, tx, tz)!;
    expect(tile.ids.at(-1)).toBe(d.ids.at(-1));
    expect(tile.streetKind).toHaveLength(0);
    expect(tile.useKind).toHaveLength(0);
    expect(decodeBlockoutTile(data, tx, tz + 1)).toBeUndefined();
    expect(() => decodeBlockoutTile({ ...data, buildings: data.buildings.slice(0, -4) }, tx, tz)).toThrow(/invalid varint/);
  });

  it('roofs every footprint, courtyards cut out (holes bridged into one ring)', () => {
    let holed = 0;
    for (let p = 0; p < d.prismTop.length; p++) {
      const rings = prismRings(d, p);
      const want = Math.abs(ringArea2(rings[0]!)) - rings.slice(1).reduce((s, r) => s + Math.abs(ringArea2(r)), 0);
      const cap = prismCap(rings);
      let got = 0;
      for (let k = 0; k < cap.tris.length; k += 3) {
        const [a, b, c] = [cap.ring[cap.tris[k]!]!, cap.ring[cap.tris[k + 1]!]!, cap.ring[cap.tris[k + 2]!]!];
        got += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
      }
      if (rings.length > 1) holed++;
      expect(Math.abs(got - want), d.ids[0]).toBeLessThan(0.01 * want + 1);
    }
    expect(holed).toBeGreaterThan(20);
    // A square with a square hole: one ring, the hole's area left out.
    const ring = bridgeHoles([[[0, 0], [10, 0], [10, 10], [0, 10]], [[4, 4], [4, 6], [6, 6], [6, 4]]]);
    expect(ring.length).toBe(4 + 4 + 2);
  });

  it('makes every building solid while the zone is built, a few meshes a tile, and frees them all with it', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    const before = physics.colliderCount;
    const colliders = new BlockoutColliders(d, heroPartsOf(heroes));
    // Not before the zone is built.
    expect(colliders.build(physics, [OCEAN_DRIVE], 1000)).toBe(0);
    physics.buildZone('miami');
    const ground = physics.colliderCount;
    // Up to a budget of triangles a call (one part past it at most), nearest first; everything within `now` at once.
    expect(colliders.build(physics, [OCEAN_DRIVE], 1)).toBeGreaterThan(0);
    expect(physics.zoneMeshCount('miami')).toBe(1);
    expect(colliders.build(physics, [OCEAN_DRIVE], 0, 300)).toBeGreaterThan(4 * 400);
    while (!colliders.done(physics)) colliders.build(physics, [{ x: 0, z: 0 }], 20_000);
    expect(physics.zoneMeshCount('miami')).toBe(colliders.meshCount);
    expect(physics.colliderCount).toBe(ground + colliders.meshCount);
    // The Clevelander's wall (its own hero collider, MI5) stops a shot along Ocean Drive's sidewalk; its roof is stood on.
    const b = d.ids.indexOf('sb-w688392280');
    expect(b).toBeGreaterThanOrEqual(0);
    // A point inside it: the middle of its roof's first triangle.
    const cap = prismCap(prismRings(d, d.buildingPrism[b]!));
    const [cx, cz] = [0, 1, 2].map((k) => cap.ring[cap.tris[k]!]!).reduce(([sx, sz], [x, z]) => [sx + x / 3, sz + z / 3], [0, 0]);
    const hit = physics.surfaceRay(cx - 60, 1.5, cz, 1, 0, 0, 120);
    expect(hit).not.toBeNull();
    expect(hit!.t).toBeLessThan(60);
    expect(Math.abs(hit!.ny)).toBeLessThan(0.1);
    const top = physics.standingAt(cx, cz);
    expect(top.feet).toBeGreaterThan(15);
    // Freed with the zone: the world as it was.
    physics.freeZone('miami');
    expect(physics.zoneMeshCount('miami')).toBe(0);
    expect(physics.colliderCount).toBe(before);
    // And built again on the next wake.
    physics.buildZone('miami');
    expect(colliders.build(physics, [OCEAN_DRIVE], 1)).toBeGreaterThan(0);
    physics.freeZone('miami');
    expect(physics.colliderCount).toBe(before);
  }, 60_000);

  it('gives each tile one mesh of walls and roofs, offset from its centre', () => {
    const meshes = blockoutMeshes(d);
    let tris = 0;
    for (const m of meshes) {
      tris += m.indices.length / 3;
      for (let i = 0; i < m.vertices.length; i += 3) {
        expect(Math.abs(m.vertices[i]!)).toBeLessThan(1000);
        expect(Math.abs(m.vertices[i + 2]!)).toBeLessThan(1000);
      }
    }
    expect(tris).toBeGreaterThan(100_000);
    expect(tris).toBeLessThan(300_000);
  });

  it('places its MI3 links on Miami land, clear of every building', () => {
    for (const id of ['ocean-drive', 'lummus-park', 'south-beach', 'miami-river', 'brickell-key', 'brickell-ave', 'bay-skyline']) {
      const at = placeStart(CITY_WITH_BASE, id);
      expect(at, id).not.toBeNull();
      expect(at!.sea).toBe(false);
      const land = MIAMI_LANDS.find((l) => insideLand(l, at!.x, at!.z));
      expect(land?.kind, id).toBe('land');
      expect(blockoutBuildingAt(d, at!.x, at!.z, 3), id).toBe(-1);
    }
  });

  it('knows MI5 hero hotels by their blockout ids: each is in the data, and the massing leaves them to the hero view', () => {
    expect(MIAMI_HERO_IDS.size).toBeGreaterThanOrEqual(4);
    expect(isMiamiHero('sb-w688392280')).toBe(true);
    for (const id of MIAMI_HERO_IDS) expect(d.ids.indexOf(id), id).toBeGreaterThanOrEqual(0);
  });
});

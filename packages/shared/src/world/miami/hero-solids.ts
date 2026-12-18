import type { ZoneFloor } from '../../physics';
import { solidParts } from './hero-mesh';
export { heroColliderMesh } from './hero-mesh';
import type { BlockoutPart } from './blockout-physics';
import { HERO_FOOT, heroColliders, insideRing, placeFacade, placeFootprint, ringDistance, type FacadeGeometry, type HeroFootprint, type HeroSolid } from './deco-facade';
import { HERO_TILES, MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-records/collision';
import { MIAMI_FACADE_HEROES } from './hero-list';

/**
 * The hero hotels' colliders and everything they're made from: the facade code (deco-facade.ts), the shipped records
 * and footprints (hero-records/collision.ts) and their collider parts (issue #1573). Subpath export `@game/shared/miami-heroes`,
 * imported lazily by the server's MiamiZone, the client's prediction world and the Miami view, so none of it is in the
 * first download (F10, entry-chunk.test.ts): the shared barrel exports only the hero ids (heroes.ts);
 * the table is hero-list.ts.
 */
export * from './deco-facade';
export { tileCentre, MIAMI_TILE } from './grid';
export * from './hero-list';

/** The hero records and footprints as shipped (hero-records/collision.ts: packet-local metres; heroPartsOf places them). */
export interface MiamiHeroData {
  records: readonly FacadeGeometry[];
  footprints: readonly HeroFootprint[];
}

/** Most collider parts a hero may have (its keys' stride). */
export const HERO_PARTS_MAX = 64;
/**
 * Part `n` of a hero's collider: its key, below every tile part's (those are tile * PARTS_A_TILE + n, all positive),
 * HERO_PARTS_MAX of them per MIAMI_FACADE_HEROES entry, so a later phase can take one hero's out and put another in (#1574,
 * MI14).
 */
export function heroPartKey(buildingId: string, n = 0): number {
  const i = MIAMI_FACADE_HEROES.findIndex((h) => h.buildingId === buildingId);
  if (i < 0) throw new Error(`${buildingId} is not a Miami hero`);
  if (n < 0 || n >= HERO_PARTS_MAX) throw new Error(`hero part ${n} is out of range`);
  return -(1 + i * HERO_PARTS_MAX + n);
}

/**
 * Solids no taller than this (m) that stand on the ground are raised floors too: a jump comes down at its take-off
 * height whatever is under it (jump.ts), so one that ends over a pool deck or a low wall would leave the player inside
 * its hollow shell (and through it into the hotel); physics.ts floorAt stands them on the top instead. A jump peaks
 * about a metre up, so nothing taller can be landed in.
 */
export const HERO_FLOOR_MAX = 1.5;

/** The raised floors of a hero's solids (HERO_FLOOR_MAX): each low solid on the ground, its rings and top. */
export function heroFloors(solids: readonly HeroSolid[]): ZoneFloor[] {
  const out: ZoneFloor[] = [];
  for (const s of solids) {
    // A pool deck can sit well above the lowest corner of a long hotel
    // and still be a single step above the adjacent garden. Its cutout and
    // basin both need landing surfaces when jumping from the high side.
    const court = s.kind === 'pool' || (s.kind === 'deck' && s.rings.length > 1);
    if (s.y0 > HERO_FOOT + 0.01 || (!court && s.y1 > HERO_FLOOR_MAX) || s.y1 <= 0) continue;
    let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of s.rings[0]!) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
    out.push({ rings: s.rings, top: s.y1, west, east, north, south });
  }
  return out;
}

const HERO_PARTS = new WeakMap<MiamiHeroData, readonly BlockoutPart[]>();

/**
 * The heroes' parts (each MIAMI_FACADE_HEROES id's collider, made once a process from the hero data and shared by every room
 * and wake: Rapier copies the arrays). Throws if a hero has no record or footprint in the data (facades.test.ts keeps
 * the shipped data whole): a hero left out would have no collider at all, partsOf having dropped its prism.
 */
export function heroPartsOf(heroes: MiamiHeroData): readonly BlockoutPart[] {
  let parts = HERO_PARTS.get(heroes);
  if (parts) return parts;
  parts = MIAMI_FACADE_HEROES.flatMap((h) => {
    const shipped = heroes.records.find((r) => r.buildingId === h.buildingId);
    const local = heroes.footprints.find((f) => f.id === h.buildingId);
    if (!shipped || !local) throw new Error(`Miami hero ${h.key}: no facade record or footprint in the hero data (run pnpm --filter @game/miami hero-footprints)`);
    const [record, fp] = [placeFacade(shipped), placeFootprint(local)];
    const tile = HERO_TILES.get(h.buildingId);
    if (tile === undefined) throw new Error(`Missing hero owner tile for ${h.buildingId}`);
    return solidParts(h.buildingId, tile, fp.outline, heroColliders(record, fp), n => heroPartKey(h.buildingId, n), heroFloors);
  });
  HERO_PARTS.set(heroes, parts);
  return parts;
}


const SHIPPED: MiamiHeroData = { records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS };

/** The shipped heroes' collider parts (worked out once a process), for BlockoutColliders. */
export const shippedHeroParts = (): readonly BlockoutPart[] => heroPartsOf(SHIPPED);

/** How far street lights and street trees stand off a hero's building and site (m): a post's or trunk's own radius and a little air. */
export const HERO_KEEP_OUT = 0.75;

/**
 * Whether (x, z) (world metres) is on a hero hotel or its site, or within `margin` of them: inside or near any of its
 * solids (the building, porches, terraces, rails, decks, pools, bars, low walls, steps, canopies, its palms) or under a
 * café umbrella and its table and chairs. The street-light and street-tree placements (#1440, #1445) skip such points,
 * so no lamp post stands among a café's tables and no street tree grows through a terrace (tools/miami/src/
 * street-lights.ts and street-trees.ts pass it in; the mapped OpenStreetMap lamps and trees are left where they are).
 */
export function heroKeepOut(heroes: MiamiHeroData = SHIPPED, margin = HERO_KEEP_OUT, maxBase = Infinity): (x: number, z: number) => boolean {
  const rings: { ring: [number, number][]; west: number; east: number; north: number; south: number }[] = [];
  const circles: { x: number; z: number; r: number }[] = [];
  for (const h of MIAMI_FACADE_HEROES) {
    const shipped = heroes.records.find((r) => r.buildingId === h.buildingId);
    const local = heroes.footprints.find((f) => f.id === h.buildingId);
    if (!shipped || !local) throw new Error(`Miami hero ${h.key}: no facade record or footprint in the hero data (run pnpm --filter @game/miami hero-footprints)`);
    const [record, fp] = [placeFacade(shipped), placeFootprint(local)];
    for (const solid of [{ rings: [fp.outline], y0: 0 }, ...heroColliders(record, fp)]) {
      // A walking path can run beneath high signs and awnings. The ordinary planting check still includes them.
      if (solid.y0 > maxBase) continue;
      const ring = solid.rings[0]!;
      const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
      for (const [x, z] of ring) [box.west, box.east, box.north, box.south] = [Math.min(box.west, x), Math.max(box.east, x), Math.min(box.north, z), Math.max(box.south, z)];
      rings.push({ ring, ...box });
    }
    // An umbrella's canopy (r across) and, under one with a table, the table and its two chairs (about 1 m each way).
    for (const it of record.site ?? []) if (it.type === 'umbrella') circles.push({ x: it.x, z: it.z, r: Math.max((it.r ?? 1.3) / 2, it.table ? 1 : 0) });
  }
  return (x, z) => {
    for (const c of circles) if (Math.hypot(x - c.x, z - c.z) < c.r + margin) return true;
    for (const r of rings) {
      if (x < r.west - margin || x > r.east + margin || z < r.north - margin || z > r.south + margin) continue;
      if (insideRing(r.ring, x, z) || ringDistance(r.ring, x, z) < margin) return true;
    }
    return false;
  };
}

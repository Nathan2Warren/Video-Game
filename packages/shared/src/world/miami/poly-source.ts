import { MUSES_ID, prismRings, type MiamiBlockout } from './blockout';
import { tileAt, tileKey } from './grid';
import { miamiBaseY, MIAMI_GROUND_FIELD, type MiamiGroundField } from './ground';
import { groundPending } from './ground-mesh';
import { blockoutPrisms, polyFracture, type PolyFracture, type PolyPrism } from './poly-fracture';
import { MIAMI_HERO_IDS } from './heroes';
import { MIAMI_SITE_BUILDINGS } from './blockout-sites-data';
import { SAIL_ID } from './sail-profile-data';
import { sailSpans } from './sail-shell';

// The tower kit owns their skins. Keep these landmarks in solid queries and out of blast damage.
const PERMANENT_TOWERS = new Set([
  MUSES_ID,
  'dt-w300232867', 'dt-w300232868', 'dt-w300232869', // Prism Tower and both garage wings
  'bk-w300220079', // Idol Brickell's shared parking and pool deck (#1285)
  'dt-w992535952', 'dt-w992535953', // Paramoon and its attached parking deck
]);

/**
 * Real Miami's buildings as `Destruction` reads them (docs/miami/ARCHITECTURE.md §9, F6): which exist, where, how tall,
 * which may be destroyed, which a blast reaches, and each one cut into chunks on demand. Nothing here is per room: a
 * source is a view of the decoded blockout, made once a decode (a WeakMap, like the collider parts) and shared by every
 * room and by the client's prediction. It holds no fracture: a building is cut each time a room first hits it.
 *
 * Not in the shared index or `world/miami/index.ts` (poly-fracture.ts comes with it): `@game/shared/miami-poly`, a
 * dynamic import beside the blockout's data. `Destruction` and the simulation only know the interface (a type).
 */
export interface PolySource {
  /** Buildings, by blockout index `b` (0 .. count - 1). */
  readonly count: number;
  /** Each building's id (the blockout's). */
  readonly ids: readonly string[];
  /**
   * 1 when a building may be destroyed: the blockout's `destructible` (every building but the heroes), less the ways the
   * blockout doesn't build (a lifeguard stand's, #1447: its station draws it and holds its colliders, so there is no
   * prism here to cut) and permanent tower landmarks.
   */
  readonly destructible: Uint8Array;
  /** Each building's box in plan over all its prisms, world metres: x0, z0, x1, z1 (four a building). */
  readonly bounds: Float64Array;
  /**
   * A building's base (game y): Miami's ground under it (ground.ts miamiBaseY; the datum without height data), worked
   * out the first time it's asked for once its ground's heights are in (a live field's tiles come late).
   */
  baseY(b: number): number;
  /** Each building's roof top (m above its base): its tallest prism's. */
  readonly top: Float32Array;
  /**
   * The destructible buildings whose footprint comes within `r` m in plan of (x, z), in index order: the footprint is
   * every prism's outline less its holes (a point inside one is at distance 0; a courtyard's middle is as far as its
   * walls). `any`: the buildings that may not be destroyed too (a topple's obstacles).
   */
  near(x: number, z: number, r: number, any?: boolean): number[];
  /** Distance (m) in plan from (x, z) to a building's footprint (0 inside it). */
  distance(b: number, x: number, z: number): number;
  /** A building's prisms (poly-fracture.ts blockoutPrisms). */
  prisms(b: number): PolyPrism[];
  /** The building cut into chunks, ids from `firstId` (polyFracture; cut afresh each call, nothing is kept). */
  fracture(b: number, firstId: number): PolyFracture;
}

const SOURCES = new WeakMap<MiamiBlockout, Map<MiamiGroundField | null, PolySource>>();

/**
 * The blockout's polygon source (made once a decode and ground field). `field`: Miami's ground heights (ground.ts;
 * groundFieldOf the layout's lands), which the buildings stand on, as their colliders do (BlockoutColliders).
 */
export function polySource(d: MiamiBlockout, field: MiamiGroundField | null = MIAMI_GROUND_FIELD): PolySource {
  let by = SOURCES.get(d);
  if (!by) SOURCES.set(d, (by = new Map()));
  let s = by.get(field);
  if (!s) by.set(field, (s = makeSource(d, field)));
  return s;
}

/** What a source reads of the blockout: its buildings' ids, flags, prisms and rings. */
type SourceData = Pick<MiamiBlockout, 'ids' | 'destructible' | 'buildingPrism' | 'prismBottom' | 'prismTop' | 'prismRing' | 'ringStart' | 'xz'>;

/**
 * A source of two made-up buildings round (x, z), with none of Miami's data: a four-storey block turned 30 degrees
 * with one corner cut off (a diagonal wall, clipped floor and roof tiles) and, 6 m from it, a 60 m tower (a tower's
 * rules, and enough chunks for the hand-over's slices and the neighbour pass by cells). For the server's warm-up
 * (miami-zone.ts primePoly): cutting and breaking these gets V8 to compile the first hit's code before anyone plays,
 * and the blockout stays unloaded.
 */
export function primeSource(x = 0, z = 0): PolySource {
  const turn = (ring: readonly (readonly [number, number])[], yaw: number, ox: number, oz: number): number[] => ring.flatMap(([u, v]) => [x + ox + u * Math.cos(yaw) - v * Math.sin(yaw), z + oz + u * Math.sin(yaw) + v * Math.cos(yaw)]);
  const block = turn([[-12, -8], [12, -8], [12, 3], [7, 8], [-12, 8]], Math.PI / 6, 0, 0);
  const tower = turn([[-9, -9], [9, -9], [9, 9], [-9, 9]], 0.2, 34, 0);
  // (No ground field: they stand at the datum.)
  return makeSource(
    {
      ids: ['prime-block', 'prime-tower'],
      destructible: Uint8Array.of(1, 1),
      buildingPrism: Uint32Array.of(0, 1, 2),
      prismBottom: Float32Array.of(0, 0),
      prismTop: Float32Array.of(13, 60),
      prismRing: Uint32Array.of(0, 1, 2),
      ringStart: Uint32Array.of(0, block.length / 2, (block.length + tower.length) / 2),
      xz: Float64Array.from([...block, ...tower]),
    },
    null,
  );
}

function makeSource(d: SourceData, field: MiamiGroundField | null): PolySource {
  const count = d.ids.length;
  const bounds = new Float64Array(count * 4);
  const base = new Float32Array(count).fill(Number.NaN);
  const top = new Float32Array(count);
  const destructible = new Uint8Array(count);
  /** The buildings whose box reaches into each tile (grid.ts tileKey): a building wider than a tile is in several. */
  const tiles = new Map<number, number[]>();
  for (let b = 0; b < count; b++) {
    let [x0, z0, x1, z1, h] = [Infinity, Infinity, -Infinity, -Infinity, 0];
    for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
      h = Math.max(h, d.prismTop[p]!);
      // (The outline holds its holes.)
      const k = d.prismRing[p]!;
      for (let v = d.ringStart[k]!; v < d.ringStart[k + 1]!; v++) {
        x0 = Math.min(x0, d.xz[v * 2]!);
        x1 = Math.max(x1, d.xz[v * 2]!);
        z0 = Math.min(z0, d.xz[v * 2 + 1]!);
        z1 = Math.max(z1, d.xz[v * 2 + 1]!);
      }
    }
    if (x0 > x1) x0 = x1 = z0 = z1 = 0;
    bounds.set([x0, z0, x1, z1], b * 4);
    top[b] = h;
    // A way the blockout doesn't build is in no tile: a blast never finds it and a topple never lands on its prism.
    if (MIAMI_SITE_BUILDINGS.has(d.ids[b]!) || MIAMI_HERO_IDS.has(d.ids[b]!)) continue;
    destructible[b] = PERMANENT_TOWERS.has(d.ids[b]!) ? 0 : d.destructible[b]!;
    const lo = tileAt(x0, z0);
    const hi = tileAt(x1, z1);
    for (let tx = lo.tx; tx <= hi.tx; tx++) {
      for (let tz = lo.tz; tz <= hi.tz; tz++) {
        const key = tileKey(tx, tz);
        const list = tiles.get(key);
        if (list) list.push(b);
        else tiles.set(key, [b]);
      }
    }
  }

  /** Whether ring `k` holds the point (even-odd). */
  const inside = (k: number, x: number, z: number): boolean => {
    let c = false;
    const v0 = d.ringStart[k]!;
    const v1 = d.ringStart[k + 1]!;
    for (let i = v0, j = v1 - 1; i < v1; j = i++) {
      const xi = d.xz[i * 2]!;
      const zi = d.xz[i * 2 + 1]!;
      const xj = d.xz[j * 2]!;
      const zj = d.xz[j * 2 + 1]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
    }
    return c;
  };
  /** The squared distance from the point to ring `k`'s nearest edge. */
  const edge2 = (k: number, x: number, z: number): number => {
    let best = Infinity;
    const v0 = d.ringStart[k]!;
    const v1 = d.ringStart[k + 1]!;
    for (let i = v0, j = v1 - 1; i < v1; j = i++) {
      const ax = d.xz[j * 2]!;
      const az = d.xz[j * 2 + 1]!;
      const ex = d.xz[i * 2]! - ax;
      const ez = d.xz[i * 2 + 1]! - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      const dx = ax + ex * t - x;
      const dz = az + ez * t - z;
      best = Math.min(best, dx * dx + dz * dz);
    }
    return best;
  };
  /** The squared distance from the point to the building's footprint. */
  const distance2 = (b: number, x: number, z: number): number => {
    let best = Infinity;
    for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]! && best > 0; p++) {
      const r0 = d.prismRing[p]!;
      const r1 = d.prismRing[p + 1]!;
      if (r1 <= r0) continue;
      if (inside(r0, x, z)) {
        let hole = false;
        for (let k = r0 + 1; k < r1 && !hole; k++) hole = inside(k, x, z);
        if (!hole) return 0;
      }
      for (let k = r0; k < r1; k++) best = Math.min(best, edge2(k, x, z));
    }
    return best;
  };

  const near = (x: number, z: number, r: number, any = false): number[] => {
    if (!(r >= 0)) return [];
    const out: number[] = [];
    const lo = tileAt(x - r, z - r);
    const hi = tileAt(x + r, z + r);
    const several = lo.tx !== hi.tx || lo.tz !== hi.tz;
    for (let tx = lo.tx; tx <= hi.tx; tx++) {
      for (let tz = lo.tz; tz <= hi.tz; tz++) {
        const list = tiles.get(tileKey(tx, tz));
        if (!list) continue;
        for (const b of list) {
          if (!any && !destructible[b]) continue;
          const k = b * 4;
          const dx = Math.max(0, bounds[k]! - x, x - bounds[k + 2]!);
          const dz = Math.max(0, bounds[k + 1]! - z, z - bounds[k + 3]!);
          if (dx * dx + dz * dz > r * r) continue;
          // (A building in several of the tiles looked at comes up once.)
          if (several && out.includes(b)) continue;
          if (distance2(b, x, z) <= r * r) out.push(b);
        }
      }
    }
    return several ? out.sort((p, q) => p - q) : out;
  };

  /** A building's base, kept once its ground's heights are in. */
  const baseY = (b: number): number => {
    let y = base[b]!;
    if (!Number.isNaN(y)) return y;
    y = miamiBaseY(d, b, field);
    if (!groundPending(field, bounds[b * 4]!, bounds[b * 4 + 2]!, bounds[b * 4 + 1]!, bounds[b * 4 + 3]!)) base[b] = y;
    return y;
  };

  const prisms = (b: number): PolyPrism[] => {
    if (d.ids[b] !== SAIL_ID) return blockoutPrisms(d, b);
    const outline = prismRings(d, d.buildingPrism[b]!)[0]!;
    // Retain the major setbacks on handover. Trim and railings leave with the intact facade.
    return sailSpans(outline, true).filter((s) => !s.finish || s.finish === 'canopy').map((s) => ({
      bottom: Math.max(0, s.from), top: s.top, rings: [s.ring],
    }));
  };
  return {
    count,
    ids: d.ids,
    destructible,
    bounds,
    baseY,
    top,
    near,
    distance: (b, x, z) => Math.sqrt(distance2(b, x, z)),
    prisms,
    fracture: (b, firstId) => polyFracture(prisms(b), { building: d.ids[b]!, firstId, baseY: baseY(b) }),
  };
}

export * from './poly-fracture';

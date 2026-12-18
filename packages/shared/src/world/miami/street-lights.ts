import { ferreLights } from './ferre-park';
import { createRng } from '../../rng';
import type { MiamiDeckIndex } from './deck-clear';
import { MIAMI_GROUND_DATUM } from './ground';
import type { MiamiBlockout } from './blockout';
import { MiamiFurnitureIndex, type MiamiCompassSide, type MiamiStreetFurnitureTable } from './furniture';
import { miamiToWorld } from './frame';
import { oceanDriveKerbOffset, oceanDriveWestClearance } from './ocean-drive-street';
import { tileAt, tileKey } from './grid';

/**
 * Real Miami's street lights (#1440, docs/MIAMI-ISLAND.md MI7): where every lamp post stands and what it is. One pure
 * placement (`miamiLampPoses`) over the street centrelines (assets/miami/streets.json), the street furniture table
 * (#1340: the 22 mapped OSM lamps and the per-street design sections) and the blockout (what is drawn as road, the
 * building footprints, the districts). tools/miami/src/street-lights.ts runs it offline into
 * assets/miami/street-lights.json (packet-local), which `pnpm assets` ships as the table `miami/lamps`; the client's
 * Miami view draws it and the server's Miami zone makes the posts solid from the same records. A test re-runs it and
 * compares, so the shipped lamps are always this function's output.
 *
 * The owner's word for this ticket: defaults are fine, it needn't be perfect. Dimensions are estimates
 * (docs/miami/approximations.md, "Street lights").
 */

/** Lamp types, in the table's enum order. */
export const MIAMI_LAMP_TYPES = ['deco-lantern', 'park-lantern', 'cobra', 'mast-twin', 'ped-pole', 'wall-lantern', 'string-lights', 'highway'] as const;
export type MiamiLampType = (typeof MIAMI_LAMP_TYPES)[number];

/** Night colours, in the table's enum order: 3000 K warm (South Beach, the islands), 4000 K neutral (Brickell, Downtown, highways), amber (Española Way). */
export const MIAMI_LAMP_TINTS = ['warm', 'neutral', 'amber'] as const;
export type MiamiLampTint = (typeof MIAMI_LAMP_TINTS)[number];
export const MIAMI_LAMP_TINT_COLOURS: Readonly<Record<MiamiLampTint, number>> = { warm: 0xffd7a8, neutral: 0xfff0dc, amber: 0xffc98a };

export interface MiamiLampTypeSpec {
  /** Height of the head's light (m above the ground). */
  readonly height: number;
  /** How far the head reaches out over the street from the post (m; 0 a post-top). */
  readonly arm: number;
  /** Default spacing along a street (m). */
  readonly spacing: number;
  /** The painted pool's radius (m; 0 none). */
  readonly pool: number;
  /** The post's collider radius (m; 0 none: a wall lantern or a string). */
  readonly radius: number;
  /** Post colour (sRGB hex). */
  readonly colour: number;
}

/** The ticket's table (#1440 acceptance 1). Estimates from the section text and photos; never scaled per instance. */
export const MIAMI_LAMP_SPECS: Readonly<Record<MiamiLampType, MiamiLampTypeSpec>> = {
  'deco-lantern': { height: 4.5, arm: 0, spacing: 18, pool: 6, radius: 0.15, colour: 0x1b1b1b },
  'park-lantern': { height: 3.6, arm: 0, spacing: 20, pool: 5, radius: 0.15, colour: 0x1b1b1b },
  cobra: { height: 9.1, arm: 2.4, spacing: 30, pool: 9, radius: 0.15, colour: 0x8c8f91 },
  'mast-twin': { height: 12, arm: 3, spacing: 35, pool: 11, radius: 0.25, colour: 0x2e2a26 },
  'ped-pole': { height: 4, arm: 0, spacing: 15, pool: 5, radius: 0.15, colour: 0x1b1b1b },
  'wall-lantern': { height: 3.2, arm: 0.35, spacing: 6, pool: 4, radius: 0, colour: 0x1b1b1b },
  'string-lights': { height: 5.5, arm: 0, spacing: 8, pool: 0, radius: 0, colour: 0x1b1b1b },
  highway: { height: 13.7, arm: 3, spacing: 45, pool: 0, radius: 0.25, colour: 0x8c8f91 },
};

/** Posts stand this far back from the carriageway's edge, on the sidewalk (m). */
export const MIAMI_LAMP_KERB_SETBACK = 0.6;
/** No default post within this of a junction mouth (m, beyond the crossing street's half width). */
export const MIAMI_LAMP_JUNCTION_CLEAR = 8;
/** Nor within this of a crosswalk's landing or a driveway's mouth (m). */
export const MIAMI_LAMP_CROSSWALK_CLEAR = 3;
/** Nor within this of a bus stop or shelter (m). */
export const MIAMI_LAMP_STOP_CLEAR = 4;
/** Nor within this of a mapped lamp (m). */
export const MIAMI_LAMP_MAPPED_CLEAR = 10;
/** Two default posts never closer than this (m): overlapping street items, dual carriageways. */
const DEDUPE = 5;
/** A post is never closer than this to a drawn carriageway's edge (m). */
const CARRIAGEWAY_MARGIN = 0.25;
/** A run of drawn street shorter than this gets no lamp (m): a sliver between a bridge and a junction. */
const MIN_RUN = 6;
/** Sampling step along a street (m). */
const STEP = 1;
/** A mapped street within this distance of the drawn centreline counts as drawn. */
const DRAWN_REACH = 0.6;

/** One lamp: a post (or a wall lantern, or a string of lights across the street). World metres. */
export interface MiamiLamp {
  x: number;
  z: number;
  /** Turn about +y: the arm (and a string's span) points along local -z, toward the street. */
  yaw: number;
  type: MiamiLampType;
  tint: MiamiLampTint;
  /** A string's length across the street (m); 0 for everything else. */
  span: number;
  /** One of the 22 OpenStreetMap lamps, at its mapped place. */
  mapped: boolean;
  /** The street it lights (streets.json id), or null for a mapped lamp tied to none. */
  streetId: string | null;
}

/** What miamiLampPoses reads of a streets.json item (world metres). */
export interface MiamiLampStreet {
  readonly id: string;
  readonly osm?: string | null;
  readonly class: string;
  readonly subclass?: string | null;
  readonly widthM: number;
  readonly paintedWidthM?: number;
  readonly points: readonly (readonly [number, number])[];
  /** [connector index, fraction along the line]. */
  readonly connectors?: readonly (readonly [number, number])[];
}

export interface MiamiLampInput {
  readonly streets: readonly MiamiLampStreet[];
  readonly furniture: MiamiStreetFurnitureTable;
  /** The decoded blockout: what is drawn as road, the footprints, the districts. */
  readonly blockout: MiamiBlockout;
  /** Points no placed post may stand on (world metres): the hero hotels and their sites (hero-solids.ts heroKeepOut). */
  readonly keepOut?: (x: number, z: number) => boolean;
  /**
   * The crossings' decks and ramps (deck-clear.ts): no post stands in one's embankment or fill, nor under one it would
   * reach the deck of (the decks carry their own cobra lamps, crossings-dress.ts).
   */
  readonly decks?: Pick<MiamiDeckIndex, 'clash'>;
  /** The ground's game y at (x, z) (what the client stands the posts on); the datum where missing. */
  readonly groundY?: (x: number, z: number) => number;
}

/** Which type a section (#1340 street-furniture.json `sections[].id`) lights its street with (the ticket's table). */
export const MIAMI_SECTION_LAMPS: Readonly<Record<string, MiamiLampType>> = {
  'streetscape-01': 'deco-lantern',
  'streetscape-02': 'park-lantern',
  'streetscape-03': 'cobra',
  'streetscape-04': 'mast-twin',
  'streetscape-05': 'wall-lantern',
  'streetscape-06': 'ped-pole',
  'streetscape-07': 'park-lantern',
  'streetscape-08': 'cobra',
  'streetscape-09': 'mast-twin',
  'streetscape-10': 'mast-twin',
  'streetscape-11': 'cobra',
  'streetscape-12': 'ped-pole',
  'streetscape-13': 'mast-twin',
  'streetscape-14': 'ped-pole',
  'streetscape-15': 'mast-twin',
};

/** Sections whose masts get a pedestrian pole between each pair (Brickell Avenue, South Miami Avenue). */
const PED_BETWEEN = new Set(['streetscape-09', 'streetscape-10']);

/** A street class's lamp type, or null where the class is unlit. */
export function classLampType(cls: string, subclass?: string | null): MiamiLampType | null {
  switch (cls) {
    case 'motorway':
    case 'trunk':
      return 'highway';
    case 'primary':
      return 'mast-twin';
    case 'secondary':
    case 'tertiary':
    case 'residential':
    case 'unclassified':
    case 'unknown':
      return 'cobra';
    case 'service':
      // Driveways are a building's own; lots and alleys get the default cobra.
      return subclass === 'driveway' ? null : 'cobra';
    case 'living_street':
    case 'pedestrian':
      return 'ped-pole';
    default:
      return null;
  }
}

/** The classes cars drive (AUD-13: each of these longer than 40 m gets a lamp). */
export const MIAMI_DRIVABLE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'unknown', 'service', 'living_street']);

type Layout = 'opposite' | 'staggered' | 'one';

function layoutOf(cls: string, type: MiamiLampType): Layout {
  if (type === 'wall-lantern') return 'opposite';
  if (cls === 'primary' || cls === 'trunk') return 'opposite';
  if (cls === 'secondary' || cls === 'tertiary') return 'staggered';
  if (cls === 'pedestrian') return 'staggered';
  return 'one';
}

/** A 32-bit FNV-1a of a street id (the street's seed). */
export function lampSeed(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** A uniform grid of segments or points, for nearest-distance queries. */
/** A post never stands this far (m) inside a crossing's road edge, even where the ramp is down on the (LiDAR) ground. */
export const LAMP_ON_ROAD = -0.5;

export class SegGrid {
  private readonly cells = new Map<number, number[]>();
  /** Segments: x0 z0 x1 z1 halfWidth. */
  readonly segs: number[] = [];
  constructor(private readonly size: number) {}
  private key(cx: number, cz: number): number {
    return cx * 1e6 + cz;
  }
  add(x0: number, z0: number, x1: number, z1: number, half: number, pad: number): void {
    const i = this.segs.length / 5;
    this.segs.push(x0, z0, x1, z1, half);
    const s = this.size;
    for (let cx = Math.floor((Math.min(x0, x1) - pad) / s); cx <= Math.floor((Math.max(x0, x1) + pad) / s); cx++) {
      for (let cz = Math.floor((Math.min(z0, z1) - pad) / s); cz <= Math.floor((Math.max(z0, z1) + pad) / s); cz++) {
        const k = this.key(cx, cz);
        const list = this.cells.get(k);
        if (list) list.push(i);
        else this.cells.set(k, [i]);
      }
    }
  }
  near(x: number, z: number): readonly number[] {
    return this.cells.get(this.key(Math.floor(x / this.size), Math.floor(z / this.size))) ?? [];
  }
  /** Distance from (x, z) to segment i, less its half width. */
  clearance(i: number, x: number, z: number): number {
    const s = this.segs;
    return segDistance(x, z, s[i * 5]!, s[i * 5 + 1]!, s[i * 5 + 2]!, s[i * 5 + 3]!) - s[i * 5 + 4]!;
  }
}

/** On the north bank the paving bends inland of the original fixture rows.
 * Keep placing along the source frontage, except where it crossed the CUSP
 * edge. The new 1.6 m walk through that gap has no room for posts or palms. */
export function riverwalkFixtureRow(street: MiamiLampStreet, x: number, reach: number): boolean | undefined {
  if (street.osm !== 'w387368664') return undefined;
  if (x < miamiToWorld(-5931.12, 507.01).x || x > miamiToWorld(-5700.69, 516.28).x) return undefined;
  return x < miamiToWorld(-5812.4, 530.8).x + reach || x > miamiToWorld(-5765, 531.4).x - reach;
}

/** Minimum clear half-width through the park (#1446). The narrow sand tracks have walkable shoulders.
 * Include the crossing legs and the long tracks that continue beyond streetscape-07. Offline placement only. */
export function lummusPassages(streets: readonly MiamiLampStreet[]): SegGrid {
  const grid = new SegGrid(16);
  const nw = miamiToWorld(0, -1360), se = miamiToWorld(530, 15);
  for (const s of streets) {
    if (s.class !== 'path' && s.class !== 'footway' && s.class !== 'pedestrian') continue;
    const half = Math.max(1.5, s.widthM / 2);
    for (let i = 1; i < s.points.length; i++) {
      const [x, z] = s.points[i - 1]!, [u, v] = s.points[i]!;
      if (Math.max(x, u) < nw.x || Math.min(x, u) > se.x || Math.max(z, v) < nw.z || Math.min(z, v) > se.z) continue;
      grid.add(x, z, u, v, half, half + 12);
    }
  }
  return grid;
}

/** The pinch between the asphalt and 801 Brickell narrows to 1.5 m.
 * Keep posts, palms and loose furniture out of the full-length passage.
 * The rest of this OSM way circles several blocks east of the avenue. */
function brickellFrontage(grid: SegGrid) {
  const a = miamiToWorld(-5877.36, 997.36), b = miamiToWorld(-5893.78, 1067.12);
  grid.add(a.x, a.z, b.x, b.z, 0.7, 2);
  const exit = miamiToWorld(-5893.71, 1074);
  grid.add(b.x, b.z, exit.x, exit.z, 0.7, 2);
}

// Short, complete crossing records. Keep their landing segments too.
// The longer w856861639 needs a separate cut before Brickell Key Drive.
const brickellCrossings = new Set([
  'a4c3337a-5cec-4984-a3b1-315b26738dc4', // SE 12th east
  'efc82537-9436-4c86-ac6d-67f606b94e69', // Terrace and slip lane
  '988edc27-fd20-4019-a572-811cce6e66e4', // South landing at the split
  '8b548a1b-5aed-4f82-8350-5930a9f787e6', // SE 13th east
  'bfe1436a-e1b7-4260-aaa5-6c50912812f1', // SE 14th south
]);

/** Reserve at least a 1.2 m lane through the Brickell walks and landings. */
export function brickellWalkClearance(streets: readonly MiamiLampStreet[]): (x: number, z: number) => number {
  const grid = new SegGrid(16);
  brickellFrontage(grid);
  // Keep the former mast site and its approach clear too. Otherwise the
  // newly vacant station attracts a palm on the original walking line.
  const west = miamiToWorld(-5936.24, 1127.36);
  grid.add(west.x + 1.08, west.z - 5, west.x - 1.08, west.z + 5, 0.65, 2);
  // East curb approaches. At SE 11th the crossing is part of a 50-point
  // loop. At SE 12th and the Terrace people also walk straight between
  // the two sidewalks, just east of the mapped doglegs.
  const approach = (x: number, z: number, u: number, v: number) => {
    const a = miamiToWorld(x, z), b = miamiToWorld(u, v);
    grid.add(a.x, a.z, b.x, b.z, 0.8, 2);
  };
  approach(-5957.2, 1340.3, -5955.33, 1331.21);
  approach(-5955.59, 1340, -5953.4, 1331);
  approach(-5970.61, 1404.55, -5974.72, 1422.92);
  approach(-5983.92, 1465.15, -5990.03, 1489.6);
  approach(-6000.51, 1531.03, -6002.95, 1533.31);
  // The east turn between SE 12th Street and SE 12th Terrace.
  approach(-5982.05, 1455.29, -5983.92, 1465.15);
  const north = miamiToWorld(-5819.6, 736.18), south = miamiToWorld(-5868.21, 968.68);
  for (const s of streets) {
    const landing = brickellCrossings.has(s.id);
    if (!landing && s.osm !== 'w856861633' && s.osm !== 'w856861639') continue;
    for (let i = 1; i < s.points.length; i++) {
      const [x, z] = s.points[i - 1]!, [u, v] = s.points[i]!;
      if (s.osm === 'w856861639' && (Math.min(z, v) < north.z || Math.max(z, v) > south.z)) continue;
      grid.add(x, z, u, v, landing ? 0.8 : 0.6, 2);
    }
  }
  return (x, z) => {
    let least = Infinity;
    for (const i of grid.near(x, z)) least = Math.min(least, grid.clearance(i, x, z));
    return least;
  };
}

export const NORTH_BEACHWALK_OSM = 'w150750994';

/**
 * The South Beach Boardwalk from 14th Place to 17th, continuing beyond the Lummus design
 * section. Keep a 3 m walking strip down its 6 m paving and through each crossing, including
 * the shoulders of the narrower sand paths. Discover just the legs that touch this way
 * (the mapped joins differ by up to 7 cm), without following them onto hotel grounds.
 */
export function northBeachwalkClearance(streets: readonly MiamiLampStreet[]): (x: number, z: number) => number {
  const walk = streets.find(s => s.osm === NORTH_BEACHWALK_OSM);
  if (!walk) return () => Infinity;
  const grid = new SegGrid(16);
  const half = 1.5;
  const add = (s: MiamiLampStreet) => {
    for (let i = 1; i < s.points.length; i++) {
      const [x, z] = s.points[i - 1]!, [u, v] = s.points[i]!;
      grid.add(x, z, u, v, half, half + 12);
    }
  };
  add(walk);
  // Collect before adding, so a branch of a branch never depends on the street order.
  const legs = streets.filter(s =>
    (s.class === 'path' || s.class === 'footway' || s.class === 'cycleway') &&
    s.points.some(([x, z]) => grid.near(x, z).some(i => grid.clearance(i, x, z) + half < 0.15)));
  for (const s of legs) add(s);
  return (x, z) => {
    let least = Infinity;
    for (const i of grid.near(x, z)) least = Math.min(least, grid.clearance(i, x, z));
    return least;
  };
}

export class PointGrid {
  private readonly cells = new Map<number, number[]>();
  readonly xz: number[] = [];
  constructor(private readonly size: number) {}
  private key(cx: number, cz: number): number {
    return cx * 1e6 + cz;
  }
  add(x: number, z: number): void {
    const i = this.xz.length / 2;
    this.xz.push(x, z);
    const k = this.key(Math.floor(x / this.size), Math.floor(z / this.size));
    const list = this.cells.get(k);
    if (list) list.push(i);
    else this.cells.set(k, [i]);
  }
  /** Whether any point lies within r (r at most the grid's size). */
  any(x: number, z: number, r: number): boolean {
    const cx = Math.floor(x / this.size);
    const cz = Math.floor(z / this.size);
    const r2 = r * r;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        for (const p of this.cells.get(this.key(i, j)) ?? []) {
          const dx = this.xz[p * 2]! - x;
          const dz = this.xz[p * 2 + 1]! - z;
          if (dx * dx + dz * dz < r2) return true;
        }
      }
    }
    return false;
  }
}

export function segDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Whether (x, z) is inside a ring of xz pairs from `start` to `end` (vertices) in a flat array. */
export function insideRing(xz: Float64Array, start: number, end: number, x: number, z: number): boolean {
  let inside = false;
  for (let i = start, j = end - 1; i < end; j = i++) {
    const xi = xz[i * 2]!;
    const zi = xz[i * 2 + 1]!;
    const xj = xz[j * 2]!;
    const zj = xz[j * 2 + 1]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const FOOT_CELL = 32;

/** The blockout's ground-standing footprints (each prism's outline), by 32 m cell of their box. */
export class Footprints {
  private readonly cells = new Map<number, number[]>();
  constructor(private readonly d: MiamiBlockout) {
    const s = FOOT_CELL;
    for (let p = 0; p < d.prismBottom.length; p++) {
      if (d.prismBottom[p]! > 0) continue;
      const r = d.prismRing[p]!;
      const a = d.ringStart[r]!;
      const b = d.ringStart[r + 1]!;
      let [w, e, n, so] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let v = a; v < b; v++) {
        w = Math.min(w, d.xz[v * 2]!);
        e = Math.max(e, d.xz[v * 2]!);
        n = Math.min(n, d.xz[v * 2 + 1]!);
        so = Math.max(so, d.xz[v * 2 + 1]!);
      }
      for (let cx = Math.floor(w / s); cx <= Math.floor(e / s); cx++) {
        for (let cz = Math.floor(n / s); cz <= Math.floor(so / s); cz++) {
          const k = cx * 1e6 + cz;
          const list = this.cells.get(k);
          if (list) list.push(r);
          else this.cells.set(k, [r]);
        }
      }
    }
  }
  inside(x: number, z: number): boolean {
    const k = Math.floor(x / FOOT_CELL) * 1e6 + Math.floor(z / FOOT_CELL);
    const d = this.d;
    for (const r of this.cells.get(k) ?? []) if (insideRing(d.xz, d.ringStart[r]!, d.ringStart[r + 1]!, x, z)) return true;
    return false;
  }
}

/** A polyline measured along its length. */
export class Line {
  readonly cum: number[] = [0];
  constructor(readonly pts: readonly (readonly [number, number])[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
  }
  get length(): number {
    return this.cum[this.cum.length - 1]!;
  }
  /** Point and unit direction at arc length s. */
  at(s: number): { x: number; z: number; dx: number; dz: number } {
    const n = this.pts.length;
    let i = 1;
    while (i < n - 1 && this.cum[i]! < s) i++;
    const a = this.pts[i - 1]!;
    const b = this.pts[i]!;
    const seg = this.cum[i]! - this.cum[i - 1]!;
    const t = seg > 0 ? Math.max(0, Math.min(1, (s - this.cum[i - 1]!) / seg)) : 0;
    const dx = seg > 0 ? (b[0] - a[0]) / seg : 1;
    const dz = seg > 0 ? (b[1] - a[1]) / seg : 0;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, dx, dz };
  }
}

/** The compass side a normal (nx, nz) points to (x east, z south). */
export function compassOf(nx: number, nz: number): MiamiCompassSide {
  if (Math.abs(nx) >= Math.abs(nz)) return nx > 0 ? 'east' : 'west';
  return nz > 0 ? 'south' : 'north';
}

/** The yaw that points a lamp's local -z along (ax, az). */
export const lampYaw = (ax: number, az: number): number => Math.atan2(-ax, -az);

/** The district tint of a world point: Brickell, Downtown and the crossings neutral, South Beach and the islands warm. */
export function tintAt(d: MiamiBlockout, x: number, z: number): MiamiLampTint {
  const t = tileAt(x, z);
  const k = d.tileDistrict.get(tileKey(t.tx, t.tz));
  const id = k === undefined ? null : d.districts[k]?.id;
  if (id === 'brickell' || id === 'downtown') return 'neutral';
  if (id === 'south-beach' || id === 'islands') return 'warm';
  // A tile with no building: west of Biscayne Bay's middle is the mainland.
  return x < miamiToWorld(-3000, 0).x ? 'neutral' : 'warm';
}

/** Priority of a class when lamps of two streets would stand on one spot (the bigger street's win). */
const CLASS_ORDER = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'pedestrian', 'residential', 'unclassified', 'unknown', 'living_street', 'service', 'footway', 'cycleway', 'path'];
const rank = (cls: string): number => {
  const i = CLASS_ORDER.indexOf(cls);
  return i < 0 ? CLASS_ORDER.length : i;
};

/**
 * Every Miami street light (world metres), in a stable order: the mapped lamps first, then street by street (bigger
 * classes first, then by id). Deterministic: no Math.random, no clock.
 */
export function miamiLampPoses(input: MiamiLampInput): MiamiLamp[] {
  const { blockout: d, furniture } = input;
  const index = new MiamiFurnitureIndex(furniture);
  const passages = lummusPassages(input.streets);
  const northClear = northBeachwalkClearance(input.streets);
  const frontage = new SegGrid(16);
  brickellFrontage(frontage);
  const beachNorth = miamiToWorld(0, -1345).z;
  const fifthStreet = miamiToWorld(0, 0).z;
  const fifthWalk = input.streets.find(s => s.osm === 'w1055757597')?.points.slice(-2);
  const sectionStreets = new Set<string>();
  for (const s of furniture.sections) for (const id of s.streetIds) sectionStreets.add(id);

  // What is drawn: asphalt (carriageways) and paving (malls, walks), 16 m cells.
  const drawn = new SegGrid(16);
  const asphalt = new SegGrid(16);
  // Follow the drawn Chopin Plaza path, including its detour around the
  // hotel. Narrower service lanes otherwise put the posts on the walk.
  const chopin = input.streets.find(s => s.osm === 'w1225121659')?.points[0];
  for (let i = 0; i < d.streetKind.length; i++) {
    const half = d.streetWidth[i]! / 2;
    const start = d.streetStart[i]! * 2;
    const plaza = chopin && d.streetKind[i] === 1 &&
      Math.hypot(d.streetXz[start]! - chopin[0], d.streetXz[start + 1]! - chopin[1]) < 0.08;
    for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) {
      const [x0, z0, x1, z1] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!];
      drawn.add(x0, z0, x1, z1, 0, 1);
      if (d.streetKind[i] === 0) asphalt.add(x0, z0, x1, z1, half, half + 1);
      if (plaza) frontage.add(x0, z0, x1, z1, half + 0.5, half + 1);
    }
  }
  const onDrawn = (x: number, z: number): boolean => {
    for (const i of drawn.near(x, z)) if (drawn.clearance(i, x, z) < DRAWN_REACH) return true;
    return false;
  };
  const aprons = new PointGrid(8);
  for (let i = 0; i < d.apronXz.length; i += 2) aprons.add(d.apronXz[i]!, d.apronXz[i + 1]!);
  const inCarriageway = (x: number, z: number): boolean => {
    if (aprons.any(x, z, 4.51)) return true;
    for (const i of asphalt.near(x, z)) if (asphalt.clearance(i, x, z) < CARRIAGEWAY_MARGIN) return true;
    // Ocean Drive's west side is carriageway out to its real kerb (ocean-drive-street.ts), past the mapped road.
    return oceanDriveWestClearance(x, z) < CARRIAGEWAY_MARGIN;
  };
  const footprints = new Footprints(d);

  // Junctions: connectors where three or more arms of drivable streets meet; each keeps its widest arm.
  const arms = new Map<number, { n: number; x: number; z: number; w: number }>();
  const lines = new Map<string, Line>();
  for (const s of input.streets) {
    if (s.points.length < 2) continue;
    const line = new Line(s.points);
    lines.set(s.id, line);
    if (!MIAMI_DRIVABLE.has(s.class) || s.subclass === 'driveway') continue;
    for (const [c, t] of s.connectors ?? []) {
      const p = line.at(t * line.length);
      const j = arms.get(c) ?? { n: 0, x: p.x, z: p.z, w: 0 };
      j.n += t <= 1e-6 || t >= 1 - 1e-6 ? 1 : 2;
      j.w = Math.max(j.w, s.widthM, s.paintedWidthM ?? 0);
      arms.set(c, j);
    }
  }
  const junctions: { x: number; z: number; r: number }[] = [];
  for (const j of arms.values()) if (j.n >= 3) junctions.push({ x: j.x, z: j.z, r: MIAMI_LAMP_JUNCTION_CLEAR + j.w / 2 });
  const junctionGrid = new SegGrid(32);
  for (const j of junctions) junctionGrid.add(j.x, j.z, j.x, j.z, j.r, j.r);
  const nearJunction = (x: number, z: number): boolean => {
    for (const i of junctionGrid.near(x, z)) if (junctionGrid.clearance(i, x, z) < 0) return true;
    return false;
  };

  // Crosswalk landings and driveway mouths (their ends), bus stops and shelters, mapped lamps.
  const landings = new PointGrid(8);
  for (const s of input.streets) {
    if (s.points.length < 2) continue;
    if (s.subclass === 'crosswalk' || s.subclass === 'driveway') {
      const a = s.points[0]!;
      const b = s.points[s.points.length - 1]!;
      landings.add(a[0], a[1]);
      landings.add(b[0], b[1]);
    }
  }
  const stops = new PointGrid(8);
  const mappedGrid = new PointGrid(16);
  const out: MiamiLamp[] = [];
  const placed = new PointGrid(8);
  const byId = new Map(input.streets.map((s) => [s.id, s] as const));

  for (const p of furniture.points) {
    const w = miamiToWorld(p.x, p.z);
    if (p.kind !== 'street-lamp') {
      stops.add(w.x, w.z);
      continue;
    }
    const street = p.streetId ? byId.get(p.streetId) : undefined;
    const line = street ? lines.get(street.id) : undefined;
    // Faces its street: the nearest point of its centreline (or straight north with none).
    let yaw = 0;
    let type: MiamiLampType = 'cobra';
    if (street && line) {
      let best = Infinity;
      let ax = 0;
      let az = -1;
      for (let s = 0; s <= line.length; s += 0.5) {
        const q = line.at(s);
        const dd = Math.hypot(q.x - w.x, q.z - w.z);
        if (dd < best) {
          best = dd;
          ax = q.x - w.x;
          az = q.z - w.z;
        }
      }
      const l = Math.hypot(ax, az) || 1;
      yaw = lampYaw(ax / l, az / l);
      const f = index.furnitureFor(street, compassOf(-ax, -az));
      type = (f.source === 'section' ? MIAMI_SECTION_LAMPS[f.section.id] : classLampType(street.class, street.subclass)) ?? 'cobra';
      if (type === 'wall-lantern' || type === 'string-lights' || type === 'highway') type = 'cobra';
    }
    out.push({ x: w.x, z: w.z, yaw, type, tint: tintAt(d, w.x, w.z), span: 0, mapped: true, streetId: p.streetId });
    mappedGrid.add(w.x, w.z);
    placed.add(w.x, w.z);
  }

  const streets = input.streets
    .filter((s) => s.points.length >= 2)
    .slice()
    .sort((a, b) => rank(a.class) - rank(b.class) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  for (const s of streets) {
    const line = lines.get(s.id)!;
    const inSection = sectionStreets.has(s.id);
    const classType = classLampType(s.class, s.subclass);
    // Footways, paths and cycleways are lit only where a section names them (the Riverwalk, the Baywalk, the Beachwalk).
    if (!inSection && !classType) continue;
    if (!inSection && (s.class === 'footway' || s.class === 'path' || s.class === 'cycleway')) continue;
    const rng = createRng(lampSeed(s.id));
    const half = s.widthM / 2;
    const paved = !MIAMI_DRIVABLE.has(s.class) || s.class === 'living_street';

    // Runs of the line that are drawn (on land, not a bridge or a tunnel) and clear of junctions.
    const runs: [number, number][] = [];
    let start = -1;
    const L = line.length;
    for (let t = 0; t <= L + 1e-9; t += STEP) {
      const q = line.at(Math.min(t, L));
      const drawnHere = riverwalkFixtureRow(s, q.x, DRAWN_REACH) ?? onDrawn(q.x, q.z);
      const ok = drawnHere && (paved || !nearJunction(q.x, q.z));
      if (ok && start < 0) start = t;
      if ((!ok || t + STEP > L + 1e-9) && start >= 0) {
        const end = ok ? Math.min(t, L) : t - STEP;
        if (end - start >= MIN_RUN) runs.push([start, end]);
        start = -1;
      }
    }
    if (!runs.length) continue;

    // Each side's recipe: the section for that compass side, else the class default.
    const mid = line.at(L / 2);
    const startPt = line.pts[0]!;
    const endPt = line.pts[line.pts.length - 1]!;
    let dx = endPt[0] - startPt[0];
    let dz = endPt[1] - startPt[1];
    const dl = Math.hypot(dx, dz);
    if (dl > 1e-6) {
      dx /= dl;
      dz /= dl;
    } else {
      dx = mid.dx;
      dz = mid.dz;
    }
    const sides: { sign: 1 | -1; type: MiamiLampType; section: string | null }[] = [];
    for (const sign of [1, -1] as const) {
      // Side +1 is the normal (-dz, dx).
      const f = index.furnitureFor(s, compassOf(-dz * sign, dx * sign));
      if (f.source === 'section') {
        if (f.section.side !== null && f.section.side !== compassOf(-dz * sign, dx * sign)) continue;
        const t = MIAMI_SECTION_LAMPS[f.section.id];
        if (t) sides.push({ sign, type: t, section: f.section.id });
      } else if (classType) sides.push({ sign, type: classType, section: null });
    }
    if (!sides.length) continue;
    const layout = layoutOf(s.class, sides[0]!.type);
    // One side only: alternating by street (block), seeded by its id.
    const lit = layout === 'one' && sides.length === 2 ? [sides[rng.int(0, 2)]!] : sides;
    const sectionOf = (id: string | null) => (id ? furniture.sections.find((x) => x.id === id) ?? null : null);

    let placedFor = 0;
    lit.forEach((side, k) => {
      const spec = MIAMI_LAMP_SPECS[side.type];
      const spacing = (() => {
        const sec = sectionOf(side.section);
        return sec?.lampSpacingM ? (sec.lampSpacingM[0] + sec.lampSpacingM[1]) / 2 : spec.spacing;
      })();
      // How far from the centreline: on the sidewalk past the kerb; on a mall or a walk, just inside its edge; a wall
      // lantern on the facade past the sidewalk.
      const sec = sectionOf(side.section);
      const walk = sec?.sidewalkWidthM ? (sec.sidewalkWidthM[0] + sec.sidewalkWidthM[1]) / 2 : 3;
      const offset = side.type === 'wall-lantern' ? half + walk : paved ? Math.max(0, half - 0.8) : half + MIAMI_LAMP_KERB_SETBACK;
      const stagger = layout === 'staggered' && k === 1 ? spacing / 2 : 0;
      for (const [a, b] of runs) {
        const len = b - a;
        // Evenly spaced and centred in the run, so its ends (the junctions) get a lamp within half a spacing of their
        // clearance; a run shorter than a spacing gets one in its middle.
        const stations: number[] = [];
        // Ocean Drive's park lanterns sit on the narrow separator. A half-pitch stagger
        // dropped the last lamp on every block, leaving up to 64 m dark at crossings.
        // Anchor both ends of the junction-clear run, fitting whole intervals near 20 m.
        const parkEdge = side.section === 'streetscape-02';
        const intervals = parkEdge ? Math.min(Math.round(len / spacing), Math.floor(len / (0.8 * spacing))) : Math.floor(len / spacing);
        const pitch = parkEdge && intervals ? Math.min(len / intervals, spacing * 1.2) : spacing;
        const first = a + (len - intervals * pitch) / 2 + (parkEdge ? 0 : stagger);
        for (let i = 0; i <= intervals; i++) {
          const t = first + i * pitch;
          if (t >= a - 1e-6 && t <= b + 1e-6) stations.push(t);
        }
        if (!stations.length) stations.push(a + len / 2);
        const extra: { t: number; type: MiamiLampType }[] = stations.map((t) => ({ t, type: side.type }));
        if (side.section && PED_BETWEEN.has(side.section)) for (let i = 0; i + 1 < stations.length; i++) extra.push({ t: (stations[i]! + stations[i + 1]!) / 2, type: 'ped-pole' });
        for (const { t, type } of extra) tryPlace(t, type, side.sign, offset, side.type, side.section);
      }
    });
    // A street none of whose stations could take a post (a stop, a crosswalk, a footprint or a bigger street's lamp on
    // each): the first free spot from its middle out, either side, so every street is lit (AUD-13).
    if (!placedFor && MIAMI_DRIVABLE.has(s.class) && lit.length) {
      const side = lit[0]!;
      const offset = paved ? Math.max(0, half - 0.8) : half + MIAMI_LAMP_KERB_SETBACK;
      const [a, b] = runs.reduce((best, r) => (r[1] - r[0] > best[1] - best[0] ? r : best));
      const m = (a + b) / 2;
      for (let k = 0; k <= (b - a) / 2 && !placedFor; k += 2) {
        for (const t of k ? [m - k, m + k] : [m]) for (const sign of [side.sign, side.sign === 1 ? -1 : 1] as const) if (!placedFor) tryPlace(t, side.type, sign, offset, side.type);
      }
    }
    function tryPlace(t: number, type: MiamiLampType, sign: 1 | -1, offset: number, sideType: MiamiLampType, section?: string | null): void {
      let q = line.at(t);
      // The west mast south of SE 8th stood in the mapped walk. Move it
      // behind the paving, keeping the same station and arm direction.
      if (s.osm === 'w190557126' && sign === 1 && type === 'mast-twin') {
        const mast = miamiToWorld(-5936.24, 1127.36);
        if (Math.hypot(q.x - q.dz * offset - mast.x, q.z + q.dx * offset - mast.z) < 0.1) offset = half + 4.6;
      }
      // Move the northbound mast south along the same kerb so the
      // landing of w1056713131 is clear all the way to the east walk.
      if (s.id === 'f95053bc-7fbb-4722-9403-766e98d52418' && type === 'mast-twin') {
        const landing = miamiToWorld(-5993.53, 1491.46);
        // Both kerbs shifted with the graph width. Keep either mast back from the mapped walk.
        const walk = input.streets.find((way) => way.osm === 'w1056713131');
        const x = q.x - q.dz * offset * sign, z = q.z + q.dx * offset * sign;
        if (Math.hypot(x - landing.x, z - landing.z) < 0.1 ||
            walk?.points.some((p, i) => i && segDistance(x, z, ...walk.points[i-1]!, ...p) < 1)) q = line.at(t - 2.5);
      }
      // At the bend into 5th the last leg of the hotel footway crosses the park kerb.
      // With the parking band included, the separator pinches out at this
      // bend. Light the landing from the park side of the cycleway.
      if (section === 'streetscape-02' && fifthWalk?.length === 2) {
        const x = q.x - q.dz * sign * offset, z = q.z + q.dx * sign * offset;
        if (segDistance(x, z, ...fifthWalk[0]!, ...fifthWalk[1]!) < 3) {
          const [ex, ez] = fifthWalk[1]!;
          q = { ...q, x: ex - 3, z: ez - 2.5 };
          offset = 0;
        }
      }
      // The southeast door of the 6th Street restroom (w255394301) opens onto this straight
      // section of the Beachwalk. Keep a post beside the approach, clear of its 3 m walking strip.
      if (s.osm === 'w293376001' && type === 'park-lantern') {
        const door = miamiToWorld(61.98, -83.06);
        const along = (q.x - door.x) * q.dx + (q.z - door.z) * q.dz;
        if (Math.hypot(q.x - door.x, q.z - door.z) < 8 && Math.abs(along) < 1.5 + MIAMI_LAMP_SPECS[type].radius) {
          q = line.at(t + 2 - along);
        }
      }
      // Low bollards light the dune tracks. Keep tall lanterns beside the promenade. Apply this
      // per station because the same OSM way continues south of 5th into South Pointe.
      const beachwalk = section === 'streetscape-07' && q.z >= beachNorth && q.z <= fifthStreet;
      if (beachwalk && s.class === 'path') return;
      if (beachwalk) offset = Math.max(half, 1.5) + 0.45;
      const nx = -q.dz * sign;
      const nz = q.dx * sign;
      // (Ocean Drive's hotel side: back from its real kerb, not the mapped road's edge.)
      const kerb = type === 'wall-lantern' || paved ? null : oceanDriveKerbOffset(s.id, q.x, q.z, nx, nz);
      const off = kerb !== null ? kerb + MIAMI_LAMP_KERB_SETBACK : offset;
      const x = q.x + nx * off;
      const z = q.z + nz * off;
      if (beachwalk && passages.near(x, z).some((i) => passages.clearance(i, x, z) < 0.25)) return;
      if (frontage.near(x, z).some(i => frontage.clearance(i, x, z) < MIAMI_LAMP_SPECS[type].radius)) return;
      if (paved && northClear(x, z) < MIAMI_LAMP_SPECS[type].radius + 0.1) return;
      if (mappedGrid.any(x, z, MIAMI_LAMP_MAPPED_CLEAR)) return;
      if (MIAMI_LAMP_SPECS[type].radius > 0 && placed.any(x, z, DEDUPE)) return;
      if (stops.any(x, z, MIAMI_LAMP_STOP_CLEAR)) return;
      if (landings.any(x, z, MIAMI_LAMP_CROSSWALK_CLEAR)) return;
      if (inCarriageway(x, z)) return;
      if (type !== 'wall-lantern' && footprints.inside(x, z)) return;
      if (input.keepOut?.(x, z)) return;
      out.push({ x, z, yaw: lampYaw(-nx, -nz), type, tint: sideType === 'wall-lantern' ? 'amber' : sideType === 'highway' ? 'neutral' : tintAt(d, x, z), span: 0, mapped: false, streetId: s.id });
      placed.add(x, z);
      placedFor++;
    }

    // Española Way: strings of lights across the street every STRING spacing, at the facades' height.
    if (lit.some((x) => x.type === 'wall-lantern')) {
      const sec = sectionOf(lit[0]!.section);
      const walk = sec?.sidewalkWidthM ? (sec.sidewalkWidthM[0] + sec.sidewalkWidthM[1]) / 2 : 3;
      const spacing = MIAMI_LAMP_SPECS['string-lights'].spacing;
      for (const [a, b] of runs) {
        const n = Math.floor((b - a) / spacing) + 1;
        const first = a + (b - a - (n - 1) * spacing) / 2;
        for (let i = 0; i < n; i++) {
          const q = line.at(first + i * spacing);
          out.push({ x: q.x, z: q.z, yaw: lampYaw(-q.dz, q.dx), type: 'string-lights', tint: 'amber', span: 2 * (half + walk), mapped: false, streetId: s.id });
        }
      }
    }
  }
  // Ferré Park (#1475). Preserve the ordinary street pass, including both
  // museum approaches. Add only the missing walk and waterfront lamps.
  if (input.blockout.ids.includes('dt-w1381279639')) ferreLights((x, z, yaw) => {
    if (mappedGrid.any(x, z, MIAMI_LAMP_MAPPED_CLEAR) || placed.any(x, z, 11)) return;
    if (landings.any(x, z, MIAMI_LAMP_CROSSWALK_CLEAR) || stops.any(x, z, MIAMI_LAMP_STOP_CLEAR)) return;
    if (footprints.inside(x, z) || inCarriageway(x, z) || input.keepOut?.(x, z)) return;
    out.push({ x, z, yaw, type: 'park-lantern', tint: 'warm', span: 0, mapped: false, streetId: null });
    placed.add(x, z);
  });

  // Off the crossings' decks and ramps (deck-clear.ts), last so every rule above places what it did.
  const decks = input.decks;
  if (!decks) return out;
  const groundY = input.groundY ?? (() => MIAMI_GROUND_DATUM);
  return out.filter((l) => !decks.clash(l.x, l.z, MIAMI_LAMP_SPECS[l.type].height, groundY(l.x, l.z), 0, MIAMI_LAMP_SPECS[l.type].arm, LAMP_ON_ROAD));
}

/** Lamps in a 64 m cell (grid.ts), by cell key: what a cell draws and makes solid. */
export function lampsByTile(lamps: readonly { x: number; z: number }[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  lamps.forEach((l, i) => {
    const t = tileAt(l.x, l.z);
    const k = tileKey(t.tx, t.tz);
    const list = out.get(k);
    if (list) list.push(i);
    else out.set(k, [i]);
  });
  return out;
}

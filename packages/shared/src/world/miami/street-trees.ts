import { treeRoot } from './tree-root';
import { FERRE_CROSSING, FERRE_RAIL, FERRE_WALKS, ferrePalm, ferreLawn } from './ferre-park';
import { createRng } from '../../rng';
import type { MiamiBlockout } from './blockout';
import { MiamiFurnitureIndex, type MiamiStreetFurnitureTable } from './furniture';
import { miamiToWorld } from './frame';
import { MIAMI_CELL, miamiCellKey, miamiCellOf, tileAt, tileKey, tileOf } from './grid';
import { brickellWalkClearance, compassOf, Footprints, lampSeed, Line, lummusPassages, MIAMI_DRIVABLE, MIAMI_LAMP_KERB_SETBACK, northBeachwalkClearance, PointGrid, riverwalkFixtureRow, SegGrid, type MiamiLampStreet } from './street-lights';
import type { MiamiDeckIndex } from './deck-clear';
import { MIAMI_GROUND_DATUM } from './ground';
import { OCEAN_DRIVE_SECTION, oceanDriveKerbOffset, oceanDriveWestClearance } from './ocean-drive-street';

/**
 * Real Miami's street trees and palms (#1445, docs/MIAMI-ISLAND.md MI7): where every tree stands, what species it reads
 * as, how tall it is. One pure placement (`miamiTreePoses`) over the OpenStreetMap tree points and planted areas
 * (assets/miami/landuse.json), the street centrelines and the street furniture table (#1340: each design section's
 * palm species and spacing, class defaults elsewhere), the vegetation-density hint (#1336) and the blockout (what is
 * drawn as road, the footprints). tools/miami/src/street-trees.ts runs it offline into assets/miami/street-trees.json
 * (packet-local), which `pnpm assets` ships as the table `miami/trees`; the client draws it with the existing palm and
 * oak models and the server makes the trunks by the carriageways solid. A test re-runs it and compares.
 *
 * Every species is an existing model scaled per instance (CLAUDE.md rule 1, owner rule 2026-12-11): the coconut and the
 * royal palm are `marina-palm`, the live oak and the ornamental tree `hammock-oak`, the sea grape `scrub-near`. The
 * stand-ins, heights, spacings and density maxima are estimates (docs/miami/approximations.md, "Street trees").
 */

/** Species, in the table's enum order. */
export const MIAMI_TREE_SPECIES = ['coconut', 'royal', 'oak', 'ornamental', 'seagrape'] as const;
export type MiamiTreeSpecies = (typeof MIAMI_TREE_SPECIES)[number];

/** Where a tree comes from, in the table's enum order. */
export const MIAMI_TREE_SOURCES = ['mapped', 'street', 'park', 'yard', 'hedge', 'lummus'] as const;
export type MiamiTreeSource = (typeof MIAMI_TREE_SOURCES)[number];

/** Horizontal scale relative to height. Keep low, compact thickets along the dune walkovers. */
export const scrubSpread = (source: MiamiTreeSource): number => source === 'lummus' ? 0.75 : 1.4;

/** The model family a species is drawn with (the existing assets). */
export type MiamiTreeModel = 'palm' | 'oak' | 'scrub';

export interface MiamiTreeSpec {
  readonly model: MiamiTreeModel;
  /** Crown top above the ground (m), [min, max]: each tree's is seeded from its position. */
  readonly height: readonly [number, number];
  /** Most lean off the vertical (radians). */
  readonly lean: number;
}

/** The ticket's table (#1445 acceptance 1). */
export const MIAMI_TREE_SPECS: Readonly<Record<MiamiTreeSpecies, MiamiTreeSpec>> = {
  coconut: { model: 'palm', height: [8, 14], lean: 0.14 },
  // Upright: under 3 degrees.
  royal: { model: 'palm', height: [15, 22], lean: 0.045 },
  oak: { model: 'oak', height: [9, 14], lean: 0 },
  ornamental: { model: 'oak', height: [5, 7], lean: 0 },
  seagrape: { model: 'scrub', height: [2, 4], lean: 0 },
};

/** A species mix: shares summing to about 1. */
type Mix = Partial<Record<MiamiTreeSpecies, number>>;

/** Each design section's species (from its `palmSpecies` text) and spacing where the table has none (m). */
export const MIAMI_SECTION_TREES: Readonly<Record<string, { mix: Mix; spacing?: number }>> = {
  'streetscape-01': { mix: { coconut: 0.85, royal: 0.15 } },
  'streetscape-02': { mix: { coconut: 1 } },
  'streetscape-03': { mix: { coconut: 0.5, royal: 0.5 } },
  'streetscape-04': { mix: { coconut: 0.45, oak: 0.55 } },
  'streetscape-05': { mix: { coconut: 0.5, ornamental: 0.5 }, spacing: 10 },
  'streetscape-06': { mix: { coconut: 0.5, oak: 0.5 }, spacing: 10 },
  'streetscape-08': { mix: { coconut: 0.4, royal: 0.2, oak: 0.4 } },
  'streetscape-09': { mix: { royal: 0.88, coconut: 0.12 } },
  'streetscape-10': { mix: { royal: 0.35, ornamental: 0.3, oak: 0.35 } },
  'streetscape-11': { mix: { royal: 0.5, coconut: 0.5 } },
  'streetscape-12': { mix: { coconut: 0.5, royal: 0.2, ornamental: 0.3 } },
  'streetscape-13': { mix: { royal: 0.6, oak: 0.4 } },
  'streetscape-14': { mix: { coconut: 0.6, royal: 0.4 } },
  'streetscape-15': { mix: { coconut: 0.4, oak: 0.6 }, spacing: 20 },
};
/** Sections this ticket leaves to another: the Beachwalk's palm belt and dune (#1446). */
const SECTIONS_ELSEWHERE = new Set(['streetscape-07']);

type Layout = 'both' | 'staggered' | 'one';

/** The class defaults (estimates, #1445 acceptance 3): species, spacing (m) and which sides. Null: no street trees. */
export function classTrees(cls: string, subclass?: string | null): { mix: Mix; spacing: number; layout: Layout } | null {
  switch (cls) {
    case 'primary':
    case 'secondary':
      return { mix: { coconut: 0.7, royal: 0.3 }, spacing: 12, layout: 'both' };
    case 'tertiary':
      return { mix: { coconut: 0.5, oak: 0.5 }, spacing: 15, layout: 'staggered' };
    case 'residential':
    case 'unclassified':
    case 'unknown':
      return { mix: { oak: 0.85, coconut: 0.15 }, spacing: 18, layout: 'one' };
    case 'living_street':
    case 'pedestrian':
      return subclass === 'crosswalk' ? null : { mix: { coconut: 0.6, ornamental: 0.4 }, spacing: 12, layout: 'staggered' };
    default:
      return null;
  }
}

/** Pits sit in the furniture band this far from the kerb (m). */
export const MIAMI_TREE_KERB_SETBACK = 0.9;
/** No default tree within this of a mapped one (m). */
export const MIAMI_TREE_MAPPED_CLEAR = 4;
/** Nor within this of a lamp post (m). */
export const MIAMI_TREE_LAMP_CLEAR = 1.5;
/** Nor within this of a crosswalk's landing or a driveway's mouth (m). */
export const MIAMI_TREE_CROSSWALK_CLEAR = 3;
/** Nor within this of a bus stop or shelter (its boarding area, m). */
export const MIAMI_TREE_STOP_CLEAR = 6;
/** Nor within this of a junction mouth (m, beyond the widest arm's half width): the corner's sight lines. */
export const MIAMI_TREE_JUNCTION_CLEAR = 5;
/** A trunk this near a carriageway's edge is solid on the server (m). */
export const MIAMI_TREE_SOLID_REACH = 1.5;
/** The solid trunks' radius (m). */
export const MIAMI_TRUNK_RADIUS = 0.2;
/** Two default trees never closer than this (m). */
const DEDUPE = 4;
/** No default tree nearer a carriageway's edge than this (m). */
const CARRIAGEWAY_MARGIN = 0.5;

/**
 * Park planting's class maxima (trees per m² at a density hint of 1, #1445 acceptance 4) and species. A planted area of
 * a class not listed gets none.
 */
export const MIAMI_PLANTING: Readonly<Record<string, { perM2: number; mix: Mix; source: MiamiTreeSource }>> = {
  park: { perM2: 1 / 150, mix: { coconut: 0.45, oak: 0.4, royal: 0.05, ornamental: 0.1 }, source: 'park' },
  garden: { perM2: 1 / 150, mix: { coconut: 0.45, ornamental: 0.35, royal: 0.2 }, source: 'park' },
  grass: { perM2: 1 / 150, mix: { coconut: 0.6, oak: 0.3, ornamental: 0.1 }, source: 'park' },
  recreation_ground: { perM2: 1 / 300, mix: { coconut: 0.6, oak: 0.4 }, source: 'park' },
  dog_park: { perM2: 1 / 300, mix: { oak: 0.6, coconut: 0.4 }, source: 'park' },
  wood: { perM2: 1 / 60, mix: { oak: 0.8, coconut: 0.2 }, source: 'park' },
  forest: { perM2: 1 / 60, mix: { oak: 0.8, coconut: 0.2 }, source: 'park' },
  heath: { perM2: 1 / 40, mix: { seagrape: 0.85, coconut: 0.15 }, source: 'hedge' },
  scrub: { perM2: 1 / 40, mix: { seagrape: 0.85, coconut: 0.15 }, source: 'hedge' },
};
/** Points sampled over a cell to measure an area's share of it (8 by 8). */
const AREA_SAMPLES = 8 * 8;

/** The density hint where #1336's raster has no cell (South Beach and the mainland are outside it): an estimate. */
export const MIAMI_DEFAULT_DENSITY = 0.35;
/**
 * Yard planting (#1445 acceptance 4; #1352 leaves yards' trees here): the blockout's houses (ground-standing buildings
 * under YARD_HOUSE_M2 and YARD_HOUSE_TOP high: South Beach's and the mainland's; the islands' houses aren't in the
 * blockout yet) each get a palm, plus one more per YARD_M2_PER_TREE of the lot's open
 * ground (the lot taken as YARD_LOT_FACTOR times the house), times the density hint, in a ring 2.5 to 9 m out from the
 * house. No lot outlines ship, so the lot is an estimate (docs/miami/approximations.md).
 */
export const YARD_HOUSE_M2 = 700;
export const YARD_HOUSE_TOP = 12;
export const YARD_M2_PER_TREE = 300;
export const YARD_LOT_FACTOR = 2.5;
// Mostly palms: a yard tree stands a few metres off the house, where an oak's 10 m crown would pass through its walls.
const YARD_MIX: Mix = { coconut: 0.7, royal: 0.1, ornamental: 0.17, oak: 0.03 };

/** Sea grape hedge along a park's waterfront: a bush every this many metres (m), this far in from the water's line. */
export const HEDGE_STEP = 3.2;
export const HEDGE_INSET = 2.5;
/** The park classes whose waterfront gets the hedge. */
const HEDGE_PARKS = new Set(['park', 'garden', 'grass', 'recreation_ground']);

/** A mapped tree's species in a park, garden or lawn: mostly palms (Miami's parks are palm-planted), some shade trees. */
const MAPPED_IN_AREA: Mix = { coconut: 0.65, royal: 0.1, oak: 0.25 };

/** Parks the general rules leave alone: Lummus Park, planted by its own pass (#1446, `lummusTrees`). */
const PARKS_ELSEWHERE = /lummus/i;

/**
 * Lummus Park's planting (#1446): "recurrent clusters of tall coconut palms" over the lawn (the packet's visual
 * specification) and the sea grape on its dune. Each mapped tree gets one or two candidate neighbours. Clumps of
 * two or three start at least `clumpGap` metres from other palms on stretches of open lawn. The 2023 Ocean Drive
 * photo provides the reference for how much sea they screen. The dune's scrub is sea grape thicket and its heath sea grape in
 * patches. Estimates from the photos, docs/miami/approximations.md "Lummus Park".
 */
export const LUMMUS_PLANTING = {
  /** A mapped palm's clump mates: how many (inclusive range) and how far from it (m). */
  mates: [1, 2] as const,
  mateRing: [1.6, 3.4] as const,
  /** Lawn clumps: palms each, their ring (m), and no clump within this of another or of a mapped palm (m). */
  clump: [2, 3] as const,
  clumpRing: [1.5, 3.2] as const,
  clumpGap: 17,
  /** Lawn darts per m² of the park's box (enough to fill every gap; the gap rule thins them). */
  dartsPerM2: 1 / 40,
  /** A palm's clearance from a drawn path's edge, and from another palm (m). */
  pathClear: 1.5,
  palmGap: 1.3,
  /** Sea grape per m² in the dune's scrub (a closed thicket) and its heath (patches among dune grass). */
  scrubPerM2: 1 / 9,
  heathPerM2: 1 / 16,
  /** No sea grape within this of another (m). */
  grapeGap: 2.2,
} as const;

/** Lummus Park's OpenStreetMap way (OSM also names a Downtown park "Lummus Park"). */
export const LUMMUS_PARK_OSM = 'w76677464';
/** The dune east of the park reaches past its outline: sea grape is planted this far east of its box (m). */
const LUMMUS_DUNE_REACH = 160;

/** The dune's classes (OSM heath and scrub polygons on the park's seaward edge). */
const DUNE_CLASSES = new Set(['heath', 'scrub']);

/** One tree. World metres. */
export interface MiamiTree {
  x: number;
  z: number;
  /** Turn about its trunk. */
  yaw: number;
  species: MiamiTreeSpecies;
  /** Crown top above the ground (m). */
  height: number;
  /** Lean off the vertical (radians), toward `leanYaw` (the direction (sin, cos) of it in x, z). */
  lean: number;
  leanYaw: number;
  source: MiamiTreeSource;
  /** A trunk by a carriageway: a collider on the server. */
  solid: boolean;
  /** A flush soil inset on a paved promenade. Kept with the tree through filtering. */
  well?: boolean;
}

/** A planted area of landuse.json (world metres): its class, outer ring and holes. */
export interface MiamiTreeArea {
  readonly class: string;
  readonly name?: string | null;
  /** The OpenStreetMap way or relation (landuse.json `osm`). */
  readonly osm?: string | null;
  readonly outline: readonly (readonly [number, number])[];
  readonly holes?: readonly (readonly (readonly [number, number])[])[];
}

export interface MiamiTreeInput {
  readonly streets: readonly MiamiLampStreet[];
  readonly furniture: MiamiStreetFurnitureTable;
  readonly blockout: MiamiBlockout;
  /** The OpenStreetMap tree points (world metres), in file order. */
  readonly mapped: readonly (readonly [number, number])[];
  /** Planted areas (park, grass, garden, wood, heath, scrub...). */
  readonly areas: readonly MiamiTreeArea[];
  /** Points no planted tree may stand on (world metres): the hero hotels and their sites (hero-solids.ts heroKeepOut). */
  readonly keepOut?: (x: number, z: number) => boolean;
  /** A trunk here would narrow the path behind Ocean Drive's hotel-side furniture band. */
  readonly blocksWalk?: (x: number, z: number) => boolean;
  /** Pools, ponds and fountains: no tree in them. */
  readonly wet: readonly MiamiTreeArea[];
  /** Sand, pitches and playgrounds (landuse.json): Lummus Park's lawn clumps stay off them (#1446). */
  readonly bare?: readonly MiamiTreeArea[];
  /** The drawn plaza polygons, including their lawn openings, and the playable land rings. */
  readonly plazas: readonly MiamiTreeArea[];
  readonly land: readonly MiamiTreeArea[];
  readonly baywalkAt: (x: number, z: number) => boolean;
  readonly bayfrontPavedAt: (x: number, z: number) => boolean;
  /** The density hint per 64 m cell (grid.ts miamiCellKey), 0..1. */
  readonly density: ReadonlyMap<number, number>;
  /** The shoreline's lines (world metres, shoreline.json): sea grape hedges where a park meets the water. */
  readonly shore?: readonly (readonly (readonly [number, number])[])[];
  /** Lamp posts (world metres): no tree within MIAMI_TREE_LAMP_CLEAR. */
  readonly lamps: readonly (readonly [number, number])[];
  /**
   * The crossings' decks and ramps (MI4: causeways, bridges, I-395, I-95; deck-clear.ts), which the blockout's streets
   * don't draw: no tree stands on or under one, nor where its crown would reach through or over its edge.
   */
  readonly decks?: Pick<MiamiDeckIndex, 'clash'>;
  /** The ground's game y at (x, z) (what the client stands the trees on); the datum where missing. */
  readonly groundY?: (x: number, z: number) => number;
}

/** A crown's reach from its trunk (m) per model: no crown reaches over a deck it rises above the soffit of. */
export const MIAMI_TREE_CROWN: Readonly<Record<MiamiTreeModel, number>> = { palm: 4.5, oak: 5.5, scrub: 1.8 };
/** No trunk within this of a raised deck's edge (m): a pit needs a footway, not a barrier or a retaining wall. */
export const MIAMI_TREE_DECK_MARGIN = 1;
/** Nor this far inside a crossing's road where it is down on the street (m, negative: inside its edge). */
export const MIAMI_TREE_ON_ROAD = -0.5;

/** Picks a species from a mix with a 0..1 draw. */
function pick(mix: Mix, u: number): MiamiTreeSpecies {
  let total = 0;
  for (const s of MIAMI_TREE_SPECIES) total += mix[s] ?? 0;
  let at = u * total;
  for (const s of MIAMI_TREE_SPECIES) {
    at -= mix[s] ?? 0;
    if (at < 0) return s;
  }
  return MIAMI_TREE_SPECIES.find((s) => (mix[s] ?? 0) > 0) ?? 'coconut';
}

/** A 0..1 hash of a position (the per-tree seed: scale, turn and lean come from where it stands). */
function posHash(x: number, z: number, salt: number): number {
  let h = Math.imul(Math.round(x * 10) | 0, 0x27d4eb2d) ^ Math.imul(Math.round(z * 10) | 0, 0x165667b1) ^ Math.imul(salt + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** A tree of a species at (x, z): its height, turn and lean seeded from the position. */
function grow(x: number, z: number, species: MiamiTreeSpecies, source: MiamiTreeSource, leanToward?: number): MiamiTree {
  const spec = MIAMI_TREE_SPECS[species];
  const height = spec.height[0] + (spec.height[1] - spec.height[0]) * posHash(x, z, 1);
  const yaw = posHash(x, z, 2) * Math.PI * 2;
  const lean = spec.lean * (0.25 + 0.75 * posHash(x, z, 3));
  const leanYaw = leanToward !== undefined ? leanToward + (posHash(x, z, 4) - 0.5) * 0.8 : posHash(x, z, 4) * Math.PI * 2;
  return { x, z, yaw, species, height, lean, leanYaw, source, solid: false };
}

/** Whether (x, z) is inside an area (its outline, not its holes). */
function inArea(a: MiamiTreeArea, x: number, z: number): boolean {
  const ring = (r: readonly (readonly [number, number])[]): boolean => {
    let inside = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, zi] = r[i]!;
      const [xj, zj] = r[j]!;
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    return inside;
  };
  if (!ring(a.outline)) return false;
  for (const h of a.holes ?? []) if (ring(h)) return false;
  return true;
}

interface Box {
  w: number;
  e: number;
  n: number;
  s: number;
}
const boxOf = (a: MiamiTreeArea): Box => {
  const b = { w: Infinity, e: -Infinity, n: Infinity, s: -Infinity };
  for (const [x, z] of a.outline) {
    b.w = Math.min(b.w, x);
    b.e = Math.max(b.e, x);
    b.n = Math.min(b.n, z);
    b.s = Math.max(b.s, z);
  }
  return b;
};

/** Areas indexed by 64 m cell of their box, for point-in-area lookups. */
class AreaIndex {
  private readonly cells = new Map<number, number[]>();
  readonly boxes: Box[];
  constructor(readonly areas: readonly MiamiTreeArea[]) {
    this.boxes = areas.map(boxOf);
    this.boxes.forEach((b, i) => {
      const a = miamiCellOf(b.w, b.n);
      const c = miamiCellOf(b.e, b.s);
      for (let cx = a.cx; cx <= c.cx; cx++) {
        for (let cz = a.cz; cz <= c.cz; cz++) {
          const k = miamiCellKey(cx, cz);
          (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(i);
        }
      }
    });
  }
  /** Areas whose box touches a cell. */
  inCell(key: number): readonly number[] {
    return this.cells.get(key) ?? [];
  }
  /** The first area containing (x, z), or -1. */
  at(x: number, z: number): number {
    const { cx, cz } = miamiCellOf(x, z);
    for (const i of this.inCell(miamiCellKey(cx, cz))) {
      const b = this.boxes[i]!;
      if (x >= b.w && x <= b.e && z >= b.n && z <= b.s && inArea(this.areas[i]!, x, z)) return i;
    }
    return -1;
  }
  /** Every cell key any area touches, sorted. */
  keys(): number[] {
    return [...this.cells.keys()].sort((a, b) => a - b);
  }
}

/**
 * Every Miami tree (world metres), in a stable order: the mapped trees first (file order), then the street trees
 * street by street (by id), then the planted areas cell by cell. Deterministic: no Math.random, no clock.
 */
export function miamiTreePoses(input: MiamiTreeInput): MiamiTree[] {
  const { blockout: d, furniture } = input;
  const index = new MiamiFurnitureIndex(furniture);

  // What is drawn: every street and path with its half width (no tree on one), and the carriageways alone.
  const drawn = new SegGrid(16);
  const walkId: number[] = [];
  const asphalt = new SegGrid(16);
  for (let i = 0; i < d.streetKind.length; i++) {
    const half = d.streetWidth[i]! / 2;
    for (let p = d.streetStart[i]!; p < d.streetStart[i + 1]! - 1; p++) {
      const [x0, z0, x1, z1] = [d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!];
      walkId.push(d.streetKind[i] === 0 ? -1 : i);
      drawn.add(x0, z0, x1, z1, half, half + 2);
      if (d.streetKind[i] === 0) asphalt.add(x0, z0, x1, z1, half, half + 2);
    }
  }
  const clearOf = (g: SegGrid, x: number, z: number): number => {
    let best = Infinity;
    for (const i of g.near(x, z)) best = Math.min(best, g.clearance(i, x, z));
    return best;
  };
  const centreDrawn = (x: number, z: number): boolean => clearOf(drawn, x, z) < 0;
  // The carriageways' edges: the blockout's ribbons, and Ocean Drive's west side out to its real kerb (ocean-drive-street.ts).
  const roadClear = (x: number, z: number): number => Math.min(clearOf(asphalt, x, z), oceanDriveWestClearance(x, z));
  const land = new AreaIndex(input.land);
  const plazas = new AreaIndex(input.plazas);
  // Include lawn islands. Keep the entire trunk inside a gap, even on
  // models whose root is offset from the centre of the crown.
  const plazaEdges = new SegGrid(16);
  for (const area of input.plazas) {
    for (const ring of [area.outline, ...(area.holes ?? [])]) {
      ring.forEach((a, i) => plazaEdges.add(...a, ...ring[(i + 1) % ring.length]!, 0, 2));
    }
  }
  const ferre = new SegGrid(16);
  // The quay runs clockwise. Its apron reaches 5.5 m inland and 55 cm out.
  for (const { points, width } of [...FERRE_WALKS, { points: FERRE_RAIL, width: 11 }]) {
    for (let i = 1; i < points.length; i++) {
      const a = miamiToWorld(...points[i - 1]!), b = miamiToWorld(...points[i]!);
      ferre.add(a.x, a.z, b.x, b.z, width / 2, width / 2 + 3);
    }
  }
  const crossesWalk = (x: number, z: number): boolean => {
    let first = -1;
    for (const i of drawn.near(x, z)) {
      const id = walkId[i]!;
      if (id < 0 || drawn.clearance(i, x, z) > MIAMI_TRUNK_RADIUS) continue;
      if (first !== -1 && first !== id) return true;
      first = id;
    }
    return false;
  };
  const footprints = new Footprints(d);
  const wet = new AreaIndex(input.wet);

  // Junctions (as the lamps': three or more arms of drivable streets), crosswalk landings and driveway mouths, stops.
  const lines = new Map<string, Line>();
  const arms = new Map<number, { n: number; x: number; z: number; w: number }>();
  const landings = new PointGrid(8);
  const brickellClear = brickellWalkClearance(input.streets);
  const southPointe = new PointGrid(16);
  for (const s of input.streets) {
    if (s.points.length < 2) continue;
    const line = new Line(s.points);
    lines.set(s.id, line);
    // The footway and South of Fifth Boardwalk both end at South Pointe Park Walk (#2023).
    if (s.osm === 'w117915449' || s.osm === 'w266301726') southPointe.add(...s.points[s.points.length - 1]!);
    if (s.subclass === 'crosswalk' || s.subclass === 'driveway') {
      const a = s.points[0]!;
      const b = s.points[s.points.length - 1]!;
      landings.add(a[0], a[1]);
      landings.add(b[0], b[1]);
    }
    if (!MIAMI_DRIVABLE.has(s.class) || s.subclass === 'driveway') continue;
    for (const [c, t] of s.connectors ?? []) {
      const p = line.at(t * line.length);
      const j = arms.get(c) ?? { n: 0, x: p.x, z: p.z, w: 0 };
      j.n += t <= 1e-6 || t >= 1 - 1e-6 ? 1 : 2;
      j.w = Math.max(j.w, s.widthM);
      arms.set(c, j);
    }
  }
  const junctions = new SegGrid(32);
  for (const j of arms.values()) if (j.n >= 3) junctions.add(j.x, j.z, j.x, j.z, MIAMI_TREE_JUNCTION_CLEAR + j.w / 2, MIAMI_TREE_JUNCTION_CLEAR + j.w / 2);
  const nearJunction = (x: number, z: number): boolean => clearOf(junctions, x, z) < 0;
  const stops = new PointGrid(8);
  for (const p of furniture.points) {
    if (p.kind === 'street-lamp') continue;
    const w = miamiToWorld(p.x, p.z);
    stops.add(w.x, w.z);
  }
  const lamps = new PointGrid(8);
  for (const [x, z] of input.lamps) lamps.add(x, z);

  const out: MiamiTree[] = [];
  const mappedGrid = new PointGrid(8);
  const placed = new PointGrid(8);
  const areas = new AreaIndex(input.areas);
  // The parks this ticket leaves to another (Lummus Park, #1446): its mapped trees are coconut palms, and nothing of ours
  // is planted inside it.
  const elsewhere = new AreaIndex(input.areas.filter((a) => a.name && PARKS_ELSEWHERE.test(a.name)));

  // Mapped trees, where they are: the section's species by a sectioned street, an area's in a park or yard, else a palm.
  const sectionLines: { line: Line; id: string; mix: Mix }[] = [];
  for (const s of input.streets) {
    const sec = index.sectionsFor(s.id)[0];
    const line = lines.get(s.id);
    const recipe = sec ? MIAMI_SECTION_TREES[sec.id] : undefined;
    if (line && recipe) sectionLines.push({ line, id: s.id, mix: recipe.mix });
  }
  const sectionGrid = new SegGrid(32);
  const sectionOfSeg: Mix[] = [];
  for (const sl of sectionLines) {
    const pts = sl.line.pts;
    for (let i = 1; i < pts.length; i++) {
      sectionGrid.add(pts[i - 1]![0], pts[i - 1]![1], pts[i]![0], pts[i]![1], 0, 14);
      sectionOfSeg.push(sl.mix);
    }
  }
  // Mapped rows between Bayfront and the arena and beside the 5th St
  // shopfronts. Leave the surveyed spacing and the route on either side.
  const tiledRows = new SegGrid(16);
  const frontages = new Set([
    'w1020896303', 'w1020896296', 'w587577221',
    'w1059396552', 'w1059396553', 'w1060133619', 'w1059399039',
  ]);
  for (const s of input.streets) {
    if (!frontages.has(s.osm ?? '')) continue;
    for (let i = 1; i < s.points.length; i++) {
      tiledRows.add(...s.points[i - 1]!, ...s.points[i]!, s.widthM / 2, s.widthM / 2 + 1);
    }
  }
  input.mapped.forEach(([x, z]) => {
    let mix: Mix | null = null;
    let best = 14;
    for (const i of sectionGrid.near(x, z)) {
      const dd = sectionGrid.clearance(i, x, z);
      if (dd < best) {
        best = dd;
        mix = sectionOfSeg[i]!;
      }
    }
    let species: MiamiTreeSpecies;
    if (mix) species = pick(mix, posHash(x, z, 5));
    else if (elsewhere.at(x, z) >= 0) species = 'coconut';
    else species = areas.at(x, z) >= 0 ? pick(MAPPED_IN_AREA, posHash(x, z, 5)) : 'coconut';
    if (ferrePalm(x, z)) species = 'royal';
    const t = grow(x, z, species, 'mapped');
    t.solid = roadClear(x, z) < MIAMI_TREE_SOLID_REACH;
    // Never shift a mapped row. Where the tile reaches a trunk, seat it in a flush well.
    if (plazas.at(x, z) >= 0 || input.baywalkAt(x, z) || clearOf(ferre, x, z) <= 0 || clearOf(tiledRows, x, z) <= 0) t.well = true;
    out.push(t);
    mappedGrid.add(x, z);
    placed.add(x, z);
  });

  /** The common checks for a default tree. */
  const free = (x: number, z: number, gap = DEDUPE): boolean =>
    !mappedGrid.any(x, z, MIAMI_TREE_MAPPED_CLEAR) &&
    !placed.any(x, z, gap) &&
    !lamps.any(x, z, MIAMI_TREE_LAMP_CLEAR) &&
    !footprints.inside(x, z) &&
    !input.keepOut?.(x, z) &&
    wet.at(x, z) < 0;

  // Street trees: street by street, each side from its section or the class default.
  const promenades = new Set([
    'w76683251', 'w293376011', 'w266301726', 'w266382359', 'w810116898', // South of Fifth
    'w1020313768', 'w823175684', 'w1198194464', 'w823175681', 'w823175683', 'w1198194474', 'w741593659', // Worldcenter
    'w414284733', 'w161932685', 'w11167952', // Museum approach and 4th St
  ]);
  // Wide tiled promenades have distinct planting bands beside a clear through walk.
  const tiled = new Set(['w399537060', 'w1127398062', 'w1017291502']);
  const narrow = new Set(['w117628016', 'w117628021', 'w117635466', 'w387368664', 'w387368661']);
  const frostCrossing = miamiToWorld(...FERRE_CROSSING);
  const streets = input.streets.filter((s) => s.points.length >= 2).slice().sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const s of streets) {
    const line = lines.get(s.id)!;
    const L = line.length;
    const classRecipe = classTrees(s.class, s.subclass);
    const half = s.widthM / 2;
    const paved = !MIAMI_DRIVABLE.has(s.class) || s.class === 'living_street';
    const startPt = line.pts[0]!;
    const endPt = line.pts[line.pts.length - 1]!;
    let dx = endPt[0] - startPt[0];
    let dz = endPt[1] - startPt[1];
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const sides: { sign: 1 | -1; mix: Mix; spacing: number; layout: Layout }[] = [];
    for (const sign of [1, -1] as const) {
      const side = compassOf(-dz * sign, dx * sign);
      const f = index.furnitureFor(s, side);
      if (f.source === 'section') {
        if (SECTIONS_ELSEWHERE.has(f.section.id)) continue;
        if (f.section.side !== null && f.section.side !== side) continue;
        const recipe = MIAMI_SECTION_TREES[f.section.id];
        if (!recipe) continue;
        const r = f.section.palmSpacingM;
        sides.push({ sign, mix: recipe.mix, spacing: r ? (r[0] + r[1]) / 2 : recipe.spacing ?? 12, layout: 'both' });
      } else if (classRecipe) sides.push({ sign, mix: classRecipe.mix, spacing: classRecipe.spacing, layout: classRecipe.layout });
    }
    if (!sides.length) continue;
    const rng = createRng(lampSeed(`trees:${s.id}`));
    const layout = sides[0]!.layout;
    const lit = layout === 'one' && sides.length === 2 ? [sides[rng.int(0, 2)]!] : sides;
    const offset = paved ? Math.max(0, half - 1.2) : half + MIAMI_TREE_KERB_SETBACK;
    lit.forEach((side, k) => {
      const stagger = layout === 'staggered' && k === 1 ? side.spacing / 2 : 0;
      const pit = (station: number, setback = MIAMI_TREE_KERB_SETBACK, rowOffset = offset) => {
        if (station < 0 || station >= L) return;
        const q = line.at(station);
        // The pedestrian street's default planting bands are tiled across the
        // Frost junction. Leave the nearest 8 m of each approach open (#2022).
        if (s.osm === 'w484587330' && Math.hypot(q.x - frostCrossing.x, q.z - frostCrossing.z) < 8) return;
        if (!(riverwalkFixtureRow(s, q.x, half) ?? centreDrawn(q.x, q.z))) return;
        const nx = -q.dz * side.sign;
        const nz = q.dx * side.sign;
        const kerb = oceanDriveKerbOffset(s.id, q.x, q.z, nx, nz);
        // On the park side the trees stand on the separator, independent
        // of changes to the vehicle lane or the west parking allowance.
        const separator = kerb === null && oceanDriveKerbOffset(s.id, q.x, q.z, -nx, -nz) !== null;
        const off = kerb !== null ? kerb + setback : separator
          ? -(OCEAN_DRIVE_SECTION.laneLeft + OCEAN_DRIVE_SECTION.islandEast) / 2 : rowOffset;
        const x = q.x + nx * off;
        const z = q.z + nz * off;
        if (!paved && nearJunction(x, z)) return;
        if (landings.any(x, z, MIAMI_TREE_CROSSWALK_CLEAR) || stops.any(x, z, MIAMI_TREE_STOP_CLEAR)) return;
        if (roadClear(x, z) < CARRIAGEWAY_MARGIN || !free(x, z)) return;
        return { x, z, nx, nz, kerb };
      };
      const blocked = input.blocksWalk;
      // Stations every spacing from a seeded start, along the drawn (on land) stretches of the line.
      for (let t = side.spacing / 2 + stagger + rng.next() * 2; t < L; t += side.spacing) {
        const original = pit(t);
        if (!original) continue;
        // Use the seeded model and yaw while testing the verge, including
        // the offset between the tree's pivot and the visible base.
        const { x, z, nx, nz } = original;
        const tree = grow(x, z, pick(side.mix, posHash(x, z, 5)), 'street', Math.atan2(-nx, -nz));
        let place = original;
        const brickell = brickellClear(original.x, original.z) < MIAMI_TRUNK_RADIUS + 0.02;
        // Keep the two South Pointe junctions and other crossing arms clear.
        // A pit outside its own path can still land in the full width of a crossing arm.
        const verge = paved && (southPointe.any(original.x, original.z, side.spacing) ||
          (promenades.has(s.osm ?? '') && crossesWalk(original.x, original.z)) ||
          (narrow.has(s.osm ?? '') && riverwalkFixtureRow(s, original.x, half) === undefined && centreDrawn(original.x, original.z)) ||
          (s.osm === 'w484587330' && clearOf(ferre, original.x, original.z) < CARRIAGEWAY_MARGIN));
        if (verge || brickell || (original.kerb !== null && blocked?.(original.x, original.z))) {
          // Slide along the same kerb. On Ocean Drive try the lamp line first.
          // Recheck crossings, planting gaps and road clearance for every trial.
          const root = treeRoot(MIAMI_TREE_SPECS[tree.species].model, tree.height, tree.yaw);
          const trial = (dt: number) => {
            if (verge) {
              const p = pit(t + dt, MIAMI_TREE_KERB_SETBACK, half + MIAMI_TREE_KERB_SETBACK);
              return p && clearOf(drawn, p.x, p.z) >= CARRIAGEWAY_MARGIN && clearOf(ferre, p.x, p.z) >= CARRIAGEWAY_MARGIN &&
                clearOf(drawn, p.x + root.dx, p.z + root.dz) >= MIAMI_TRUNK_RADIUS + 0.02 &&
                land.at(p.x, p.z) >= 0 && roadClear(p.x, p.z) >= MIAMI_TREE_SOLID_REACH ? p : undefined;
            }
            const p = pit(t + dt, brickell ? MIAMI_TREE_KERB_SETBACK : MIAMI_LAMP_KERB_SETBACK);
            if (!p) return;
            if (brickell) return brickellClear(p.x, p.z) >= MIAMI_TRUNK_RADIUS + 0.02 ? p : undefined;
            return p.kerb !== null && !blocked?.(p.x, p.z) ? p : undefined;
          };
          let next = trial(0);
          for (let d = 0.25; d <= 4 && !next; d += 0.25) next = trial(-d) ?? trial(d);
          if (!next) continue;
          place = next;
        }
        tree.x = place.x;
        tree.z = place.z;
        tree.solid = roadClear(tree.x, tree.z) < MIAMI_TREE_SOLID_REACH;
        // On these walks, even the ground beyond the ribbon is tile, unless the
        // verge is a mapped lawn. Keep the established rows out of the through line.
        if ((tiled.has(s.osm ?? '') || promenades.has(s.osm ?? '') || narrow.has(s.osm ?? '') || s.osm === 'w484587330') &&
            (centreDrawn(tree.x, tree.z) || areas.at(tree.x, tree.z) < 0)) tree.well = true;
        out.push(tree);
        // Keep the original gap too so the next arm cannot backfill the vacated junction.
        if (verge) placed.add(x, z);
        placed.add(tree.x, tree.z);
      }
    });
  }

  // Sea grape hedges where a park meets the water: along the shoreline, a step in on whichever side is park.
  for (const line of input.shore ?? []) {
    for (let i = 1; i < line.length; i++) {
      const [ax, az] = line[i - 1]!;
      const [bx, bz] = line[i]!;
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.5) continue;
      const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
      for (let t = HEDGE_STEP / 2; t < len; t += HEDGE_STEP) {
        for (const sign of [1, -1]) {
          const x = ax + ux * t - uz * sign * HEDGE_INSET;
          const z = az + uz * t + ux * sign * HEDGE_INSET;
          const k = areas.at(x, z);
          if (k < 0) continue;
          const area = input.areas[k]!;
          if (!HEDGE_PARKS.has(area.class) || (area.name && PARKS_ELSEWHERE.test(area.name))) continue;
          if (clearOf(drawn, x, z) < 1.2 || elsewhere.at(x, z) >= 0 || !free(x, z, 2.5)) continue;
          out.push(grow(x, z, 'seagrape', 'hedge'));
          placed.add(x, z);
        }
      }
    }
  }

  const park = new AreaIndex(input.areas.filter((a) => a.osm === LUMMUS_PARK_OSM));
  // Yards: the blockout's houses, building by building (seeded by its id).
  for (let b = 0; b < d.ids.length; b++) {
    const p = d.buildingPrism[b]!;
    if (d.prismBottom[p]! > 0 || d.prismTop[p]! > YARD_HOUSE_TOP) continue;
    const ring = d.prismRing[p]!;
    const a0 = d.ringStart[ring]!;
    const a1 = d.ringStart[ring + 1]!;
    let area2 = 0;
    let cx = 0;
    let cz = 0;
    for (let i = a0, j = a1 - 1; i < a1; j = i++) {
      area2 += d.xz[j * 2]! * d.xz[i * 2 + 1]! - d.xz[i * 2]! * d.xz[j * 2 + 1]!;
      cx += d.xz[i * 2]!;
      cz += d.xz[i * 2 + 1]!;
    }
    const m2 = Math.abs(area2) / 2;
    if (m2 > YARD_HOUSE_M2 || m2 < 40 || a1 - a0 < 3) continue;
    cx /= a1 - a0;
    cz /= a1 - a0;
    // The Lummus restrooms also pass the house size limits. Only the park pass plants around them.
    if (park.at(cx, cz) >= 0) continue;
    const hint = input.density.get(miamiCellKey(miamiCellOf(cx, cz).cx, miamiCellOf(cx, cz).cz)) ?? MIAMI_DEFAULT_DENSITY;
    const want = 1 + Math.round(((YARD_LOT_FACTOR - 1) * m2 * hint) / YARD_M2_PER_TREE);
    const rng = createRng(lampSeed(`yard:${d.ids[b]}`));
    let got = 0;
    for (let tries = 0; tries < want * 12 && got < want; tries++) {
      // Out from a point on the outline, away from the house's middle.
      const v = a0 + rng.int(0, a1 - a0);
      const w = v + 1 < a1 ? v + 1 : a0;
      const t = rng.next();
      const ex = d.xz[v * 2]! + (d.xz[w * 2]! - d.xz[v * 2]!) * t;
      const ez = d.xz[v * 2 + 1]! + (d.xz[w * 2 + 1]! - d.xz[v * 2 + 1]!) * t;
      const ox = ex - cx;
      const oz = ez - cz;
      const ol = Math.hypot(ox, oz) || 1;
      const out2 = 2.5 + rng.next() * 6.5;
      const x = ex + (ox / ol) * out2;
      const z = ez + (oz / ol) * out2;
      if (clearOf(drawn, x, z) < 1.5 || !free(x, z, 4.5)) continue;
      out.push(grow(x, z, pick(YARD_MIX, posHash(x, z, 5)), 'yard'));
      placed.add(x, z);
      got++;
    }
  }

  // Planted areas: per 64 m cell, density x the class maximum, by seeded Poisson-disc darts inside the area.
  for (const key of areas.keys()) {
    const list = areas.inCell(key);
    const rng = createRng(lampSeed(`cell:${key}`));
    for (const ai of list) {
      const area = input.areas[ai]!;
      const plant = MIAMI_PLANTING[area.class];
      if (!plant || (area.name && PARKS_ELSEWHERE.test(area.name))) continue;
      const box = areas.boxes[ai]!;
      // The cell's square (grid.ts: cells are MIAMI_CELL a side from the origin), clipped to the area's box.
      const c = tileOf(key);
      const w = Math.max(box.w, c.tx * MIAMI_CELL);
      const e = Math.min(box.e, (c.tx + 1) * MIAMI_CELL);
      const n = Math.max(box.n, c.tz * MIAMI_CELL);
      const so = Math.min(box.s, (c.tz + 1) * MIAMI_CELL);
      if (!(e > w && so > n)) continue;
      // The area's share of the cell: an 8 x 8 sample.
      let inside = 0;
      // (A point two areas share belongs to the first: a garden inside a park is planted once.)
      for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) if (areas.at(w + ((i + 0.5) * (e - w)) / 8, n + ((j + 0.5) * (so - n)) / 8) === ai) inside++;
      if (!inside) continue;
      const m2 = (inside / AREA_SAMPLES) * (e - w) * (so - n);
      const hint = input.density.get(key) ?? MIAMI_DEFAULT_DENSITY;
      const want = Math.round(hint * plant.perM2 * m2);
      if (want <= 0) continue;
      const gap = Math.max(3, Math.min(12, 0.7 / Math.sqrt(Math.max(1e-6, hint * plant.perM2))));
      let got = 0;
      for (let tries = 0; tries < want * 20 && got < want; tries++) {
        const x = w + rng.next() * (e - w);
        const z = n + rng.next() * (so - n);
        if (areas.at(x, z) !== ai || elsewhere.at(x, z) >= 0) continue;
        if (clearOf(drawn, x, z) < 1.2) continue;
        if (!free(x, z, gap)) continue;
        const species = pick(plant.mix, posHash(x, z, 5));
        out.push(grow(x, z, species, plant.source));
        placed.add(x, z);
        got++;
      }
    }
  }
  // Kasaya's palm rows flank Gate 7 and the promenade (#1474). Keep them off the stair
  // and use the same district instances and clearances as the rest of Biscayne.
  for (const [x, z] of [[-5716, -682], [-5716, -673], [-5716, -657], [-5716, -649],
    [-5706, -642], [-5699, -635], [-5691, -631], [-5683, -628], [-5674, -625],
    [-5662, -625], [-5650, -625], [-5638, -625]] as const) {
    const w = miamiToWorld(x, z);
    if (free(w.x, w.z, 4) && roadClear(w.x, w.z) > MIAMI_TREE_SOLID_REACH) {
      out.push(grow(w.x, w.z, 'royal', 'park'));
      placed.add(w.x, w.z);
    }
  }

  // Lummus Park (#1446), last of the placement rules so every tree above stays where it was.
  lummusTrees(input, park, areas, (x, z) => clearOf(drawn, x, z), (x, z) => footprints.inside(x, z) || wet.at(x, z) >= 0 || lamps.any(x, z, MIAMI_TREE_LAMP_CLEAR) || !!input.keepOut?.(x, z), out);
  clearBeachPaths(input, park, out);

  // Historic Courthouse, Flagler side (#1477). Tree wells flank the stairs.
  for (const [u, v, species] of [
    [-6360.5, 79.4, 'oak'], [-6354.4, 80.1, 'ornamental'], [-6322.3, 79.4, 'ornamental'],
    [-6316.6, 78.7, 'oak'], [-6309, 70.4, 'coconut'], [-6309.2, 58.5, 'coconut'],
    [-6367.6, 68, 'coconut'], [-6368.1, 57.2, 'coconut'],
  ] as const) {
    const { x, z } = miamiToWorld(u, v);
    if (!free(x, z, 5) || roadClear(x, z) < 0.5 || landings.any(x, z, MIAMI_TREE_CROSSWALK_CLEAR) || stops.any(x, z, MIAMI_TREE_STOP_CLEAR)) continue;
    const tree = grow(x, z, species, 'street');
    tree.solid = roadClear(x, z) < MIAMI_TREE_SOLID_REACH;
    out.push(tree);
    placed.add(x, z);
  }

  // Thomson Plaza: palm borders flanking the walk from the bridge and the hall entrances (#1478).
  for (const [u, v] of [[-5780, -1410], [-5788, -1402], [-5793, -1392], [-5787, -1383], [-5776, -1384],
    [-5765, -1385], [-5766, -1396], [-5768, -1406], [-5727, -1401], [-5728, -1378], [-5732, -1362]] as const) {
    const { x, z } = miamiToWorld(u, v);
    if (!free(x, z, 5) || roadClear(x, z) < 0.5 || landings.any(x, z, MIAMI_TREE_CROSSWALK_CLEAR) || stops.any(x, z, MIAMI_TREE_STOP_CLEAR)) continue;
    out.push(grow(x, z, 'coconut', 'street'));
  }

  // Frost Science (#1475). The planted beds under the punched south and
  // west elevations, not a scatter across the plaza or the south stair.
  const frostBed = (u: number, v: number, species: MiamiTreeSpecies) => {
    const { x, z } = miamiToWorld(u, v);
    if (!free(x, z, species === 'seagrape' ? 1.6 : 4) || clearOf(drawn, x, z) < 0.7) return;
    out.push(grow(x, z, species, 'park'));
    placed.add(x, z);
  };
  for (let i = 0; i < 4; i++) {
    frostBed(-5678.8, -1123 + 7 * i, i % 2 ? 'royal' : 'ornamental');
    frostBed(-5672 + 6 * i, -1092.6 + i * 0.75, i % 2 ? 'ornamental' : 'royal');
    frostBed(-5634 + 8 * i, -1094 - 3.2 * i, 'royal');
  }
  for (let i = 0; i < 12; i++) {
    frostBed(-5677.4, -1123 + 2.24 * i, 'seagrape');
    frostBed(-5673 + 1.98 * i, -1094.4 + i * 0.24, 'seagrape');
  }

  // Thin only after sampling, so no other seeded park changes (#1475, #2020).
  // Do not repopulate the repaired southwest junction (#2020).
  const nw = miamiToWorld(-5520, -96), se = miamiToWorld(-5464, -40);
  for (let i = out.length - 1; i >= 0; i--) {
    const t = out[i]!;
    if (t.solid || (t.source !== 'park' && t.source !== 'hedge' && t.source !== 'yard')) continue;
    if (t.source === 'park' && (ferreLawn(t.x, t.z) || (t.x >= nw.x && t.x <= se.x && t.z >= nw.z && t.z <= se.z && plazas.at(t.x, t.z) >= 0))) {
      out.splice(i, 1);
      continue;
    }
    if (input.bayfrontPavedAt(t.x, t.z) || (plazas.at(t.x, t.z) < 0 && clearOf(ferre, t.x, t.z) >= 1.2)) continue;
    // Try the closest free piece of lawn, keeping the original seed and canopy.
    const margin = t.species === 'seagrape' ? 2.1 : t.species === 'oak' ? 1.55 : 1.2;
    let found = false;
    for (let radius = 4; radius <= 29 && !found; radius++) {
      for (let j = 0; j < 6 * radius; j++) {
        const a = j * Math.PI / (3 * radius);
        const x = t.x + radius * Math.cos(a), z = t.z + radius * Math.sin(a);
        if (areas.at(x, z) < 0 || land.at(x, z) < 0 || ferreLawn(x, z) || input.bayfrontPavedAt(x, z) || plazas.at(x, z) >= 0 ||
            clearOf(plazaEdges, x, z) < margin || clearOf(drawn, x, z) < margin || clearOf(ferre, x, z) < margin || !free(x, z, t.source === 'hedge' ? 2.5 : 5)) continue;
        t.x = x;
        t.z = z;
        placed.add(x, z);
        found = true;
        break;
      }
    }
    if (!found) out.splice(i, 1);
  }

  // Off the crossings' decks and ramps, and out from under them where the crown would reach the deck (every source,
  // the mapped trees too: an OpenStreetMap point under a viaduct is a tree at street level whose crown would show
  // through the road above). Last, so every rule above places the same trees it did before.
  const decks = input.decks;
  if (!decks) return out;
  const groundY = input.groundY ?? (() => MIAMI_GROUND_DATUM);
  return out.filter((t) => !decks.clash(t.x, t.z, t.height, groundY(t.x, t.z), MIAMI_TREE_DECK_MARGIN, MIAMI_TREE_CROWN[MIAMI_TREE_SPECS[t.species].model], MIAMI_TREE_ON_ROAD));
}

/**
 * Lummus Park's palms and dune (#1446, LUMMUS_PLANTING): appended to `out`. `pathClear(x, z)` is the clearance from
 * the nearest drawn street or path's edge; `blocked` a footprint, pool, lamp or hero site.
 */
function lummusTrees(
  input: MiamiTreeInput,
  park: AreaIndex,
  areas: AreaIndex,
  pathClear: (x: number, z: number) => number,
  blocked: (x: number, z: number) => boolean,
  out: MiamiTree[],
): void {
  if (!park.areas.length) return;
  const P = LUMMUS_PLANTING;
  const bare = new AreaIndex(input.bare ?? []);
  const dune = (x: number, z: number): string | null => {
    const k = areas.at(x, z);
    if (k >= 0 && DUNE_CLASSES.has(areas.areas[k]!.class)) return areas.areas[k]!.class;
    // The first area containing a point wins: look past a park to a dune polygon inside it.
    const { cx, cz } = miamiCellOf(x, z);
    for (const i of areas.inCell(miamiCellKey(cx, cz))) {
      const a = areas.areas[i]!;
      const b = areas.boxes[i]!;
      if (DUNE_CLASSES.has(a.class) && x >= b.w && x <= b.e && z >= b.n && z <= b.s && inArea(a, x, z)) return a.class;
    }
    return null;
  };
  const palms = new PointGrid(8);
  const grapes = new PointGrid(8);
  for (const t of out) if (t.species === 'seagrape') grapes.add(t.x, t.z);
  const lawn = (x: number, z: number): boolean => park.at(x, z) >= 0 && bare.at(x, z) < 0 && dune(x, z) === null && pathClear(x, z) >= P.pathClear && !blocked(x, z);
  const plant = (x: number, z: number, from: number | undefined): void => {
    out.push(grow(x, z, 'coconut', 'lummus', from));
    palms.add(x, z);
  };
  // A clump round (cx, cz): n palms on a ring, leaning out from its middle.
  const clump = (cx: number, cz: number, n: number, ring: readonly [number, number], salt: number): void => {
    const turn = posHash(cx, cz, salt) * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = turn + (i * Math.PI * 2) / n + (posHash(cx, cz, salt + 1 + i) - 0.5) * 0.9;
      const r = ring[0] + (ring[1] - ring[0]) * posHash(cx, cz, salt + 11 + i);
      const x = cx + Math.sin(a) * r;
      const z = cz + Math.cos(a) * r;
      if (!lawn(x, z) || palms.any(x, z, P.palmGap)) continue;
      plant(x, z, a);
    }
  };
  const count = (range: readonly [number, number], u: number): number => range[0] + Math.min(range[1] - range[0], Math.floor(u * (range[1] - range[0] + 1)));

  // The mapped palms (placed above as coconuts) each get their clump mates.
  const mapped = input.mapped.filter(([x, z]) => park.at(x, z) >= 0);
  for (const [x, z] of mapped) palms.add(x, z);
  for (const [x, z] of mapped) clump(x, z, count(P.mates, posHash(x, z, 40)), P.mateRing, 41);

  // Lawn clumps in the open stretches, by seeded darts over each park's box.
  park.boxes.forEach((b, pi) => {
    const rng = createRng(lampSeed(`lummus:${pi}`));
    const darts = Math.round((b.e - b.w) * (b.s - b.n) * P.dartsPerM2);
    for (let k = 0; k < darts; k++) {
      const x = b.w + rng.next() * (b.e - b.w);
      const z = b.n + rng.next() * (b.s - b.n);
      if (!lawn(x, z) || palms.any(x, z, P.clumpGap)) continue;
      plant(x, z, undefined);
      clump(x, z, count(P.clump, posHash(x, z, 60)) - 1, P.clumpRing, 61);
    }
  });

  // The dune: sea grape through its scrub (thicket) and heath (patches), in the park's box.
  park.boxes.forEach((pb, pi) => {
    const b = { ...pb, e: pb.e + LUMMUS_DUNE_REACH };
    const rng = createRng(lampSeed(`lummus-dune:${pi}`));
    const darts = Math.round((b.e - b.w) * (b.s - b.n) * P.scrubPerM2 * 3);
    for (let k = 0; k < darts; k++) {
      const x = b.w + rng.next() * (b.e - b.w);
      const z = b.n + rng.next() * (b.s - b.n);
      const cls = dune(x, z);
      if (!cls) continue;
      // Heath keeps its share by a second draw: its density over the scrub's.
      if (cls === 'heath' && rng.next() > P.heathPerM2 / P.scrubPerM2) continue;
      if (pathClear(x, z) < 1 || blocked(x, z) || grapes.any(x, z, P.grapeGap) || palms.any(x, z, 2)) continue;
      out.push(grow(x, z, 'seagrape', 'lummus'));
      grapes.add(x, z);
    }
  });
}

function clearBeachPaths(input: MiamiTreeInput, park: AreaIndex, out: MiamiTree[]): void {
  // The scrub-a cards span 5.40 m from the centre at 2.73 m high before horizontal scaling. A centre
  // outside a path can still put a whole card across it. The southernmost cards can reach into the
  // park from just beyond its outline. Preserve the seed sequence, all mapped trees and solid trunks.
  const passages = lummusPassages(input.streets);
  const northClear = northBeachwalkClearance(input.streets);
  let kept = 0;
  for (const t of out) {
    if (!t.solid && t.source === 'street') {
      // Path intersections can put a generated street palm on a narrower branch.
      if (northClear(t.x, t.z) < MIAMI_TRUNK_RADIUS + 0.02) continue;
      if (park.at(t.x, t.z) >= 0 && passages.near(t.x, t.z).some((j) => passages.clearance(j, t.x, t.z) < MIAMI_TRUNK_RADIUS)) continue;
    }
    if (!t.solid && t.species === 'seagrape' && (t.source === 'lummus' || t.source === 'hedge')) {
      // Fit shorter shrubs along the northern dune edges when the species' minimum still fits.
      // Round down to the same decimetres as the baked table so quantisation can't close the path.
      const spread = 2 * scrubSpread(t.source);
      const fits = Math.floor((northClear(t.x, t.z) - 0.1) / spread * 10) / 10;
      if (fits < MIAMI_TREE_SPECS.seagrape.height[0]) continue;
      t.height = Math.min(t.height, fits);
      const reach = spread * (Math.round(t.height * 10) / 10) + 0.1;
      const inBelt = park.boxes.some((b) => t.x >= b.w && t.x <= b.e + LUMMUS_DUNE_REACH && t.z >= b.n - reach && t.z <= b.s + reach);
      if (inBelt && passages.near(t.x, t.z).some((j) => passages.clearance(j, t.x, t.z) < reach)) continue;
    }
    out[kept++] = t;
  }
  out.length = kept;
}

/** Trees in a 256 m tile (grid.ts), by tile key: what a reader takes near it. */
export function treesByTile(trees: readonly { x: number; z: number }[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  trees.forEach((t, i) => {
    const k = tileAt(t.x, t.z);
    const key = tileKey(k.tx, k.tz);
    (out.get(key) ?? out.set(key, []).get(key)!).push(i);
  });
  return out;
}

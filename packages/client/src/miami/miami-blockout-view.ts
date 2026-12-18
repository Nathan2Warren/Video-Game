import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { kasayaView } from './kasaya-view';
import { courthouseView } from './courthouse-view';
import { arshtView } from './arsht-view';
import { olympiaView } from './olympia-view';
import { dupontView } from './dupont-view';
import { blockoutTileBoxes, MIAMI_SITE_BUILDINGS } from '@game/shared/miami-blockout-physics';
import { groundPieces } from '@game/shared/miami-ground';
import { segDistance } from '@game/shared/miami-tables';
import { blockoutTiles, MASSING_FOOT, prismCap, prismRings } from '@game/shared/miami-blockout-code';
import { BRICKELL_AREA, CITY_CENTRE, boxDistance2, groundFieldTouches, isMiamiHero, miamiBaseY, miamiGroundY, MIAMI_GROUND_FIELD, MIAMI_TILE_SLACK, squareIndex, tileKey, TileResidency, type MiamiBlockout, type MiamiGroundField, type TileBox } from '@game/shared';
import { freedomTower, FREEDOM_TOWER_ID, type FreedomTowerFrame } from './freedom-tower';
import { FERRE_PALM_BED, ferrePark, isFerrePark } from './ferre-park';
import { museumPark, MUSEUM_PARK_PRISM_COUNT } from './museum-park';
import { pammGardenCards } from './pamm-gardens';
import type { QualityTier } from '../quality';
import { MUSEUM_PARK_BUILDING } from '@game/shared/miami-museum-park';
import { curvedRows, inRing, roundRing, SAND_FRINGE, sandFringe, type RibbonRow } from './smooth-outline';
import { crestProfile, PARAMOON } from './paramoon';
import { oceanDriveEdges, SOUTH_BEACH_STREETS } from './south-beach-sidewalks';
import { meetsSouthRamp, paveOutsideRamp } from './baywalk-paving';

/**
 * Real Miami's blockout (docs/MIAMI-ISLAND.md, MI3, "every building as plain solid massing at its height"): the streets
 * as ribbons at their widths (asphalt; footways and paths as paving), the parks' grass and the beaches' sand from the
 * land use, and every building as a plain prism with a flat roof: a stucco, cream or concrete tone by id (cooler greys for
 * towers), its roof darker and its walls darker at the foot, its sky light cut (MASSING_AO) so it doesn't fade into the haze.
 * Built in tiles over several frames, nearest the camera first (update), so crossing into range doesn't freeze a
 * frame: flat things merged per FLAT_TILES square and material, buildings per Miami tile (grid.ts: each building in
 * its shipped owner's tile, as its collider is), one draw each. Only the tiles within a reach of the camera are kept
 * (residency.ts, F4 #1572: the far plane and a margin; past it the far proxy, miami-far.ts, draws them), freed again
 * once the camera is a tile's width further off.
 * A hero building (heroes.ts) gets no massing here: its own view draws it (its collider stays).
 * A kit that draws part of a building (a tower's podium: podium-view.ts) takes those prisms over through MassingTakeover.
 */

/** The flat layers' square (grid.ts squareIndex: tiles a side): streets, grass and sand are few triangles, so bigger squares keep their draws down. */
const FLAT_TILES = 2;
/** Heights over Miami's ground (m, world/miami/ground.ts), lowest first; the materials' polygon offsets do the rest at range. */
const GRASS_Y = 0.02;
const SAND_Y = 0.025;
const PAVING_Y = 0.035;
export const ASPHALT_Y = 0.05;
/** Lummus Park and the Boardwalk to 17th (blockout.py). Leave room for the bake's 0.1 m grid within 0.5 m. */
const BEACHWALK = 2;
export const BEACHWALK_INSET = 0.4;
/** A street's mitre at a sharp turn is capped at this many half-widths. */
const MITRE_CAP = 2.5;
/**
 * Streets and paths on Miami's ground are cut exactly along its leaves only within this of the camera (m: one mesh pair
 * round it, remade as it moves NEAR_STEP m): cut everywhere, they were ~560k triangles, most of them far off. Elsewhere
 * each segment is split into pieces no longer than FAR_PIECE m, every vertex at the highest ground under the pieces it
 * joins (so nothing pokes through, and neighbours meet), lifted as the near ones are: centimetres high, sub-pixel there.
 */
const NEAR_DETAIL = 128;
const NEAR_STEP = 48;
const FAR_PIECE = 32;
/** How long (ms) update may spend building tiles a frame (at least one tile is built). */
const BUILD_BUDGET = 3;

export interface BlockoutMaterials {
  asphalt: THREE.Material;
  paving: THREE.Material;
  grass: THREE.Material;
  /** The shore material (vertex color and `wet`). */
  sand: THREE.Material;
  massing: THREE.Material;
  /** The kit's shared day/night factor. Standalone blockout tests run in daylight. */
  night?: THREE.Node<'float'> | undefined;
  /**
   * The Pérez Art Museum's hanging gardens' leaf cards (pamm-gardens.ts) and the tier's density: one more mesh in the
   * museum's tile, under `gardens` (the detail range's root). Absent: the tubes' cores only.
   */
  gardens?: { material: THREE.Material; tier: QualityTier };
}

/**
 * Wall tones by a hash of the building's id: warm stuccos, creams and concrete greys for the town, and for a tower (its
 * top over TOWER_M) cooler, darker glass-and-concrete greys, so a skyline doesn't read as one pale block in the haze.
 */
const TONES = [0xb3a996, 0xa9a397, 0xbcb3a2, 0x9f9a91, 0xa7a092, 0xb6ae9f, 0x969189, 0xaea18c, 0x9ba0a1, 0xc0b8a8].map((c) => new THREE.Color(c));
const TOWER_TONES = [0x8e979c, 0x99a1a4, 0x878f93, 0xa1a6a6, 0x93999a, 0x8a9094].map((c) => new THREE.Color(c));
const TOWER_M = 60;
/** Roofs a shade darker than their walls (the sun lights them far more), and walls darker at the foot (street shade). */
export const ROOF_SHADE = 0.78;
const FOOT_SHADE = 0.74;
/** Height (m) over which a wall comes up from FOOT_SHADE to its full tone. */
const FOOT_FADE = 14;

/**
 * How much of the sky's light the massing takes (its material's ambient occlusion). Fully open, a flat colour lit by the
 * bright sky went its pale grey from a few hundred metres (grazing sheen and fill), and the blockout read as fog.
 */
export const MASSING_AO = 0.6;

/** A building's wall tone (shared with the far proxy, miami-far.ts, so the two meet at the far plane). */
export function massingTone(id: string, top: number): THREE.Color {
  const tones = top >= TOWER_M ? TOWER_TONES : TONES;
  return tones[hash(id) % tones.length]!;
}

/** A wall's shade at height y: darker at the foot. */
export function wallShade(y: number): number {
  return FOOT_SHADE + (1 - FOOT_SHADE) * Math.min(1, Math.max(0, y) / FOOT_FADE);
}

function hash(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * A kit that draws some of a building's prisms itself (docs/miami/ARCHITECTURE.md "Kit replaces massing"). The massing
 * never draws under it and is never split for it: a tile's massing is merged without the prisms the kit has taken, in
 * the frame the kit's own meshes for that tile join the scene (rebuild). Until the kit has a tile's pieces ready it
 * answers `undefined` and the massing draws whole, so a building is never drawn twice and never missing.
 */
export interface MassingTakeover {
  /**
   * Prism `k` of building `b` (its place among the building's prisms): `null` when the kit draws all of it (left out of
   * the massing), a height (m over the building's base) when the kit draws it up to there and the massing starts its
   * walls from there (a shaft standing in a podium), `undefined` when it is the massing's.
   */
  prism(b: number, k: number): number | null | undefined;
  /** A tile's massing has just been merged (first built, or rebuilt after `rebuild`). */
  tileBuilt(key: number, buildings: readonly number[]): void;
  /** A tile's massing has been freed: the kit frees its pieces there too. */
  tileFreed(key: number): void;
  /** Building `b` is left out of the drawing (cut into chunks: setCut), or put back. */
  cut(b: number, cut: boolean): void;
}

/** A tile (buildings) or square (flat layers) the view builds and frees as one. */
interface Unit {
  box: TileBox;
  build(): void;
}

/** Flat squares' keys are tileKey(sx, sz) offset by this, so they never meet a building tile's in one map. */
const FLAT_KEY = 2 ** 33;

type PlanPoint = readonly [number, number];
type Lane = { s: number; depths?: number[]; footway?: boolean; a: PlanPoint; b: PlanPoint; c: PlanPoint; d: PlanPoint; west: number; east: number; north: number; south: number };

/** Leave junctions, driveways and mapped footway landings flush. Clip a
 * kerb line against the four sides of each nearby ribbon in plan. */
function kerbGaps(a: PlanPoint, b: PlanPoint, owner: number, lanes: Lane[], aprons: Float64Array): [number, number][] {
  const west = Math.min(a[0], b[0]) - 0.5, east = Math.max(a[0], b[0]) + 0.5;
  const north = Math.min(a[1], b[1]) - 0.5, south = Math.max(a[1], b[1]) + 0.5;
  const gaps: [number, number][] = [];
  for (const lane of lanes) {
    if (lane.s === owner || lane.east < west || lane.west > east || lane.south < north || lane.north > south) continue;
    // A sidewalk following the kerb (especially the park-side walk)
    // should not erase it. Keep gaps at paths approaching across it.
    if (lane.footway) {
      const dx = lane.d[0] - lane.a[0], dz = lane.d[1] - lane.a[1];
      const ux = b[0] - a[0], uz = b[1] - a[1];
      if (Math.abs(dx * uz - dz * ux) < 0.2 * Math.hypot(dx, dz) * Math.hypot(ux, uz)) continue;
    }
    let lo = 0, hi = 1;
    const cut = (p: PlanPoint, q: PlanPoint) => {
      const dx = q[0] - p[0], dz = q[1] - p[1];
      const margin = Math.hypot(dx, dz) * 0.45;
      const start = dx * (a[1] - p[1]) - dz * (a[0] - p[0]) + margin;
      const end = dx * (b[1] - p[1]) - dz * (b[0] - p[0]) + margin;
      if (start < 0 && end < 0) hi = -1;
      else if (start < 0) lo = Math.max(lo, start / (start - end));
      else if (end < 0) hi = Math.min(hi, start / (start - end));
    };
    cut(lane.a, lane.b);
    cut(lane.b, lane.c);
    cut(lane.c, lane.d);
    cut(lane.d, lane.a);
    if (lo < hi) gaps.push([lo, hi]);
  }
  // A terminal apron widens the carriageway through its kerb.
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const length2 = dx * dx + dz * dz;
  for (let i = 0; i < aprons.length && length2 > 0; i += 2) {
    const x = aprons[i]! - a[0], z = aprons[i + 1]! - a[1];
    const t = (dx * x + dz * z) / length2;
    const disc = 4.4 ** 2 - (x - t * dx) ** 2 - (z - t * dz) ** 2;
    if (disc <= 0) continue;
    const span = Math.sqrt(disc / length2);
    if (t - span < 1 && t + span > 0) gaps.push([t - span, t + span]);
  }
  return gaps.sort((l, r) => l[0] - r[0]);
}

/** Grows a mesh's arrays (positions, normals, uvs or colours, indices). */
class Arrays {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly col: number[] = [];
  /** Warm edging in the near paving batch, on the Beachwalk and kerbs. */
  readonly edges: [number, number][] = [];
  readonly wet: number[] = [];
  /** Sand only: 1 on and in its outline, falling to 0 across its ragged fringe over the lawn (sandFringe). */
  readonly reach: number[] = [];
  readonly idx: number[] = [];
  get vertices(): number {
    return this.pos.length / 3;
  }
  geometry(kind: 'uv' | 'color' | 'shore'): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    if (kind !== 'color') g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (kind !== 'uv') g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.edges.length) {
      const tint = new THREE.BufferAttribute(new Float32Array(this.pos.length).fill(1), 3);
      for (const [start, end] of this.edges) for (let i = start; i < end; i++) tint.setXYZ(i, 0.82, 0.72, 0.61);
      g.setAttribute('color', tint);
    }
    if (kind === 'shore') {
      g.setAttribute('wet', new THREE.Float32BufferAttribute(this.wet, 1));
      g.setAttribute('reach', new THREE.Float32BufferAttribute(this.reach, 1));
    }
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

type CivicMesh = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
type CivicView = (out: Arrays, data: MiamiBlockout, b: number, base: number, night: THREE.Node<'float'>, field: MiamiGroundField | null) => CivicMesh[];
const CIVIC: Readonly<Partial<Record<string, CivicView>>> = {
  'dt-w25312625': kasayaView,
  'dt-w128452685': kasayaView,
  'dt-w128452681': kasayaView,
  'dt-w741593660': kasayaView,
  'dt-w294683600': courthouseView,
  'dt-w314061996': arshtView,
  'dt-w316752905': arshtView,
  'dt-w467892172': olympiaView,
  'dt-w467892175': olympiaView,
  'dt-w484573208': olympiaView,
  'dt-w467891295': dupontView,
};

export class MiamiBlockoutView {
  /** Glazing and signs have their own materials, but share their building's lifetime and cut. */
  private readonly civic = new Map<number, CivicMesh[]>();
  readonly group = new THREE.Group();
  /** Each built unit's meshes (to free it whole). */
  private readonly built = new Map<number, THREE.Mesh[]>();
  /** The units' builds, by key. */
  private readonly units = new Map<number, Unit>();
  /** Which units are wanted (built or queued) round the camera. */
  private readonly residency: TileResidency;
  /** Flat squares (box, segments): where the near ribbons look for theirs. */
  private readonly squares: { box: TileBox; segments: readonly [number, number][] }[] = [];
  /**
   * Each built flat square's far ribbons (by its key): per mesh, each segment's run in its index (by its first point), and
   * a copy of the whole index made at the first hiding, to put a segment back from (as setCut does for buildings).
   */
  private readonly farRuns = new Map<number, { mesh: THREE.Mesh; runs: Map<number, readonly [number, number]>; whole: ArrayLike<number> | null }[]>();
  /** The near ribbons round the camera (NEAR_DETAIL): where they were made, their segments (hidden in the far ones), their meshes, the job making the next. */
  private near: { at: string; segments: Set<number>; meshes: THREE.Mesh[] } = { at: '', segments: new Set(), meshes: [] };
  private nearJob: { at: string; job: Generator<void, { segments: Set<number>; roads: Arrays; paths: Arrays }> } | null = null;
  /** Units wanted and not built yet. */
  private readonly queue: number[] = [];
  /** Heroes skipped in each built unit (their massing is drawn by their own views). */
  private readonly unitHeroes = new Map<number, number>();
  /** The unit being built now (add() files its meshes under it). */
  private building = 0;
  /** The buildings massed together, by tile (grid.ts tileKey; tests check it against the colliders'). */
  readonly massingTiles: ReadonlyMap<number, readonly number[]>;
  /** What's drawn now (tests and the debug readout). */
  readonly counts = { buildings: 0, heroesSkipped: 0, streets: 0, grass: 0, sand: 0, tiles: 0, triangles: 0 };
  /**
   * Buildings left out of their tile's massing (setCut): cut into chunks and drawn by their own mesh
   * (miami-poly-view.ts, F6 #1574). Kept apart from the tiles' residency: a tile built later is built without them.
   */
  private frostGlass: THREE.Mesh | null = null;
  private readonly cut = new Set<number>();
  /** Each building's tile (the key of massingTiles). */
  private readonly tileOf: Float64Array;
  /**
   * Each built tile's massing: its mesh, each building's run in its index ([start, count], recorded as the tile is
   * merged), and a copy of the whole index made at its first cut-out, to put a building's triangles back from.
   */
  private readonly massed = new Map<number, { mesh: THREE.Mesh; runs: Map<number, readonly [number, number]>; whole: ArrayLike<number> | null }>();
  /** The kit that draws some prisms itself (setTakeover): asked as each tile is merged. */
  private takeover: MassingTakeover | null = null;
  /** Told where the Freedom Tower stands each time its tile's massing is built (its night light: freedom-tower-light.ts). */
  onFreedomTower: ((frame: FreedomTowerFrame) => void) | null = null;
  /** Told the Pérez Art Museum's base each time its tile's massing is built (its night light: pamm-light.ts). */
  onPamm: ((base: number) => void) | null = null;
  /**
   * The museum's hanging gardens' leaves, while its tile is built (hidden while its building is cut into chunks): under
   * `group` when there are leaves to draw (the owner gives it a detail range), freed with the tile.
   */
  readonly gardens = new THREE.Group();
  private pammLeaves: { b: number; mesh: THREE.Mesh } | null = null;

  constructor(
    private readonly d: MiamiBlockout,
    private readonly materials: BlockoutMaterials,
    /** Miami's ground heights (ground.ts): what the buildings, streets and parks stand on. */
    private readonly field: MiamiGroundField | null = MIAMI_GROUND_FIELD,
  ) {
    this.group.name = 'miami-blockout';
    this.gardens.name = 'pamm-gardens';
    if (materials.gardens) this.group.add(this.gardens);
    // The dedicated paving material also draws the near Beachwalk's tinted paver course.
    materials.paving.vertexColors = true;
    const boxes = new Map<number, TileBox>();
    // Buildings, by their tile (the same grouping and boxes as their colliders: blockout-physics.ts).
    this.massingTiles = blockoutTiles(d);
    // (Tile keys run past 32 bits: grid.ts tileKey.)
    this.tileOf = new Float64Array(d.ids.length).fill(-1);
    const tileBoxes = blockoutTileBoxes(d);
    for (const [key, buildings] of this.massingTiles) {
      for (const b of buildings) this.tileOf[b] = key;
      boxes.set(key, tileBoxes.get(key)!);
      this.units.set(key, { box: tileBoxes.get(key)!, build: () => this.massing(buildings) });
    }
    // Streets (each segment to the square of its middle) and land use (each polygon to its first vertex's), by flat
    // square, its box what it holds (a park or a street can run past the square's edge).
    const flat = new Map<number, { segments: [number, number][]; uses: number[]; box: TileBox }>();
    const at = (x: number, z: number) => {
      const key = FLAT_KEY + tileKey(squareIndex(x, FLAT_TILES), squareIndex(z, FLAT_TILES));
      return flat.get(key) ?? flat.set(key, { segments: [], uses: [], box: { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity } }).get(key)!;
    };
    const grow = (b: TileBox, x: number, z: number) => {
      b.west = Math.min(b.west, x);
      b.east = Math.max(b.east, x);
      b.north = Math.min(b.north, z);
      b.south = Math.max(b.south, z);
    };
    for (let s = 0; s < d.streetKind.length; s++) {
      for (let p = d.streetStart[s]!; p + 1 < d.streetStart[s + 1]!; p++) {
        const sq = at((d.streetXz[p * 2]! + d.streetXz[p * 2 + 2]!) / 2, (d.streetXz[p * 2 + 1]! + d.streetXz[p * 2 + 3]!) / 2);
        sq.segments.push([s, p]);
        grow(sq.box, d.streetXz[p * 2]!, d.streetXz[p * 2 + 1]!);
        grow(sq.box, d.streetXz[p * 2 + 2]!, d.streetXz[p * 2 + 3]!);
      }
    }
    for (let u = 0; u < d.useKind.length; u++) {
      const v = d.useRingStart[d.useRing[u]!]!;
      const sq = at(d.useXz[v * 2]!, d.useXz[v * 2 + 1]!);
      sq.uses.push(u);
      for (let k = d.useRingStart[d.useRing[u]!]!; k < d.useRingStart[d.useRing[u]! + 1]!; k++) grow(sq.box, d.useXz[k * 2]!, d.useXz[k * 2 + 1]!);
    }
    this.counts.streets = d.streetKind.length;
    for (const [key, sq] of flat) {
      boxes.set(key, sq.box);
      this.units.set(key, { box: sq.box, build: () => this.flat(key, sq.segments, sq.uses) });
      if (sq.segments.length) this.squares.push(sq);
    }
    this.residency = new TileResidency(boxes);
  }

  /** Units wanted and not built yet. */
  get pending(): number {
    return this.queue.length;
  }

  /** Units (building tiles and flat squares) it has in all. */
  get size(): number {
    return this.units.size;
  }

  /** Units built now. */
  get loaded(): number {
    return this.built.size;
  }

  /** Whether a unit (a building tile's key) is built. */
  has(key: number): boolean {
    return this.built.has(key);
  }

  /**
   * Takes the units within `reach` m of (x, z), frees those past `free` m, and builds the wanted ones nearest first for
   * up to `budget` ms (at least one).
   */
  update(x: number, z: number, budget = BUILD_BUDGET, reach = Infinity, free = reach + MIAMI_TILE_SLACK): void {
    const at = [{ x, z }];
    for (const key of this.residency.drop(at, free)) this.free(key);
    for (const key of this.residency.want(at, reach)) {
      this.residency.add(key);
      this.queue.push(key);
    }
    if (this.field) this.updateNear(x, z);
    if (!this.queue.length) return;
    // Nearest first (the camera moves: sorted again each frame there's work, a few hundred at most).
    this.queue.sort((a, b) => boxDistance2(this.units.get(b)!.box, x, z) - boxDistance2(this.units.get(a)!.box, x, z));
    const start = performance.now();
    do this.buildUnit(this.queue.pop()!);
    while (this.queue.length && performance.now() - start < budget);
  }

  /** Builds every unit now (tests, and the draw gate's whole-Miami view). */
  buildAll(): void {
    for (const key of this.residency.want([], Infinity)) {
      this.residency.add(key);
      this.queue.push(key);
    }
    while (this.queue.length) this.buildUnit(this.queue.pop()!);
  }

  private buildUnit(key: number): void {
    this.building = key;
    this.built.set(key, []);
    this.units.get(key)!.build();
  }

  /** The kit that takes prisms over from here on (one; tiles already built stay as they are until it asks for a rebuild). */
  setTakeover(takeover: MassingTakeover | null): void {
    this.takeover = takeover;
    // What is built already: the kit hears of each tile as if it had just been merged.
    if (takeover) for (const key of this.built.keys()) if (this.massingTiles.has(key)) takeover.tileBuilt(key, this.massingTiles.get(key)!);
  }

  /**
   * Merges a built tile's massing again, now (the kit's pieces for it are ready: MassingTakeover): the old mesh goes and
   * the new one comes in the same call, so no frame draws both or neither. A tile that isn't built is left alone (it
   * asks the kit when it is).
   */
  rebuild(key: number): void {
    if (!this.massingTiles.has(key) || !this.built.has(key)) return;
    this.drop(key);
    this.buildUnit(key);
  }

  /** Frees a unit: its meshes and their geometry, and its counts. */
  private free(key: number): void {
    this.residency.remove(key);
    this.farRuns.delete(key);
    const q = this.queue.indexOf(key);
    if (q >= 0) this.queue.splice(q, 1);
    if (!this.built.has(key)) return;
    this.drop(key);
    if (this.massingTiles.has(key)) this.takeover?.tileFreed(key);
  }

  /** Takes a built unit's meshes out and frees them (free, rebuild). */
  private drop(key: number): void {
    const meshes = this.built.get(key);
    if (!meshes) return;
    for (const b of this.civic.keys()) if (this.tileOf[b] === key) this.dropCivic(b);
    for (const m of meshes) {
      if (m === this.pammLeaves?.mesh) this.pammLeaves = null;
      m.removeFromParent();
      this.counts.tiles--;
      this.counts.triangles -= m.geometry.index!.count / 3;
      this.counts.buildings -= (m.userData.buildings as number | undefined) ?? 0;
      m.geometry.dispose();
    }
    this.counts.heroesSkipped -= this.unitHeroes.get(key) ?? 0;
    this.unitHeroes.delete(key);
    this.built.delete(key);
    this.massed.delete(key);
  }

  private dropCivic(b: number): void {
    for (const mesh of this.civic.get(b)!) {
      mesh.removeFromParent();
      this.counts.tiles--;
      this.counts.triangles -= mesh.geometry.index!.count / 3;
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.civic.delete(b);
  }

  /**
   * Leaves building `b` (its blockout index) out of its tile's massing, or puts it back: a building cut into chunks is
   * drawn by its own mesh until its rebuild. The tile's geometry is not rebuilt: the building's triangles in the
   * tile's index become empty ones (three equal indices, which draw nothing) and come back from a copy, in the frame
   * of the call. A tile that isn't built is built without the buildings left out.
   */
  setCut(b: number, cut: boolean): void {
    if (cut === this.cut.has(b)) return;
    if (cut) this.cut.add(b);
    else this.cut.delete(b);
    if (this.frostGlass && this.d.ids[b] === MUSEUM_PARK_BUILDING) this.frostGlass.visible = !cut;
    this.takeover?.cut(b, cut);
    for (const mesh of this.civic.get(b) ?? []) mesh.visible = !cut;
    if (this.pammLeaves?.b === b) this.pammLeaves.mesh.visible = !cut;
    const tile = this.massed.get(this.tileOf[b] ?? -1);
    const run = tile?.runs.get(b);
    if (!tile || !run) return;
    const index = tile.mesh.geometry.index!;
    const live = index.array as Uint16Array | Uint32Array;
    tile.whole ??= live.slice();
    if (cut) live.fill(0, run[0], run[0] + run[1]);
    else for (let i = run[0]; i < run[0] + run[1]; i++) live[i] = tile.whole[i]!;
    index.needsUpdate = true;
  }

  /** Building `b`'s run in its tile's index ([start, count]) while its tile is built (tests). */
  massingRun(b: number): readonly [number, number] | undefined {
    return this.massed.get(this.tileOf[b] ?? -1)?.runs.get(b);
  }

  /** Whether building `b` is left out of the massing (setCut). */
  isCut(b: number): boolean {
    return this.cut.has(b);
  }

  /** How many buildings are left out of the massing (tests and the debug readout). */
  get cutCount(): number {
    return this.cut.size;
  }

  /** Building `b`'s triangles drawn in its tile's massing now (tests): 0 when it is left out or its tile isn't built. */
  massingTriangles(b: number): number {
    const tile = this.massed.get(this.tileOf[b] ?? -1);
    const run = tile?.runs.get(b);
    if (!tile || !run) return 0;
    const live = tile.mesh.geometry.index!.array;
    let n = 0;
    for (let i = run[0]; i < run[0] + run[1]; i += 3) if (live[i] !== live[i + 1] || live[i + 1] !== live[i + 2]) n++;
    return n;
  }

  private add(g: THREE.BufferGeometry, material: THREE.Material, name: string, shadows: boolean, parent: THREE.Object3D = this.group): THREE.Mesh | null {
    if (!g.index?.count) {
      g.dispose();
      return null;
    }
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.castShadow = shadows;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    parent.add(mesh);
    this.built.get(this.building)!.push(mesh);
    this.counts.tiles++;
    this.counts.triangles += g.index.count / 3;
    return mesh;
  }

  /** One tile's buildings: walls (flat-shaded, four vertices an edge), roofs, and the underside of a raised part. */
  private massing(buildings: readonly number[]): void {
    const d = this.d;
    const a = new Arrays();
    const colour = new THREE.Color();
    let [massed, heroes] = [0, 0];
    const runs = new Map<number, readonly [number, number]>();
    for (const b of buildings) {
      const id = d.ids[b]!;
      // City Centre has hero collision but uses the tower kit's per-prism takeover below.
      // Keep its massing until the streamed tile has finished building.
      if (isMiamiHero(id) && id !== CITY_CENTRE) {
        heroes++;
        continue;
      }
      if (MIAMI_SITE_BUILDINGS.has(id)) continue;
      massed++;
      const first = a.idx.length;
      let tallest = 0;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) tallest = Math.max(tallest, d.prismTop[p]!);
      const tone = massingTone(id, tallest);
      // Its base on Miami's ground (ground.ts miamiBaseY): the prisms' heights are over it, as its collider's are.
      const base = miamiBaseY(d, b, this.field);
      const draw = CIVIC[id];
      if (draw) {
        const details = draw(a, d, b, base, this.materials.night ?? float(0), this.field);
        runs.set(b, [first, a.idx.length - first]);
        if (details.length) this.civic.set(b, details);
        for (const mesh of details) {
          mesh.visible = !this.cut.has(b);
          this.group.add(mesh);
          this.counts.tiles++;
          this.counts.triangles += mesh.geometry.index!.count / 3;
        }
        continue;
      }
      // A landmark drawn in full in the massing (its collider stays its prisms): freed and cut with it, no draw of its own.
      if (id === FREEDOM_TOWER_ID) {
        this.onFreedomTower?.(freedomTower(a, d, b, base));
        runs.set(b, [first, a.idx.length - first]);
        continue;
      }
      // The Frost and Pérez museums' prisms (the last of their building's) are their colliders; frost.ts and pamm.ts draw them.
      const museum = id === MUSEUM_PARK_BUILDING;
      const drawn = museum ? d.buildingPrism[b + 1]! - MUSEUM_PARK_PRISM_COUNT : d.buildingPrism[b + 1]!;
      for (let p = d.buildingPrism[b]!; p < drawn; p++) {
        // A prism a kit draws (a tower's podium) is left out; a shaft standing in one starts at its roof, with no
        // underside (it sits on the kit's roof there).
        const taken = this.takeover?.prism(b, p - d.buildingPrism[b]!);
        if (taken === null) continue;
        // Before the landmark kit loads, close the oval with one sloping
        // cap. The detailed kit adds the three white roof returns.
        // Each of the two shoulder slabs rests on a closed lower roof.
        const zone = id === PARAMOON ? p - d.buildingPrism[b]! : -1;
        if (zone >= 1 && zone <= 3) continue;
        const from = taken !== undefined && taken > d.prismBottom[p]! && taken < d.prismTop[p]! ? taken : undefined;
        const raised = from === undefined && d.prismBottom[p]! > 0;
        const above = from ?? (raised ? d.prismBottom[p]! : MASSING_FOOT);
        const bottom = base + above;
        const top = base + d.prismTop[p]!;
        const rings = prismRings(d, p);
        const crest = zone === 6 ? crestProfile(rings[0]!).height : undefined;
        // Each ring's walls, facing out (the outline counter-clockwise, holes clockwise, as prismCap winds them).
        const foot = colour.copy(tone).multiplyScalar(wallShade(above)).toArray();
        const head = colour.copy(tone).multiplyScalar(wallShade(d.prismTop[p]!)).toArray();
        rings.forEach((ring, k) => {
          let area = 0;
          for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
          // Outward: right of the walk for a ring wound counter-clockwise (x right, z up); holes the other way.
          const sign = (area > 0) === (k === 0) ? 1 : -1;
          for (let i = 0; i < ring.length; i++) {
            const [x0, z0] = ring[i]!;
            const [x1, z1] = ring[(i + 1) % ring.length]!;
            const len = Math.hypot(x1 - x0, z1 - z0);
            if (len < 1e-3) continue;
            const [nx, nz] = [(sign * (z1 - z0)) / len, (sign * -(x1 - x0)) / len];
            const v0 = a.vertices;
            a.pos.push(x0, bottom, z0, x1, bottom, z1, x1, crest ? base + crest(z1) : top, z1, x0, crest ? base + crest(z0) : top, z0);
            for (let q = 0; q < 4; q++) a.nrm.push(nx, 0, nz);
            a.col.push(...foot, ...foot, ...head, ...head);
            // Front face towards the normal: (v0, v2, v1) faces (dz, 0, -dx).
            if (sign > 0) a.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
            else a.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          }
        });
        // Ground wings at a covered street end exactly at the soffit of
        // the full footprint. Only that slab's underside faces the road.
        if (d.prismBottom[p] === 0 && d.prismTop[p] === d.prismBottom[d.buildingPrism[b]!]) continue;
        const cap = prismCap(rings);
        colour.copy(tone).multiplyScalar(ROOF_SHADE);
        for (const [y, up] of raised && zone < 4 ? ([[top, 1], [bottom, -1]] as const) : ([[top, 1]] as const)) {
          const v0 = a.vertices;
          for (const [x, z] of cap.ring) {
            a.pos.push(x, crest ? base + crest(z) : y, z);
            a.nrm.push(0, up, 0);
            a.col.push(colour.r, colour.g, colour.b);
          }
          for (let t = 0; t < cap.tris.length; t += 3) {
            if (up > 0) a.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 1]!, v0 + cap.tris[t + 2]!);
            else a.idx.push(v0 + cap.tris[t]!, v0 + cap.tris[t + 2]!, v0 + cap.tris[t + 1]!);
          }
        }
      }
      if (museum) {
        const { g: glass, m } = museumPark(a, base);
        this.frostGlass = this.add(glass, m, 'miami-frost-glass', true);
        if (this.frostGlass) this.frostGlass.visible = !this.cut.has(b);
        glass.addEventListener('dispose', () => { this.frostGlass = null; });
        this.onPamm?.(base);
        const g = this.materials.gardens;
        const mesh = g ? this.add(pammGardenCards(base, g.tier), g.material, 'pamm-gardens', false, this.gardens) : null;
        if (mesh) {
          mesh.visible = !this.cut.has(b);
          this.pammLeaves = { b, mesh };
        }
      }
      runs.set(b, [first, a.idx.length - first]);
    }
    // (The tile's counts are kept by unit, so freeing it takes them off: free.)
    const mesh = this.add(a.geometry('color'), this.materials.massing, 'miami-massing', true);
    this.counts.heroesSkipped += heroes;
    if (heroes) this.unitHeroes.set(this.building, heroes);
    if (mesh) {
      this.counts.buildings += massed;
      mesh.userData.buildings = massed;
      mesh.userData.tile = this.building;
      const tile = { mesh, runs, whole: null as ArrayLike<number> | null };
      this.massed.set(this.building, tile);
      // The buildings cut into chunks while this tile was out (or before it was first built) stay out of it.
      const index = mesh.geometry.index!.array as Uint16Array | Uint32Array;
      for (const b of buildings) {
        const run = this.cut.has(b) ? runs.get(b) : undefined;
        if (!run) continue;
        tile.whole ??= index.slice();
        index.fill(0, run[0], run[0] + run[1]);
      }
    }
    this.takeover?.tileBuilt(this.building, buildings);
  }

  /** One flat tile: its street segments (asphalt, paving: far ribbons) and its land use (grass, sand). */
  private flat(key: number, segments: readonly [number, number][], uses: readonly number[]): void {
    const d = this.d;
    this.ribbons(key, segments);
    const grass = new Arrays();
    const sand = new Arrays();
    for (const u of uses) {
      if (isFerrePark(d, u)) {
        const { paths, rail } = ferrePark(d, this.field);
        // Meet the park lawn just below its surface in the same grass draw.
        this.onGround(grass, FERRE_PALM_BED, GRASS_Y - 0.003, false);
        this.add(paths, this.materials.paving, 'miami-ferre-paths', false);
        this.add(rail, this.materials.massing, 'miami-ferre-park', false);
      }
      const isSand = d.useKind[u] === 1;
      const out = isSand ? sand : grass;
      const y = isSand ? SAND_Y : GRASS_Y;
      const rings: THREE.Vector2[][] = [];
      for (let k = d.useRing[u]!; k < d.useRing[u + 1]!; k++) {
        const ring: THREE.Vector2[] = [];
        const traced: [number, number][] = [];
        for (let v = d.useRingStart[k]!; v < d.useRingStart[k + 1]!; v++) traced.push([d.useXz[v * 2]!, d.useXz[v * 2 + 1]!]);
        // Its corners rounded: OSM's straight runs drawn as they come read as hard polygon corners (Lummus Park).
        for (const [x, z] of roundRing(traced)) ring.push(new THREE.Vector2(x, z));
        rings.push(ring);
      }
      const tris = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1));
      const flat = rings.flat();
      if (this.onField(flat.map((v) => [v.x, v.y]))) {
        // Over height data: each triangle laid on the ground, cut along the samples.
        this.onGroundMesh(out, flat.map((v) => [v.x, v.y] as const), tris.flat(), y, isSand);
        if (isSand) this.fringe(out, rings);
        this.counts[isSand ? 'sand' : 'grass']++;
        continue;
      }
      const v0 = out.vertices;
      for (const v of rings.flat()) {
        out.pos.push(v.x, y, v.y);
        out.nrm.push(0, 1, 0);
        out.uv.push(v.x, -v.y);
        if (isSand) {
          out.col.push(1.0 * 0.98, 0.88 * 0.98, 0.7 * 0.98);
          out.wet.push(0);
          out.reach.push(1);
        }
      }
      for (const t of tris) {
        const [pi, pj, pk] = [v0 + t[0]!, v0 + t[1]!, v0 + t[2]!];
        // Up-facing: (pj - pi) x (pk - pi) has +y when the turn is clockwise with x right and z up.
        const [xi, zi, xj, zj, xk, zk] = [out.pos[pi * 3]!, out.pos[pi * 3 + 2]!, out.pos[pj * 3]!, out.pos[pj * 3 + 2]!, out.pos[pk * 3]!, out.pos[pk * 3 + 2]!];
        const cy = (zj - zi) * (xk - xi) - (xj - xi) * (zk - zi);
        if (cy >= 0) out.idx.push(pi, pj, pk);
        else out.idx.push(pi, pk, pj);
      }
      if (isSand) this.fringe(out, rings);
      this.counts[isSand ? 'sand' : 'grass']++;
    }
    this.add(grass.geometry('uv'), this.materials.grass, 'miami-grass', false);
    this.add(sand.geometry('shore'), this.materials.sand, 'miami-sand', false);
  }

  /** Every lawn's outline with its box, for sandFringe's test of what lies round a beach (built on first use). */
  private lawns: { box: TileBox; ring: [number, number][] }[] | null = null;

  /** Whether (x, z) lies on a lawn (in a grass polygon's outline; its holes aside: a fringe over one is a few metres). */
  private onLawn(x: number, z: number): boolean {
    const d = this.d;
    if (!this.lawns) {
      this.lawns = [];
      for (let u = 0; u < d.useKind.length; u++) {
        if (d.useKind[u] !== 0) continue;
        const k = d.useRing[u]!;
        const ring: [number, number][] = [];
        const box = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
        for (let v = d.useRingStart[k]!; v < d.useRingStart[k + 1]!; v++) {
          const [px, pz] = [d.useXz[v * 2]!, d.useXz[v * 2 + 1]!];
          ring.push([px, pz]);
          [box.west, box.east, box.north, box.south] = [Math.min(box.west, px), Math.max(box.east, px), Math.min(box.north, pz), Math.max(box.south, pz)];
        }
        this.lawns.push({ box, ring });
      }
    }
    return this.lawns.some(({ box, ring }) => x >= box.west && x <= box.east && z >= box.north && z <= box.south && inRing(ring, x, z));
  }

  /**
   * A sand polygon's ragged fringe over the lawn round it (sandFringe), in the sand's own mesh at its height: the
   * material cuts it along noise by `reach`, so the beach meets the grass in drifts, not a ruled polygon edge.
   */
  private fringe(out: Arrays, rings: readonly THREE.Vector2[][]): void {
    rings.forEach((r, i) => {
      for (const { pts, reach } of sandFringe(r.map((v) => [v.x, v.y] as const), i > 0, (x, z) => this.onLawn(x, z))) {
        if (this.onField(pts)) {
          // Reach by distance from the inner edge (pts[0] to pts[1]), across the strip.
          const [[ax, az], [bx, bz]] = [pts[0]!, pts[1]!];
          const len = Math.hypot(bx - ax, bz - az) || 1;
          const at = (x: number, z: number) => Math.max(0, Math.min(1, 1 - Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / len / SAND_FRINGE));
          for (const tri of [[pts[0]!, pts[1]!, pts[2]!], [pts[0]!, pts[2]!, pts[3]!]]) groundPieces(this.field, tri, (q, ys) => this.piece(out, q, ys, SAND_Y, true, at));
          continue;
        }
        const v0 = out.vertices;
        pts.forEach(([x, z], k) => {
          out.pos.push(x, SAND_Y, z);
          out.nrm.push(0, 1, 0);
          out.uv.push(x, -z);
          out.col.push(1.0 * 0.98, 0.88 * 0.98, 0.7 * 0.98);
          out.wet.push(0);
          out.reach.push(reach[k]!);
        });
        upFacing(out, v0);
      }
    });
  }

  /**
   * A flat square's street segments as ribbons at their widths (asphalt; footways and paths as paving): off the height
   * data flat at their lifts, on it split into FAR_PIECE m pieces raised to the highest ground under them (farRibbon).
   * Each segment's run is kept, so the near ribbons (updateNear) can take its place.
   */
  private ribbons(key: number, segments: readonly [number, number][]): void {
    const d = this.d;
    const roads = new Arrays();
    const paths = new Arrays();
    const runs = [new Map<number, readonly [number, number]>(), new Map<number, readonly [number, number]>()];
    for (const [s, p] of segments) {
      const w = d.streetWidth[s]! / 2;
      const kind = d.streetKind[s] === 0 ? 0 : 1;
      const out = kind === 0 ? roads : paths;
      const y = kind === 0 ? ASPHALT_Y : PAVING_Y;
      const rows = this.rows(s, p, w);
      const corners = rows.flat();
      const onField = this.onField(corners);
      // Keep the same cut on the coarse tile and its detailed replacement.
      // Terrain can arrive between those two builds.
      const landing = d.streetKind[s] === 1 && meetsSouthRamp(corners);
      if (onField || landing) {
        const start = out.idx.length;
        if (onField) {
          this.farRibbon(out, s, p, w, y);
          if (landing) this.clipLanding(out, start);
        } else this.landingPaths(out, rows, null);
        runs[kind]!.set(p, [start, out.idx.length - start]);
        continue;
      }
      // Recover the triangles spent on lane-width boundaries in the flat
      // fallback. Skip at most one row where both edges stay within 3 cm.
      // Keep all endpoints and all terrain-conforming ribbons above.
      for (let j = 0; j + 1 < rows.length;) {
        let next = j + 1;
        if (j + 2 < rows.length && rows[next]!.every(([x, z], k) =>
          segDistance(x, z, ...rows[j]![k]!, ...rows[j + 2]![k]!) < 0.03)) next++;
        const v0 = out.vertices;
        for (const [x, z] of [rows[j]![0], rows[j]![1], rows[next]![1], rows[next]![0]]) {
          out.pos.push(x, y, z);
          out.uv.push(x, -z);
          out.nrm.push(0, 1, 0);
        }
        upFacing(out, v0);
        j = next;
      }
    }
    const entries = [];
    for (const [k, m] of [this.add(roads.geometry('uv'), this.materials.asphalt, 'miami-streets', false), this.add(paths.geometry('uv'), this.materials.paving, 'miami-paths', false)].entries()) {
      if (m && runs[k]!.size) entries.push({ mesh: m, runs: runs[k]!, whole: null });
    }
    this.farRuns.set(key, entries);
    this.hideFar(this.near.segments, true, entries);
  }

  /**
   * Segment p of street s as rows (left, right) `w` m each side: a road's one mitred quad; a walk's curve through its
   * points (curvedRows), so a serpentine path bends instead of kinking at every OSM node.
   */
  private rows(s: number, p: number, w: number): (readonly [readonly [number, number], readonly [number, number]])[] {
    const d = this.d;
    const [first, last] = [d.streetStart[s]!, d.streetStart[s + 1]! - 1];
    if (d.streetKind[s] !== 0) return curvedRows(d.streetXz, p, first, last, w, d.streetKind[s] === BEACHWALK ? BEACHWALK_INSET : undefined);
    const [a, b, c, e] = segmentQuad(d.streetXz, p, first, last, w);
    return [[a, b], [e, c]];
  }

  // Keep the distant path on its original planes. Resampling the ground here
  // would break the shared edge heights computed by farRibbon for the next span.
  private clipLanding(out: Arrays, start: number): void {
    const indices = out.idx.splice(start);
    const vertex = (i: number) => new THREE.Vector3().fromArray(out.pos, i * 3);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i]!, b = indices[i + 1]!, c = indices[i + 2]!;
      const tri = [vertex(a), vertex(b), vertex(c)] as const;
      const plan = tri.map((v) => [v.x, v.z] as const);
      if (!meetsSouthRamp(plan)) {
        out.idx.push(a, b, c);
        continue;
      }
      const { normal, constant } = new THREE.Plane().setFromCoplanarPoints(...tri);
      if (Math.abs(normal.y) < 1e-8) continue;
      paveOutsideRamp(plan, (points) => {
        if (points.length < 3) return;
        const y = points.map(([x, z]) => -(constant + normal.x * x + normal.z * z) / normal.y);
        this.piece(out, points, y, 0, false);
      });
    }
  }

  private landingPaths(out: Arrays, rows: ReturnType<typeof curvedRows>, field: MiamiGroundField | null): void {
    const pave = (poly: readonly (readonly [number, number])[]) =>
      groundPieces(field, poly, (pts, ys) => this.piece(out, pts, ys, PAVING_Y, false));
    for (let j = 0; j + 1 < rows.length; j++) {
      const [[a, b], [d, c]] = [rows[j]!, rows[j + 1]!];
      paveOutsideRamp([a, b, c], pave);
      paveOutsideRamp([a, c, d], pave);
    }
  }

  /** Hides (or shows again) segments' far ribbons, in every built square or the entries given. */
  private hideFar(segments: Iterable<number>, hide: boolean, entries = [...this.farRuns.values()].flat()): void {
    for (const e of entries) {
      const index = e.mesh.geometry.index!;
      const live = index.array as Uint16Array | Uint32Array;
      let changed = false;
      for (const p of segments) {
        const run = e.runs.get(p);
        if (!run) continue;
        e.whole ??= live.slice();
        if (hide) live.fill(0, run[0], run[0] + run[1]);
        else for (let i = run[0]; i < run[0] + run[1]; i++) live[i] = e.whole[i]!;
        changed = true;
      }
      if (changed) index.needsUpdate = true;
    }
  }

  /**
   * The near ribbons: the segments on the ground within NEAR_DETAIL of the camera (snapped to NEAR_STEP) cut exactly
   * along its leaves, a few dozen a step over frames, then swapped in for their far ones in one frame.
   */
  private updateNear(x: number, z: number): void {
    const [sx, sz] = [Math.round(x / NEAR_STEP) * NEAR_STEP, Math.round(z / NEAR_STEP) * NEAR_STEP];
    const at = `${sx},${sz}`;
    if (at !== this.near.at && this.nearJob?.at !== at) this.nearJob = { at, job: this.nearRibbons(sx, sz) };
    if (!this.nearJob) return;
    const start = performance.now();
    for (;;) {
      const r = this.nearJob.job.next();
      if (r.done) {
        this.swapNear(this.nearJob.at, r.value);
        this.nearJob = null;
        return;
      }
      if (performance.now() - start > BUILD_BUDGET) return;
    }
  }

  private *nearRibbons(cx: number, cz: number): Generator<void, { segments: Set<number>; roads: Arrays; paths: Arrays }> {
    const d = this.d;
    const roads = new Arrays();
    const paths = new Arrays();
    const segments = new Set<number>();
    const lanes: Lane[] = [];
    const beach = boxDistance2(SOUTH_BEACH_STREETS, cx, cz) <= (2 * NEAR_DETAIL) ** 2;
    const verges = beach || boxDistance2(BRICKELL_AREA, cx, cz) <= (2 * NEAR_DETAIL) ** 2;
    const r2 = NEAR_DETAIL * NEAR_DETAIL;
    let work = 0;
    for (const sq of this.squares) {
      if (boxDistance2(sq.box, cx, cz) > r2) continue;
      for (const [s, p] of sq.segments) {
        const w = d.streetWidth[s]! / 2;
        const rows = this.rows(s, p, w);
        const corners = rows.flat();
        let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
        for (const [qx, qz] of corners) [west, east, north, south] = [Math.min(west, qx), Math.max(east, qx), Math.min(north, qz), Math.max(south, qz)];
        if (boxDistance2({ west, east, north, south }, cx, cz) > r2 || !this.onField(corners)) continue;
        const [out, y] = d.streetKind[s] === 0 ? [roads, ASPHALT_Y] : [paths, PAVING_Y];
        if (d.streetKind[s] === 1 && meetsSouthRamp(corners)) this.landingPaths(paths, rows, this.field);
        else for (let j = 0; j + 1 < rows.length; j++) {
          if (d.streetKind[s] === BEACHWALK) {
            this.beachwalk(out, rows[j]!, rows[j + 1]!, w * 2);
            continue;
          }
          const [[q0, q1], [q3, q2]] = [rows[j]!, rows[j + 1]!];
          if (d.sidewalk[s]! & 128) {
            for (const strip of oceanDriveEdges(q0, q1, q2, q3, w * 2)) {
              lanes.push({ ...strip, s, west: west - 5, east: east + 5, north: north - 5, south: south + 5 });
            }
          } else if (verges) lanes.push({ s, a: q0, b: q1, c: q2, d: q3, west, east, north, south,
            footway: d.streetKind[s] !== 0 });
          this.onGround(out, [q0, q1, q2], y, false);
          this.onGround(out, [q0, q2, q3], y, false);
        }
        segments.add(p);
        if (++work % 24 === 0) yield;
      }
    }
    for (const lane of lanes) {
      if (!d.sidewalk[lane.s]) continue;
      this.sidewalks(paths, lane, lanes);
      if (++work % 8 === 0) yield;
    }
    for (let i = 0; i < d.apronXz.length; i += 2) {
      const x = d.apronXz[i]!, z = d.apronXz[i + 1]!;
      if ((x - cx) ** 2 + (z - cz) ** 2 > r2) continue;
      const rim = (j: number): PlanPoint => [x + 4 * Math.cos(j * Math.PI / 8), z + 4 * Math.sin(j * Math.PI / 8)];
      for (let j = 0; j < 16; j++) this.onGround(roads, [[x, z], rim(j), rim(j + 1)], ASPHALT_Y, false);
    }
    return { segments, roads, paths };
  }

  /** Keep the through walk below the mapped footways and asphalt. Only the
   * bevelled kerb rises, in the same near paving batch as the Beachwalk. */
  private sidewalks(paths: Arrays, lane: Lane, lanes: Lane[]): void {
    const { s, a, b, c, d } = lane;
    const width = this.d.streetWidth[s]!;
    const walk = this.d.sidewalk[s]!;
    const depth = (walk & 63) / 10;
    const side = (p: PlanPoint, q: PlanPoint, acrossP: PlanPoint, acrossQ: PlanPoint, metres = depth) => {
      const startWidth = lane.depths ? Math.hypot(p[0] - acrossP[0], p[1] - acrossP[1]) : width;
      const endWidth = lane.depths ? Math.hypot(q[0] - acrossQ[0], q[1] - acrossQ[1]) : width;
      const from = (m: number) => lerp2(p, acrossP, -m / startWidth);
      const to = (m: number) => lerp2(q, acrossQ, -m / endWidth);
      this.onGround(paths, [p, q, to(metres)], PAVING_Y - 0.006, false);
      this.onGround(paths, [p, to(metres), from(metres)], PAVING_Y - 0.006, false);
      // The street-specific stone courses and planter openings on Brickell
      // are already drawn with the avenue paint.
      if (walk & 64) return;
      const length = Math.hypot(p[0] - q[0], p[1] - q[1]);
      let start = 0;
      const build = (end: number) => {
        if ((end - start) * length < 0.45) return;
        const row = (m: number) => [lerp2(from(m), to(m), start), lerp2(from(m), to(m), end)] as const;
        const [l, r] = row(0.015), [u, v] = row(0.08), [w, x] = row(0.23), [y, z] = row(0.32);
        const first = paths.vertices;
        // Split on the DEM before lifting the narrow crown. The surrounding
        // footways, aprons and asphalt can still run uninterrupted through gaps.
        const bevel = (a: PlanPoint, b: PlanPoint, c: PlanPoint, d: PlanPoint, rise: boolean) => {
          const dx = b[0] - a[0], dz = b[1] - a[1];
          const distance = ([x, z]: PlanPoint) => dx * (z - a[1]) - dz * (x - a[0]);
          const span = distance(c);
          if (Math.abs(span) < 1e-6) return;
          groundPieces(this.field, [a, b, c, d], (pts, ys) => {
            this.piece(paths, pts, ys.map((h, i) => {
              const t = distance(pts[i]!) / span;
              return h + 0.065 * (rise ? t : 1 - t);
            }), PAVING_Y, false);
          });
        };
        bevel(l, r, v, u, true);
        this.onGround(paths, [u, v, x, w], PAVING_Y + 0.065, false);
        bevel(w, x, z, y, false);
        paths.edges.push([first, paths.vertices]);
      };
      for (const [lo, hi] of kerbGaps(p, q, s, lanes, this.d.apronXz)) {
        build(lo);
        start = Math.max(hi, start);
      }
      build(1);
    };
    side(a, d, b, c, lane.depths?.[0]);
    side(b, c, a, d, lane.depths?.[1]);
  }

  /** A 22 cm course inside each edge, recessed 3 mm so crossing paths interrupt it. Three adjoining
   * strips cut on the same ground, replacing the plain quad in the near batch. No overlay or extra draw. */
  private beachwalk(out: Arrays, [a, b]: RibbonRow, [d, c]: RibbonRow, width: number): void {
    const t = 0.22 / width;
    const [l0, r0, r1, l1] = [lerp2(a, b, t), lerp2(b, a, t), lerp2(c, d, t), lerp2(d, c, t)];
    this.onGround(out, [l0, r0, r1, l1], PAVING_Y, false);
    const start = out.vertices;
    this.onGround(out, [a, l0, l1, d], PAVING_Y - 0.003, false);
    this.onGround(out, [r0, b, c, r1], PAVING_Y - 0.003, false);
    out.edges.push([start, out.vertices]);
  }

  private swapNear(at: string, next: { segments: Set<number>; roads: Arrays; paths: Arrays }): void {
    this.dropNear();
    const meshes: THREE.Mesh[] = [];
    for (const [g, material, name] of [[next.roads.geometry('uv'), this.materials.asphalt, 'miami-streets'], [next.paths.geometry('uv'), this.materials.paving, 'miami-paths']] as const) {
      if (!g.index?.count) {
        g.dispose();
        continue;
      }
      const mesh = new THREE.Mesh(g, material);
      mesh.name = name;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
      meshes.push(mesh);
    }
    this.near = { at, segments: next.segments, meshes };
    this.hideFar(next.segments, true);
  }

  /** Frees the near ribbons and shows their far ones again. */
  private dropNear(): void {
    this.hideFar(this.near.segments, false);
    for (const m of this.near.meshes) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.near = { at: '', segments: new Set(), meshes: [] };
  }

  /**
   * Segment p's far ribbon: FAR_PIECE m pieces across it, every vertex on the ground plus the most any piece it joins
   * dips under the ground between its corners (the next segment's first piece and the last one's last too, so a ribbon
   * is whole across segments and squares), plus `lift`. Never under the ground; over it only where the ground bends
   * within a piece (on an even slope, on it).
   */
  private farRibbon(out: Arrays, s: number, p: number, w: number, lift: number): void {
    const d = this.d;
    const field = this.field;
    const first = d.streetStart[s]!;
    const last = d.streetStart[s + 1]! - 1;
    const g = (q: readonly [number, number]) => miamiGroundY(q[0], q[1], field);
    // Segment q's rows split into pieces no longer than FAR_PIECE, and how far the ground rises over each piece.
    const pieces = (q: number): { rows: (readonly [readonly [number, number], readonly [number, number]])[]; dips: number[] } => {
      const coarse = this.rows(s, q, w);
      const rows: (readonly [readonly [number, number], readonly [number, number]])[] = [coarse[0]!];
      for (let j = 0; j + 1 < coarse.length; j++) {
        const [[a, b], [e, c]] = [coarse[j]!, coarse[j + 1]!];
        const k = Math.max(1, Math.ceil(Math.hypot((e[0] + c[0] - a[0] - b[0]) / 2, (e[1] + c[1] - a[1] - b[1]) / 2) / FAR_PIECE));
        for (let i = 1; i <= k; i++) rows.push(i === k ? coarse[j + 1]! : [lerp2(a, e, i / k), lerp2(b, c, i / k)]);
      }
      const dips: number[] = [];
      for (let i = 0; i + 1 < rows.length; i++) {
        const [[l0, r0], [l1, r1]] = [rows[i]!, rows[i + 1]!];
        dips.push(Math.max(this.dip(l0, r0, r1), this.dip(l0, r1, l1)));
      }
      return { rows, dips };
    };
    const { rows, dips } = pieces(p);
    const k = dips.length;
    const before = p > first ? pieces(p - 1).dips.at(-1)! : 0;
    const after = p + 1 < last ? pieces(p + 1).dips[0]! : 0;
    const v0 = out.vertices;
    for (let j = 0; j <= k; j++) {
      const raise = Math.max(j > 0 ? dips[j - 1]! : before, j < k ? dips[j]! : after) + lift;
      for (const q of rows[j]!) {
        out.pos.push(q[0], g(q) + raise, q[1]);
        out.uv.push(q[0], -q[1]);
        out.nrm.push(0, 1, 0);
      }
    }
    // Row j's left and right are v0 + 2j and v0 + 2j + 1; each piece (l0, r0, r1) and (l0, r1, l1), as dip measured, facing up.
    const [x0, z0, x1, z1, x2, z2] = [out.pos[v0 * 3]!, out.pos[v0 * 3 + 2]!, out.pos[v0 * 3 + 3]!, out.pos[v0 * 3 + 5]!, out.pos[v0 * 3 + 9]!, out.pos[v0 * 3 + 11]!];
    const up = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0) >= 0;
    for (let j = 0; j < k; j++) {
      const [l0, r0, l1, r1] = [v0 + 2 * j, v0 + 2 * j + 1, v0 + 2 * j + 2, v0 + 2 * j + 3];
      if (up) out.idx.push(l0, r0, r1, l0, r1, l1);
      else out.idx.push(l0, r1, r0, l0, l1, r1);
    }
  }

  /**
   * How far Miami's ground rises over the plane through a triangle's corners on it (0 when it doesn't): the most of it
   * at the corners of its cut pieces (each a plane of the ground, so the difference is linear over each).
   */
  private dip(a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]): number {
    const field = this.field;
    const [ya, yb, yc] = [miamiGroundY(a[0], a[1], field), miamiGroundY(b[0], b[1], field), miamiGroundY(c[0], c[1], field)];
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    if (Math.abs(det) < 1e-9) return 0;
    let most = 0;
    groundPieces(field, [a, b, c], (pts, ys) => {
      pts.forEach(([x, z], k) => {
        const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (z - a[1])) / det;
        const v = ((b[0] - a[0]) * (z - a[1]) - (x - a[0]) * (b[1] - a[1])) / det;
        most = Math.max(most, ys[k]! - (ya + (yb - ya) * u + (yc - ya) * v));
      });
    });
    return most;
  }

  /** Whether any of the field's height data lies under these points' box. */
  private onField(pts: readonly (readonly [number, number])[]): boolean {
    if (!this.field) return false;
    let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of pts) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
    return groundFieldTouches(this.field, w, e, n, s);
  }

  /** A convex piece laid on Miami's ground `lift` m up, cut along its height samples, facing up (sand: shore attributes). */
  private onGround(out: Arrays, poly: readonly (readonly [number, number])[], lift: number, sand: boolean): void {
    groundPieces(this.field, poly, (pts, ys) => this.piece(out, pts, ys, lift, sand));
  }

  /** A flat mesh (points, triangles) laid on the ground as onGround lays a triangle: whole leaf squares two triangles each (ground-mesh.ts cutMesh). */
  private onGroundMesh(out: Arrays, pts: readonly (readonly [number, number])[], tris: readonly number[], lift: number, sand: boolean): void {
    this.field!.cut(pts, (q, ys) => this.piece(out, q, ys, lift, sand), tris);
  }

  /** One cut piece (convex, on one plane of the ground), `lift` m up, facing up. */
  private piece(out: Arrays, pts: readonly (readonly [number, number])[], ys: readonly number[], lift: number, sand: boolean, reach?: (x: number, z: number) => number): void {
    const v0 = out.vertices;
    pts.forEach(([x, z], k) => {
      out.pos.push(x, ys[k]! + lift, z);
      out.nrm.push(0, 1, 0);
      out.uv.push(x, -z);
      if (sand) {
        out.col.push(1.0 * 0.98, 0.88 * 0.98, 0.7 * 0.98);
        out.wet.push(0);
        out.reach.push(reach ? reach(x, z) : 1);
      }
    });
    const up = fanFacesUp(pts);
    for (let k = 1; k + 1 < pts.length; k++) out.idx.push(v0, up ? v0 + k : v0 + k + 1, up ? v0 + k + 1 : v0 + k);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.pammLeaves = null;
    for (const b of this.civic.keys()) this.dropCivic(b);
    for (const meshes of this.built.values()) for (const m of meshes) m.geometry.dispose();
    this.built.clear();
    this.massed.clear();
    this.cut.clear();
    this.unitHeroes.clear();
    this.queue.length = 0;
    this.residency.clear();
    this.dropNear();
    this.nearJob = null;
    this.farRuns.clear();
  }
}

/**
 * Whether a convex piece's fan (0, k, k + 1) as listed faces up: (b - a) x (c - a) has +y when the turn is clockwise
 * with x right and z up, summed over the whole fan. Not from its first three points alone: a piece cut along the
 * ground's cells often starts with three in a line (a corner on a cut edge), and wound from those it faced down at
 * random, back-face culled, so the paving under it showed through (Ocean Drive's widened asphalt, #1908).
 */
export function fanFacesUp(pts: readonly (readonly [number, number])[]): boolean {
  const [ax, az] = pts[0]!;
  let sum = 0;
  for (let k = 1; k + 1 < pts.length; k++) {
    const [b, c] = [pts[k]!, pts[k + 1]!];
    sum += (b[1] - az) * (c[0] - ax) - (b[0] - ax) * (c[1] - az);
  }
  return sum >= 0;
}

/** The left offset (x, z) of a street's point p (of points first..last): its segments' normal, mitred where it bends. */
function offset(xz: Float64Array, p: number, first: number, last: number, w: number): [number, number] {
  const dir = (a: number, b: number): [number, number] => {
    const [dx, dz] = [xz[b * 2]! - xz[a * 2]!, xz[b * 2 + 1]! - xz[a * 2 + 1]!];
    const len = Math.hypot(dx, dz) || 1;
    return [dx / len, dz / len];
  };
  const before = p > first ? dir(p - 1, p) : null;
  const after = p < last ? dir(p, p + 1) : null;
  const [ux, uz] = before && after ? [before[0] + after[0], before[1] + after[1]] : (before ?? after)!;
  const len = Math.hypot(ux, uz);
  if (len < 1e-6) {
    const [bx, bz] = before!;
    return [-bz * w, bx * w];
  }
  // The left of the walk (x right, z down the map: (-dz, dx)), stretched to keep the width through the bend.
  const [nx, nz] = [-uz / len, ux / len];
  const ref = (before ?? after)!;
  const cos = Math.abs(nx * -ref[1] + nz * ref[0]);
  const k = Math.min(MITRE_CAP, 1 / Math.max(cos, 1e-3));
  return [nx * w * k, nz * w * k];
}

/** Segment p's quad (left start, right start, right end, left end): its points offset by their mitred normals. */
export function segmentQuad(xz: Float64Array, p: number, first: number, last: number, w: number): [[number, number], [number, number], [number, number], [number, number]] {
  const [l0x, l0z] = offset(xz, p, first, last, w);
  const [l1x, l1z] = offset(xz, p + 1, first, last, w);
  const [ax, az, bx, bz] = [xz[p * 2]!, xz[p * 2 + 1]!, xz[p * 2 + 2]!, xz[p * 2 + 3]!];
  return [[ax + l0x, az + l0z], [ax - l0x, az - l0z], [bx - l1x, bz - l1z], [bx + l1x, bz + l1z]];
}

/** The point t of the way from a to b. */
function lerp2(a: readonly [number, number], b: readonly [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Winds the quad just added (four vertices from v0) to face up. */
function upFacing(a: Arrays, v0: number): void {
  const P = a.pos;
  const [x0, z0, x1, z1, x2, z2] = [P[v0 * 3]!, P[v0 * 3 + 2]!, P[v0 * 3 + 3]!, P[v0 * 3 + 5]!, P[v0 * 3 + 6]!, P[v0 * 3 + 8]!];
  const cy = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
  if (cy >= 0) a.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
  else a.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
}

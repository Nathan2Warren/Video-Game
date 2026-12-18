/**
 * Writes assets/miami/tower-table.json, the source of the tower tables (`miami/<district>-towers`, built by `pnpm
 * assets`: tools/assets/src/miami/registry.ts): one TowerEntry per tower in the blockout, its podium and shafts resolved
 * (MI8, #1422 and #1385; the record's home is shared world/miami/tower-record.ts).
 *
 * What it reads: the decoded blockout (blockout-data.ts: the prisms the kit takes over, by index, and the streets its
 * faces are sorted by), buildings.json (the parts' ids, storeys and LiDAR roofs), landmarks.json (the facade rows'
 * podium height, ground-floor use and colours: estimates, ingested from the research packet by landmarks.py) and the
 * hand-written records in assets/miami/towers/<key>.json. Never a raw handoff file.
 *
 * Run after blockout.py (so the prisms are current), after buildings.json or landmarks.json change, and after a record
 * is added or edited:
 *
 *   pnpm --filter @game/miami towers
 *
 * then `pnpm miami:hash` (the table's source is shipped data). towers.test.ts fails while tower-table.json differs from
 * what this would write.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeBlockout, prismRings, type MiamiBlockout } from '../../../packages/shared/src/world/miami/blockout.ts';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data.ts';
import { tileOf } from '../../../packages/shared/src/world/miami/grid.ts';
import { groundOriginTile } from '../../../packages/shared/src/world/miami/ground-pack.ts';
import { PRISM_TOWER, prismShaft } from './prism-tower.ts';
import { CITY_CENTRE, isTowerKitHero, MIAMI_HERO_IDS, WALDORF_ID } from '../../../packages/shared/src/world/miami/heroes.ts';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights.ts';
import {
  ADJOIN_GAP_M,
  ADJOIN_GARAGE_M,
  ADJOIN_MIN_M,
  ADJOIN_SHARED_M,
  baysOf,
  checkTowerRecord,
  edgeFrames,
  isKitTower,
  LOBBY_BASE_M,
  PODIUM_GROUND_M,
  PODIUM_LEVEL_M,
  PODIUM_MAX_M,
  PODIUM_SHARE,
  PODIUM_SHOP_NAMES,
  PODIUM_SIGN_SIGHT_M,
  podiumBayM,
  podiumHash,
  podiumRoofOf,
  pointInRing,
  provLetter,
  ringArea2,
  SHAFT_FLOOR_M,
  SHAFT_MULLION_M,
  SHAFT_PROV_FIELDS,
  SHAFT_SLAB_MIN_M,
  STEPPED_LEVELS,
  STEPPED_MIN_OVER_M,
  TOWER_DISTRICTS,
  TOWER_MIN_M,
  type CanopyShape,
  type CanopySpec,
  type EdgeFrame,
  type FacePick,
  type FaceRole,
  type FloorBasis,
  type PodiumColours,
  type PodiumKind,
  type Provenance,
  type RailLook,
  type RoofUse,
  type ScreenLook,
  type ShaftFace,
  type ShaftProvField,
  type ShaftSkin,
  type ShaftSpec,
  type Sourced,
  type TierBasis,
  type TowerCanopy,
  type TowerEntry,
  type TowerRecord,
  type TowerShaft,
  type TowerTier,
  type TowerTypeId,
  type TowerUseName,
  type UpperLook,
} from '../../../packages/shared/src/world/miami/tower-record.ts';
import { loadBuildings, loadLandmarks, loadPodiumRoofs, MIAMI_DATA_DIR, readLocal, readPlaced, type MiamiBuilding, type MiamiBuildingPart, type MiamiLandmarkRecord, type Pt } from './data.ts';

export const TOWERS_DIR = join(MIAMI_DATA_DIR, 'towers');
/** The table's source: committed, packet-local, built into the `miami/<district>-towers` data tables by `pnpm assets`. */
export const TOWER_TABLE_FILE = join(MIAMI_DATA_DIR, 'tower-table.json');
export const TOWERS_COMMAND = 'pnpm --filter @game/miami towers';
/** Landmark kinds the tower kit may dress; any other kind (public, museum, theatre, venue...) is its own landmark. */
export const KIT_LANDMARK_KINDS: ReadonlySet<string> = new Set(['tower', 'complex', 'hotel', 'residential']);

/** A street counts as in front of a face within this far of its middle (m), measured to the kerb. */
const STREET_REACH = 30;
/** A face shorter than this (m) never takes an entrance, shops or a garage entry. */
const MIN_FRONT = 6;

const hash = podiumHash;

/** Every hand-written record, by building id. */
export function loadTowerRecords(): Map<string, TowerRecord> {
  const out = new Map<string, TowerRecord>();
  if (!existsSync(TOWERS_DIR)) return out;
  for (const f of readdirSync(TOWERS_DIR).filter((f) => f.endsWith('.json')).sort()) {
    const r = JSON.parse(readFileSync(join(TOWERS_DIR, f), 'utf8')) as TowerRecord;
    if (r.key !== f.replace(/\.json$/, '')) throw new Error(`towers/${f}: key "${r.key}" is not the file's name`);
    if (out.has(r.buildingId)) throw new Error(`towers/${f}: ${r.buildingId} already has a record`);
    out.set(r.buildingId, r);
  }
  return out;
}

/** A building's prisms as the blockout has them, each with the part it came from (none: the footprint's own). */
export interface TowerPrism {
  /** Index within the building. */
  k: number;
  bottom: number;
  top: number;
  ring: Pt[];
  part?: MiamiBuildingPart;
  /** The part's top is the contamination rule's (AC2), not its LiDAR P90 roof. */
  corrected: boolean;
  /** How the rule got it: the part's own roof measured clear of the tower, or its storeys. */
  fix?: 'interior' | 'levels';
  /** Where its top comes from (buildings.json roofSource: the part's, or for the footprint's own prism whichever roof it stops at). */
  source: string;
}

/**
 * The blockout's prisms of building `b`, matched to buildings.json's parts by blockout.py's own order (the footprint
 * first, then the parts by id that rise 0.3 m over where they start). Throws where the two disagree: the blockout is
 * stale (re-run blockout.py). `measured`: the podium roofs of py/podium-roofs.json (data.ts loadPodiumRoofs).
 */
export function towerPrisms(d: MiamiBlockout, b: number, item: { roofM: number; roofSource?: string | null }, parts: readonly MiamiBuildingPart[], levelM: number, measured: Readonly<Record<string, number>> = {}): TowerPrism[] {
  const roofM = item.roofM;
  const first = d.buildingPrism[b]!;
  const n = d.buildingPrism[b + 1]! - first;
  const fixed = parts.map((p) => podiumRoofOf({ id: p.id, levels: p.levels ?? null, roofM: p.roofM ?? 0 }, levelM, measured));
  const fixOf = (i: number): 'interior' | 'levels' | undefined => (fixed[i] === null ? undefined : measured[parts[i]!.id] !== undefined ? 'interior' : 'levels');
  const at = (k: number, part: MiamiBuildingPart | undefined, fix: 'interior' | 'levels' | undefined, source: string): TowerPrism => ({ k, bottom: dm(d.prismBottom[first + k]!), top: dm(d.prismTop[first + k]!), ring: prismRings(d, first + k)[0]! as Pt[], ...(part ? { part } : {}), corrected: fix !== undefined, ...(fix ? { fix } : {}), source });
  // #1288: the site has no OSM parts. waldorf.py makes the podium and nine floating plates.
  if (d.ids[b] === WALDORF_ID) {
    if (parts.length || n !== 10) throw new Error('Rebuild the Waldorf stack with blockout.py');
    return Array.from({ length: n }, (_, k) => at(k, undefined, undefined, k === 9 ? 'planned' : 'estimated'));
  }
  const roofs = parts.map((p, i) => fixed[i] ?? p.roofM ?? 0);
  // The base is the lowest roof, as blockout.py takes it (from the data's own heights, not the blockout's decimetres).
  // Where that is a part the contamination rule lowered, the footprint's own prism is the rule's too.
  const base = Math.min(roofM, ...roofs);
  const lowest = roofs.reduce((a, r, i) => (r < (a < 0 ? roofM : roofs[a]!) ? i : a), -1);
  const lowFix = roofs.findIndex((r, i) => fixed[i] !== null && r <= base + 1e-9);
  const out = [at(0, undefined, lowFix < 0 ? undefined : fixOf(lowFix), (lowest < 0 ? item.roofSource : parts[lowest]!.roofSource) ?? 'unknown')];
  const order = parts.map((p, i) => ({ p, i, roof: roofs[i]! })).sort((x, y) => (x.p.id < y.p.id ? -1 : 1));
  for (const { p, i, roof } of order) {
    const lo = Math.max(p.minHeightM ?? 0, base);
    if (roof - lo < 0.3) continue;
    if (out.length >= n) throw new Error(`${d.ids[b]}: more parts than the blockout has prisms (re-run blockout.py)`);
    out.push(at(out.length, p, fixOf(i), p.roofSource ?? 'unknown'));
    const got = out[out.length - 1]!;
    // Paramoon's original returns start on the sky deck, then on one another.
    const support = d.ids[b] === 'dt-w992535952' ? [6, 1, 2][got.k - 1] : undefined;
    const start = support === undefined ? lo : d.prismTop[first + support]!;
    if (Math.abs(got.bottom - start) > 0.11) throw new Error(`${d.ids[b]} ${p.id}: starts at ${got.bottom} m in the blockout, expected ${start} m (re-run blockout.py)`);
  }
  // #1456. The roof controls are followed by the two residential wings and the sky deck.
  if (d.ids[b] === 'dt-w992535952') {
    if (n !== 7 || out.length !== 4) throw new Error('Rebuild the Paramoon terraces with blockout.py');
    for (const k of [4, 5, 6]) out.push(at(k, undefined, undefined, 'estimated'));
  }
  // At a covered street the complete outline starts at the soffit.
  // Each ground-floor support after the measured parts is its own shop
  // or garage frontage. Keep the original shaft and canopy prism indices.
  const soffit = out[0]!.bottom;
  if (soffit > 0) {
    while (out.length < n) {
      const support = at(out.length, undefined, undefined, 'estimated');
      if (support.bottom !== 0 || support.top !== soffit) break;
      out.push(support);
    }
  }
  if (out.length !== n) throw new Error(`${d.ids[b]}: ${n} prisms in the blockout, ${out.length} from the data (re-run blockout.py)`);
  return out;
}

const hex = (r: number, g: number, b: number): string => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const rgb = (h: string): [number, number, number] => {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mixHex = (a: string, b: string, k: number): string => {
  const [x, y] = [rgb(a), rgb(b)];
  return hex(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k);
};
const luma = (h: string): number => {
  const [r, g, b] = rgb(h);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};
const chroma = (h: string): number => {
  const [r, g, b] = rgb(h);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
};

/** Cladding and glass pairs for towers with no facade row: Brickell's pale precast and stucco over blue and green-grey glass. */
const WALLS = ['#d9d4c8', '#cfcbc2', '#e2ddd0', '#c6c2b8', '#d4cdbd', '#bfc1bf', '#dcd8cf', '#c9c4b6'];
/** Glass tints: blue, green-grey, bronze-grey and neutral, none paler than the sky it mirrors. */
const GLASSES = ['#4f6f80', '#5b7b85', '#40596a', '#5d7f8c', '#4a6472', '#577585', '#51675f', '#6a6f6a', '#3f5560', '#5a6c78'];
/** Entrance canopies a tower with no record may take, by its seed: [shape, width share of the face, reach, underside, thickness]. */
const CANOPIES: readonly (readonly [CanopyShape, number, number, number, number])[] = [
  ['flat', 0.4, 2.8, 4.2, 0.32],
  ['flat', 0.55, 3.6, 4.6, 0.42],
  ['sweep', 0.4, 3.4, 4.0, 0.3],
  ['glass', 0.45, 2.6, 4.1, 0.3],
  ['flat', 0.3, 2.2, 3.6, 0.5],
  ['glass', 0.6, 3.2, 4.4, 0.3],
];
const SCREENS: readonly ScreenLook[] = ['louvres', 'ribs', 'perforated', 'louvres'];

/** A tower's podium colours: the record's, else the facade row's two (illustrative), else a pair by the id. */
function coloursOf(id: string, row: MiamiLandmarkRecord | undefined, given: Partial<PodiumColours> | undefined): PodiumColours {
  const h = hash(id);
  let wall = WALLS[h % WALLS.length]!;
  let glass = GLASSES[(h >>> 8) % GLASSES.length]!;
  const pair = row?.facade?.coloursHex;
  if (pair && pair.length >= 2) {
    // The lighter, greyer of the two is the frame or cladding; the other the glass.
    const [a, b] = [pair[0]!.toLowerCase(), pair[1]!.toLowerCase()];
    const aIsWall = luma(a) - chroma(a) > luma(b) - chroma(b);
    [wall, glass] = aIsWall ? [a, b] : [b, a];
    // Cladding is never darker than a mid grey, and glass never paler than the sky it mirrors.
    if (luma(wall) < 0.62) wall = mixHex(wall, '#e4e0d6', 0.6);
    if (luma(glass) > 0.6) glass = mixHex(glass, '#3f5a69', 0.45);
  }
  const c: PodiumColours = { wall, trim: mixHex(wall, '#f4f1ea', 0.45), glass, screen: mixHex(wall, '#9aa3a8', 0.55), canopy: (h >>> 16) % 3 === 0 ? '#3b3d40' : mixHex(wall, '#ffffff', 0.6) };
  return { ...c, ...given };
}

const angle = (a: number, b: number): number => Math.abs(((a - b + 540) % 360) - 180);

/** The edge of `frames` a record's pick names: of those looking within 40 degrees of its facing, the longest (or the `rank`-th longest). */
function pickEdge(frames: readonly EdgeFrame[], pick: FacePick, what: string, roles?: string): number {
  const facing = frames.map((_, i) => i).filter((i) => angle(frames[i]!.facing, pick.facing) <= 40 && frames[i]!.len >= 1);
  // To the decimetre, so two faces a survey makes a hair apart keep the ring's order.
  facing.sort((i, j) => Math.round(frames[j]!.len * 10) - Math.round(frames[i]!.len * 10) || i - j);
  // A canopy with no rank goes to the entrance front where one looks that way.
  const entrance = pick.rank === undefined && roles ? facing.find((i) => roles[i] === 'L') : undefined;
  const best = entrance ?? facing[pick.rank ?? 0];
  if (best === undefined) throw new Error(`${what}: no face ${pick.rank ?? 0} looking ${pick.facing} degrees`);
  return best;
}

interface Street {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  w: number;
}

/** Spatial hash of things by 64 m cell. */
class Grid<T> {
  private readonly cells = new Map<string, T[]>();
  add(x0: number, z0: number, x1: number, z1: number, item: T): void {
    for (let cx = Math.floor(Math.min(x0, x1) / 64); cx <= Math.floor(Math.max(x0, x1) / 64); cx++)
      for (let cz = Math.floor(Math.min(z0, z1) / 64); cz <= Math.floor(Math.max(z0, z1) / 64); cz++) {
        const k = `${cx},${cz}`;
        (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(item);
      }
  }
  near(x: number, z: number, r: number): Set<T> {
    const out = new Set<T>();
    for (let cx = Math.floor((x - r) / 64); cx <= Math.floor((x + r) / 64); cx++)
      for (let cz = Math.floor((z - r) / 64); cz <= Math.floor((z + r) / 64); cz++) for (const it of this.cells.get(`${cx},${cz}`) ?? []) out.add(it);
    return out;
  }
}

export interface TowerInputs {
  blockout: MiamiBlockout;
  buildings: readonly MiamiBuilding[];
  parts: readonly MiamiBuildingPart[];
  levelM: number;
  landmarks: readonly MiamiLandmarkRecord[];
  records: ReadonlyMap<string, TowerRecord>;
  /** The measured podium roofs (py/podium-roofs.json), by part id. */
  podiumRoofs: Readonly<Record<string, number>>;
}

export function loadTowerInputs(): TowerInputs {
  const doc = loadBuildings();
  return {
    blockout: decodeBlockout(MIAMI_BLOCKOUT_DATA),
    buildings: doc.items,
    parts: doc.parts,
    levelM: (doc.meta as { levelM?: number }).levelM ?? PODIUM_LEVEL_M,
    landmarks: loadLandmarks().items,
    records: loadTowerRecords(),
    podiumRoofs: loadPodiumRoofs(),
  };
}

/** What checkTowerRecord needs of the data: every building's part ids. */
export function towerRecordData(buildings: readonly MiamiBuilding[], parts: readonly MiamiBuildingPart[]): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>(buildings.map((b) => [b.id, new Set<string>()]));
  for (const p of parts) if (p.buildingId) out.get(p.buildingId)?.add(p.id);
  return out;
}

/** Every tower's entry, in id order. */
export function towerEntries(inp: TowerInputs = loadTowerInputs()): TowerEntry[] {
  const d = inp.blockout;
  const byId = new Map(inp.buildings.map((b) => [b.id, b]));
  const partsOf = new Map<string, MiamiBuildingPart[]>();
  for (const p of inp.parts) if (p.buildingId) (partsOf.get(p.buildingId) ?? partsOf.set(p.buildingId, []).get(p.buildingId)!).push(p);
  // The hand records first: one that names a building or a part the data lacks, leaves a shaft value without its
  // provenance or stores an outline stops the build (#1385 AC1).
  const bad = [...inp.records.values()].flatMap((r) => checkTowerRecord(r, towerRecordData(inp.buildings, inp.parts)));
  if (bad.length) throw new Error(`tower records:\n${bad.join('\n')}`);
  // The facade row of a building: its own (no part named), a complex's before a tower's.
  const rowOf = new Map<string, MiamiLandmarkRecord>();
  const shaftRows = new Map<string, MiamiLandmarkRecord[]>();
  for (const it of inp.landmarks) {
    if (!it.buildingId || (it.kind !== 'tower' && it.kind !== 'complex')) continue;
    if (it.partId) (shaftRows.get(it.buildingId) ?? shaftRows.set(it.buildingId, []).get(it.buildingId)!).push(it);
    // Ground-floor use, entrance colours and hand-authored podium details belong to
    // the separate street footprint when the landmark now locates the shaft (#1332).
    else for (const id of it.podiumIds ?? [it.buildingId]) {
      if (!rowOf.has(id) || it.kind === 'complex') rowOf.set(id, it);
    }
  }
  // Buildings a landmark row names as something other than a tower, complex, hotel or apartment block (the Freedom
  // Tower, the courthouse, the duPont Building, a museum or theatre): their own landmark tickets build them, so the
  // kit gives them no generic glazed base or parking deck.
  const landmarkOnly = new Set<string>();
  for (const it of inp.landmarks) {
    if (KIT_LANDMARK_KINDS.has(it.kind)) continue;
    for (const b of [it.buildingId, ...(it.buildingIds ?? [])]) if (b) landmarkOnly.add(b);
  }
  const index = new Map(d.ids.map((id, b) => [id, b]));
  const tallestOf = (b: number): number => {
    let t = 0;
    for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) t = Math.max(t, d.prismTop[p]!);
    return t;
  };

  // A tower's entrance ranks the original street class, not the number of
  // lanes or parking bays beside a particular face. Match the drawn strips
  // back to the MI0 corridors within their decimetre quantisation tolerance.
  const corridors = new Grid<Street>();
  const source = readPlaced<{ items: { points: Pt[]; widthM: number; id: string }[] }>('streets.json');
  const { widths } = readLocal<{ widths: Record<string, unknown> }>('road-graph.json');
  for (const r of source.items) {
    if (!widths[r.id]) continue;
    for (let i = 1; i < r.points.length; i++) {
      const [ax, az] = r.points[i - 1]!, [bx, bz] = r.points[i]!;
      corridors.add(ax, az, bx, bz, { ax, az, bx, bz, w: r.widthM });
    }
  }
  function corridor(s: Street): number {
    const x = (s.ax + s.bx) / 2, z = (s.az + s.bz) / 2;
    let best = 0.15, width = s.w;
    for (const r of corridors.near(x, z, best)) {
      const dist = segDistance(x, z, r.ax, r.az, r.bx, r.bz);
      if (dist < best) { best = dist; width = r.w; }
    }
    return width;
  }
  // Streets (the blockout's asphalt) and every building's ground outline, by 64 m cell.
  const streets = new Grid<Street>();
  for (let s = 0; s < d.streetKind.length; s++) {
    if (d.streetKind[s] !== 0) continue;
    for (let p = d.streetStart[s]!; p + 1 < d.streetStart[s + 1]!; p++) {
      const st = { ax: d.streetXz[p * 2]!, az: d.streetXz[p * 2 + 1]!, bx: d.streetXz[p * 2 + 2]!, bz: d.streetXz[p * 2 + 3]!, w: d.streetWidth[s]! };
      streets.add(st.ax, st.az, st.bx, st.bz, { ...st, w: corridor(st) });
    }
  }
  const grounds = new Grid<{ b: number; ring: Pt[] }>();
  for (let b = 0; b < d.ids.length; b++) {
    const ring = prismRings(d, d.buildingPrism[b]!)[0]! as Pt[];
    let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of ring) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
    grounds.add(w, n, e, s, { b, ring });
  }
  /** Whether another building stands at (x, z). */
  const built = (x: number, z: number, self: number): boolean => {
    for (const g of grounds.near(x, z, 1)) if (g.b !== self && pointInRing(g.ring, x, z)) return true;
    return false;
  };
  /** The street in front of a face (its width, m), or 0. */
  const streetAt = (f: EdgeFrame): number => {
    const [mx, mz] = [f.ax + (f.dx * f.len) / 2, f.az + (f.dz * f.len) / 2];
    let best = 0;
    for (const s of streets.near(mx, mz, STREET_REACH + 20)) {
      const [ex, ez] = [s.bx - s.ax, s.bz - s.az];
      const t = Math.max(0, Math.min(1, ((mx - s.ax) * ex + (mz - s.az) * ez) / (ex * ex + ez * ez || 1)));
      const [vx, vz] = [s.ax + ex * t - mx, s.az + ez * t - mz];
      const dist = Math.hypot(vx, vz);
      if (dist - s.w / 2 > STREET_REACH || vx * f.nx + vz * f.nz < 0.6 * dist) continue;
      best = Math.max(best, s.w);
    }
    return best;
  };

  // ---- which buildings the kit takes ----
  const levelsOf = (id: string, item: MiamiBuilding): number => Math.max(item.levels ?? 0, ...(partsOf.get(id) ?? []).map((p) => p.levels ?? 0));
  const core = (item: MiamiBuilding): boolean => TOWER_DISTRICTS.includes(item.district) && (!item.island || item.island === 'brickell-key');
  /** Towers by height or storeys (isKitTower), and with them the flagged podium polygons and the hand records. */
  const byHeight = new Set<number>();
  const taken = new Set<number>();
  for (let b = 0; b < d.ids.length; b++) {
    const id = d.ids[b]!;
    const item = byId.get(id);
    if (!item || (MIAMI_HERO_IDS.has(id) && !isTowerKitHero(id)) || landmarkOnly.has(id)) continue;
    // A tower shown under construction is a frame, not a finished base.
    if (rowOf.get(id)?.appearance === 'construction') continue;
    if (isKitTower({ tallestM: dm(tallestOf(b)), levels: levelsOf(id, item), district: item.district, island: item.island ?? null })) byHeight.add(b);
    if (byHeight.has(b) || (item.lidarFlags ?? []).includes('tower-in-podium') || inp.records.has(id)) taken.add(b);
  }
  /** Metres of `ring`'s wall within ADJOIN_GAP_M of `other`'s (sampled every metre). */
  const sharedWall = (ring: readonly Pt[], other: readonly Pt[]): number => {
    let shared = 0;
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i]!;
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(bx - ax, bz - az);
      const k = Math.max(1, Math.ceil(len));
      for (let q = 0; q < k; q++) if (ringDistance(other, ax + ((bx - ax) * (q + 0.5)) / k, az + ((bz - az) * (q + 0.5)) / k) <= ADJOIN_GAP_M) shared += len / k;
    }
    return shared;
  };
  /** Lower polygons that act as a tower's podium (tower-record.ts ADJOIN_MIN_M): the tower each adjoins most. */
  const adjoins = new Map<number, number>();
  const towerRings = new Grid<{ b: number; ring: Pt[] }>();
  for (const b of byHeight) {
    const ring = prismRings(d, d.buildingPrism[b]!)[0]! as Pt[];
    const [w, n, e, s] = bounds(ring);
    towerRings.add(w - 1, n - 1, e + 1, s + 1, { b, ring });
  }
  const sameName = (a: string, t: string | undefined): boolean => !!t && (a.toLowerCase().startsWith(t.toLowerCase()) || t.toLowerCase().startsWith(a.toLowerCase()));
  for (let b = 0; b < d.ids.length; b++) {
    const id = d.ids[b]!;
    const item = byId.get(id);
    if (!item || taken.has(b) || MIAMI_HERO_IDS.has(id) || landmarkOnly.has(id) || rowOf.has(id) || !core(item)) continue;
    const tallest = dm(tallestOf(b));
    if (tallest < ADJOIN_MIN_M || tallest >= TOWER_MIN_M) continue;
    const ring = prismRings(d, d.buildingPrism[b]!)[0]! as Pt[];
    const [w, n, e, s] = bounds(ring);
    let best = -1;
    let most = 0;
    for (const t of towerRings.near((w + e) / 2, (n + s) / 2, Math.max(e - w, s - n) / 2 + 1)) {
      const shared = sharedWall(ring, t.ring);
      if (shared > most + 1e-9 || (Math.abs(shared - most) <= 1e-9 && best >= 0 && d.ids[t.b]! < d.ids[best]!)) [best, most] = [t.b, shared];
    }
    if (best < 0 || most < ADJOIN_SHARED_M) continue;
    const name = item.name;
    if (name && !/garage|parking/i.test(name) && !sameName(name, byId.get(d.ids[best]!)?.name)) continue;
    adjoins.set(b, best);
  }

  // The station garage shares its long party wall with the first
  // garage, not the tower. Proximity alone cannot assign it to the site.
  for (const garage of rowOf.get(PRISM_TOWER)?.buildingIds ?? []) {
    if (garage === PRISM_TOWER) continue;
    const g = index.get(garage), tower = index.get(PRISM_TOWER);
    if (g !== undefined && tower !== undefined) adjoins.set(g, tower);
  }

  const out: TowerEntry[] = [];
  /** Every shop bay that may carry a sign, in the entries' order (named after every entry is known). */
  const bays: { entry: TowerEntry; tier: number; edge: number; u: number; x: number; z: number; text?: string; blank: boolean }[] = [];
  for (let b = 0; b < d.ids.length; b++) {
    const id = d.ids[b]!;
    if (!taken.has(b) && !adjoins.has(b)) continue;
    const item = byId.get(id)!;
    const record = inp.records.get(id);
    const row = rowOf.get(id);
    const tallest = dm(tallestOf(b));
    // The tower an adjoining podium belongs to: its colours, screen and rhythm are the tower's.
    const host = adjoins.get(b);
    const hostId = host === undefined ? undefined : d.ids[host]!;
    const hostRow = hostId ? rowOf.get(hostId) : undefined;
    const seedId = hostId ?? id;
    // Below tower height (a flagged podium polygon, a record's building, an adjoining podium) every prism is a tier.
    const whole = !byHeight.has(b);
    const spec = record?.podium ?? {};
    const prisms = towerPrisms(d, b, item, partsOf.get(id) ?? [], inp.levelM, inp.podiumRoofs);
    const tierSpec = (p: TowerPrism) => spec.tiers?.find((t) => t.part === (p.part?.id ?? 'base'));
    const use = row?.facade?.groundFloorUse ?? undefined;
    const facadePodium = row?.facade?.podiumHeightM ?? null;
    const groundM = spec.groundM ?? PODIUM_GROUND_M;
    const levelM = spec.levelM ?? PODIUM_LEVEL_M;

    // Which prisms are podium tiers.
    const isTier = (p: TowerPrism): boolean => tierSpec(p)?.tier ?? (p.top <= PODIUM_MAX_M + 0.05 && (whole || p.top <= PODIUM_SHARE * tallest));
    // The first glass cube is short enough to be mistaken for parking.
    let tierPrisms = id === WALDORF_ID ? [prisms[0]!] : prisms.filter(isTier);
    /** Where each prism above the podium starts ([prism, from]): its own foot, or the roof of the tier it stands in. */
    const starts = new Map<number, number>();
    let lobbyBasis: 'facade' | 'stepped' | 'lobby' | null = null;
    let splitTop = 0;
    if (!tierPrisms.length) {
      // No podium in the data: the kit takes the tower's foot, and the massing starts above it. The foot is the facade
      // row's podium height where it has one (an estimate); else, for one prism under a stepped roof (the LiDAR's
      // multi-level flag: a podium and a tower in one outline), an estimated podium; else the lobby base.
      const foot = prisms[0]!;
      const stepped = groundM + STEPPED_LEVELS[(hash(id) >>> 6) % STEPPED_LEVELS.length]! * levelM;
      if (facadePodium !== null) [splitTop, lobbyBasis] = [facadePodium, 'facade'];
      else if (prisms.length === 1 && (item.lidarFlags ?? []).includes('multi-level') && foot.top >= stepped + STEPPED_MIN_OVER_M) [splitTop, lobbyBasis] = [round(stepped), 'stepped'];
      else [splitTop, lobbyBasis] = [LOBBY_BASE_M, 'lobby'];
      if (foot.top < splitTop + 6) continue;
      tierPrisms = [foot];
      starts.set(0, splitTop);
    }
    const tierSet = new Set(tierPrisms.map((p) => p.k));
    // A part with the footprint's own outline standing on a footprint prism lower than a ground storey (the footprint
    // stops at its lowest part's roof: blockout.py) is one tier with it: one wall from the street to the part's roof.
    const stacked = new Map<number, TowerPrism>();
    const foot = tierPrisms.find((p) => p.k === 0 && !p.part);
    if (foot && !lobbyBasis && foot.top < groundM + 2.6) {
      const over = tierPrisms.find((p) => p !== foot && Math.abs(p.bottom - foot.top) < 0.05 && sameRing(p.ring, foot.ring));
      if (over) {
        stacked.set(foot.k, over);
        tierPrisms = tierPrisms.filter((p) => p !== over);
      }
    }
    const topOf = (p: TowerPrism): number => (lobbyBasis ? splitTop : (stacked.get(p.k)?.top ?? p.top));
    /** Where a prism's walls start: its own bottom, or the roof of a tier it stands in (the lowest it clears by a metre). */
    const footOf = (s: TowerPrism): number => {
      const [cx, cz] = s.ring.reduce((a, [x, z]) => [a[0] + x / s.ring.length, a[1] + z / s.ring.length], [0, 0]);
      let from = s.bottom;
      for (const t of tierPrisms) if (t !== s && topOf(t) > from && topOf(t) < s.top - 1 && pointInRing(t.ring, cx!, cz!)) from = topOf(t);
      return from;
    };

    // A shaft that passes through a tier starts at that tier's roof.
    const shafts = prisms.filter((p) => !tierSet.has(p.k));
    for (const s of shafts) starts.set(s.k, footOf(s));

    // The lowest shaft roof (PKT-VIS-14): the complex's named shafts where the landmarks list them, else the shaft
    // prisms, else the towers this podium carries (a tower-in-podium polygon's neighbours, an adjoining podium's
    // tower), else its own top.
    const named = (shaftRows.get(id) ?? []).map((r) => r.measuredRoofM).filter((v): v is number => typeof v === 'number');
    const carried = [...(item.towerIds ?? []).map((t) => index.get(t)).filter((t): t is number => t !== undefined), ...(host === undefined ? [] : [host])].map((t) => dm(tallestOf(t)));
    const shaftM = named.length ? Math.min(...named) : shafts.length ? Math.min(...shafts.map((s) => s.top)) : lobbyBasis ? prisms[0]!.top : carried.length ? Math.min(...carried) : (item.roofTopM ?? tallest);

    const podiumTop = Math.max(...tierPrisms.map(topOf));
    const shops = /shop|retail|concourse/i.test(use ?? '');
    const kind: PodiumKind =
      spec.kind ??
      (host !== undefined
        ? /garage|parking/i.test(item.name ?? '') || podiumTop >= ADJOIN_GARAGE_M
          ? 'parking'
          : 'office'
        : shops && !/lobby/i.test(use ?? '')
          ? 'retail'
          : lobbyBasis !== 'lobby' && podiumTop >= 12
            ? 'parking'
            : /hotel/i.test(use ?? '')
              ? 'hotel'
              : /office/i.test(use ?? '')
                ? 'office'
                : 'residential');
    const upperOf = (k: PodiumKind): UpperLook => (k === 'parking' ? 'screen' : k === 'retail' ? 'solid' : 'glazed');
    const area = (p: TowerPrism) => Math.abs(ringArea2(p.ring)) / 2;
    const biggest = tierPrisms.reduce((a, p) => (area(p) > area(a) ? p : a));
    // Who lives over it: the tower's own facade row, or (an adjoining podium) its tower's.
    const lives = use ?? hostRow?.facade?.groundFloorUse ?? '';

    // A record's street entrance and canopy belong to a ground wing,
    // never the complete slab above a covered street.
    const entrance = tierPrisms.find((p) => p.bottom === 0);
    const tiers: TowerTier[] = [];
    const frames: EdgeFrame[][] = [];
    for (const p of tierPrisms) {
      const on = stacked.get(p.k);
      const ts = tierSpec(on ?? p);
      const f = edgeFrames(p.ring);
      const y0 = p.bottom > 0 ? footOf(p) : 0;
      const y1 = topOf(p);
      const tierKind = ts?.kind ?? kind;
      const basis: TierBasis = lobbyBasis ?? ((on ?? p).fix ?? ((on ?? p).source === 'lidar-2021' ? 'lidar' : 'data'));
      // A pool deck only where the facade row says people live or stay there (a podium with no row could be a courthouse's garage).
      const livedIn = tierKind !== 'retail' && tierKind !== 'office' && /residential|hotel/i.test(lives) && !/office/i.test(lives);
      const roof: RoofUse = ts?.roof ?? (!lobbyBasis && p === biggest && y1 >= 12 && livedIn && area(p) >= 1200 ? 'pool' : 'plain');
      // Faces: blank against another building (or one of this building's own shafts over a raised tier), else by street.
      const roles: FaceRole[] = f.map((e) => {
        const [mx, mz] = [e.ax + (e.dx * e.len) / 2, e.az + (e.dz * e.len) / 2];
        if (y0 > 0) return shafts.some((s) => s.top > y1 + 1 && pointInRing(s.ring, mx + e.nx * 0.6, mz + e.nz * 0.6)) ? 'B' : 'U';
        if (built(mx + e.nx * 0.8, mz + e.nz * 0.8, b) || built(mx + e.nx * 2.5, mz + e.nz * 2.5, b)) return 'B';
        return 'S';
      });
      if (y0 === 0) {
        const street = f.map((e, i) => (roles[i] === 'S' && e.len >= MIN_FRONT ? streetAt(e) : 0));
        const fronts = f.map((_, i) => i).filter((i) => street[i]! > 0);
        fronts.sort((i, j) => street[j]! - street[i]! || f[j]!.len - f[i]!.len);
        const retail = tierKind === 'retail' || shops;
        fronts.forEach((i, n) => {
          // The entrance front is the tower's own: an adjoining garage has shop or lobby glass on its street, no door.
          if (n === 0 && p === entrance && !(host !== undefined && tierKind === 'parking')) roles[i] = retail && tierKind === 'retail' ? 'R' : 'L';
          else roles[i] = retail ? 'R' : 'G';
        });
        // The garage's way in: the longest front on another, narrower street than the entrance's.
        if (tierKind === 'parking' && fronts.length > 1) {
          const side = fronts.slice(1).filter((i) => street[i]! < street[fronts[0]!]! || angle(f[i]!.facing, f[fronts[0]!]!.facing) > 60);
          if (side.length) roles[side.reduce((a, i) => (f[i]!.len > f[a]!.len ? i : a))] = 'P';
        }
        // A short face on a street (a facet of a curved front, a chamfered corner) is glazed like the fronts beside it.
        f.forEach((e, i) => {
          if (roles[i] === 'S' && e.len >= 3 && e.len < MIN_FRONT && streetAt(e) > 0) roles[i] = 'G';
        });
        // A face on open ground (a plaza, a forecourt, the baywalk: nothing built within 16 m of it) is glazed too:
        // only a face on an alley or a neighbour's side is a service wall.
        f.forEach((e, i) => {
          if (roles[i] !== 'S' || e.len < 3) return;
          const open = [0.25, 0.5, 0.75].every((u) => [4, 8, 12, 16].every((out) => !built(e.ax + e.dx * e.len * u + e.nx * out, e.az + e.dz * e.len * u + e.nz * out, b)));
          if (open) roles[i] = 'G';
        });
        // A lobby base is glass all round; so is a low hotel, office or residential base.
        if (lobbyBasis === 'lobby' || (tierKind !== 'parking' && tierKind !== 'retail')) roles.forEach((r, i) => (roles[i] = r === 'S' && f[i]!.len >= 3 ? 'G' : r));
      }
      if (hostId === PRISM_TOWER && y0 > 0) {
        // The diagonal wall separates the two wings. The arc backs onto
        // the tower. Both are hidden above the station opening.
        f.forEach((edge, i) => {
          const x = edge.ax + edge.dx * edge.len / 2, z = edge.az + edge.dz * edge.len / 2;
          if (built(x + edge.nx * 0.5, z + edge.nz * 0.5, b)) roles[i] = 'B';
        });
      }
      let uppers: string[] | null = null;
      for (const fs of spec.faces ?? []) {
        if ((fs.part ?? 'base') !== (p.part?.id ?? 'base') && (fs.part ?? 'base') !== (on?.part?.id ?? '\0')) continue;
        const i = pickEdge(f, fs, `${record!.key} face`);
        if (fs.ground && (fs.part || p === entrance)) roles[i] = fs.ground;
        if (fs.upper) (uppers ??= f.map(() => '-'))[i] = fs.upper === 'screen' ? 's' : fs.upper === 'glazed' ? 'g' : 'p';
      }
      frames.push(f);
      tiers.push({ prism: p.k, ...(on ? { also: [on.k] } : {}), ...((on ?? p).part ? { part: (on ?? p).part!.id } : {}), y0, y1, basis, kind: tierKind, upper: ts?.upper ?? (y1 - y0 < 2.5 ? 'solid' : upperOf(tierKind)), roof, faces: roles.join(''), ...(uppers ? { uppers: uppers.join('') } : {}), ...(ts?.canopy ? { canopy: true as const } : {}) });
    }

    // Canopies: the record's, and (unless it says not) one over the entrance, its type by the tower's seed. (Every shop front has its own thin one: the kit's rule, RETAIL_CANOPY.)
    const canopies: TowerCanopy[] = [];
    const tierOfPart = (part: string | undefined, what: string): number => {
      const t = tiers.findIndex((x) => part && part !== 'base' ? x.part === part : x.prism === entrance?.k);
      if (t < 0) throw new Error(`${what}: no tier "${part ?? 'base'}"`);
      return t;
    };
    const number = /^\d+/.exec(row?.realAddress ?? '')?.[0];
    const span = (len: number, w: number | undefined, at = 0.5): [number, number] => {
      if (!w || w >= len) return [0, len];
      const c = Math.min(len - w / 2, Math.max(w / 2, len * at));
      return [c - w / 2, c + w / 2];
    };
    const add = (c: CanopySpec, t: number, edge: number): void => {
      const [u0, u1] = span(frames[t]![edge]!.len, c.w, c.at);
      canopies.push({ type: c.type, tier: t, edge, u0: round(u0), u1: round(u1), y: c.y, out: c.out, thick: c.thick ?? (c.type === 'porte-cochere' ? 0.55 : 0.3), shape: c.shape ?? 'flat', columns: c.columns ?? (c.type === 'porte-cochere' ? 4 : 0), ...(c.text ? { text: c.text } : {}) });
    };
    for (const c of spec.features ?? []) {
      const t = tierOfPart(c.part, `${record!.key} ${c.type}`);
      const edge = pickEdge(frames[t]!, c, `${record!.key} ${c.type}`, tiers[t]!.faces);
      if (/[BU]/.test(tiers[t]!.faces[edge]!)) throw new Error(`${record!.key} ${c.type}: face ${edge} (looking ${frames[t]![edge]!.facing.toFixed(0)}) is blank: pick another with "rank"`);
      add(c, t, edge);
    }
    if (spec.defaultCanopy !== false) {
      const [shape, share, reach, under, thick] = CANOPIES[(hash(seedId) >>> 3) % CANOPIES.length]!;
      tiers.forEach((t, ti) => {
        [...t.faces].forEach((r, i) => {
          const len = frames[ti]![i]!.len;
          // Under the head band of a ground storey lower than usual.
          const y = Math.min(under, Math.min(t.y1, groundM) - 1.6);
          if (r === 'L' && y >= 2.8 && !canopies.some((c) => c.tier === ti && c.edge === i)) add({ type: 'canopy', facing: 0, w: Math.min(14, Math.max(5, len * share)), y: round(y), out: reach, thick, shape, ...(number ? { text: number } : {}) }, ti, i);
        });
      });
    }

    const key = record?.key ?? row?.key;
    const entry: TowerEntry = {
      id,
      ...(record?.lod ? { lod: record.lod } : {}),
      ...(key ? { key } : {}),
      ...(hostId ? { of: hostId } : {}),
      podium: {
        kind,
        ...(use ? { use } : {}),
        groundM,
        levelM,
        colours: coloursOf(seedId, hostId ? hostRow : row, hostId ? inp.records.get(hostId)?.podium?.colours : spec.colours),
        screen: spec.screen ?? (hostId ? inp.records.get(hostId)?.podium?.screen : undefined) ?? SCREENS[(hash(seedId) >>> 12) % SCREENS.length]!,
        shaftM: round(shaftM),
        ...(spec.ribbon ? { ribbonM: spec.ribbon.topM } : {}),
        tiers,
        canopies,
        signs: [],
      },
    };
    // The shafts: every prism above the podium, skinned (#1385). A podium polygon with no tower of its own has none.
    if (starts.size) {
      const shaftPrisms = [...starts].sort((x, y) => x[0] - y[0]).map(([k, from]) => ({ p: prisms[k]!, from }));
      const rows = new Map((shaftRows.get(id) ?? []).map((r) => [r.partId!, r]));
      entry.shafts = (id === WALDORF_ID ? waldorfShafts : resolveShafts)({
        id,
        seedId,
        item,
        district: item.district,
        levels: levelsOf(id, item),
        row,
        rows,
        spec: id === PRISM_TOWER ? prismShaft(splitTop) : record?.shaft,
        what: record?.key ?? id,
        prisms: shaftPrisms,
        tiers,
        tierArea: Math.max(0, ...tierPrisms.map(area)),
        podium: entry.podium.colours,
        blocked: (x, z, above) => prisms.some((q) => q.top > above + 3 && pointInRing(q.ring, x, z)) || built(x, z, b),
      });
      resolveCrown(entry, record, row, prisms);
    }
    out.push(entry);

    // Shop bays: the record's names along its faces, else made-up ones on about two bays in three (named below).
    const bayM = podiumBayM(seedId);
    tiers.forEach((t, ti) => {
      [...t.faces].forEach((r, i) => {
        if (r !== 'R') return;
        const e = frames[ti]![i]!;
        const n = baysOf(e.len, bayM);
        const names = spec.faces?.find((fs) => fs.signs && (fs.part ?? 'base') === (t.part ?? 'base') && pickEdge(frames[ti]!, fs, 'sign face') === i)?.signs;
        for (let k = 0; k < n; k++) {
          const u = round(((k + 0.5) * e.len) / n);
          const text = names?.[k];
          bays.push({ entry, tier: ti, edge: i, u, x: e.ax + e.dx * u, z: e.az + e.dz * u, ...(text ? { text } : {}), blank: names ? !text : hash(`${id}:${ti}:${i}:${k}`) % 3 === 0 });
        }
      });
    });
  }
  for (const [id, r] of inp.records) if (!out.some((e) => e.id === id)) throw new Error(`towers/${r.key}.json: ${id} is not a tower in the blockout`);

  // Names: each made-up sign takes the first name, in an order seeded by its bay, that no sign within sight carries
  // (the records' own names count), so a name never repeats along a face or across a street.
  const placed = new Grid<{ x: number; z: number; text: string }>();
  for (const s of bays) if (s.text) placed.add(s.x, s.z, s.x, s.z, { x: s.x, z: s.z, text: s.text });
  for (const s of bays) {
    if (s.blank) continue;
    let text = s.text;
    if (!text) {
      const near = [...placed.near(s.x, s.z, PODIUM_SIGN_SIGHT_M)].filter((o) => Math.hypot(o.x - s.x, o.z - s.z) <= PODIUM_SIGN_SIGHT_M);
      const start = hash(`${s.entry.id}:${s.tier}:${s.edge}:${s.u}`) % PODIUM_SHOP_NAMES.length;
      const order = PODIUM_SHOP_NAMES.map((_, k) => PODIUM_SHOP_NAMES[(start + k * 37) % PODIUM_SHOP_NAMES.length]!);
      // Every name within sight taken (more shop bays than names): the one whose nearest use is farthest away.
      const nearest = (name: string): number => Math.min(Infinity, ...near.filter((o) => o.text === name).map((o) => Math.hypot(o.x - s.x, o.z - s.z)));
      text = order.find((name) => !near.some((o) => o.text === name)) ?? order.reduce((a, name) => (nearest(name) > nearest(a) ? name : a));
      placed.add(s.x, s.z, s.x, s.z, { x: s.x, z: s.z, text });
    }
    s.entry.podium.signs.push({ tier: s.tier, edge: s.edge, u: s.u, text });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}


/** A finish on an existing roof. Never infer a new mast, landing pad or lighting programme from a tower type. */
export function resolveCrown(entry: TowerEntry, record: TowerRecord | undefined, row: MiamiLandmarkRecord | undefined, prisms: TowerPrism[]): void {
  const night = record?.night?.value ?? 'windows';
  if (night !== 'windows' && (!row || row.key !== record?.key || row.buildingId !== entry.id ||
      !/programmable multicolou?r exterior lighting/i.test(row.nightNotes ?? ''))) {
    throw new Error(`${entry.id}: night programme without verified programmable exterior lighting`);
  }
  entry.night = night;
  const shafts = entry.shafts!;
  const s = shafts.reduce((a, b) => a.roofM >= b.roofM ? a : b);
  const limit = /architectural/i.test(row?.publishedHeightType ?? '') ? row?.publishedHeightM : null;
  let profile = record?.crown?.profile?.value;
  // A recessed flat screen adds no height. The measured roof itself can exceed CVU (Panorama).
  const inset = profile?.kind === 'flat' && !profile.beacon && !profile.riseM;
  if (profile && !inset && limit != null && s.roofM + (profile.riseM ?? 0) > limit) throw new Error(`${entry.id}: exceeds architectural height`);
  // Keep commissioned tops, mapped setbacks, complexes and separately mapped enclosures intact.
  const plain = shafts.length === 1 && s.prisms.length === 1 && !record?.shaft && !record?.crown &&
    s.roofM >= 60 && (limit == null || s.roofM <= limit) && (!row || row.appearance === 'existing');
  if (!profile && plain) {
    const kind = /rounded (lip|elliptical cap)/i.test(row?.crownNotes ?? '') ? 'rounded' : 'flat';
    profile = { kind, ...(kind === 'flat' && s.roofM >= 150 ? { beacon: true } : {}) };
  }
  const wave = record?.crown?.wave?.value;
  const landing = prisms.find((p) => /\bheli(port|pad)\b/i.test(p.part?.name ?? ''));
  if (landing?.part) {
    const cap = prisms.find((p) => Math.abs(p.top - s.roofM) < 0.01 &&
      (p === landing || landing.ring.every(([x, z]) => pointInRing(p.ring, x, z))));
    if (!cap || Math.abs(landing.top - cap.top) > 0.3 || profile) throw new Error(`${entry.id}: check landing surface against roof`);
    entry.crown = { pad: { prism: landing.k, cap: cap.k, part: landing.part.id, roofM: landing.part.roofM! } };
  }
  if (profile || wave) entry.crown = { ...entry.crown, ...(profile ? { profile } : {}), ...(wave ? { wave } : {}) };
}

// ---- shafts (#1385) ----

/** Mullion (or frame) colours a curtain wall may take with no record: dark and clear anodised aluminium, white paint. */
const MULLIONS = ['#34383c', '#b6bcc0', '#e9e8e3', '#4a4f54', '#9aa1a6', '#2b2e31'];
/** Which skin a tower with no facade row takes, by its use: a list picked from by its seed (estimates). */
const SKINS: Record<TowerUseName, readonly ShaftSkin[]> = {
  office: ['curtain', 'curtain', 'curtain', 'fins', 'curtain', 'punched', 'ribbon', 'fins', 'curtain', 'curtain'],
  residential: ['ribbon', 'ribbon', 'ribbon', 'curtain', 'ribbon', 'punched', 'ribbon', 'ribbon', 'curtain', 'ribbon'],
  hotel: ['curtain', 'ribbon', 'punched', 'ribbon', 'curtain', 'fins', 'ribbon', 'curtain', 'punched', 'ribbon'],
};
/** A use's share of the towers with nothing to say what they are, by district (estimates): Brickell is mostly homes. */
const USES: Record<string, readonly TowerUseName[]> = {
  brickell: ['residential', 'residential', 'residential', 'office', 'residential', 'residential', 'hotel', 'residential', 'office', 'residential'],
  downtown: ['office', 'residential', 'office', 'residential', 'residential', 'office', 'hotel', 'residential', 'office', 'residential'],
};
const USES_ELSEWHERE: readonly TowerUseName[] = ['residential', 'residential', 'residential', 'hotel', 'residential'];

/** Who uses a building, from words (a facade row's ground-floor use, a name), or undefined. */
function useFromWords(text: string | undefined | null): TowerUseName | undefined {
  if (!text) return undefined;
  if (/residen|condo|apartment|lofts?\b|living|\bflats\b/i.test(text)) return 'residential';
  if (/hotel|lodging|\binn\b|suites|resort|marriott|hilton|hyatt/i.test(text)) return 'hotel';
  if (/office|bank|financial|courthouse|court\b|government|federal|county|museum|post office|centre|center|plaza|building|tower\s+\d|college|university/i.test(text)) return 'office';
  return undefined;
}

/**
 * What a named building is where the data says nothing: words that mark Brickell's and Downtown's condominiums, and
 * the office towers known by a name with none of the usual words in it. General knowledge, no source opened: an
 * estimate like the rest (docs/miami/approximations.md).
 */
const HOMES_BY_NAME = /villa|tequesta|\bplace\b|\bclub\b|\bcourts\b|palace|yacht|(?<!court)house\b|\bat brickell|\bon brickell|on the river|terrace|^asia$|^500 brickell|commodore|costa bella|brickell biscayne|brickell key ii\b|natiivo|city heights|\bimperial\b|^the mark$|^met 3$/i;
const OFFICES_BY_NAME = /\bhq\b|santander|banco|\bnap\b|innovation hub|^1221 brickell|^1450 brickell|^701 brickell|^100 biscayne|truluck/i;
function useFromName(name: string | undefined | null): TowerUseName | undefined {
  if (!name) return undefined;
  // (The usual words for a home or a hotel first; "plaza" and "tower 2" say office less surely than these lists.)
  const words = useFromWords(name);
  if (words && words !== 'office') return words;
  return OFFICES_BY_NAME.test(name) ? 'office' : HOMES_BY_NAME.test(name) ? 'residential' : words;
}

interface ShaftInputs {
  id: string;
  seedId: string;
  item: MiamiBuilding;
  district: string;
  levels: number;
  row: MiamiLandmarkRecord | undefined;
  /** Facade rows of the building's own parts (a complex's towers), by part id. */
  rows: ReadonlyMap<string, MiamiLandmarkRecord>;
  spec: ShaftSpec | undefined;
  what: string;
  prisms: { p: TowerPrism; from: number }[];
  tiers: readonly TowerTier[];
  /** The largest podium tier's area (m2), 0 with none. */
  tierArea: number;
  podium: PodiumColours;
  /** Whether something stands at (x, z) above `above` m: another prism of the building, or another building. */
  blocked: (x: number, z: number, above: number) => boolean;
}

const prismArea = (p: TowerPrism): number => Math.abs(ringArea2(p.ring)) / 2;

/** A ring's extent along its longest edge and across it (m). */
function ringExtent(ring: readonly Pt[]): { long: number; short: number; dx: number; dz: number } {
  const f = edgeFrames(ring).reduce((a, e) => (e.len > a.len ? e : a));
  let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) {
    const [u, v] = [x * f.dx + z * f.dz, x * f.nx + z * f.nz];
    [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
  }
  const [a, b] = [u1 - u0, v1 - v0];
  return a >= b ? { long: a, short: b, dx: f.dx, dz: f.dz } : { long: b, short: a, dx: f.nx, dz: f.nz };
}

/**
 * Which of the thirteen silhouettes a shaft is nearest, from its plan (an estimate: the outline drawn is always the
 * footprint's own). Read by the crown and the far tiers (#1423, #1424).
 */
export function towerTypeOf(ring: readonly Pt[], heightM: number, tops: number, tierArea: number, use: TowerUseName, seed: number): TowerTypeId {
  const n = ring.length;
  const a = Math.abs(ringArea2(ring)) / 2;
  const frames = edgeFrames(ring);
  const per = frames.reduce((s, f) => s + f.len, 0);
  const circ = (4 * Math.PI * a) / (per * per || 1);
  const ext = ringExtent(ring);
  const aspect = ext.long / Math.max(1, ext.short);
  // Corners that turn the other way to the ring (a notch, a re-entrant corner).
  let reflex = 0;
  const sign = ringArea2(ring) > 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    const [p, q] = [frames[(i + n - 1) % n]!, frames[i]!];
    if ((p.dx * q.dz - p.dz * q.dx) * sign < -0.2 && p.len > 1 && q.len > 1) reflex++;
  }
  if (n >= 12 && circ > 0.88 && aspect < 1.25) return 'round';
  if (n >= 10 && aspect >= 1.7 && circ > 0.6 && reflex <= 1) return 'stadium-condo';
  if (reflex >= 4) return 'sawtooth';
  if (tops >= 3) return 'stepped-box';
  if (aspect >= 3) return 'blade-slab';
  if (n >= 7 && n <= 10 && aspect < 1.3 && circ > 0.8) return 'octa-pyramid';
  if (n >= 6 && aspect >= 1.5 && reflex === 0) return 'chamfer-slab';
  if (n >= 9 && reflex <= 2 && circ > 0.7) return 'sail';
  if (tierArea > 1.8 * a) return 'podium-setback';
  if (heightM / Math.sqrt(a || 1) >= 6.5) return 'needle';
  return use === 'office' ? (seed % 2 ? 'taper-frame' : 'arc-crown') : 'soft-block';
}

/** A slab's solid end walls: only on towers this low (m) and faces this short (m). Estimates. */
const END_WALL_MAX_ROOF_M = 130;
const END_WALL_MAX_M = 26;

/** Each cube has its own storey datum and room lighting, in the same tile draw. */
function waldorfShafts(inp: ShaftInputs): TowerShaft[] {
  return inp.prisms.flatMap(({ p, from }) => resolveShafts({
    ...inp,
    prisms: [{ p, from }],
    spec: {
      ...inp.spec,
      use: { value: p.k <= 3 ? 'hotel' : 'residential', provenance: 'published' },
      shaftFromM: { value: from, provenance: 'estimated' },
      roofM: { value: p.top, provenance: p.k === 9 ? 'published' : 'estimated' },
    },
  }));
}

/** The shafts of one building: its prisms above the podium, grouped by the part a record or a facade row gives its own skin. */
function resolveShafts(inp: ShaftInputs): TowerShaft[] {
  const partSpec = (part: string | undefined) => (part ? inp.spec?.parts?.find((p) => p.partId === part) : undefined);
  for (const p of inp.spec?.parts ?? []) if (!inp.prisms.some((x) => x.p.part?.id === p.partId)) throw new Error(`${inp.what}: shaft part ${p.partId} is not a prism above the podium`);
  // OSM can give a rooftop enclosure the same base as the shaft beneath it (Vizcayne).
  // Only attach unnamed, low plant entirely inside one explicitly modelled shaft.
  // Keep the blockout's original foot for massing. Only the exposed cap needs a skin.
  const hosts = inp.prisms.filter(({ p }) => partSpec(p.part?.id));
  const enclosures = new Set<number>();
  const groups = new Map<string, { p: TowerPrism; from: number }[]>();
  for (const x of inp.prisms) {
    const part = x.p.part?.id;
    let key = part && (partSpec(part) || inp.rows.has(part)) ? part : '';
    if (!key && part) {
      const below = hosts.filter(({ p }) =>
        p.top >= x.from && x.p.top > p.top && x.p.top - p.top <= 8.5 &&
        x.p.ring.every(([u, v]) => pointInRing(p.ring, u, v))
      );
      if (below.length === 1) {
        key = below[0]!.p.part!.id;
        enclosures.add(x.p.k);
      }
    }
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(x);
  }
  const out: TowerShaft[] = [];
  for (const [part, prisms] of groups) {
    const seedId = part ? `${inp.id}:${part}` : inp.seedId;
    const h = hash(`shaft:${seedId}`);
    const spec: Omit<ShaftSpec, 'parts'> = (part ? partSpec(part) : undefined) ?? (part ? {} : (inp.spec ?? {}));
    const row = part ? (inp.rows.get(part) ?? undefined) : inp.row;
    const facade = row?.facade;
    const prov = new Map<ShaftProvField, Provenance>();
    const take = <T>(field: ShaftProvField, given: Sourced<T> | undefined, fallback: () => [T, Provenance]): T => {
      const [value, p] = given ? [given.value, given.provenance] : fallback();
      prov.set(field, p);
      return value;
    };
    const basisOf = (b: string | null | undefined): Provenance => (b === 'published' ? 'published' : b === 'measured' ? 'measured' : b === 'photo' ? 'photo' : 'estimated');

    // The main prism: the one with the most in it (plant on a roof stands higher, and is not it). The floor lines start
    // where it does and land on its roof.
    const volume = (x: { p: TowerPrism; from: number }): number => prismArea(x.p) * (x.p.top - x.from);
    const main = prisms.find((x) => part && x.p.part?.id === part) ?? prisms.reduce((a, x) => (volume(x) > volume(a) ? x : a));
    const roofM = take('roofM', spec.roofM, () => [main.p.top, main.p.source === 'lidar-2021' ? 'measured' : main.p.source === 'published' ? 'published' : 'estimated']);
    const fromM = take('fromM', spec.shaftFromM, () => {
      const tier = inp.tiers.find((t) => Math.abs(t.y1 - main.from) < 0.01);
      const p: Provenance = main.from < 0.05 ? 'measured' : !tier ? 'published' : tier.basis === 'lidar' || tier.basis === 'interior' ? 'measured' : tier.basis === 'data' ? 'published' : 'estimated';
      return [main.from, p];
    });
    if (!(roofM > fromM + 0.25)) throw new Error(`${inp.what}: a shaft from ${fromM} m to ${roofM} m`);

    const use = take('use', spec.use, () => {
      const words = useFromWords(facade?.groundFloorUse) ?? useFromName(row?.realName) ?? useFromName(inp.item.name);
      const pool = USES[inp.district] ?? USES_ELSEWHERE;
      return [words ?? pool[(h >>> 4) % pool.length]!, 'estimated'];
    });

    // Storeys: the roof over the building's storey count where it has one (a published count beats a gross
    // floor-to-floor figure), else the row's or the record's floor-to-floor, else the use's default.
    const partLevels = part ? prisms.find((x) => x.p.part?.id === part)?.p.part?.levels : undefined;
    const count: Sourced<number> | undefined = spec.floors ?? (facade?.floors ? { value: facade.floors, provenance: basisOf(facade.floorsBasis) } : (partLevels ?? (part ? 0 : inp.levels)) > 0 ? { value: partLevels ?? inp.levels, provenance: 'published' } : undefined);
    const ftf: Sourced<number> | undefined = spec.floorToFloorM ?? (facade?.floorToFloorM ? { value: facade.floorToFloorM, provenance: basisOf(facade.floorToFloorBasis) } : undefined);
    let [pitch, floorBasis, pitchProv]: [number, FloorBasis, Provenance] = [SHAFT_FLOOR_M[use], 'default', 'estimated'];
    const gross = count ? roofM / count.value : 0;
    if (spec.floorToFloorM && !spec.floors) [pitch, floorBasis, pitchProv] = [spec.floorToFloorM.value, 'floor-to-floor', spec.floorToFloorM.provenance];
    else if (count && gross >= 2.6 && gross <= 6.5) [pitch, floorBasis, pitchProv] = [gross, 'floors', count.provenance];
    else if (ftf && ftf.value >= 2.6 && ftf.value <= 6.5) [pitch, floorBasis, pitchProv] = [ftf.value, 'floor-to-floor', ftf.provenance];
    const floors = Math.max(1, Math.round((roofM - fromM) / pitch));
    const floorM = Math.round(((roofM - fromM) / floors) * 1e4) / 1e4;
    prov.set('floors', floorBasis === 'floors' ? count!.provenance : 'estimated');
    prov.set('floorM', pitchProv);

    const visual = basisOf(facade?.visualBasis);
    const pattern = facade?.windowPattern;
    const skin = take<ShaftSkin>('skin', spec.skin?.pattern, () => (pattern === 'curtain wall' ? ['curtain', visual] : pattern === 'ribbon' ? ['ribbon', visual] : pattern === 'punched' ? ['punched', visual] : [SKINS[use][(h >>> 8) % SKINS[use].length]!, 'estimated']));
    const pick = <T>(list: readonly T[], shift: number): T => list[(h >>> shift) % list.length]!;
    const rail = take<RailLook>('rail', spec.skin?.rail, () => [skin !== 'ribbon' || use === 'office' ? 'none' : (row?.yearBuilt ?? 2010) < 1995 || (h >>> 12) % 7 === 0 ? 'solid' : 'glass', 'estimated']);
    const mullionM = take('mullionM', spec.skin?.mullionM, () => [skin === 'punched' ? pick([3, 3.3, 3.6, 4.2], 14) : skin === 'ribbon' ? pick([1.8, 2.1, 2.4], 14) : skin === 'fins' ? SHAFT_MULLION_M : pick([SHAFT_MULLION_M, SHAFT_MULLION_M, 1.2, SHAFT_MULLION_M, 1.8], 14), 'estimated']);
    const bandM = take('bandM', spec.skin?.bandM, () => [Math.min(floorM * 0.45, skin === 'ribbon' ? (rail === 'none' ? pick([1.1, 1.3, 1.5], 17) : Math.max(SHAFT_SLAB_MIN_M, pick([0.2, 0.24, 0.3], 17))) : skin === 'punched' ? pick([0.9, 1, 1.1], 17) : pick([0.9, 1.1, 1.3], 17)), 'estimated']);
    const depthM = take('depthM', spec.skin?.depthM, () => [skin === 'ribbon' ? (rail === 'none' ? 0 : pick([1.5, 1.8, 2.1, 2.4], 19)) : skin === 'punched' ? pick([0.25, 0.3, 0.4], 19) : skin === 'fins' ? pick([0.45, 0.6, 0.8], 19) : 0, 'estimated']);
    const finM = take('finM', spec.skin?.finM, () => [skin === 'fins' ? pick([1.5, 3, 2.25, 1.5], 21) : 0, 'estimated']);

    // Colours: the podium's own (so a tower is one building from the street to the roof), the frame by the skin.
    // The City Centre record shares a retail palette. Each named shaft has its own facade pair.
    const pair = inp.item.id === CITY_CENTRE && part ? facade?.coloursHex : undefined;
    const glass = take('glass', spec.glassTint, () => [pair?.[use === 'hotel' ? 0 : 1] ?? inp.podium.glass, 'estimated']).toLowerCase();
    const given = spec.colours?.value ?? {};
    const pale = pair?.[use === 'hotel' ? 1 : 0] ?? inp.podium.trim;
    const metal = pick(MULLIONS, 23);
    const frame = (given.frame ?? (skin === 'punched' ? inp.podium.wall : skin === 'ribbon' ? pale : skin === 'fins' ? (luma(metal) > 0.5 ? metal : pale) : metal)).toLowerCase();
    const spandrel = (given.spandrel ?? (pair && use === 'hotel' ? glass : skin === 'curtain' || skin === 'fins' ? ((h >>> 26) % 4 === 0 ? mixHex(pale, glass, 0.3) : mixHex(glass, '#1c262c', 0.4)) : frame)).toLowerCase();
    prov.set('colours', spec.colours?.provenance ?? 'estimated');

    // Faces. Plant on the roof (a low prism high up, or a small one near the top) is solid: its crown is #1423's.
    const big = Math.max(...prisms.map((x) => prismArea(x.p)));
    const ext = ringExtent(main.p.ring);
    const slab = ext.long / Math.max(1, ext.short) >= 2.2;
    // (Only an older slab's short ends: a blank wall 30 m wide up a 200 m tower would read as a box left unskinned.)
    const endWalls = skin === 'ribbon' && rail !== 'none' && slab && roofM <= END_WALL_MAX_ROOF_M && (h >>> 28) % 5 < 2;
    const facing = spec.skin?.facing?.value;
    const deep = (skin === 'ribbon' && rail !== 'none') || skin === 'fins';
    const faces = prisms.map(({ p, from }) => {
      const frames = edgeFrames(p.ring);
      const height = p.top - from;
      const plant = enclosures.has(p.k) || (height <= 8.5 && from >= 0.5 * roofM) || (prismArea(p) < 0.12 * big && from >= 0.8 * roofM);
      const longest = Math.max(...frames.map((f) => f.len));
      return frames
        .map((f): ShaftFace => {
          // The thin returns above Paramoon's galleries continue the glazing.
          // Only its two shoulder plates carry the main balcony runs.
          if (inp.id === 'dt-w992535952') return p.k === 4 || p.k === 5 ? 'F' : 'P';
          if (plant) return 'S';
          const [mx, mz] = [f.ax + (f.dx * f.len) / 2, f.az + (f.dz * f.len) / 2];
          const reach = Math.max(1.2, depthM + 0.6);
          if ([0.25, 0.5, 0.75].some((u) => inp.blocked(f.ax + f.dx * f.len * u + f.nx * reach, f.az + f.dz * f.len * u + f.nz * reach, from)) || inp.blocked(mx + f.nx * 0.6, mz + f.nz * 0.6, from)) return 'P';
          // A slab's end walls: solid, with a few windows.
          if (endWalls && Math.abs(f.nx * ext.dx + f.nz * ext.dz) > 0.9 && f.len >= 5 && f.len <= Math.min(END_WALL_MAX_M, 1.15 * ext.short)) return 'W';
          if (!deep || f.len < Math.max(6, 0.22 * longest)) return 'P';
          if (facing && !facing.some((a) => angle(f.facing, a) <= 50)) return 'P';
          return 'F';
        })
        .join('');
    });

    const tops = new Set(prisms.filter((_, i) => !/^S+$/.test(faces[i]!)).map((x) => Math.round(x.p.top))).size;
    const type = take('type', spec.type, () => [towerTypeOf(main.p.ring, roofM - fromM, tops, inp.tierArea, use, h >>> 6), 'estimated']);
    out.push({
      ...(part ? { part } : {}),
      prisms: prisms.map(({ p, from }) => [p.k, round(from)]),
      ...(spec.loft ? { loft: spec.loft.value, loftProvenance: spec.loft.provenance } : {}),
      ...(spec.exoskeleton ? { exoskeleton: spec.exoskeleton.value } : {}),
      faces,
      type,
      use,
      skin,
      floors,
      floorM,
      floorBasis,
      fromM: round(fromM),
      roofM: round(roofM),
      mullionM,
      bandM: round(bandM),
      depthM,
      rail,
      finM,
      colours: { frame, spandrel, glass },
      prov: SHAFT_PROV_FIELDS.map((f) => provLetter(prov.get(f) ?? 'estimated')).join(''),
    });
  }
  return out;
}

/** A ring's box: [west, north, east, south]. */
function bounds(ring: readonly Pt[]): [number, number, number, number] {
  let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
  return [w, n, e, s];
}

/** How far (x, z) is from a ring's wall (m). */
function ringDistance(ring: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [x0, z0] = ring[i]!;
    const [x1, z1] = ring[(i + 1) % ring.length]!;
    const [ex, ez] = [x1 - x0, z1 - z0];
    const t = Math.max(0, Math.min(1, ((x - x0) * ex + (z - z0) * ez) / (ex * ex + ez * ez || 1)));
    best = Math.min(best, Math.hypot(x0 + ex * t - x, z0 + ez * t - z));
  }
  return best;
}

const round = (v: number): number => Math.round(v * 100) / 100;

/** Whether two rings are the same outline: the same area to half a percent, every vertex of each within 0.1 m of the other's edge. */
function sameRing(a: readonly Pt[], b: readonly Pt[]): boolean {
  const [aa, ab] = [Math.abs(ringArea2(a)), Math.abs(ringArea2(b))];
  if (Math.abs(aa - ab) > 0.005 * Math.max(aa, ab)) return false;
  return a.every(([x, z]) => ringDistance(b, x, z) < 0.1) && b.every(([x, z]) => ringDistance(a, x, z) < 0.1);
}

/** A blockout height (a 32-bit float of decimetres) as the decimal it stands for. */
const dm = (v: number): number => Math.round(v * 10) / 10;

/** Each entry's packet-local tile ([tx, tz]: the blockout's owner tile less the tile holding MIAMI_ORIGIN), in the entries' order. */
export function towerTiles(entries: readonly TowerEntry[], d: MiamiBlockout): [number, number][] {
  const index = new Map(d.ids.map((id, b) => [id, b]));
  const o = groundOriginTile();
  return entries.map((e) => {
    const t = tileOf(d.buildingTile[index.get(e.id)!]!);
    return [t.tx - o.tx, t.tz - o.tz];
  });
}

/**
 * tower-table.json's text: the table's source (tools/assets/src/miami/registry.ts `miami/towers`), one entry a line,
 * each with its packet-local tile. Indices, heights and metres along a face only: no coordinates.
 */
export function towerTableText(entries: readonly TowerEntry[], d: MiamiBlockout): string {
  const tiles = towerTiles(entries, d);
  const meta = {
    frame: 'packet-local',
    about: "Real Miami's towers for the tower kit (shared world/miami/tower-record.ts): one entry per tower in the blockout, its podium and shafts resolved against the blockout's prisms, the parts' LiDAR roofs, the landmarks' facade rows and assets/miami/towers/*.json. Prism and edge indices, heights and metres along a face only: no coordinates, so moving Miami changes nothing here. `tile` is the building's packet-local 256 m tile.",
    generatedBy: `tools/miami/src/towers.ts (\`${TOWERS_COMMAND}\`): do not edit`,
    ships: 'as the data tables miami/<district>-towers (tools/assets/src/miami/registry.ts), read by the lazy Miami chunk a district at a time',
    count: entries.length,
  };
  return ['{', ` "meta": ${JSON.stringify(meta)},`, ' "towers": [', entries.map((e, i) => `  ${JSON.stringify({ tile: tiles[i], ...e })}`).join(',\n'), ' ]', '}', ''].join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputs = loadTowerInputs();
  const entries = towerEntries(inputs);
  const text = towerTableText(entries, inputs.blockout);
  writeFileSync(TOWER_TABLE_FILE, text);
  const tiers = entries.reduce((n, e) => n + e.podium.tiers.length, 0);
  const shafts = entries.flatMap((e) => e.shafts ?? []);
  const skins = (k: ShaftSkin) => shafts.filter((s) => s.skin === k).length;
  console.log(`${shafts.length} shafts on ${entries.filter((e) => e.shafts).length} towers: curtain wall ${skins('curtain')}, ribbon ${skins('ribbon')} (${shafts.filter((s) => s.skin === 'ribbon' && s.rail !== 'none').length} with balconies), punched ${skins('punched')}, fins ${skins('fins')}; offices ${shafts.filter((s) => s.use === 'office').length}, homes ${shafts.filter((s) => s.use === 'residential').length}, hotels ${shafts.filter((s) => s.use === 'hotel').length}`);
  const by = (b: TierBasis) => entries.reduce((n, e) => n + e.podium.tiers.filter((t) => t.basis === b).length, 0);
  console.log(`${entries.length} entries (${entries.filter((e) => !e.of).length} towers and flagged podiums, ${entries.filter((e) => e.of).length} adjoining podiums), ${tiers} podium tiers (LiDAR ${by('lidar')}, other data ${by('data')}, measured clear of the tower ${by('interior')}, storeys ${by('levels')}, facade estimate ${by('facade')}, stepped-roof estimate ${by('stepped')}, lobby base ${by('lobby')}), ${entries.reduce((n, e) => n + e.podium.signs.length, 0)} signs, ${text.length} bytes -> ${TOWER_TABLE_FILE}`);
}

/**
 * Writes the packet-local hero footprints and full offline reference (hero-data.ts), then the runtime modules in
 * hero-records/: common geometry for prediction, server and street placement, and lazy district and art modules for
 * the view. Only tile keys depend on the world frame. Run after buildings, tile ownership, heroes or facades change:
 *
 *   pnpm --filter @game/miami hero-footprints
 *
 * facades.test.ts checks the generated files against the sources and both sets of colliders against one another.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { faceFrames, type FacadeRecord, type FacadeShape, type FaceSpec } from '../../../packages/shared/src/world/miami/deco-facade.ts';
import { tileKey, tileOfCell } from '../../../packages/shared/src/world/miami/grid.ts';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame.ts';
import { MIAMI_FACADE_HEROES } from '../../../packages/shared/src/world/miami/hero-list.ts';
import { loadBuildings, MIAMI_DATA_DIR, MIAMI_DATA_FRAME, type MiamiBuilding, type Pt } from './data.ts';

export const HERO_FOOTPRINTS_FILE = join(MIAMI_DATA_DIR, 'hero-footprints.json');
export const HERO_FOOTPRINTS_COMMAND = 'pnpm --filter @game/miami hero-footprints';
export const HERO_DATA_FILE = resolve(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/hero-data.ts');
export const HERO_RECORDS_DIR = resolve(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/hero-records');
const FACADES_DIR = join(MIAMI_DATA_DIR, 'facades');

/** A world point in packet-local metres, rounded to the micrometre (so a whole-tile move gives the same text). */
const local = ([x, z]: Pt): Pt => {
  const p = miamiToLocal(x, z);
  return [Math.round(p.x * 1e6) / 1e6, Math.round(p.z * 1e6) / 1e6];
};

export interface HeroFootprintDoc {
  meta: { source: string; frame: string; command: string };
  items: { id: string; outline: Pt[]; roofM: number; groundNavd88?: number }[];
}

/** The hero footprints, in MIAMI_FACADE_HEROES order. Throws if a hero's id is not in buildings.json. */
export function heroFootprints(buildings: readonly MiamiBuilding[] = loadBuildings().items): HeroFootprintDoc {
  const byId = new Map(buildings.map((b) => [b.id, b]));
  const items = MIAMI_FACADE_HEROES.map((h) => {
    const b = byId.get(h.buildingId);
    if (!b) throw new Error(`hero ${h.key}: footprint ${h.buildingId} is not in buildings.json`);
    return { id: b.id, outline: b.outline.map(local), roofM: h.key === 'four-seasons' ? b.roofTopM! : b.roofM, ...(typeof b.groundNavd88 === 'number' ? { groundNavd88: b.groundNavd88 } : {}) };
  });
  return { meta: { source: 'assets/miami/buildings.json, MIAMI_FACADE_HEROES ids (OpenStreetMap outlines via Overture, NOAA 2021 LiDAR roofs)', frame: MIAMI_DATA_FRAME, command: HERO_FOOTPRINTS_COMMAND }, items };
}

/** The file's text: one footprint per line, so a re-traced outline shows as a one-line diff. */
export function heroFootprintsText(doc: HeroFootprintDoc = heroFootprints()): string {
  const items = doc.items.map((it) => `    ${JSON.stringify(it)}`).join(',\n');
  return `{\n  "meta": ${JSON.stringify(doc.meta)},\n  "items": [\n${items}\n  ]\n}\n`;
}

/** Resolve the street entry by its wall's left endpoint. A split or ring reindex may move the edge number. */
export function resolveFacadeRecord(json: string, outline: readonly Pt[]): FacadeRecord {
  const input = JSON.parse(json) as FacadeRecord | (Omit<FacadeRecord, 'entrance' | 'faces'> & {
    entrance: Omit<NonNullable<FacadeRecord['entrance']>, 'edge'> & { wallStart: Pt };
    faces?: (Omit<FaceSpec, 'edge'> & { edge: FaceSpec['edge'] | 'entrance' })[];
  });
  if (!input.entrance || 'edge' in input.entrance) return input as FacadeRecord;
  const { entrance, faces, ...record } = input;
  const { wallStart, u, width, queueOffset } = entrance;
  const entranceEdge = faceFrames(outline).find(f => Math.hypot(f.x - wallStart[0], f.z - wallStart[1]) < 0.05);
  if (!entranceEdge) throw new Error(`${record.key}: entrance wall is missing`);
  const shape: FacadeRecord = { ...record, entrance: { edge: entranceEdge.edge, u, width, queueOffset } };
  if (faces) shape.faces = faces.map(({ edge, ...face }) => {
    return { ...face, edge: edge === 'entrance' ? entranceEdge.edge : edge };
  });
  return shape;
}

function facadeShapes(doc: HeroFootprintDoc): FacadeShape[] {
  const byId = new Map(doc.items.map(f => [f.id, f.outline]));
  return readdirSync(FACADES_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => {
      const json = readFileSync(join(FACADES_DIR, f), 'utf8');
      const { buildingId } = JSON.parse(json) as { buildingId: string };
      const outline = byId.get(buildingId);
      if (!outline) throw new Error(`${f}: footprint ${buildingId} is missing`);
      const shape: FacadeShape & Partial<Pick<FacadeRecord, 'provenance' | 'refs' | 'frame'>> = resolveFacadeRecord(json, outline);
      delete shape.provenance;
      delete shape.refs;
      delete shape.frame;
      return shape;
    });
}

/** The existing offline reference for tests and the data hash. Never imported by the runtime. */
export function heroDataText(doc: HeroFootprintDoc = heroFootprints()): string {
  const records = facadeShapes(doc).map((shape) => `  ${JSON.stringify(shape)},`).join('\n');
  const footprints = doc.items.map((it) => `  ${JSON.stringify({ id: it.id, outline: it.outline, roofM: it.roofM })},`).join('\n');
  return [
    '/**',
    ' * Real Miami\'s hero records and footprints, for their colliders (deco-facade.ts heroColliders): every',
    ' * assets/miami/facades/*.json and assets/miami/hero-footprints.json, in packet-local metres as shipped (placed with',
    ' * placeFacade and placeFootprint). GENERATED by tools/miami/src/hero-footprints.ts',
    ` * (\`${HERO_FOOTPRINTS_COMMAND}\`): do not edit. Subpath export @game/shared/miami-heroes, imported lazily by the`,
    " * server's Miami zone and the client's prediction world; never from the shared index.",
    ' */',
    "import type { FacadeShape, HeroFootprint } from './deco-facade';",
    '',
    '// prettier-ignore',
    'export const MIAMI_HERO_RECORDS: readonly FacadeShape[] = [',
    records,
    '];',
    '',
    '// prettier-ignore',
    'export const MIAMI_HERO_FOOTPRINTS: readonly HeroFootprint[] = [',
    footprints,
    '];',
    '',
  ].join('\n');
}

// Only fields read by heroColliders and heroKeepOut. The whitelist also applies inside nested block, rooftop, bay,
// sign support and site records. Heights on palms and umbrellas and their turns are purely decorative.
const COLLISION_FIELDS = [
  'towerParts', 'part', 'kind', 'villa', 'step', 'key', 'buildingId', 'floors', 'groundM', 'floorToFloorM', 'parapetM', 'corners', 'at', 'radius',
  'rooftop', 'units', 'bulkhead', 'tile', 'rise', 'run', 'volumes', 'from', 'to', 'outline', 'faces', 'defaultFace', 'edge',
  'bays', 'w', 'top', 'features', 'type', 'u', 'u0', 'u1', 'out', 'y', 'y0', 'y1', 'shape', 'depth',
  'steps', 'inset', 'h', 'thick', 'rail', 'columns', 'wrap', 'site', 'points', 'x', 'z', 'd', 'yaw', 'r', 'table',
];

function collisionText(r: FacadeShape): string {
  const face = ({ bays, features }: Omit<FaceSpec, 'edge'>) => {
    const solid = features?.filter((f) => ['pylon', 'fin', 'crown', 'canopy', 'porch', 'rail'].includes(f.type));
    // Keep all widths on a face with a projecting or tower bay. The others determine where that bay starts.
    const widths = bays?.some((b) => (b.out ?? 0) > 0 || b.top !== undefined) ? bays : undefined;
    return { bays: widths, features: solid?.length ? solid : undefined };
  };
  const fallback = r.defaultFace && face(r.defaultFace);
  const defaultFace = fallback?.bays || fallback?.features ? fallback : undefined;
  // A bare override still suppresses a default porch.
  const faces = r.faces?.map((f) => ({ edge: f.edge, ...face(f) })).filter((f) => defaultFace || f.bays || f.features);
  const site = r.site?.map((it) => {
    if (it.type === 'palm') return { type: it.type, x: it.x, z: it.z };
    if (it.type === 'umbrella') return { type: it.type, x: it.x, z: it.z, r: it.r, table: it.table };
    return it;
  });
  return JSON.stringify({ ...r, faces, defaultFace, site }, COLLISION_FIELDS);
}

const GENERATED = `// GENERATED by ${HERO_FOOTPRINTS_COMMAND}. Do not edit.\n`;

interface District {
  id: string;
  tiles: Pt[];
}

/** One import boundary per district and per record. The registry names only occupied tiles and district loaders. */
export function heroModules(buildings: readonly MiamiBuilding[] = loadBuildings().items): Map<string, string> {
  const { districts } = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'tiles', 'index.json'), 'utf8')) as { districts: District[] };
  const districtByTile = new Map(districts.flatMap((d) => d.tiles.map(([tx, tz]) => [tileKey(tx, tz), d.id] as const)));
  const cells = new Map(buildings.map((b) => [b.id, b.cell]));
  const doc = heroFootprints(buildings);
  const footprints = doc.items.map(({ id, outline, roofM }) => ({ id, outline, roofM }));
  const byId = new Map(footprints.map((f) => [f.id, f]));
  const records = facadeShapes(doc);
  const modules = new Map<string, string>();
  // #1265. The renderer needs the approved street names and operating status, not the research table.
  const landmarks = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'landmarks.json'), 'utf8')) as {
    items: { key: string; buildingId: string; gameName: string; status2026: string }[];
  };
  const venues = ['mangos', 'palace'].map((key) => {
    const row = landmarks.items.find((item) => item.key === key);
    if (!row?.gameName || !row.buildingId || !row.status2026) throw new Error(`missing venue landmark ${key}`);
    const { buildingId, gameName, status2026 } = row;
    return `  ${key}: ${JSON.stringify({ key, buildingId, gameName, status2026 })},`;
  });
  modules.set('venue-names.ts', GENERATED + `export const VENUE_NAMES = {
${venues.join('\n')}
} as const;
`);
  const owners = new Map<string, number>();
  const groups = new Map<string, { key: string; tile: number }[]>();
  for (const record of records) {
    const { buildingId, key } = record;
    const footprint = byId.get(buildingId);
    const cell = cells.get(buildingId);
    if (!footprint || !cell || owners.has(buildingId)) throw new Error(`hero ${key}: missing or duplicate owner for ${buildingId}`);
    const { tx, tz } = tileOfCell(...cell);
    const tile = tileKey(tx, tz);
    const district = districtByTile.get(tile);
    if (!district) throw new Error(`hero ${key}: tile ${tx},${tz} missing in tiles/index.json`);
    if (!/^[a-z0-9_-]+$/.test(key) || !/^[a-z0-9_-]+$/.test(district)) throw new Error(`invalid hero module name: ${district}/${key}`);
    owners.set(buildingId, tile);
    const group = groups.get(district) ?? [];
    group.push({ key, tile });
    groups.set(district, group);
    modules.set(`record-${key}.ts`, GENERATED + `import type { HeroEntry } from './index';

export const hero: HeroEntry = {
  record: ${JSON.stringify(record)},
  footprint: ${JSON.stringify(footprint)},
  tile: ${tile},
};
`);
  }
  if (owners.size !== footprints.length) throw new Error('every Miami hero needs a facade record');

  const registry: string[] = [];
  for (const [id, group] of groups) {
    const tiles = [...new Set(group.map((h) => h.tile))].sort((a, b) => a - b);
    registry.push(`  { id: '${id}', tiles: ${JSON.stringify(tiles)}, load: () => import('./district-${id}').then((m) => m.load()) },`);
    modules.set(`district-${id}.ts`, GENERATED + `export function load() {
  return Promise.all([
${group.map(({ key }) => `    import('./record-${key}').then((m) => m.hero),`).join('\n')}
  ]);
}
`);
  }

  modules.set('index.ts', GENERATED + `import type { FacadeShape, HeroFootprint } from '../deco-facade';

export interface HeroEntry {
  record: FacadeShape;
  footprint: HeroFootprint;
  tile: number;
}

export interface HeroDistrict {
  id: string;
  tiles: readonly number[];
  load: () => Promise<readonly HeroEntry[]>;
}

export const HERO_DISTRICTS: readonly HeroDistrict[] = [
${registry.join('\n')}
];
`);
  modules.set('collision.ts', GENERATED + `import type { FacadeGeometry, HeroFootprint } from '../deco-facade';

export const MIAMI_HERO_RECORDS: readonly FacadeGeometry[] = [
${records.map((r) => `  ${collisionText(r)},`).join('\n')}
];

export const MIAMI_HERO_FOOTPRINTS: readonly HeroFootprint[] = [
${footprints.map((f) => `  ${JSON.stringify(f)},`).join('\n')}
];

export const HERO_TILES: ReadonlyMap<string, number> = new Map([
${[...owners].map(([id, tile]) => `  [${JSON.stringify(id)}, ${tile}],`).join('\n')}
]);
`);
  return modules;
}

function writeChanged(path: string, text: string): void {
  if (existsSync(path) && readFileSync(path, 'utf8') === text) return;
  writeFileSync(path, text);
  console.log(`wrote ${path}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const buildings = loadBuildings().items;
  const doc = heroFootprints(buildings);
  const modules = heroModules(buildings);
  writeChanged(HERO_FOOTPRINTS_FILE, heroFootprintsText(doc));
  writeChanged(HERO_DATA_FILE, heroDataText(doc));
  mkdirSync(HERO_RECORDS_DIR, { recursive: true });
  for (const [name, text] of modules) writeChanged(join(HERO_RECORDS_DIR, name), text);
  // A rename or a move out of the last occupied tile retires a generated module.
  for (const name of readdirSync(HERO_RECORDS_DIR)) {
    if (!/^(district|record)-[a-z0-9_-]+\.ts$/.test(name) || modules.has(name)) continue;
    const path = join(HERO_RECORDS_DIR, name);
    if (readFileSync(path, 'utf8').startsWith(GENERATED)) unlinkSync(path);
  }
}

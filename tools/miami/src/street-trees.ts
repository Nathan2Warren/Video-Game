/**
 * Miami's street trees and palms (#1445): runs the shared placement (packages/shared/src/world/miami/street-trees.ts)
 * over the committed data and writes assets/miami/street-trees.json in packet-local metres, which `pnpm assets` ships
 * as the table `miami/trees`. street-trees.test.ts re-runs it and fails if the committed file differs, so the shipped
 * trees are always the shared function's output.
 *
 *   pnpm miami:trees          rewrite the file
 *   pnpm miami:trees --check  fail unless the committed file is what a run makes
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { polygonInside } from '../../../packages/shared/src/world/block';
import { placeLincolnPosts } from '../../../packages/shared/src/world/miami/lincoln-route';
import { treeRecordsOf } from '../../../packages/shared/src/world/miami/trees-table';
import { lincolnEast, lincolnWest } from '../../../packages/shared/src/world/miami/lincoln-site';
import { bayfrontPavedAt, baywalkAt } from '../../../packages/shared/src/world/miami/bayfront-park';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data';
import { decodeCoastRing } from '../../../packages/shared/src/world/miami/coast-provide';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import type { MiamiStreetFurnitureTable } from '../../../packages/shared/src/world/miami/furniture';
import { miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { miamiCellKey, miamiCellOf } from '../../../packages/shared/src/world/miami/grid';
import type { MiamiLampStreet } from '../../../packages/shared/src/world/miami/street-lights';
import { heroKeepOut } from '../../../packages/shared/src/world/miami/hero-solids';
import { OD_CAFE } from '../../../packages/shared/src/world/miami/ocean-drive-cafes';
import { MIAMI_PLANTING, MIAMI_TRUNK_RADIUS, MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, miamiTreePoses, type MiamiTree, type MiamiTreeArea, type MiamiTreeInput } from '../../../packages/shared/src/world/miami/street-trees';
import { MIAMI_DATA_DIR, kerbStreets, readPlaced } from './data';
import { deckClear } from './decks';

export const STREET_TREES_FILE = join(MIAMI_DATA_DIR, 'street-trees.json');

/** The file's rows: [x, z, yaw, species, height, lean, leanYaw, source, solid] (packet-local metres, enum indices). */
export type TreeRow = [number, number, number, number, number, number, number, number, 0 | 1];

export interface StreetTreesDoc {
  meta: {
    generator: string;
    frame: string;
    sources: string[];
    note: string;
    columns: string[];
    species: string[];
    sources_enum: string[];
    counts: Record<string, number>;
  };
  /** Row indices of trees set in flush paving wells. */
  wells: number[];
  trees: TreeRow[];
}

interface LanduseItem {
  class: string;
  name?: string | null;
  osm?: string | null;
  point?: [number, number];
  outline?: [number, number][];
  holes?: [number, number][][];
}

/** Land use classes no tree stands in. */
const WET = new Set(['swimming_pool', 'pond', 'fountain', 'water', 'canal', 'river', 'drain', 'stream']);

/** Land use classes Lummus Park's lawn clumps stay off (#1446; not `beach`, whose polygon runs under the park). */
const BARE = new Set(['sand', 'pitch', 'playground']);

/** The placement's inputs, read from the committed data. */
export function streetTreesInput(): MiamiTreeInput {
  const read = (f: string): unknown => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, f), 'utf8'));
  const streets = kerbStreets<MiamiLampStreet>();
  const furniture = read('street-furniture.json') as MiamiStreetFurnitureTable;
  // landuse.json is packet-local, placed through the frame (#1644).
  const landuse = readPlaced<{ items: LanduseItem[] }>('landuse.json').items;
  const mapped = landuse.filter((i) => i.class === 'tree' && i.point).map((i) => i.point!);
  const area = (i: LanduseItem): MiamiTreeArea => ({ class: i.class, name: i.name ?? null, osm: i.osm ?? null, outline: i.outline!, holes: i.holes ?? [] });
  const areas = landuse.filter((i) => i.outline && i.outline.length >= 3 && i.class in MIAMI_PLANTING).map(area);
  const wet = landuse.filter((i) => i.outline && i.outline.length >= 3 && WET.has(i.class)).map(area);
  const bare = landuse.filter((i) => i.outline && i.outline.length >= 3 && BARE.has(i.class)).map(area);
  const plazas = landuse.filter((i) => i.outline && ['r10091151', 'w730272243', 'w730272244'].includes(i.osm ?? '')).map(area);
  if (plazas.length !== 3) throw new Error('Missing Bayfront Park paving');
  const land = COAST_PIECES.map(piece => ({ class: piece.kind, outline: decodeCoastRing(piece) }));
  // vegetation-density.json is packet-local (its meta): each cell's centre to the world, then its key.
  const density = new Map<number, number>();
  for (const c of (read('vegetation-density.json') as { items: { center: [number, number]; density: number }[] }).items) {
    const w = miamiToWorld(c.center[0], c.center[1]);
    const id = miamiCellOf(w.x, w.z);
    density.set(miamiCellKey(id.cx, id.cz), c.density);
  }
  // shoreline.json is packet-local, placed through the frame (#1644).
  const shore = readPlaced<{ items: { points: [number, number][] }[] }>('shoreline.json').items.map((i) => i.points);
  // street-lights.json is packet-local.
  const lamps = (read('street-lights.json') as { lamps: number[][] }).lamps.map((r) => {
    const w = miamiToWorld(r[0]!, r[1]!);
    return [w.x, w.z] as const;
  });
  // The crossings' decks and ramps (MI4), as the game builds them: no tree on, under or poking through one.
  // Match the shallow kerbside row's minimum passage. Allow a centimetre for rounding the pit to the shipped grid.
  const blocksWalk = heroKeepOut(undefined, OD_CAFE.kerbside.clear + MIAMI_TRUNK_RADIUS + 0.01, 2.2);
  return { streets, furniture, blockout: decodeBlockout(MIAMI_BLOCKOUT_DATA), mapped, areas, wet, bare, plazas, land, bayfrontPavedAt, baywalkAt, density, lamps, shore, keepOut: heroKeepOut(), blocksWalk, ...deckClear() };
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export function placeStreetTrees(input: MiamiTreeInput): MiamiTree[] {
  const trees = miamiTreePoses(input);
  // Lincoln Road has raised garden islands and paved shop margins. Check
  // post-decode positions so a palm moved into an island gets no second bed.
  const malls = [lincolnWest(input.blockout), lincolnEast(input.blockout)];
  const mall = malls.flatMap(m => m.paving), beds = malls.flatMap(m => m.planters);
  for (const t of trees) {
    const { x, z } = miamiToLocal(t.x, t.z);
    if (x < -950 || x > 210 || z < -1800 || z > -1700) continue;
    const posts = placeLincolnPosts(treeRecordsOf([t]));
    const p = miamiToLocal(posts.x[0]!, posts.z[0]!);
    if (mall.some(r => polygonInside(r, p.x, p.z)) && !beds.some(r => polygonInside(r, p.x, p.z))) t.well = true;
  }
  return trees;
}

/** Build the shipped rows from the same unrounded placement the determinism test compares. */
export function computeStreetTrees(trees: readonly MiamiTree[] = placeStreetTrees(streetTreesInput())): StreetTreesDoc {
  const counts: Record<string, number> = {};
  for (const t of trees) {
    counts[t.species] = (counts[t.species] ?? 0) + 1;
    counts[`source:${t.source}`] = (counts[`source:${t.source}`] ?? 0) + 1;
    if (t.solid) counts.solid = (counts.solid ?? 0) + 1;
  }
  const rows: TreeRow[] = trees.map((t) => {
    const p = miamiToLocal(t.x, t.z);
    return [r2(p.x), r2(p.z), r2(t.yaw), MIAMI_TREE_SPECIES.indexOf(t.species), Math.round(t.height * 10) / 10, r3(t.lean), r2(t.leanYaw), MIAMI_TREE_SOURCES.indexOf(t.source), t.solid ? 1 : 0];
  });
  return {
    meta: {
      generator: 'tools/miami/src/street-trees.ts (packages/shared/src/world/miami/street-trees.ts miamiTreePoses)',
      frame: 'packet-local',
      sources: ['assets/miami/landuse.json', 'assets/miami/streets.json', 'assets/miami/road-graph.json', 'assets/miami/street-furniture.json', 'assets/miami/vegetation-density.json', 'assets/miami/street-lights.json', 'assets/miami/shoreline.json', 'packages/shared/src/world/miami/blockout-data.ts', 'packages/shared/src/world/miami/hero-data.ts (hero hotels kept clear)', 'packages/shared/src/world/miami/crossings-data.ts (decks and ramps kept clear)'],
      note: 'Placement by rule (#1445): the OpenStreetMap trees at their places, street trees per section or class default, planted areas by the vegetation-density hint. Estimates: docs/miami/approximations.md, Street trees.',
      columns: ['x', 'z', 'yaw', 'species', 'height', 'lean', 'leanYaw', 'source', 'solid'],
      species: [...MIAMI_TREE_SPECIES],
      sources_enum: [...MIAMI_TREE_SOURCES],
      counts,
    },
    wells: trees.flatMap((tree, i) => tree.well ? [i] : []),
    trees: rows,
  };
}

/** One tree a line, so a diff shows what moved. */
export function formatStreetTrees(doc: StreetTreesDoc): string {
  const head = JSON.stringify({ meta: doc.meta }, null, 2).replace(/\n}$/, '');
  return `${head},\n  "wells": ${JSON.stringify(doc.wells)},\n  "trees": [\n${doc.trees.map((r) => `    ${JSON.stringify(r)}`).join(',\n')}\n  ]\n}\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = formatStreetTrees(computeStreetTrees());
  if (process.argv.includes('--check')) {
    if (readFileSync(STREET_TREES_FILE, 'utf8') !== text) {
      console.error('assets/miami/street-trees.json is stale: run pnpm miami:trees');
      process.exit(1);
    }
    console.log('street-trees.json is up to date');
  } else {
    writeFileSync(STREET_TREES_FILE, text);
    const doc = JSON.parse(text) as StreetTreesDoc;
    console.log(`wrote ${doc.trees.length} trees`, doc.meta.counts);
  }
}

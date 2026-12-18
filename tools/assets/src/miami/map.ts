import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MIAMI_MAP_COLUMNS, MIAMI_MAP_ENUMS, MIAMI_MAP_ROADS, MIAMI_MAP_USES } from '../../../../packages/shared/src/world/miami/map-table';
import { districtMapId, MIAMI_DISTRICT_CHUNKS } from '../../../../packages/shared/src/world/miami/tables';
import { MIAMI_TILE, tileAt, tileKey } from '../../../../packages/shared/src/world/miami/grid';
import { MIAMI_SEA, miamiToWorld, miamiToLocal } from '../../../../packages/shared/src/world/miami/frame';
import { clipToBox } from '../../../../packages/shared/src/world/miami/ground-mesh';
import { ringArea2 } from '../../../../packages/shared/src/world/miami/blockout';
import { insideRing } from '../../../../packages/shared/src/world/miami/street-lights';
import { encodeColumns, sourcesSha256 } from './container';
import type { MiamiTableSpec } from './registry';

type Point = [number, number];
type Ring = Point[];
interface Road {
  id: string;
  class: string;
  widthM: number;
  bridge?: boolean;
  bridgeAt?: [number, number][];
  points: Ring;
}
interface Polygon {
  outline: Ring;
  holes?: Ring[];
}
interface Use extends Partial<Polygon> {
  osm: string;
  class: string;
  points?: Ring;
}
interface Coast {
  sourceShpRecord: number;
  sourceRing: number;
  points: Ring;
}

interface Row {
  kind: string;
  path: Ring;
  width: number;
  bridge: 'yes' | 'no';
}

const same = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
const nw = miamiToLocal(MIAMI_SEA.west, MIAMI_SEA.north);
const se = miamiToLocal(MIAMI_SEA.east, MIAMI_SEA.south);

// The street and use layers already stop at the sea walls. A footprint whose centre is in the box can straddle one.
function polygon(rows: Row[], kind: string, outline: Ring, holes: Ring[] = []): void {
  const ring = (path: Ring, hole: boolean) => {
    if (same(path[0]!, path.at(-1)!)) path = path.slice(0, -1);
    if (path.some(([x, z]) => x < nw.x || x > se.x || z < nw.z || z > se.z)) {
      path = clipToBox(path, nw.x, se.x, nw.z, se.z);
    }
    const area = ringArea2(path);
    if (area === 0) return false;
    if ((area < 0) === hole) path = path.toReversed();
    rows.push({ kind: hole ? 'hole' : kind, width: 0, bridge: 'no', path });
    return true;
  };
  if (ring(outline, false)) for (const inner of holes) ring(inner, true);
}

/** Some Overture segments include both a street and a bridge. Cut at the deck boundaries and changes in MI12 carriageway width. */
function road(rows: Row[], r: Road, widths: [number, number, number][]): void {
  const add = (path: Ring, bridge: boolean, t: number) => {
    // Only tunnel scenery lacks MI12 ribbons.
    const width = widths.find(([a, b]) => a <= t && t < b)?.[2] ?? r.widthM;
    rows.push({ kind: r.class, width, bridge: bridge ? 'yes' : 'no', path });
  };
  const fractions = [...new Set([0, 1, ...(r.bridgeAt ?? []).flat(), ...widths.flatMap(([a, b]) => [a, b])])].sort((a, b) => a - b);
  if (fractions.length === 2) {
    add(r.points, !!r.bridge, 0.5);
    return;
  }
  const lengths = [0];
  for (let i = 1; i < r.points.length; i++) {
    const [x, z] = r.points[i]!;
    const [px, pz] = r.points[i - 1]!;
    lengths.push(lengths[i - 1]! + Math.hypot(x - px, z - pz));
  }
  const total = lengths.at(-1)!;
  const at = (s: number): Point => {
    const i = lengths.findIndex((d) => d >= s);
    if (i === 0 || s === lengths[i]) return r.points[i]!;
    const t = (s - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]!);
    const [x, z] = r.points[i - 1]!;
    const [x1, z1] = r.points[i]!;
    return [x + (x1 - x) * t, z + (z1 - z) * t];
  };
  for (let i = 1; i < fractions.length; i++) {
    const a = fractions[i - 1]!;
    const b = fractions[i]!;
    const middle = (a + b) / 2;
    const inside = r.points.filter((_, j) => lengths[j]! > total * a && lengths[j]! < total * b);
    add([at(total * a), ...inside, at(total * b)], r.bridgeAt?.some(([lo, hi]) => lo <= middle && middle <= hi) ?? !!r.bridge, middle);
  }
}

/**
 * Virginia Key is intentionally absent from the 3D coast. CUSP record 28613 is clipped into open paths
 * at the south wall. Rejoin the split at the northern tip before closing paths along the wall, or the
 * false diagonal across the island cuts away most of the land. Inner rings are the two lagoon holes.
 */
function virginiaKey(rows: Row[], coast: Coast[]): void {
  const record = coast.filter((c) => c.sourceShpRecord === 28613);
  const pieces = record.filter((c) => c.sourceRing === 1).map((c) => c.points);
  const holes = record.filter((c) => c.sourceRing !== 1).map((c) => c.points);
  if (!pieces.length) throw new Error('No Virginia Key shoreline');
  while (pieces.length) {
    const start = pieces.findIndex((p) => p[0]![1] === se.z || same(p[0]!, p.at(-1)!));
    if (start < 0) throw new Error('Unmatched Virginia Key shoreline');
    const outline = pieces.splice(start, 1)[0]!;
    while (outline.at(-1)![1] !== se.z && !same(outline[0]!, outline.at(-1)!)) {
      const next = pieces.findIndex((p) => same(p[0]!, outline.at(-1)!));
      if (next < 0) throw new Error('Unmatched Virginia Key shoreline');
      outline.push(...pieces.splice(next, 1)[0]!.slice(1));
    }
    const points = Float64Array.from(outline.flat());
    const inside = holes.filter(([p]) => insideRing(points, 0, outline.length, p![0], p![1]));
    polygon(rows, 'island', outline, inside);
  }
}

// Keep whole features, including their holes. The largest rotating minimap
// reaches 160 * sqrt(2) m, so one grid tile of overlap covers its corners.
// A long road may run through the district without a vertex inside it.
function minimapRows(rows: Row[], tiles: [number, number][], downtown: boolean): Row[] {
  const owned = new Set(tiles.map(([x, z]) => tileKey(x, z)));
  let keep = false;
  return rows.filter(({ kind, path, width }) => {
    if (kind === 'hole') return keep;
    // The Brickell/Downtown chunk has two tile owners. The park renderer
    // needs the complete plaza rings even outside the Brickell minimap crop.
    if (kind === 'pedestrian') {
      keep = downtown;
      return keep;
    }
    let west = Infinity, east = -Infinity, north = Infinity, south = -Infinity;
    for (const [x, z] of path) {
      const p = miamiToWorld(x, z);
      west = Math.min(west, p.x);
      east = Math.max(east, p.x);
      north = Math.min(north, p.z);
      south = Math.max(south, p.z);
    }
    const pad = MIAMI_TILE + width / 2;
    const min = tileAt(west - pad, north - pad);
    const max = tileAt(east + pad, south + pad);
    for (let tx = min.tx; tx <= max.tx; tx++) {
      for (let tz = min.tz; tz <= max.tz; tz++) {
        if (owned.has(tileKey(tx, tz))) {
          keep = true;
          return true;
        }
      }
    }
    keep = false;
    return false;
  });
}

/** Map-only data. This is independent of physics residency and intentionally includes the backdrop. */
export const MIAMI_MAP_TABLE: MiamiTableSpec = {
  id: 'miami/map',
  sources: ['assets/miami/streets.json', 'assets/miami/landuse.json', 'assets/miami/buildings.json', 'assets/miami/shoreline.json', 'assets/miami/road-graph.json'],
  schemaVersion: 2,
  shipped: ['columns', 'enums'],
  build(repo) {
    const files = this.sources.map((f) => readFileSync(join(repo, f)));
    const items = <T>(i: number): T[] => {
      const data = JSON.parse(files[i]!.toString('utf8')) as { meta: { frame: string }; items: T[] };
      if (data.meta.frame !== 'packet-local') throw new Error(`Expected packet-local map input ${this.sources[i]}`);
      return data.items;
    };
    const rows: Row[] = [];
    const { widths } = JSON.parse(files[4]!.toString('utf8')) as { widths: Record<string, [number, number, number][]> };
    for (const r of items<Road>(0)) if (MIAMI_MAP_ROADS.some((c) => r.class === c)) road(rows, r, widths[r.id] ?? []);
    for (const u of items<Use>(1)) {
      // Downtown's mapped public plazas (#1468), holes intact for the lawn islands.
      if (u.class === 'pedestrian' && !['r10091151', 'w730272243', 'w730272244'].includes(u.osm)) continue;
      if (!MIAMI_MAP_USES.some((c) => u.class === c)) continue;
      if (u.outline) polygon(rows, u.class, u.outline, u.holes);
      // Line piers have no mapped width. Point-only beach labels have no area.
      else if (u.points && u.class === 'pier') rows.push({ kind: 'pier', width: 2, bridge: 'no', path: u.points });
    }
    for (const b of items<Polygon>(2)) polygon(rows, 'building', b.outline, b.holes);
    virginiaKey(rows, items<Coast>(3));
    const district = MIAMI_DISTRICT_CHUNKS.find((name) => districtMapId(name) === this.id);
    let selected = rows;
    if (district) {
      const index = JSON.parse(files.at(-1)!.toString('utf8')) as { districts: { chunk: string; viewTiles: [number, number][] }[] };
      const owner = index.districts.find((d) => d.chunk === 'miami-' + district);
      if (!owner) throw new Error('Missing map district ' + district);
      selected = minimapRows(rows, owner.viewTiles, district === 'brickell-downtown');
    }
    const { sections } = encodeColumns(selected, MIAMI_MAP_COLUMNS, (r, c) => (r as Row)[c.name as keyof Row], MIAMI_MAP_ENUMS);
    return {
      schemaVersion: this.schemaVersion,
      records: selected.length,
      sourceSha256: sourcesSha256(files),
      meta: { columns: MIAMI_MAP_COLUMNS, enums: MIAMI_MAP_ENUMS },
      sections,
    };
  },
};

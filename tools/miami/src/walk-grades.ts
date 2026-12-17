/** Offline #2021. Screen the shipped surface, including the rounding of narrow
 * walks. A hit may be under a bridge or a staircase. Inspect it in game. */
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { curvedRows, type RibbonRow } from '../../../packages/client/src/miami/smooth-outline';
import { polygonInside } from '../../../packages/shared/src/world/block';
import { BAYWALK, walkWidth, type Plan } from '../../../packages/shared/src/world/miami/bayfront-park';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { decodeCrossings, miamiCrossings } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { FERRE_RAIL, FERRE_WALKS } from '../../../packages/shared/src/world/miami/ferre-park';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { districtOfTile, tileAt } from '../../../packages/shared/src/world/miami/grid';
import { miamiGroundY, type MiamiGroundField } from '../../../packages/shared/src/world/miami/ground';
import { lincolnEast, lincolnWest } from '../../../packages/shared/src/world/miami/lincoln-site';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { MIAMI_DATA_DIR, readPlaced } from './data';

type Point = readonly [number, number];
const world = ([x, z]: Plan): Point => {
  const w = miamiToWorld(x, z);
  return [w.x, w.z];
};
const mix = (a: Point, b: Point, t: number): Point => [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
const distance = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// Ferré paving and street sidewalks both use mitred offsets. The street
// renderer caps the mitre at 2.5 times the half width at sharp turns.
function verges(points: Point[], left: number, right: number, cap = Infinity): RibbonRow[] {
  const normals = points.slice(1).map((p, i): Point => {
    const a = points[i]!, length = distance(a, p) || 1;
    return [(a[1] - p[1]) / length, (p[0] - a[0]) / length];
  });
  return points.map(([x, z], i) => {
    const a = normals[i - 1] ?? normals[0]!, b = normals[i] ?? a;
    const edge = (offset: number) => {
      const dx = a[0] + b[0], dz = a[1] + b[1], len = Math.hypot(dx, dz);
      if (len < 1e-6) return [x + offset * a[0], z + offset * a[1]] as const;
      const m = offset * Math.min(cap, 2 / len) / len;
      return [x + m * dx, z + m * dz] as const;
    };
    return [edge(left), edge(right)];
  });
}

type Axis = 'along' | 'across' | 'span' | 'east' | 'south';
type Sample = (id: string, axis: Axis, x: number, z: number, grade: number) => void;

export function screenWalks(field: MiamiGroundField, sample: Sample, d = decodeBlockout(MIAMI_BLOCKOUT_DATA)): void {
  const probe = (id: string, axis: Axis, a: Point, b: Point) => {
    const run = distance(a, b);
    if (run < 0.001) return;
    const rise = miamiGroundY(...b, field) - miamiGroundY(...a, field);
    sample(id, axis, ...mix(a, b, 0.5), Math.abs(rise) / run);
  };

  // Probe both edges, the centre and intermediate lanes, including at joins.
  const ribbon = (id: string, rows: RibbonRow[]) => {
    for (let i = 1; i < rows.length; i++) {
      const [a, b] = rows[i - 1]!, [c, e] = rows[i]!;
      const along = Math.ceil(Math.max(distance(a, c), distance(b, e)));
      if (!along) continue;
      const across = 2 * Math.ceil(Math.max(distance(a, b), distance(c, e)) / 2);
      let previous: Point[] = [];
      for (let j = 0; j <= along; j++) {
        const l = mix(a, c, j / along), r = mix(b, e, j / along);
        probe(id, 'span', l, r);
        const row: Point[] = [];
        for (let k = 0; k <= across; k++) {
          const p = mix(l, r, k / across);
          if (j) probe(id, 'along', previous[k]!, p);
          if (k) probe(id, 'across', row[k - 1]!, p);
          row.push(p);
        }
        previous = row;
      }
    }
  };
  for (const [s, kind] of d.streetKind.entries()) {
    const first = d.streetStart[s]!, last = d.streetStart[s + 1]! - 1;
    if (!kind) {
      const depth = (d.sidewalk[s]! & 63) / 10;
      if (!depth) continue;
      const w = d.streetWidth[s]! / 2;
      const line: Point[] = [];
      for (let p = first; p <= last; p++) line.push([d.streetXz[2 * p]!, d.streetXz[2 * p + 1]!]);
      ribbon('sidewalk-' + s + '-l', verges(line, w, w + depth, 2.5));
      ribbon('sidewalk-' + s + '-r', verges(line, -w, -w - depth, 2.5));
      continue;
    }
    for (let p = first; p < last; p++) {
      ribbon('path-' + s, curvedRows(d.streetXz, p, first, last, d.streetWidth[s]! / 2, kind === 2 ? 0.4 : undefined));
    }
  }
  for (const [i, { points, width }] of FERRE_WALKS.entries()) ribbon('ferre-' + i, verges(points.map(world), -width / 2, width / 2));
  ribbon('ferre-quay', verges(FERRE_RAIL.map(world), -5.5, 0.55));
  // Underlying ground only. The raised coping and ramp use their own meshes.
  ribbon('baywalk', BAYWALK.map(([x, z]) => [world([x - walkWidth(z) - 4, z]), world([x - 0.6, z])]));

  // Deck heights are shared across each cross section (viaduct.ts). Never
  // interpret the ground underneath a crossing as the route on top of it.
  for (const { viaduct: v } of miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))) {
    for (let i = 1; i < v.points.length; i++) {
      const a = v.points[i - 1]!, b = v.points[i]!;
      const run = Math.hypot(b.x - a.x, b.z - a.z);
      if (run > 0.001) sample(v.id, 'along', (a.x + b.x) / 2, (a.z + b.z) / 2, Math.abs(b.h - a.h) / run);
    }
  }

  // A plaza has no preferred direction. Check both grid axes inside paving.
  const plaza = (id: string, outline: Point[], holes: Point[][] = []) => {
    const xs = outline.map(p => p[0]), zs = outline.map(p => p[1]);
    const xMax = Math.max(...xs), zMax = Math.max(...zs);
    const inside = (x: number, z: number) => polygonInside(outline, x, z) && !holes.some(h => polygonInside(h, x, z));
    for (let x = Math.ceil(Math.min(...xs)); x <= xMax; x++) {
      for (let z = Math.ceil(Math.min(...zs)); z <= zMax; z++) {
        if (!inside(x, z)) continue;
        if (inside(x + 1, z)) probe(id, 'east', [x, z], [x + 1, z]);
        if (inside(x, z + 1)) probe(id, 'south', [x, z], [x, z + 1]);
      }
    }
  };
  type Use = { class: string; osm: string; outline: Point[]; holes?: Point[][] };
  for (const u of readPlaced<{ items: Use[] }>('landuse.json').items) {
    if (u.class === 'pedestrian') plaza(u.osm, u.outline, u.holes);
  }
  for (const ring of [...lincolnWest(d).paving, ...lincolnEast(d).paving]) plaza('lincoln', ring.map(world));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const field = shippedGround(process.argv[2] ?? resolve(MIAMI_DATA_DIR, 'ground'));
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const peaks = new Map<string, { id: string; axis: string; x: number; z: number; grade: number }>();
  let count = 0;
  screenWalks(field, (id, axis, x, z, grade) => {
    count++;
    const key = [id, axis, Math.floor(x / field.step), Math.floor(z / field.step)].join('/');
    if (grade > (peaks.get(key)?.grade ?? -1)) peaks.set(key, { id, axis, x, z, grade });
  }, d);
  console.error(count, 'samples');
  console.log('route,axis,x,z,percent,district');
  for (const p of [...peaks.values()].sort((a, b) => b.grade - a.grade)) {
    const { tx, tz } = tileAt(p.x, p.z);
    const district = p.id.startsWith('miami:') ? 'crossings' : districtOfTile(d, tx, tz)?.id ?? 'unassigned';
    console.log([p.id, p.axis, p.x.toFixed(2), p.z.toFixed(2), (100 * p.grade).toFixed(2), district].join(','));
  }
}

import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { type MiamiTableId, districtTableId, districtMapId, MIAMI_DISTRICT_CHUNKS, readMiamiTable, type Inflate } from '../../../shared/src/world/miami/tables';
import { readMiamiTrees } from '../../../shared/src/world/miami/trees-table';
import { readMiamiMap } from '../../../shared/src/world/miami/map-table';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, MIAMI_TRUNK_RADIUS } from '../../../shared/src/world/miami/street-trees';
import { placeLincolnPosts } from '../../../shared/src/world/miami/lincoln-route';
import { lincolnEast, lincolnWest } from '../../../shared/src/world/miami/lincoln-site';
import { espanolaAt } from '../../../shared/src/world/miami/espanola-data';
import { miamiToWorld } from '../../../shared/src/world/miami/frame';
import { polygonInside } from '../../../shared/src/world/block';
import { miamiCellKey, miamiCellOf } from '../../../shared/src/world/miami/grid';
import { decodeBlockout } from '../../../shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../shared/src/world/miami/blockout-data';
import { furnitureDistrict } from '../../../shared/src/world/miami/street-furniture';
import { BayfrontBuilder, marketSteps, buildPark, BASIN_RADIUS, PEPPER, PEPPER_APRON_RADIUS } from '../../../shared/src/world/miami/bayfront-park';
import { curvedRows } from './smooth-outline';
import { paveOutsideRamp } from './baywalk-paving';
import * as ribbons from './miami-blockout-view';
import { wellFoot } from './tree-wells';
import { lowClumpOmissions } from './miami-trees-view';
import { parkPaving } from './bayfront-park-view';
import { ferrePark } from './ferre-park';
import { plan } from './miami-brickell-downtown';
import { brickellAvenuePaint } from './brickell-avenue';
import { BOARD_Y } from '../../../shared/src/world/miami/bayside-quay';
import { SegGrid, type MiamiLampStreet } from '../../../shared/src/world/miami/street-lights';
import { readPlaced } from '../../../../tools/miami/src/data';
import type { BufferGeometry } from 'three/webgpu';

// Offline only. Build the same MIAT slices the player gets, including their
// ordering (Low clumps), float precision and post-decode Lincoln Road moves.
const repo = resolve(import.meta.dirname, '../../../..');
const inflate: Inflate = async b => new Uint8Array(inflateRawSync(b));
const table = (id: MiamiTableId) => readMiamiTable(writeMiamiTable(MIAMI_TABLES.find(s => s.id === id)!.build(repo)));
type Point = readonly [number, number];
const world = ([u, v]: Point): Point => {
  const { x, z } = miamiToWorld(u, v);
  return [x, z];
};

interface Plant {
  x: number;
  z: number;
  district: string;
  species: string;
  source: string;
  solid: boolean;
  low: boolean;
  root: Point;
  paths: Set<string>;
  edges: Set<string>;
  sidewalks: Set<string>;
  axis?: number;
  bed?: string;
}

// The compact blockout retains the geometry but drops street IDs. Look up
// nearby names for reviewers only. Never decide a hit from an OSM centreline.
function pathLabels() {
  const grid = new SegGrid(16);
  const names: string[] = [];
  for (const s of readPlaced<{ items: (MiamiLampStreet & { name?: string })[] }>('streets.json').items) {
    if (!['footway', 'cycleway', 'path', 'steps', 'pedestrian', 'track'].includes(s.class)) continue;
    for (let i = 1; i < s.points.length; i++) {
      grid.add(...s.points[i - 1]!, ...s.points[i]!, 0, 2);
      names.push([s.name, s.osm ?? s.id].filter(Boolean).join(' '));
    }
  }
  return (x: number, z: number) => {
    let distance = 2, label = '';
    for (const i of grid.near(x, z)) {
      const d = grid.clearance(i, x, z);
      if (d < distance) { distance = d; label = names[i]!; }
    }
    return label;
  };
}

function distance2(x: number, z: number, [a, b]: Point, [c, d]: Point) {
  const dx = c - a, dz = d - b;
  const t = Math.min(1, Math.max(0, ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz || 1)));
  return (x - a - dx * t) ** 2 + (z - b - dz * t) ** 2;
}

export async function auditPavement() {
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const plants: Plant[] = [];
  const cells = new Map<number, Plant[]>();
  // Test roots and a conservative fringe, not the overhead canopy. Each
  // triangle can contribute independently, including within junctions.
  const surface = (name: string, ring: readonly Point[], bed = false, line?: [Point, Point]) => {
    if (ring.length < 3) return;
    const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
    // The tallest oaks' root centres sit up to 1.25 m from the pivot.
    const pad = 1.5;
    const left = Math.min(...xs) - pad, right = Math.max(...xs) + pad;
    const top = Math.min(...zs) - pad, bottom = Math.max(...zs) + pad;
    const min = miamiCellOf(left, top), max = miamiCellOf(right, bottom);
    for (let i = min.cx; i <= max.cx; i++) {
      for (let j = min.cz; j <= max.cz; j++) {
        for (const t of cells.get(miamiCellKey(i, j)) ?? []) {
          const { x, z } = t;
          if (x < left || x > right || z < top || z > bottom) continue;
          if (polygonInside(ring, x, z)) {
            if (bed) t.bed = name;
            else if (name.startsWith('sidewalk ')) t.sidewalks.add(name);
            else {
              t.paths.add(name);
              if (line) t.axis = Math.min(t.axis ?? Infinity, Math.sqrt(distance2(x, z, ...line)));
            }
          } else if (!bed && !name.startsWith('sidewalk ')) {
            const radius = t.species === 'seagrape' ? 1 : MIAMI_TRUNK_RADIUS;
            const [u, v] = t.root;
            if (polygonInside(ring, u, v) || ring.some((a, k) => {
              const b = ring[(k + 1) % ring.length]!;
              return Math.min(distance2(x, z, a, b), distance2(u, v, a, b)) <= radius ** 2;
            })) t.edges.add(name);
          }
        }
      }
    }
  };
  function mesh(name: string, g: BufferGeometry, wells = false) {
    const pos = g.getAttribute('position'), colour = g.getAttribute('color');
    const point = (i: number): Point => [pos.getX(i), pos.getZ(i)];
    const index = g.index!;
    for (let k = 0; k < index.count; k += 3) {
      const a = index.getX(k);
      // The green well fill is distinct from both grey kerbs and yellow paint.
      if (wells && colour.getY(a) <= colour.getX(a)) continue;
      surface(name, [point(a), point(index.getX(k + 1)), point(index.getX(k + 2))], wells);
    }
    g.dispose();
  }

  let omitted = 0;
  for (const district of MIAMI_DISTRICT_CHUNKS) {
    const r = placeLincolnPosts(await readMiamiTrees(table(districtTableId(district, 'trees')), inflate));
    const low = lowClumpOmissions(r);
    const wells = new Set(r.wells ?? []);
    for (let i = 0; i < r.count; i++) {
      const x = r.x[i]!, z = r.z[i]!, solid = !!r.solid[i];
      const source = MIAMI_TREE_SOURCES[r.source[i]!]!;
      const species = MIAMI_TREE_SPECIES[r.species[i]!]!;
      if (district === plan.id && !solid && ['park', 'yard', 'hedge'].includes(source) && plan.pavedAt?.(x, z)) {
        omitted++;
        continue;
      }
      const area = district === plan.id ? furnitureDistrict(d, x, z) ?? district : district;
      const foot = wellFoot(r, i);
      const t: Plant = {
        x, z, district: area, species, source, solid, low: !low?.[i], root: [foot.x, foot.z],
        paths: new Set(), edges: new Set(), sidewalks: new Set(),
      };
      if (wells.has(i)) t.bed = 'flush well';
      plants.push(t);
      const { cx, cz } = miamiCellOf(x, z);
      const k = miamiCellKey(cx, cz);
      if (!cells.has(k)) cells.set(k, []);
      cells.get(k)!.push(t);
    }
    if (district === plan.id) {
      const paint = brickellAvenuePaint(null, r);
      mesh('Brickell Avenue well', paint.geometry, true);
      paint.material.dispose();
    }
  }

  const label = pathLabels();
  // #2053 only. The earlier control builds have no Ocean Drive strips.
  const ocean = d.sidewalk?.some(bits => bits & 128) ? await import('./south-beach-sidewalks') : null;
  for (let s = 0; s < d.streetKind.length; s++) {
    const first = d.streetStart[s]!, last = d.streetStart[s + 1]! - 1;
    const w = d.streetWidth[s]! / 2;
    if (!d.streetKind[s]) {
      // The through walks below the kerb bevels (#2048, #2053). Ocean
      // Drive uses the outer asphalt edges and asymmetric parking tapers.
      const walk = d.sidewalk?.[s];
      if (!walk) continue;
      const side = (a: Point, b: Point, c: Point, e: Point, depth: number) => {
        const outer = ([x, z]: Point, [u, v]: Point): Point => {
          const scale = depth / (walk & 128 ? Math.hypot(x - u, z - v) : w * 2);
          return [x + (x - u) * scale, z + (z - v) * scale];
        };
        const end = outer(b, c);
        surface('sidewalk ' + s, [a, b, end]);
        surface('sidewalk ' + s, [a, end, outer(a, e)]);
      };
      for (let p = first; p < last; p++) {
        const [a, b, c, e] = ribbons.segmentQuad(d.streetXz, p, first, last, w);
        if (walk & 128) {
          for (const strip of ocean!.oceanDriveEdges(a, b, c, e, w * 2)) {
            side(strip.a, strip.d, strip.c, strip.b, strip.depths[0]!);
            side(strip.b, strip.c, strip.d, strip.a, strip.depths[1]!);
          }
        } else {
          side(a, e, c, b, (walk & 63) / 10);
          side(b, c, e, a, (walk & 63) / 10);
        }
      }
      continue;
    }
    let longest = 0, near = '';
    for (let p = first; p < last; p++) {
      const x = d.streetXz[2 * p]!, z = d.streetXz[2 * p + 1]!;
      const dx = d.streetXz[2 * p + 2]! - x, dz = d.streetXz[2 * p + 3]! - z;
      if (dx * dx + dz * dz <= longest) continue;
      longest = dx * dx + dz * dz;
      near = label(x + dx / 2, z + dz / 2);
    }
    const id = ['path ' + s, near].filter(Boolean).join(' near ');
    const mid = ([x, z]: Point, [u, v]: Point): Point => [(x + u) / 2, (z + v) / 2];
    for (let p = first; p < last; p++) {
      const rows = curvedRows(d.streetXz, p, first, last, w, d.streetKind[s] === 2 ? ribbons.BEACHWALK_INSET : undefined);
      for (let j = 1; j < rows.length; j++) {
        const [a, b] = rows[j - 1]!, [e, c] = rows[j]!;
        const line: [Point, Point] = [mid(a, b), mid(e, c)];
        const pave = (tri: readonly Point[]) => surface(id, tri, false, line);
        if (d.streetKind[s] === 1) {
          paveOutsideRamp([a, b, c], pave);
          paveOutsideRamp([a, c, e], pave);
        } else {
          pave([a, b, c]);
          pave([a, c, e]);
        }
      }
    }
  }
  // Null ground skips vertical subdivision. Plan footprints and holes remain.
  const map = await readMiamiMap(table(districtMapId('brickell-downtown')), inflate);
  mesh('Bayfront pedestrian plazas', parkPaving(map.landuse, null));
  const ferre = ferrePark(d, null);
  mesh('Ferré Park walks', ferre.paths);
  ferre.rail.dispose();
  const arc = (i: number, r: number) => world([PEPPER[0] + Math.cos(i * Math.PI / 48) * r, PEPPER[1] + Math.sin(i * Math.PI / 48) * r]);
  for (let i = 0; i < 96; i++) {
    surface('Pepper Fountain apron', [arc(i, BASIN_RADIUS), arc(i, PEPPER_APRON_RADIUS), arc(i + 1, PEPPER_APRON_RADIUS), arc(i + 1, BASIN_RADIUS)]);
  }
  const park = new BayfrontBuilder(d, null, true);
  buildPark(park);
  for (const panel of park.walkPanels) surface('Bayfront Baywalk', panel.map(([x, , z]) => world([x, z])));
  const market = new BayfrontBuilder(d, null, true);
  const steps = marketSteps(market);
  while (!steps.next().done) { /* complete the quay */ }
  for (const b of market.batches.values()) {
    if (b.finish !== 'timber') continue;
    for (let i = 0; i < b.indices.length; i += 3) {
      const tri = b.indices.slice(i, i + 3);
      if (tri.every(k => b.xyz[k * 3 + 1] === BOARD_Y)) surface('Bayside boardwalk', tri.map(k => [b.xyz[k * 3]!, b.xyz[k * 3 + 2]!]));
    }
  }
  for (const layout of [lincolnWest(d), lincolnEast(d)]) {
    for (const ring of layout.paving) surface('Lincoln Road', ring.map(world));
    for (const ring of layout.planters) surface('Lincoln Road planter', ring.map(world), true);
  }
  surface('Española Way', [espanolaAt(-109.5, -4.45), espanolaAt(-109.5, 4.45), espanolaAt(-6.35, 4.45), espanolaAt(-6.35, -4.45)].map(world));

  // A well explains a deliberate row but never excuses a blocked junction.
  const candidates = plants.filter(t => t.bed
    ? [...t.paths].filter(p => p.startsWith('path ')).length >= 2
    : t.paths.size || t.edges.size || t.sidewalks.size).map(t => {
    const x = +t.x.toFixed(2), z = +t.z.toFixed(2);
    const axis = t.axis === undefined ? undefined : +t.axis.toFixed(2);
    const paths = [...t.paths];
    const priority = paths.length > 1 ? 'junction' : axis !== undefined && axis <= 0.6 ? 'line'
      : paths.length ? 'paving' : t.edges.size ? 'edge' : 'sidewalk';
    return {
      ...t, x, z, priority, axis, paths, root: t.root.map(v => +v.toFixed(2)),
      sidewalks: [...t.sidewalks], edges: [...t.edges].filter(e => !t.paths.has(e)),
      url: `https://goytheftauto.live/?at=${x},${z}&quality=medium&time=14` };
  }).sort((a, b) => a.district.localeCompare(b.district) || b.paths.length - a.paths.length || (a.axis ?? Infinity) - (b.axis ?? Infinity) || a.z - b.z || a.x - b.x);
  const districts = Object.fromEntries([...new Set(plants.map(t => t.district))].sort().map(district => {
    const all = plants.filter(t => t.district === district);
    const hits = candidates.filter(t => t.district === district);
    return [district, {
      visible: all.length,
      beds: all.filter(t => t.bed).length,
      centres: hits.filter(t => t.paths.length).length,
      fringe: hits.filter(t => t.priority === 'edge').length,
      sidewalkOnly: hits.filter(t => t.priority === 'sidewalk').length,
    }];
  }));
  return { visible: plants.length, omitted, districts, candidates, plants };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { visible, omitted, districts, candidates } = await auditPavement();
  const report = JSON.stringify({ visible, omitted, districts, candidates }, null, 2);
  const file = process.argv[2];
  if (file) {
    writeFileSync(file, report + '\n');
    console.table(districts);
  } else console.log(report);
}

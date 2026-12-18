/** MI12. Offline only. Bake the spatial and routing indexes into the same immutable
 * slab as the lanes, so waking a second room only creates its curve cache. */
import { bakeControls, bakeGates } from './junctions';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCsr, Landmarks, rimNodes } from '../../../packages/shared/src/world/graph-search';
import {
  buildMiamiRoadGraph,
  type RoadBake,
  type Streets,
  type StreetTags,
  type RoadInputs,
} from '../../../packages/shared/src/world/miami/road-graph';
import { ROAD_COLUMNS, WIDTH_SOURCES, LANE_SOURCES, roadCellKey, type RoadColumn } from '../../../packages/shared/src/world/miami/road-network';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { miamiCellOf } from '../../../packages/shared/src/world/miami/grid';

const folder = new URL('../../../assets/miami/', import.meta.url);
const hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
export function bakeRoads() {
  const inputs: Record<string, string> = {};
  function read<T>(name: string): T {
    const buf = readFileSync(new URL(name + '.json', folder));
    inputs[name] = hash(buf);
    return JSON.parse(buf.toString()) as T;
  }
  const crossings = read<RoadInputs['crossings']>('crossings');
  const graph = buildMiamiRoadGraph(read<Streets>('streets'), read<StreetTags>('street-tags'), {
    crossings,
    links: read<RoadInputs['links']>('deck-links'),
    islands: read<RoadInputs['islands']>('island-streets'),
  });
  const { bytes, lengths } = pack(graph, crossings);
  const widths: Record<string, number[][]> = {};
  for (const e of graph.edges) {
    if (e.kind === 10) continue;
    const runs = (widths[e.street] ??= []);
    const last = runs.at(-1);
    if (last && last[1] === e.part[0] && last[2] === e.widthM) last[1] = e.part[1];
    else runs.push([...e.part, e.widthM]);
  }
  const index = { meta: { version: 2, frame: 'packet-local', inputs, sha256: hash(bytes), lengths, records: graph.lanes.length }, widths };
  return { graph, index, bytes };
}

export function pack(g: RoadBake, crossings: RoadInputs['crossings']) {
  const data: Record<RoadColumn, number[]> = {
    ...bakeControls(g),
    gates: bakeGates(g, crossings),
    nodes: [],
    edges: [],
    lanes: [],
    junctions: [],
    members: [],
    xy: [],
    turns: [],
    sizes: g.sizes,
    cells: [],
    near: [],
    strings: [],
    from: [],
    to: [],
  };
  const strings = new Map<string, number>();
  const str = (s: string) => {
    if (!strings.has(s)) strings.set(s, strings.size);
    return strings.get(s)!;
  };
  str('');
  for (const n of g.nodes) data.nodes.push(str(n.id), n.x, n.z, n.junction, +n.wall, +n.gate);
  for (const j of g.junctions) {
    const first = data.members.length;
    data.members.push(...j.members);
    data.junctions.push(first, data.members.length, j.x, j.z, j.control);
  }
  const bins = new Map<number, number[]>(),
    offsets: number[] = [];
  for (const e of g.edges) {
    const flags = +e.noCars + 2 * +e.private + 4 * +e.gated + 8 * +e.closed + 16 * +e.cycleEast + 32 * +e.bridge;
    data.edges.push(
      e.a,
      e.b,
      str(e.seg),
      str(e.osm),
      str(e.name),
      e.kind,
      flags,
      e.widthM,
      e.speed,
      e.level,
      e.fwd,
      e.back,
      e.centre,
      e.first,
      LANE_SOURCES.indexOf(e.laneSrc),
      WIDTH_SOURCES.indexOf(e.widthSrc),
      e.parking,
      e.structural,
      str(e.deck?.cw ?? ''),
      ...(e.deck?.s ?? [0, 0]),
      ...e.t,
      e.count,
    );
    offsets.push(data.xy.length);
    let s = 0;
    const hit = new Set<number>();
    for (const [i, [x, z]] of e.points.entries()) {
      if (i) {
        const [a, b] = e.points[i - 1]!;
        s += Math.hypot(x - a, z - b);
        const r = e.widthM / 2 + 1;
        const min = miamiToWorld(Math.min(a, x) - r, Math.min(b, z) - r);
        const max = miamiToWorld(Math.max(a, x) + r, Math.max(b, z) + r);
        const first = miamiCellOf(min.x, min.z), last = miamiCellOf(max.x, max.z);
        for (let cx = first.cx; cx <= last.cx; cx++)
          for (let cz = first.cz; cz <= last.cz; cz++) hit.add(roadCellKey(cx, cz));
      }
      data.xy.push(x, z, s);
    }
    for (const key of hit) {
      if (!bins.has(key)) bins.set(key, []);
      for (let i = 0; i < e.fwd + e.back; i++) bins.get(key)!.push(i + e.first);
    }
  }
  for (const key of [...bins.keys()].sort((a, b) => a - b)) {
    const first = data.near.length;
    data.near.push(...bins.get(key)!);
    data.cells.push(key, first, data.near.length);
  }
  const source: number[] = [],
    cost: number[] = [],
    dest: number[] = [];
  g.lanes.forEach((l, i) => {
    const start = data.turns.length,
      length = Math.fround(g.edges[l.edge]!.length);
    for (const j of l.turns) {
      data.turns.push(j);
      if (l.component === g.lanes[j]!.component) {
        source.push(i);
        dest.push(j);
        cost.push(length);
      }
    }
    data.lanes.push(l.edge, l.direction, l.order, l.offset, length, l.component, start, data.turns.length, offsets[l.edge]!);
  });
  const main = g.sizes.indexOf(Math.max(...g.sizes));
  const pos = (i: number) => g.nodes[g.lanes[i]!.start]!;
  const picks = rimNodes(
    g.lanes.length,
    (i) => pos(i).x,
    (i) => pos(i).z,
    8,
    (i) => g.lanes[i]!.component === main,
  );
  const alt = new Landmarks(buildCsr(g.lanes.length, source, dest, cost), picks);
  let n = 0;
  for (const s of strings.keys()) {
    data.strings.push(n);
    n += Buffer.byteLength(s);
  }
  data.strings.push(n);
  const columns = ROAD_COLUMNS.map((k) => (k === 'from' ? alt.fromL : k === 'to' ? alt.toL : Float32Array.from(data[k])));
  const lengths = [...columns.map((a) => a.length), n];
  const bytes = Buffer.concat([...columns.map((a) => Buffer.from(a.buffer)), Buffer.from([...strings.keys()].join(''))]);
  return { lengths, bytes };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { graph: g, index, bytes } = bakeRoads();
  console.log({
    nodes: g.nodes.length,
    edges: g.edges.length,
    junctions: g.junctions.length,
    lanes: g.lanes.length,
    turns: g.lanes.reduce((n, l) => n + l.turns.length, 0),
    components: g.sizes
      .filter((n) => n > 1)
      .sort((a, b) => b - a)
      .slice(0, 12),
    bytes: bytes.length,
    hash: hash(bytes),
  });
  writeFileSync(new URL('road-graph.bin', folder), bytes);
  writeFileSync(new URL('road-graph.json', folder), JSON.stringify(index) + '\n');
}

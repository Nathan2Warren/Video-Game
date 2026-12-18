import { CONTROLS, JunctionControl } from './junctions';
import { Landmarks, SearchHeap } from '../graph-search';
import { makeTurn, turnCurve, type Lane, type TurnPath } from '../lanes';
import { type MiamiCrossing } from './crossings';
import { viaductPose } from '../../viaduct';
import { deckAt, overBridge, toLocal, type Bridge } from '../../bridge';
import { miamiToWorld } from './frame';
import { miamiCellKey, miamiCellOf, tileAt, tileKey } from './grid';

import { miamiGroundY, type MiamiGroundField } from './ground';
import { sectionData, utf8, type Inflate, type MiamiTableFile } from './tables';

export const ROAD_CLASSES = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'residential',
  'unclassified',
  'living_street',
  'service',
  'unknown',
  'pedestrian',
] as const;

// Keep the world's cell boundaries while storing small exact integers in
// the Float32 slab. Whole-tile relocations move both keys by the same amount.
const origin = miamiToWorld(0, 0);
const originCell = miamiCellOf(origin.x, origin.z);
const originKey = miamiCellKey(originCell.cx, originCell.cz);
export const roadCellKey = (cx: number, cz: number) => miamiCellKey(cx, cz) - originKey;

export const LANE_SOURCES = ['class', 'osm', 'fhwa', 'AC4', 'city', 'draw'];
export const WIDTH_SOURCES = ['class', 'lanes', 'osm', 'deck'];
export * from './junctions';
export const NODE = 6,
  EDGE = 24,
  LANE = 9,
  JUNCTION = 5;
/** Columns share one aligned backing buffer. No flat array of decoded strings, objects or turn curves. */
export const ROAD_COLUMNS = [
  'nodes',
  'edges',
  'lanes',
  'junctions',
  'members',
  'xy',
  'turns',
  'sizes',
  'cells',
  'near',
  'strings',
  'from',
  'to',
  'controls',
  'rules',
  'arms',
  'gates',
] as const;
export type RoadColumn = (typeof ROAD_COLUMNS)[number];
export type RoadColumns = Record<RoadColumn, Float32Array>;

export async function readRoadGraph(file: MiamiTableFile, inflate: Inflate) {
  if (file.schemaVersion !== 2 || file.sections.length !== 1) throw new Error('Unknown road graph schema');
  const bytes = await sectionData(file, file.sections[0]!, inflate);
  const graph = new RoadGraph(bytes, file.meta.lengths as number[]);
  if (graph.laneCount !== file.records) throw new Error('Miami lane count mismatch');
  return graph;
}

export class RoadGraph {
  readonly data: RoadColumns;
  private readonly text: Uint8Array;
  readonly landmarks: Landmarks;
  readonly laneCount: number;
  readonly edgeCount: number;
  readonly nodeCount: number;
  readonly junctionCount: number;
  constructor(bytes: Uint8Array, lengths: readonly number[]) {
    if (lengths.length !== ROAD_COLUMNS.length + 1 || lengths.some((n) => !Number.isSafeInteger(n) || n < 0))
      throw new Error('Invalid road columns');
    let offset = 0;
    this.data = {} as RoadColumns;
    for (const [i, key] of ROAD_COLUMNS.entries()) {
      this.data[key] = new Float32Array(bytes.buffer, bytes.byteOffset + offset, lengths[i]!);
      offset += 4 * lengths[i]!;
    }
    if (offset + lengths.at(-1)! !== bytes.byteLength) throw new Error('Truncated road table');
    this.text = bytes.subarray(offset);
    const d = this.data;
    if (
      d.controls.length !== (5 * d.junctions.length) / JUNCTION ||
      d.rules.length !== d.lanes.length / LANE ||
      d.gates.length % 3 ||
      d.nodes.length % NODE ||
      d.edges.length % EDGE ||
      d.lanes.length % LANE ||
      d.junctions.length % JUNCTION ||
      d.strings.at(-1) !== this.text.length ||
      d.from.length !== (8 * d.lanes.length) / LANE
    )
      throw new Error('Malformed road index');
    this.nodeCount = d.nodes.length / NODE;
    this.edgeCount = d.edges.length / EDGE;
    this.junctionCount = d.junctions.length / JUNCTION;
    this.laneCount = d.lanes.length / LANE;
    this.landmarks = new Landmarks({ nodes: this.laneCount, from: d.from, to: d.to }, []);
  }
  private str(i: number) {
    return utf8(this.text.subarray(this.data.strings[i]!, this.data.strings[i + 1]!));
  }
  node(i: number) {
    const d = this.data.nodes,
      k = i * NODE;
    return { id: 'c:' + this.str(d[k]!), ...miamiToWorld(d[k + 1]!, d[k + 2]!), junction: d[k + 3]!, wall: !!d[k + 4], gate: !!d[k + 5] };
  }
  junction(i: number) {
    const d = this.data.junctions,
      k = i * JUNCTION;
    const members = this.data.members.subarray(d[k]!, d[k + 1]!);
    const pos = miamiToWorld(d[k + 2]!, d[k + 3]!);
    return { id: 'j:' + this.node(members[0]!).id.slice(2), ...pos, tile: tileAt(pos.x, pos.z), members, control: CONTROLS[d[k + 4]!]! };
  }
  edge(i: number) {
    const d = this.data.edges,
      k = i * EDGE,
      a = d[k]!,
      b = d[k + 1]!,
      seg = this.str(d[k + 2]!),
      flags = d[k + 6]!;
    return {
      id: 'e:' + seg + ':' + this.node(a).id + '>' + this.node(b).id,
      seg,
      a,
      b,
      osm: this.str(d[k + 3]!),
      name: this.str(d[k + 4]!),
      class: ROAD_CLASSES[d[k + 5]!]!,
      noCars: !!(flags & 1),
      private: !!(flags & 2),
      gated: !!(flags & 4),
      closed: !!(flags & 8),
      cycleEast: !!(flags & 16),
      bridge: !!(flags & 32),
      widthM: d[k + 7]!,
      speedKmh: d[k + 8]!,
      level: d[k + 9]!,
      fwd: d[k + 10]!,
      back: d[k + 11]!,
      centre: d[k + 12]!,
      first: d[k + 13]!,
      laneSrc: LANE_SOURCES[d[k + 14]!]!,
      widthSrc: WIDTH_SOURCES[d[k + 15]!]!,
      parking: d[k + 16]!,
      structural: d[k + 17]!,
      deck: d[k + 18]! ? { cw: this.str(d[k + 18]!), s: [d[k + 19]!, d[k + 20]!] as const } : null,
      t: [d[k + 21]!, d[k + 22]!] as const,
      count: d[k + 23]!,
    };
  }
  /** Hot-path lookup without decoding a node or allocating a turn list. */
  laneJunction(i: number): number {
    const { lanes, edges, nodes } = this.data;
    const k = i * LANE;
    const end = edges[lanes[k]! * EDGE + (lanes[k + 1] === 1 ? 1 : 0)]!;
    return nodes[end * NODE + 3]!;
  }
  lane(i: number) {
    const d = this.data.lanes,
      k = i * LANE,
      e = d[k]!,
      row = e * EDGE,
      edges = this.data.edges,
      dir = d[k + 1]!,
      f = dir === 1;
    const component = d[k + 5]!,
      turns = this.data.turns.subarray(d[k + 6]!, d[k + 7]!);
    return {
      edge: e,
      direction: dir,
      order: d[k + 2]!,
      offset: d[k + 3]!,
      length: d[k + 4]!,
      component,
      turns,
      start: edges[row + (f ? 0 : 1)]!,
      end: edges[row + (f ? 1 : 0)]!,
      speedKmh: edges[row + 8]!,
      sink: !turns.length,
      public: !(edges[row + 6]! & 15) && this.data.sizes[component]! > 1,
    };
  }
  /** Keep through traffic in one strongly connected public component. Legal
   * turns off it remain available to sink-aware consumers through lane.turns. */
  through(id: number) {
    const lane = this.lane(id);
    return lane.public ? lane.turns.filter((j) => this.data.lanes[j * LANE + 5] === lane.component) : new Float32Array();
  }
  /** Packet-local centreline [x,z,metres along,...]. */
  points(e: number) {
    const d = this.data.lanes,
      k = this.data.edges[e * EDGE + 13]! * LANE;
    return this.data.xy.subarray(d[k + 8]!, e + 1 === this.edgeCount ? undefined : d[this.data.edges[(e + 1) * EDGE + 13]! * LANE + 8]!);
  }
  /** Offline 64 m index. Query a world box, deduplicating long lanes across cells. */
  nearby(x: number, z: number, r: number) {
    const first = miamiCellOf(x - r, z - r),
      last = miamiCellOf(x + r, z + r),
      found = new Set<number>(),
      { cells, near } = this.data;
    for (let a = first.cx; a <= last.cx; a++) {
      for (let b = first.cz; b <= last.cz; b++) {
        const key = roadCellKey(a, b);
        let lo = 0,
          hi = cells.length / 3;
        while (lo < hi) {
          const m = (lo + hi) >> 1;
          if (cells[m * 3]! < key) lo = m + 1;
          else hi = m;
        }
        if (cells[lo * 3] === key) for (let j = cells[lo * 3 + 1]!; j < cells[lo * 3 + 2]!; j++) found.add(near[j]!);
      }
    }
    return found;
  }
}

export class RoadNetwork {
  readonly junctionControl: JunctionControl;
  private readonly decks = new Map<string, MiamiCrossing>();
  private readonly curves = new Map<number, Map<number, TurnPath>>();
  private held: ReadonlySet<number> = new Set();
  constructor(
    readonly graph: RoadGraph,
    crossings: readonly MiamiCrossing[],
    readonly ground: MiamiGroundField | null,
  ) {
    this.junctionControl = new JunctionControl(graph);
    for (const c of crossings) this.decks.set(c.data.id, c);
  }
  hold(keys: ReadonlySet<number>) {
    this.held = keys;
    for (const k of this.curves.keys()) if (!keys.has(k)) this.curves.delete(k);
  }
  dispose() {
    this.hold(new Set());
    this.decks.clear();
    this.junctionControl.gates.clear();
  }
  get turnTiles() {
    return this.curves.size;
  }
  /** World pose along the travel direction. Draws use their closed profile. Check live gates before entry. */
  pose(id: number, s: number) {
    const g = this.graph,
      l = g.lane(id),
      d = g.data.edges,
      k = l.edge * EDGE;
    const t = Math.min(1, Math.max(0, s / l.length)),
      f = l.direction === 1 ? t : 1 - t;
    let x: number, z: number, dx: number, dz: number, h: number | undefined;
    let draw: Bridge | undefined;
    if (d[k + 18]) {
      const cw = g.edge(l.edge).deck!,
        crossing = this.decks.get(cw.cw)!;
      draw = crossing.draw;
      const p = viaductPose(crossing.viaduct, cw.s[0] + f * (cw.s[1] - cw.s[0]));
      const sign = cw.s[1] < cw.s[0] ? -1 : 1;
      x = p.x;
      z = p.z;
      dx = p.dx * sign;
      dz = p.dz * sign;
      h = p.h;
    } else {
      const pts = g.points(l.edge),
        along = f * l.length;
      let i = 0;
      while (i + 6 < pts.length && pts[i + 5]! < along) i += 3;
      const a = pts[i]!,
        b = pts[i + 1]!,
        u = pts[i + 3]! - a,
        v = pts[i + 4]! - b;
      const len = Math.hypot(u, v) || 1;
      dx = u / len;
      dz = v / len;
      const dist = along - pts[i + 2]!;
      ({ x, z } = miamiToWorld(a + dx * dist, b + dz * dist));
    }
    dx *= l.direction;
    dz *= l.direction;
    x -= dz * l.offset;
    z += dx * l.offset;
    if (draw && overBridge(draw, x, z)) {
      const along = toLocal(draw, x, z)[1];
      const top = deckAt(draw, along)!.h;
      h = along >= draw.openNorth && along <= draw.openSouth ? top : Math.max(h!, top);
    }
    return { x, z, y: h ?? miamiGroundY(x, z, this.ground), dx, dz, yaw: Math.atan2(-dx, -dz) };
  }
  /** Lane endpoints set back from junction centres. Short continuation joins leave room for a nonzero arc. */
  limits(id: number) {
    const l = this.graph.lane(id),
      n = this.graph.data.nodes;
    const trim = Math.min(l.length * 0.3, 5);
    const join = Math.min(trim, 0.5);
    return [n[l.start * NODE + 3]! >= 0 ? trim : join, l.length - (n[l.end * NODE + 3]! >= 0 ? trim : join)] as const;
  }
  private endLane(id: number, exit: boolean): Lane {
    const p = this.pose(id, this.limits(id)[exit ? 1 : 0]);
    return { id, ax: p.x, az: p.z, bx: p.x, bz: p.z, dx: p.dx, dz: p.dz, yaw: p.yaw, length: 0, turns: [], group: 0, entry: false };
  }
  turn(from: number, to: number) {
    const lane = this.graph.lane(from);
    if (!lane.turns.includes(to)) throw new Error('Illegal Miami turn');
    const n = this.graph.node(lane.end),
      t = tileAt(n.x, n.z),
      k = tileKey(t.tx, t.tz),
      id = from * this.graph.laneCount + to;
    const old = this.curves.get(k)?.get(id);
    if (old) return old;
    const a = this.endLane(from, true),
      b = this.endLane(to, false);
    const path =
      lane.edge === this.graph.lane(to).edge
        ? turnCurve(to, 'left', [a.bx, a.bz], [n.x + a.dx * 3, n.z + a.dz * 3], [b.ax, b.az])
        : makeTurn(a, b);
    if (this.held.has(k)) {
      if (!this.curves.has(k)) this.curves.set(k, new Map());
      this.curves.get(k)!.set(id, path);
    }
    return path;
  }
}

// Allocate costs and visit stamps only for the 256-lane blocks reached by
// search, reusing them across plans. Predecessors are sparse until visited.
const PAGE_BITS = 8;
const PAGE_SIZE = 1 << PAGE_BITS;
const PAGE_MASK = PAGE_SIZE - 1;

/** One resumable A* per independent plan. At most 96 heap pops per advance, including stale entries.
 * No lane-array clearing between plans. A complete route is recovered by following previous[] backwards. */
export class RoadSearch {
  private readonly open = new SearchHeap(512);
  private readonly pages: { seen: Uint32Array; cost: Float64Array }[] = [];
  readonly previous: { readonly length: number; [lane: number]: number };
  private goal = -1;
  private epoch = 0;
  constructor(readonly graph: RoadGraph) {
    // Preserve previous[lane] and the logical capacity without zeroing a
    // city-sized array on every wake. Only a found chain may be read.
    this.previous = { length: graph.laneCount };
  }
  private page(i: number) {
    return (this.pages[i >>> PAGE_BITS] ??= { seen: new Uint32Array(PAGE_SIZE), cost: new Float64Array(PAGE_SIZE) });
  }
  begin(from: number, to: number) {
    this.goal = to;
    if (++this.epoch > 0xffffffff) {
      for (const page of this.pages) page?.seen.fill(0);
      this.epoch = 1;
    }
    this.open.clear();
    const page = this.page(from);
    page.seen[from & PAGE_MASK] = this.epoch;
    this.previous[from] = -1;
    page.cost[from & PAGE_MASK] = 0;
    if (this.graph.lane(from).component === this.graph.lane(to).component) this.open.push(from, 0, from);
  }
  advance(): 'pending' | 'found' | 'unreachable' {
    const { lanes, turns } = this.graph.data;
    for (let left = 96; left > 0 && this.open.length; left--) {
      const i = this.open.pop(),
        k = i * LANE;
      if (i === this.goal) return 'found';
      const cost = this.pages[i >>> PAGE_BITS]!.cost[i & PAGE_MASK]!;
      if (this.open.key > cost + this.graph.landmarks.bound(i, this.goal)) continue;
      const next = cost + lanes[k + 4]!;
      for (let j = lanes[k + 6]!; j < lanes[k + 7]!; j++) {
        const m = turns[j]!;
        if (lanes[m * LANE + 5] !== lanes[k + 5]) continue;
        const page = this.page(m), offset = m & PAGE_MASK;
        if (page.seen[offset] === this.epoch && page.cost[offset]! <= next) continue;
        page.seen[offset] = this.epoch;
        page.cost[offset] = next;
        this.previous[m] = i;
        this.open.push(m, next + this.graph.landmarks.bound(m, this.goal), m);
      }
    }
    return this.open.length ? 'pending' : 'unreachable';
  }
}

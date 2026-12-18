/** #1450. Pure offline bake. No city nodes or world coordinates in the output.
 * A connector joins roads. A junction groups nearby connectors for control only, never for routing. */
import { carriagewayPath, type CrossingData } from './crossings';
import { OCEAN_DRIVE_BLOCKS } from './ocean-drive';

import { ROAD_CLASSES as classes } from './road-network';
const defaultKmh = [90, 70, 50, 45, 40, 30, 30, 15, 15, 25, 5];
type Pair = [number, number];
type Direction = 'forward' | 'backward' | 'both';
type Rule<T> = [T, Pair];
interface Street {
  id: string;
  name?: string;
  ref?: string;
  class: string;
  osm: string;
  osmWays?: Rule<string>[];
  link?: boolean;
  oneway?: Direction;
  maxSpeedKmh?: number;
  points: Pair[];
  connectors: Pair[];
  clipped?: boolean;
  level?: number;
  levelRules?: [number, number, number][];
  bridge?: boolean;
  bridgeAt?: Pair[];
  tunnel?: boolean;
  tunnelAt?: Pair[];
}
export interface Streets {
  meta: { classDefaultsM: Record<string, { oneWay: number; twoWay: number }> };
  connectors: string[];
  items: Street[];
}
interface TagNode {
  id: string;
  x: number;
  z: number;
  ways: string[];
  highway?: string;
  stop?: string;
  barrier?: string;
  access?: string;
}
export interface StreetTags {
  ways: Record<string, Record<string, string>>;
  nodes: TagNode[];
  clips: Record<string, Pair>;
  denied: Record<string, Rule<Direction>[]>;
  widths: Record<string, Rule<number>[]>;
  prohibited: Record<string, [Direction, [string, string][], Direction][]>;
  restrictions: { id: string; members: [string, string][]; restriction: string; exceptModes: string }[];
}
interface Link {
  street: string;
  at: Pair;
  cw?: string;
  s?: Pair;
  nonRoutable?: boolean;
}
export interface RoadInputs {
  links: { ranges: Link[] };
  islands: { items: { street?: string; island: string; access?: string }[] };
  crossings: {
    drivable: { crossings: Pick<CrossingData, 'carriageways' | 'draw'>[] };
    crossings: {
      id: string;
      lanes: number | null;
      lanesBasis: string;
      intervals: { id: string; lanes: number | null; lanesBasis: string }[];
    }[];
  };
}
export interface RoadNode {
  id: string;
  x: number;
  z: number;
  edges: number[];
  junction: number;
  wall: boolean;
  control: number;
  controlWays?: string[];
  gate: boolean;
}
export interface RoadEdge {
  seg: string;
  street: string;
  osm: string;
  name: string;
  a: number;
  b: number;
  t: Pair;
  part: Pair;
  points: Pair[];
  length: number;
  kind: number;
  speed: number;
  level: number;
  bridge: boolean;
  deck: { cw: string; s: Pair } | null;
  fwd: number;
  back: number;
  centre: number;
  count: number;
  laneSrc: string;
  widthM: number;
  widthSrc: string;
  structural: number;
  parking: number;
  cycleEast: boolean;
  noCars: boolean;
  private: boolean;
  gated: boolean;
  closed: boolean;
  first: number;
}
export interface RoadLane {
  edge: number;
  direction: 1 | -1;
  order: number;
  start: number;
  end: number;
  offset: number;
  turns: number[];
  component: number;
  sink: boolean;
}
export interface RoadBake {
  nodes: RoadNode[];
  edges: RoadEdge[];
  lanes: RoadLane[];
  junctions: { members: number[]; x: number; z: number; control: number }[];
  sizes: number[];
}

const contains = ([a, b]: Pair, t: number) => a <= t && t < b;
const distance = (a: Pair, b: Pair) => Math.hypot(b[0] - a[0], b[1] - a[1]);
function polyline(points: Pair[]) {
  const d = [0];
  for (let i = 1; i < points.length; i++) d.push(d[i - 1]! + distance(points[i - 1]!, points[i]!));
  const length = d.at(-1)!;
  const at = (t: number): Pair => {
    let i = 1;
    while (i < d.length - 1 && d[i]! < t * length) i++;
    const a = points[i - 1]!,
      b = points[i]!,
      u = (t * length - d[i - 1]!) / (d[i]! - d[i - 1]! || 1);
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  };
  return {
    length,
    at,
    cut: (a: number, b: number) => [at(a), ...points.filter((_, i) => d[i]! > a * length && d[i]! < b * length), at(b)],
  };
}

function project(path: ReturnType<typeof carriagewayPath>, [x, z]: Pair) {
  let best = Infinity,
    s = 0;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1]!,
      b = path[k]!,
      dx = b.x - a.x,
      dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const off = Math.hypot(x - a.x - t * dx, z - a.z - t * dz);
    if (off < best) {
      best = off;
      s = a.s + t * (b.s - a.s);
    }
  }
  return { s, off: best };
}

function numberTag(value: string | undefined) {
  return value && /^\d+(?:\.\d+)?(?: m)?$/.test(value) ? parseFloat(value) : 0;
}

function parked(t: Record<string, string>, side: string) {
  const value = t['parking:' + side] ?? t['parking:lane:' + side] ?? t['parking:both'] ?? t['parking:lane:both'];
  return value && /^(yes|lane|street_side|parallel|diagonal|perpendicular|marked|on_street)$/.test(value) ? 1 : 0;
}

const malls = new Set(['w425093890', 'w45126145', 'w1017291502']);
// #1227 AC14. Dated OSM cuts from the causeway to the pending approaches. Do not
// close the separate through carriageways at the same divided-road junction.
const spurs = new Set(['w206777794', 'w11143846', 'w11106415']);
const star = new Set(['w11152611', 'w11136872']);
const ocean = new Map<string, (typeof OCEAN_DRIVE_BLOCKS)[number]>(OCEAN_DRIVE_BLOCKS.map((b) => [b.osm, b]));
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildMiamiRoadGraph(streets: Streets, tags: StreetTags, input: RoadInputs): RoadBake {
  const nodes: RoadNode[] = [],
    edges: RoadEdge[] = [],
    lanes: RoadLane[] = [];
  const ids = new Map<string, number>();
  const node = (key: string, [x, z]: Pair, wall: boolean) => {
    if (!ids.has(key)) {
      ids.set(key, nodes.length);
      nodes.push({ id: key, x, z, edges: [], junction: -1, wall, control: 0, gate: false });
    }
    return ids.get(key)!;
  };
  const islands = new Map(input.islands.items.map((i) => [i.street, i]));
  const links = new Map<string, Link[]>();
  for (const l of input.links.ranges) {
    if (!links.has(l.street)) links.set(l.street, []);
    links.get(l.street)!.push(l);
  }
  const structures = new Map(input.crossings.crossings.flatMap((c) => c.intervals.map((i) => [i.id, { c, i }] as const)));
  // A single FHWA record covers both directions on the Brickell Avenue draw (#1229).
  const draws = new Map<string, { lanes: number; total: number }>();
  for (const c of input.crossings.drivable.crossings) {
    if (!c.draw) continue;
    const total = c.carriageways.reduce((n, way) => n + way.lanes, 0);
    for (const way of c.carriageways) draws.set(way.id, { lanes: way.lanes, total });
  }
  const decks = input.crossings.drivable.crossings.flatMap((c) =>
    c.carriageways.map((data) => ({ data, path: carriagewayPath(data), ways: new Set(data.osmWays) })),
  );
  for (const it of [...streets.items].sort((a, b) => order(a.id, b.id))) {
    const mall = malls.has(it.osm);
    const kind = classes.findIndex((c) => c === (mall ? 'pedestrian' : it.class));
    if (kind < 0 || (kind === 10 && !mall)) continue;
    const seg = it.id.split('#')[0]!,
      line = polyline(it.points);
    if (!line.length) continue;
    const [lo, hi] = tags.clips[it.id] ?? [0, 1];
    if (it.clipped && !tags.clips[it.id]) throw new Error('Missing clip ' + it.id);
    const ways = it.osmWays ?? [[it.osm, [0, 1]] as Rule<string>];
    const denied = tags.denied[seg] ?? [],
      widths = tags.widths[seg] ?? [];
    const station = (t: number) => (t - lo) / (hi - lo);
    const cuts = new Map<number, string>();
    for (const [i, t] of it.connectors) if (t >= lo && t <= hi) cuts.set(t, streets.connectors[i]!);
    const boundary = (t: number) => {
      // Overture rule fractions have more precision than the MI0 geometry and
      // sometimes describe the same boundary twice a fraction of a cm apart.
      if (t !== lo && t !== hi && [...cuts.keys()].some((f) => (Math.abs(f - t) * line.length) / (hi - lo) < 0.05)) return;
      if (t >= lo && t <= hi && !cuts.has(t)) cuts.set(t, (t === lo || t === hi ? 'wall:' : 'split:') + seg + ':' + t);
    };
    boundary(lo);
    boundary(hi);
    for (const [a, b] of [
      ...ways.map((r) => r[1]),
      ...denied.map((r) => r[1]),
      ...widths.map((r) => r[1]),
      ...(it.bridgeAt ?? []),
      ...(it.tunnelAt ?? []),
      ...(it.levelRules?.map(([, a, b]): Pair => [a, b]) ?? []),
    ]) {
      boundary(a);
      boundary(b);
    }
    const sorted = [...cuts.keys()].sort((a, b) => a - b);
    for (let k = 1; k < sorted.length; k++) {
      const t0 = sorted[k - 1]!,
        t1 = sorted[k]!,
        t = (t0 + t1) / 2;
      const range = (flag?: boolean, ranges?: Pair[]) => !!flag && (!ranges || ranges.some((r) => contains(r, t)));
      if (range(it.tunnel, it.tunnelAt)) continue;
      const bridge = range(it.bridge, it.bridgeAt);
      const osm = ways.find((w) => contains(w[1], t))?.[0] ?? it.osm,
        tag = tags.ways[osm] ?? {};
      const u = station(t0),
        v = station(t1),
        pts = line.cut(u, v);
      const end = (f: number, p: Pair) => node(cuts.get(f)!, p, cuts.get(f)!.startsWith('wall:'));
      const a = end(t0, pts[0]!),
        b = end(t1, pts.at(-1)!);
      const od = ocean.get(osm);
      const cycleEast = od?.protectedCycleSide === 'east';
      // Direction is in Overture geometry order. Denied heading is the reverse of the permitted one.
      const deny = denied.filter((r) => contains(r[1], t)).map((r) => r[0]);
      // MI0 already normalises reverse OSM ways into the geometry's order. Only
      // use a raw direction as a fallback when Overture has no signed rules.
      const raw = tag.oneway === '-1' ? 'backward' : /^(yes|true|1)$/.test(tag.oneway ?? '') ? 'forward' : 'both';
      let dir: Direction = denied.some((r) => r[0] !== 'both') ? 'both' : (it.oneway ?? raw);
      if (deny.includes('forward')) dir = 'backward';
      if (deny.includes('backward')) dir = 'forward';
      if (od) dir = od.carAccess === 'both' ? 'both' : pts.at(-1)![1] > pts[0]![1] ? 'forward' : 'backward';
      const access = tag.motorcar ?? tag.motor_vehicle ?? tag.vehicle ?? tag.access;
      const island = islands.get(it.id);
      const priv =
        island?.island === 'fisher-island' ||
        it.name?.startsWith('Fisher Island') === true ||
        access === 'private' ||
        island?.access === 'private';
      const gated = star.has(osm) || island?.island === 'star-island' || tag.barrier === 'gate';
      const noCars = mall || access === 'no' || deny.includes('both') || (deny.includes('forward') && deny.includes('backward'));
      const level = it.levelRules?.find(([, l, h]) => l <= t && t < h)?.[0] ?? it.level ?? 0;
      const link = links.get(it.id)?.find((r) => contains(r.at, t));
      let deck: RoadEdge['deck'] = null,
        deckWidth = 0;
      // A through way can be on the physical approach well outside its OSM is_bridge range.
      for (const { data, path, ways } of decks) {
        if (bridge ? !link?.cw || data.id !== link.cw : !ways.has(osm)) continue;
        const start = project(path, pts[0]!),
          finish = project(path, pts.at(-1)!);
        if (!bridge && (Math.max(start.off, finish.off) > data.widthM / 2 || Math.abs(start.s - finish.s) < line.length * (v - u) * 0.75))
          continue;
        deck = { cw: data.id, s: [start.s, finish.s] };
        deckWidth = data.widthM;
        break;
      }
      const closed =
        spurs.has(osm) ||
        it.name === 'Rickenbacker Causeway' ||
        (bridge && !deck) ||
        (!deck && level !== 0) ||
        (!!deck && /^(i-395|i-95|rickenbacker)-/.test(deck.cw)) ||
        (it.class === 'motorway' && !deck && it.name !== 'MacArthur Causeway');
      const span = (it.bridgeAt?.findIndex((r) => contains(r, t)) ?? 0) + 1;
      const inventory = bridge ? structures.get(it.id + '-span-' + span) : undefined;
      const draw = bridge && deck ? draws.get(deck.cw) : undefined;
      const structural = draw?.total ?? (inventory?.c.lanesBasis === 'fhwa' ? (inventory.c.lanes ?? 0) : 0);
      // Per-direction intervals are distinct from the whole structure. NBI 876414 is 4 total, AC4 keeps 1 per path.
      const playable = inventory?.i.lanesBasis === 'published' ? inventory.i.lanes : 0;
      const key = deck?.cw.startsWith('brickell-key-');
      const defaults = streets.meta.classDefaultsM[it.link ? '*_link' : classes[kind]!]!;
      const nf = numberTag(tag['lanes:forward']),
        nb = numberTag(tag['lanes:backward']);
      const osmCount = numberTag(tag.lanes) || nf + nb + numberTag(tag['lanes:both_ways']);
      const fallback = Math.max(1, Math.floor((dir === 'both' ? defaults.twoWay : defaults.oneWay) / 3.3 + 1e-6));
      const count = key || cycleEast ? 1 : draw?.lanes || playable || osmCount || fallback;
      const laneSrc = key ? 'AC4' : cycleEast ? 'city' : draw ? 'draw' : playable ? 'fhwa' : osmCount ? 'osm' : 'class';
      // A published total can disagree with both OSM directional tags. Do not
      // add phantom lanes in that case. One shared lane has two travel senses.
      const centreTag = numberTag(tag['lanes:both_ways']);
      const consistent = Math.max(1, nf) + Math.max(1, nb) + centreTag <= count && (nf || nb);
      const forward = consistent ? nf || count - nb - centreTag : Math.max(1, Math.floor(count / 2));
      const backward = consistent ? nb || count - nf - centreTag : Math.max(1, Math.floor(count / 2));
      const fwd = dir === 'forward' ? count : dir === 'backward' ? 0 : forward;
      const back = dir === 'backward' ? count : dir === 'forward' ? 0 : backward;
      const centre = Math.max(0, count - fwd - back);
      const parking = cycleEast ? 2 : parked(tag, 'left') + 2 * parked(tag, 'right');
      const width = numberTag(tag.width) || widths.find((r) => contains(r[1], t))?.[0];
      const widthM = deckWidth || width || Math.round((count * 3.3 + 2.4 * ((parking & 1) + (parking >> 1))) * 100) / 100;
      const widthSrc = deck ? 'deck' : width ? 'osm' : laneSrc === 'class' ? 'class' : 'lanes';
      const edge = edges.length;
      nodes[a]!.edges.push(edge);
      nodes[b]!.edges.push(edge);
      edges.push({
        a,
        b,
        seg,
        street: it.id,
        osm,
        name: it.name ?? it.ref ?? '',
        kind,
        t: [t0, t1],
        part: [u, v],
        points: pts,
        length: line.length * (v - u),
        speed: it.maxSpeedKmh ?? defaultKmh[kind]!,
        level,
        bridge,
        deck,
        fwd,
        back,
        centre,
        count,
        laneSrc,
        structural,
        widthM,
        widthSrc,
        parking,
        cycleEast,
        noCars,
        private: priv,
        gated,
        closed,
        first: lanes.length,
      });
      for (const direction of [1, -1] as const) {
        const n = direction === 1 ? fwd : back;
        for (let j = 0; j < n; j++) {
          const left = !deck && parking & 1 ? 2.4 : 0;
          const right = !deck && parking & 2 ? 2.4 : 0;
          const reserve = Math.min(left + right, Math.max(0, widthM - count * 2.5));
          const bias = (direction * Math.sign(left - right) * reserve) / 2;
          const step = Math.min(3.3, (widthM - reserve - (deck ? 0.8 : 0)) / count);
          const offset = bias + (j + (count + 1) / 2 - n) * step;
          lanes.push({
            edge,
            direction,
            order: j,
            start: direction === 1 ? a : b,
            end: direction === 1 ? b : a,
            offset,
            turns: [],
            sink: false,
            component: -1,
          });
        }
      }
    }
  }
  const junctions = group(nodes, edges, tags);
  connect(nodes, edges, lanes, tags);
  const sizes = components(lanes);
  return { nodes, edges, junctions, lanes, sizes };
}

function group(nodes: RoadNode[], edges: RoadEdge[], tags: StreetTags) {
  const byWay = new Map<string, Set<number>>();
  for (const e of edges) {
    if (!byWay.has(e.osm)) byWay.set(e.osm, new Set());
    byWay.get(e.osm)!.add(e.a).add(e.b);
  }
  for (const p of tags.nodes) {
    const control =
      p.highway === 'traffic_signals' ? 4 : p.highway === 'stop' ? (p.stop === 'all' ? 3 : 2) : p.highway === 'give_way' ? 1 : 0;
    const barrier = ['gate', 'lift_gate', 'bollard', 'block', 'chain'].includes(p.barrier ?? '') && p.access !== 'yes';
    if (!control && !barrier) continue;
    let nearest: RoadNode | undefined,
      best = barrier ? 8 : 25;
    for (const w of p.ways)
      for (const i of byWay.get(w) ?? []) {
        const n = nodes[i]!;
        const d = Math.hypot(n.x - p.x, n.z - p.z);
        if (d < best && (barrier || n.edges.length >= 3)) {
          nearest = n;
          best = d;
        }
      }
    if (nearest) {
      if (control > nearest.control) nearest.controlWays = [];
      if (control && control >= nearest.control) nearest.controlWays!.push(...p.ways);
      nearest.control = Math.max(nearest.control, control);
      nearest.gate ||= barrier;
    }
  }
  const junctions: RoadBake['junctions'] = [];
  const candidates = nodes
    .map((_, i) => i)
    .filter((i) => nodes[i]!.edges.length >= 3)
    .sort((a, b) => order(nodes[a]!.id, nodes[b]!.id));
  for (const i of candidates) {
    const n = nodes[i]!;
    if (n.junction >= 0) continue;
    const members = [i];
    n.junction = junctions.length;
    // Require a physical link across the median and a shared divided road name.
    const divided = (p: RoadNode) =>
      p.edges
        .map((k) => edges[k]!)
        .filter((e) => !e.back || !e.fwd)
        .map((e) => e.name)
        .filter(Boolean);
    const roads = divided(n);
    for (const j of members)
      for (const k of nodes[j]!.edges) {
        const e = edges[k]!,
          other = e.a === j ? e.b : e.a,
          m = nodes[other]!;
        if (m.junction >= 0 || m.edges.length < 3 || e.length > 25 || Math.hypot(n.x - m.x, n.z - m.z) > 25) continue;
        if (!divided(m).some((r) => roads.includes(r))) continue;
        m.junction = junctions.length;
        members.push(other);
      }
    const mean = (key: 'x' | 'z') => members.reduce((s, j) => s + nodes[j]![key], 0) / members.length;
    junctions.push({ members, x: mean('x'), z: mean('z'), control: Math.max(...members.map((j) => nodes[j]!.control)) });
  }
  return junctions;
}

function heading(e: RoadEdge, dir: number, exit: boolean): Pair {
  const p = e.points,
    end = exit === (dir === 1),
    a = end ? p.at(-2)! : p[0]!,
    b = end ? p.at(-1)! : p[1]!;
  const len = distance(a, b) || 1;
  return [(dir * (b[0] - a[0])) / len, (dir * (b[1] - a[1])) / len];
}

function connect(nodes: RoadNode[], edges: RoadEdge[], lanes: RoadLane[], tags: StreetTags) {
  const starts = nodes.map(() => [] as number[]);
  const points = new Map(tags.nodes.map((n) => [n.id, n]));
  const bans = new Map<string, typeof tags.restrictions>();
  for (const r of tags.restrictions) {
    const from = r.members.find((m) => m[0] === 'from')?.[1];
    if (!from || /motorcar|motor_vehicle/.test(r.exceptModes)) continue;
    if (!bans.has(from)) bans.set(from, []);
    bans.get(from)!.push(r);
  }
  // A lane has no route history. For multi-step exclusions, conservatively block
  // the final transition from the via segment. Never add a shortcut across a group.
  const via = new Set<string>();
  const viaWay = new Set<string>();
  for (const r of tags.restrictions) {
    if (!r.restriction.startsWith('no_') || /motorcar|motor_vehicle/.test(r.exceptModes)) continue;
    const last = r.members.filter(([role, ref]) => role === 'via' && ref.startsWith('w')).at(-1);
    if (last) for (const [role, ref] of r.members) if (role === 'to') viaWay.add(last[1] + '/' + ref);
  }
  for (const rules of Object.values(tags.prohibited))
    for (const [, seq] of rules) {
      if (seq.length > 1) via.add([seq.at(-2)![1], ...seq.at(-1)!].join('/'));
    }
  const blocked = (e: RoadEdge) => e.closed || e.noCars;
  lanes.forEach((l, i) => {
    if (!blocked(edges[l.edge]!)) starts[l.start]!.push(i);
  });
  for (const l of lanes) {
    const e = edges[l.edge]!,
      n = nodes[l.end]!;
    if (blocked(e)) {
      l.sink = true;
      continue;
    }
    const [x, z] = heading(e, l.direction, true);
    const count = l.direction === 1 ? e.fwd : e.back;
    const tag = tags.ways[e.osm];
    const dir = l.direction === 1 ? 'forward' : 'backward';
    const marked = (tag?.['turn:lanes:' + dir] ?? (!e.fwd || !e.back ? tag?.['turn:lanes'] : undefined))?.split('|');
    const rule = marked?.length === count ? marked[l.order] : undefined;
    const choices = starts[l.end]!;
    for (const j of choices) {
      const m = lanes[j]!,
        f = edges[m.edge]!;
      if (e.private !== f.private || e.gated !== f.gated || n.gate) continue;
      const reverse = l.edge === m.edge;
      if (reverse && (n.wall || n.edges.length !== 1 || e.deck || e.count === 1 || e.length < 6)) continue;
      const [dx, dz] = heading(f, m.direction, false),
        dot = x * dx + z * dz;
      if (!reverse && dot < -0.85) continue;
      const turn = dot > 0.8 ? 'through' : x * dz - z * dx > 0 ? 'right' : 'left';
      if (!reverse && n.edges.length >= 3 && e.osm !== f.osm && rule && !/none|merge/.test(rule) && !rule.includes(turn)) continue;
      if (
        viaWay.has(e.osm + '/' + f.osm) ||
        via.has([e.seg, n.id, f.seg].join('/')) ||
        tags.prohibited[e.seg]?.some(
          ([h, seq, out]) =>
            seq.length === 1 &&
            (!h || h === dir) &&
            seq[0]![0] === n.id &&
            seq[0]![1] === f.seg &&
            (!out || out === (m.direction === 1 ? 'forward' : 'backward')),
        )
      )
        continue;
      if (
        bans.get(e.osm)?.some((r) => {
          const p = points.get(r.members.find((a) => a[0] === 'via')?.[1] ?? '');
          if (!p || Math.hypot(p.x - n.x, p.z - n.z) > 3) return false;
          const matches = r.members.some((a) => a[0] === 'to' && a[1] === f.osm);
          if (r.restriction === 'no_u_turn') return matches && (reverse || dot < -0.7);
          return r.restriction.startsWith('only_') ? !matches : matches;
        })
      )
        continue;
      const next = m.direction === 1 ? f.fwd : f.back;
      // Keep the lane through a split. A merge fans in, an additional exit lane fans out.
      if (!reverse && turn === 'through' && Math.min(l.order, next - 1) !== Math.min(m.order, count - 1)) continue;
      if (!reverse && turn !== 'through' && n.edges.length >= 3 && !rule && l.order !== (turn === 'left' ? 0 : count - 1)) continue;
      l.turns.push(j);
    }
    l.sink = l.turns.length === 0;
  }
}

/** Iterative Kosaraju on legal lane transitions. A one-way feeder or a wall sink is
 * retained for diagnostics, never used as a spawn or a through route. */
function components(lanes: RoadLane[]) {
  const back = lanes.map(() => [] as number[]),
    seen = new Uint8Array(lanes.length),
    finish: number[] = [],
    stack: number[] = [];
  lanes.forEach((l, i) => {
    for (const j of l.turns) back[j]!.push(i);
  });
  for (let i = 0; i < lanes.length; i++) {
    if (seen[i]) continue;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      if (j < 0) {
        finish.push(~j);
        continue;
      }
      if (seen[j]) continue;
      seen[j] = 1;
      stack.push(~j);
      for (const k of lanes[j]!.turns) if (!seen[k]) stack.push(k);
    }
  }
  const sizes: number[] = [];
  while (finish.length) {
    const i = finish.pop()!;
    if (lanes[i]!.component >= 0) continue;
    let size = 0;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      if (lanes[j]!.component >= 0) continue;
      lanes[j]!.component = sizes.length;
      size++;
      for (const k of back[j]!) stack.push(k);
    }
    sizes.push(size);
  }
  return sizes;
}

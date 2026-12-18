/** Offline #1500. Keep graph topology intact, even when two stop lines share a phase. */
import { GATE_BACK, gateLines, toLocal } from '../../../packages/shared/src/bridge';
import { viaductPose } from '../../../packages/shared/src/viaduct';
import { decodeCrossings, miamiCrossings } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { CONTROLS, ROAD_CLASSES } from '../../../packages/shared/src/world/miami/road-network';
import { controlOffset, VENETIAN_SPANS, type ControlKind } from '../../../packages/shared/src/world/miami/junctions';
import type { RoadBake, RoadEdge, RoadInputs } from '../../../packages/shared/src/world/miami/road-graph';

const major = (e: RoadEdge) => e.kind <= ROAD_CLASSES.indexOf('tertiary');
const service = (e: RoadEdge) => ROAD_CLASSES[e.kind] === 'service';

function axis(e: RoadEdge, atB: boolean) {
  const p = e.points;
  const [x, z] = p[atB ? p.length - 1 : 0]!;
  const [u, v] = p[atB ? p.length - 2 : 1]!;
  return Math.atan2(v - z, u - x);
}

export function bakeControls(g: RoadBake) {
  const controls: number[] = [],
    arms: number[] = [],
    rules = Array<number>(g.lanes.length).fill(0);
  const pairs = new Map<string, number[]>();
  for (const [j, row] of g.junctions.entries()) {
    const id = 'j:' + g.nodes[row.members[0]!]!.id;
    const edges = row.members
      .flatMap((i) => g.nodes[i]!.edges)
      .map((i) => g.edges[i]!)
      .filter((e) => !e.noCars && !e.closed && !(row.members.includes(e.a) && row.members.includes(e.b)))
      .sort((a, b) => a.kind - b.kind || b.widthM - a.widthM || a.first - b.first);
    const primary = edges[0];
    const heading = primary ? axis(primary, row.members.includes(primary.b)) : 0;
    // Opposing one-ways and bends on the same named road have one phase.
    const group = (e: RoadEdge) =>
      (e.name && e.name === primary?.name) || Math.abs(Math.cos(axis(e, row.members.includes(e.b)) - heading)) >= Math.SQRT1_2 ? 0 : 1;
    const cross = edges.find((e) => group(e) === 1);
    let kind: ControlKind = CONTROLS[row.control]!;
    if (kind === 'none' && primary && edges.length >= 2) {
      if (major(primary) && cross && major(cross)) kind = 'signal';
      else if (major(primary) && edges.some((e) => !major(e) && !service(e))) kind = 'stop';
      else if (edges.filter((e) => ROAD_CLASSES[e.kind] === 'residential').length >= 2 && cross && !service(cross)) kind = 'allWayStop';
      else if (edges.some(service)) kind = 'yield';
    }
    let offset = controlOffset(id);
    // Wide medians can exceed #1450's 25 m grouping limit. Link phases only for
    // the same named crossing on a divided arterial, within one 64 m cell width.
    if (kind === 'signal' && primary?.name && cross?.name && (!primary.back || !primary.fwd)) {
      const key = JSON.stringify([primary.name, cross.name]);
      const prior = pairs.get(key) ?? [];
      const mate = prior.find((i) => Math.hypot(g.junctions[i]!.x - row.x, g.junctions[i]!.z - row.z) <= 64);
      if (mate !== undefined) offset = controls[mate * 5 + 1]!;
      else prior.push(j);
      pairs.set(key, prior);
    }
    const signed = row.members.flatMap((i) => {
      const node = g.nodes[i]!;
      return node.control === row.control ? (node.controlWays ?? []) : [];
    });
    const incoming = edges.filter((e) => (row.members.includes(e.b) ? e.fwd : e.back));
    const explicit = incoming.some((e) => signed.includes(e.osm));
    const lowest = incoming.at(-1)?.kind;
    if (!row.control && kind === 'yield' && !incoming.some(service)) kind = 'none';
    if (!row.control && kind === 'stop' && incoming.every(major)) kind = 'none';
    const groups: [number[], number[]] = [[], []];
    for (const e of edges) {
      const side = group(e);
      let rule = kind;
      if (kind === 'stop' || kind === 'yield') {
        if (row.control && explicit) {
          if (!signed.includes(e.osm)) rule = 'none';
        } else if (row.control ? e.kind !== lowest : kind === 'yield' ? !service(e) : major(e)) rule = 'none';
      }
      if (!row.control && service(e) && kind !== 'signal') rule = 'yield';
      for (let i = e.first; i < e.first + e.fwd + e.back; i++) {
        if (!row.members.includes(g.lanes[i]!.end)) continue;
        groups[side].push(i);
        rules[i] = (1 + CONTROLS.indexOf(rule)) * (side ? -1 : 1);
      }
    }
    controls.push(
      CONTROLS.indexOf(kind),
      offset,
      arms.length,
      arms.length + groups[0].length,
      arms.length + groups[0].length + groups[1].length,
    );
    arms.push(...groups[0], ...groups[1]);
  }
  return { controls, arms, rules };
}

/** Stop stations in lane metres, measured at the front bumper. No county geometry. */
export function bakeGates(g: RoadBake, source: RoadInputs['crossings']) {
  const roads = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
  const way = source.drivable.crossings.flatMap((c) => c.carriageways).find((c) => c.id === 'venetian')!;
  const gates: number[] = [];
  for (const [lane, l] of g.lanes.entries()) {
    const e = g.edges[l.edge]!;
    if (!e.deck) continue;
    const { cw, s } = e.deck;
    const start = s[l.direction === 1 ? 0 : 1],
      end = s[l.direction === 1 ? 1 : 0];
    if (cw === 'venetian') {
      for (const [i, span] of VENETIAN_SPANS.entries()) {
        if (!span.leaf) continue;
        const [a, b] = way.bridges[i]!;
        const peak = way.controls!.filter(([m]) => m >= a && m <= b).reduce((p, q) => (p[1] >= q[1] ? p : q))[0];
        const t = (peak - Math.sign(end - start) * (span.leaf + GATE_BACK) - start) / (end - start);
        if (t >= 0 && t < 1) gates.push(lane, t * e.length, span.id);
      }
      continue;
    }
    const road = roads.find((r) => r.data.id === cw);
    if (!road?.draw || road.crossing.id !== 'brickell-ave-bridge') continue;
    const bridge = road.draw;
    const z = (t: number) => {
      const p = viaductPose(road.viaduct, start + (end - start) * t);
      const offset = l.offset * Math.sign(end - start);
      return toLocal(bridge, p.x - p.dz * offset, p.z + p.dx * offset)[1];
    };
    const northbound = z(0) > z(1);
    const line = gateLines(bridge)[northbound ? 'south' : 'north'];
    const before = (t: number) => (northbound ? z(t) > line : z(t) < line);
    if (!before(0) || before(1)) continue;
    let lo = 0,
      hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (before(mid)) lo = mid;
      else hi = mid;
    }
    gates.push(lane, lo * e.length, 870759);
  }
  return gates;
}

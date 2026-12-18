import { describe, expect, it } from 'vitest';
import { gateLines, toLocal } from '../../../packages/shared/src/bridge';
import { TICK_HZ } from '../../../packages/shared/src/constants';
import { decodeCrossings, miamiCrossings } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import {
  CONTROLS,
  RoadGraph,
  RoadNetwork,
  VENETIAN_SPANS,
  controlOffset,
  junctionLight,
} from '../../../packages/shared/src/world/miami/road-network';
import { bakeRoads } from './road-graph';
import { readLocal } from './data';

const { graph: raw, bytes, index } = bakeRoads();
const decks = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
const graph = new RoadGraph(bytes, index.meta.lengths);
const roads = new RoadNetwork(graph, decks, null);
const table = roads.junctionControl;

describe('#1500 junction controls', () => {
  it('covers every junction once, preserves every OSM hint, and never stops a median link twice', () => {
    const seen = new Set<number>();
    for (let j = 0; j < graph.junctionCount; j++) {
      const a = table.at(j);
      const source = graph.junction(j);
      if (!CONTROLS.includes(a.kind) || (source.control !== 'none' && a.kind !== source.control)) throw Error(source.id);
      for (const [side, lanes] of a.groups.entries())
        for (const lane of lanes) {
          if (
            seen.has(lane) ||
            graph.laneJunction(lane) !== j ||
            graph.node(graph.lane(lane).start).junction === j ||
            table.group(lane) !== side
          )
            throw Error('Invalid approach ' + lane);
          seen.add(lane);
        }
    }
    expect(graph.data.controls.length).toBe(5 * graph.junctionCount);
    expect(seen.size).toBe(graph.data.arms.length);
    expect(new Set(raw.junctions.map((_, i) => table.at(i).kind))).toEqual(new Set(CONTROLS));
  });
  it('controls each incoming path once, including both senses on shared one-lane streets', () => {
    let approaches = 0;
    for (const [i, lane] of raw.lanes.entries()) {
      const e = raw.edges[lane.edge]!;
      const j = raw.nodes[lane.end]!.junction;
      if (e.closed || e.noCars || j < 0 || raw.nodes[lane.start]!.junction === j) continue;
      approaches++;
      if (!table.at(j).groups[table.group(i)].includes(i)) throw Error('Missing incoming lane ' + i);
    }
    expect(approaches).toBe(graph.data.arms.length);
  });
  it('keeps through priority, yields from service roads and stops all residential approaches', () => {
    const checked = new Set<string>();
    for (const [j, row] of raw.junctions.entries()) {
      if (row.control) continue;
      const { kind, groups } = table.at(j);
      for (const lanes of groups) for (const lane of lanes) {
        const e = graph.edge(graph.lane(lane).edge);
        const rule = table.kind(lane);
        if (kind === 'signal' && rule !== 'signal') throw Error('Uncontrolled signal lane ' + lane);
        if (kind !== 'signal' && e.class === 'service' && rule !== 'yield') throw Error('Missing yield ' + lane);
        if (kind === 'stop' && e.class === 'primary' && rule !== 'none') throw Error('Primary stopped ' + lane);
        if (kind === 'stop' && e.class === 'residential' && rule !== 'stop') throw Error('Missing stop ' + lane);
        if (kind === 'allWayStop' && e.class === 'residential' && rule !== kind) throw Error('Missing all-way stop ' + lane);
        checked.add(rule);
      }
    }
    expect(checked).toEqual(new Set(CONTROLS));
  });
  it.each([
    ['Brickell Avenue', 'Southeast 10th Street'],
    ['Washington Avenue', 'Española Way'],
    ['Biscayne Boulevard', 'Northeast 4th Street'],
  ] as const)('synchronizes both carriageways of %s at %s', (name, cross) => {
    const lanes: number[] = [];
    for (const [j, row] of raw.junctions.entries()) {
      const names = row.members.flatMap((i) => raw.nodes[i]!.edges.map((e) => raw.edges[e]!.name));
      if (!names.includes(name) || !names.includes(cross)) continue;
      for (const side of table.at(j).groups) for (const l of side) if (graph.edge(graph.lane(l).edge).name === name) lanes.push(l);
    }
    const headings = lanes.map((i) => roads.pose(i, 0).dz);
    expect(Math.min(...headings)).toBeLessThan(-0.5);
    expect(Math.max(...headings)).toBeGreaterThan(0.5);
    const first = graph.laneJunction(lanes[0]!);
    expect(table.at(first).offset).toBe(controlOffset(graph.junction(first).id));
    const counts = { red: 0, amber: 0, green: 0 };
    const client = new RoadNetwork(new RoadGraph(bytes.slice(), index.meta.lengths), decks, null);
    for (let tick = 0; tick < 30 * TICK_HZ; tick++) {
      const light = table.light(lanes[0]!, tick)!;
      counts[light]++;
      for (const l of lanes) if (client.junctionControl.light(l, tick) !== light) throw Error('Phase mismatch ' + l);
      if (light === 'green' && junctionLight(table.at(first).offset, 1, tick) === 'green') throw Error('Double green');
    }
    expect(counts).toEqual({ green: 12 * TICK_HZ, amber: 3 * TICK_HZ, red: 15 * TICK_HZ });
    client.dispose();
  });
  it('places a bumper stop on every Brickell approach at the physical gate', () => {
    const bridge = decks.find((r) => r.draw)!.draw!;
    const lines = gateLines(bridge);
    const counts = [0, 0];
    for (const gate of table.gates.values()) {
      if (gate.bridge !== 870759) continue;
      const p = roads.pose(gate.lane, gate.line);
      const z = toLocal(bridge, p.x, p.z)[1];
      expect(z).toBeCloseTo(z > 0 ? lines.south : lines.north, 2);
      if (z > 0) counts[0]!++;
      else counts[1]!++;
    }
    expect(counts).toEqual([3, 2]);
  });
  it('matches all twelve Venetian surveys and both approaches on only the two bascules', () => {
    const survey = readLocal<{ crossings: { name: string; id: string; movable: string | null }[] }>('crossings.json').crossings.filter(
      (c) => c.name === 'Venetian Way',
    );
    const way = decks.find((c) => c.data.id === 'venetian')!;
    expect(survey).toHaveLength(12);
    expect(VENETIAN_SPANS).toHaveLength(12);
    for (const [i, span] of VENETIAN_SPANS.entries()) {
      const [a, b] = way.data.bridges[i]!;
      expect(Number(survey[i]!.id)).toBe(span.id);
      const movable = i === 0 || i === 9;
      expect(survey[i]!.movable).toBe(movable ? 'bascule' : null);
      const directions = [];
      for (const gate of table.gates.values()) {
        const lane = graph.lane(gate.lane),
          deck = graph.edge(lane.edge).deck!;
        if (deck.cw !== 'venetian') continue;
        const [s, t] = deck.s;
        const f = gate.line / lane.length;
        const m = s + (t - s) * (lane.direction === 1 ? f : 1 - f);
        if (m < a || m > b) continue;
        expect(gate.bridge).toBe(span.id);
        directions.push(Math.sign(t - s) * lane.direction);
      }
      expect(directions.sort(), 'Bridge ' + (i + 1) + ' ' + (movable ? 'bascule' : 'fixed')).toEqual(movable ? [-1, 1] : []);
    }
  });
});

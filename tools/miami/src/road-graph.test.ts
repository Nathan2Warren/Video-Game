import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bridgeSurface, toLocal } from '../../../packages/shared/src/bridge';
import { CITY } from '../../../packages/shared/src/world/city';
import { buildLanes, turnPose } from '../../../packages/shared/src/world/lanes';
import { buildRoadGraph } from '../../../packages/shared/src/world/route';
import { ViaductIndex } from '../../../packages/shared/src/viaduct';
import { decodeCrossings, miamiCrossings } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { RoadGraph, RoadNetwork, RoadSearch } from '../../../packages/shared/src/world/miami/road-network';
import { buildMiamiRoadGraph, type Streets, type StreetTags, type RoadInputs } from '../../../packages/shared/src/world/miami/road-graph';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { tileAt, tileKey } from '../../../packages/shared/src/world/miami/grid';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_DATA_DIR, readLocal } from './data';
import { bakeRoads, pack } from './road-graph';
import { data as strips } from './streets.fixture';

const { graph: g, index, bytes } = bakeRoads();
const graph = new RoadGraph(bytes, index.meta.lengths);
const decks = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
const net = new RoadNetwork(graph, decks, shippedGround(MIAMI_DATA_DIR + '/ground'));
const streets = readLocal<Streets>('streets.json'),
  tags = readLocal<StreetTags>('street-tags.json');
const source = new Map(streets.items.map((it) => [it.id, it]));
const main = g.sizes.indexOf(Math.max(...g.sizes));
const active = (i: number) => g.lanes[i]!.component === main;
const names = (name: string) => g.edges.filter((e) => e.name === name);
describe('MI12 offline graph #1450', () => {
  it('reproduces the committed bytes and IDs even after reversing connector and item order', () => {
    expect(bytes.equals(readFileSync(MIAMI_DATA_DIR + '/road-graph.bin'))).toBe(true);
    expect(JSON.stringify(index) + '\n' === readFileSync(MIAMI_DATA_DIR + '/road-graph.json', 'utf8')).toBe(true);
    const shuffled: Streets = {
      ...streets,
      connectors: [...streets.connectors].reverse(),
      items: [...streets.items]
        .reverse()
        .map((it) => ({ ...it, connectors: it.connectors.map(([i, t]) => [streets.connectors.length - 1 - i, t]) })),
    };
    const input: RoadInputs = {
      links: readLocal('deck-links.json'),
      islands: readLocal('island-streets.json'),
      crossings: readLocal('crossings.json'),
    };
    const other = pack(buildMiamiRoadGraph(shuffled, tags, input), input.crossings);
    expect(bytes.equals(other.bytes)).toBe(true);
    expect(new Set(g.edges.map((_, i) => graph.edge(i).id)).size).toBe(g.edges.length);
    expect(new Set(g.nodes.map((n) => n.id)).size).toBe(g.nodes.length);
  }, 20000);
  it('keeps each vertex on its source, exact shared incidence and distinct wall ends', () => {
    let worst = 0,
      walls = 0;
    const expected = new Map<string, Set<string>>();
    for (const [i, e] of g.edges.entries()) {
      const it = source.get(e.street)!;
      for (const [x, z] of e.points) {
        let d = Infinity;
        for (let j = 1; j < it.points.length; j++) d = Math.min(d, segDistance(x, z, ...it.points[j - 1]!, ...it.points[j]!));
        worst = Math.max(worst, d);
      }
      for (const [k, key] of [e.a, e.b].entries()) {
        const n = g.nodes[key]!;
        const ref = it.connectors.find((c) => c[1] === e.t[k]);
        if (ref && streets.connectors[ref[0]] !== n.id) throw new Error('connector ' + e.street);
        if (!ref && !n.id.startsWith('split:') && !n.wall) throw new Error('false join ' + e.street);
        if (n.wall) {
          walls++;
          if (n.edges.length !== 1) throw new Error('wall joined');
        }
        if (!expected.has(n.id)) expected.set(n.id, new Set());
        expected.get(n.id)!.add(it.id);
        if (!n.edges.includes(i)) throw new Error('missing arm');
      }
      if (e.bridge && !e.deck && !e.closed) throw new Error('missing deck ' + e.street);
    }
    for (const j of g.junctions) {
      const members = j.members.map((i) => g.nodes[i]!);
      if (members[0]!.id !== members.map((m) => m.id).sort()[0]) throw new Error('unstable group');
      for (const m of members)
        for (const i of m.edges) if (!expected.get(m.id)?.has(g.edges[i]!.street)) throw new Error('false junction arm');
    }
    expect(worst).toBeLessThan(1);
    expect(walls).toBeGreaterThan(100);
  });
  it('keeps clipped fragments and prohibited transitions apart and exposes only returning public routes', () => {
    const rev = g.lanes.map(() => [] as number[]);
    const grouped = new Map<number, number[]>();
    for (const [i, l] of g.lanes.entries()) {
      if (!grouped.has(l.component)) grouped.set(l.component, []);
      grouped.get(l.component)!.push(i);
      if (l.sink !== !l.turns.length) throw new Error('unmarked terminal');
      const e = g.edges[l.edge]!;
      for (const j of l.turns) {
        const next = g.lanes[j]!,
          f = g.edges[next.edge]!;
        if (l.end !== next.start || f.closed || f.noCars || e.closed || e.noCars) throw new Error('illegal turn ' + i);
        if (l.edge === next.edge && g.nodes[l.end]!.edges.length !== 1) throw new Error('U-turn');
        if (next.component === l.component) rev[j]!.push(i);
      }
      if (graph.lane(i).public && !graph.through(i).length) throw new Error('trap ' + i);
    }
    // Independent forward and reverse traversal for every reported component.
    for (const [key, group] of grouped)
      for (const reverse of [false, true]) {
        const found = new Set([group[0]!]);
        for (const i of found) for (const j of reverse ? rev[i]! : g.lanes[i]!.turns) if (g.lanes[j]!.component === key) found.add(j);
        if (found.size !== group.length) throw new Error('disconnected ' + key);
      }
    for (const name of ['Washington Avenue', 'MacArthur Causeway', 'Brickell Avenue', 'Brickell Key Drive', 'Collins Avenue'])
      expect(
        names(name).some((e) => active(e.first)),
        name,
      ).toBe(true);
    for (const way of ['w206777794', 'w11143846', 'w11106415'])
      expect(g.edges.filter((e) => e.osm === way).map((e) => e.closed)).toContain(true);
    expect(g.edges.filter((e) => e.deck?.cw.startsWith('rickenbacker')).every((e) => e.closed)).toBe(true);
    expect(graph.landmarks.count).toBe(8);
  });
  it('separates private, gated and pedestrian reaches and keeps cross traffic', () => {
    for (const [name, flag] of [
      ['Fisher Island Drive', 'private'],
      ['Star Island Drive', 'gated'],
    ] as const) {
      const edges = names(name);
      expect(edges.length).toBeGreaterThan(0);
      expect(edges.every((e) => e[flag] && !graph.lane(e.first).public && !active(e.first))).toBe(true);
    }
    for (const osm of ['w425093890', 'w45126145', 'w1017291502']) {
      const rows = g.edges.filter((e) => e.osm === osm);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every((e) => e.noCars && !graph.lane(e.first).public)).toBe(true);
    }
    for (const name of ['Drexel Avenue', 'Washington Avenue', 'Meridian Avenue'])
      expect(names(name).some((e) => active(e.first))).toBe(true);
    for (const b of OCEAN_DRIVE_BLOCKS) {
      const rows = g.edges.filter((e) => e.street === b.streetId);
      expect(rows.length).toBeGreaterThan(0);
      for (const e of rows) {
        expect(e.cycleEast).toBe(b.protectedCycleSide === 'east');
        expect(e.noCars).toBe(false);
        expect(e.back > 0).toBe(b.carAccess === 'both');
        if (e.cycleEast) {
          expect(e.parking).toBe(2);
          expect(e.points[0]![1]).toBeLessThan(e.points.at(-1)![1]);
        }
      }
    }
  });
  it('audits widths, speed, direction and lane provenance without county data', () => {
    const tagWidths = new Set(Object.keys(tags.ways).filter((way) => tags.ways[way]!.width));
    // All three MI0 width ranges in this release belong to footways. Exercise
    // actual width overrides on a synthetic drivable part in the shared test.
    expect(streets.items.filter((r) => tags.widths[r.id]).map((r) => r.class)).toEqual(['footway', 'footway', 'footway']);
    for (const e of g.edges) {
      if (!['deck', 'lanes', 'class', 'osm'].includes(e.widthSrc) || !e.speed) throw new Error(e.street);
      if (tagWidths.has(e.osm) && !e.deck) expect(e.widthM).toBe(Number(tags.ways[e.osm]!.width));
      if (e.widthSrc === 'osm') expect(tagWidths.has(e.osm) || !!tags.widths[e.seg]).toBe(true);
      else if (e.widthSrc !== 'deck' && Math.abs(e.widthM - 3.3 * e.count - 2.4 * ((e.parking & 1) + (e.parking >> 1))) > 0.001)
        throw new Error('width ' + e.street);
      if (e.laneSrc === 'osm' && Number(tags.ways[e.osm]?.lanes) && e.count !== Number(tags.ways[e.osm]?.lanes))
        throw new Error('tag ' + e.osm);
      if ((!e.fwd || !e.back) && !source.get(e.street)!.oneway && !tags.denied[e.seg] && !tags.ways[e.osm]?.oneway && !e.cycleEast)
        throw new Error('oneway ' + e.street);
    }
    expect(g.edges.every((e) => !e.deck || e.widthM === decks.find((d) => d.data.id === e.deck!.cw)!.data.widthM)).toBe(true);
    expect(Object.keys(index.meta.inputs).sort()).toEqual(['crossings', 'deck-links', 'island-streets', 'street-tags', 'streets']);
    expect(tags.nodes.some((n) => n.highway === 'traffic_signals')).toBe(true);
    expect(tags.restrictions.length).toBeGreaterThan(0);
  });
  it('keeps the survey totals, flags unsourced intervals and applies all directional FHWA counts', () => {
    const survey = readLocal<{
      crossings: {
        id: string;
        beyondSea: boolean;
        intervals: {
          id: string;
          nearestDeckNavd88: number[];
          lanesBasis: 'published' | 'estimated' | 'open-osm-fallback';
          lanes: number | null;
        }[];
      }[];
    }>('crossings.json');
    const basis = { published: 0, estimated: 0, 'open-osm-fallback': 0 };
    for (const c of survey.crossings)
      for (const interval of c.intervals) {
        // 92 paired approach controls. Two extra estimated ramps have no measured pair.
        basis[interval.lanesBasis] += interval.nearestDeckNavd88.length;
        if (!interval.nearestDeckNavd88.length) {
          expect(['874543', 'star-link']).toContain(c.id);
          continue;
        }
        if (interval.id.startsWith('osm-')) {
          expect([c.id, c.beyondSea]).toEqual(['874544', true]);
          expect(g.edges.some((e) => e.osm === interval.id.split('-')[1])).toBe(false);
          continue;
        }
        const [id, span] = interval.id.split('-span-');
        const rows = g.edges.filter(
          (e) =>
            e.bridge &&
            e.street === id &&
            1 + (source.get(id)!.bridgeAt?.findIndex(([a, b]) => a <= (e.t[0] + e.t[1]) / 2 && (e.t[0] + e.t[1]) / 2 < b) ?? 0) ===
              Number(span),
        );
        expect(rows.length, interval.id).toBeGreaterThan(0);
        for (const e of rows) {
          if (c.id === 'brickell-avenue') {
            expect(interval.lanesBasis).toBe('published');
            expect(e.structural).toBe(interval.lanes);
            expect(e.laneSrc).toBe('draw');
          } else if (interval.lanesBasis === 'published') {
            expect(e.count, interval.id).toBe(interval.lanes);
            expect(e.laneSrc).toBe('fhwa');
          } else expect(['osm', 'class', 'AC4']).toContain(e.laneSrc);
        }
      }
    expect(Object.values(basis)).toEqual([64, 8, 20]);
  });
  it('splits the five Brickell Avenue lanes between the two carriageways and follows the closed leaves', () => {
    for (const [id, lanes] of [['brickell-ave-bridge', 3], ['brickell-ave-bridge-sb', 2]] as const) {
      const deck = decks.find((c) => c.data.id === id)!;
      const draw = deck.draw!;
      const rows = g.edges.filter((e) => e.bridge && e.deck?.cw === id);
      const paths = new Set<number>();
      for (const e of rows) {
        expect([e.structural, e.count, e.fwd, e.back, e.widthM]).toEqual([5, lanes, lanes, 0, deck.data.widthM]);
        for (let k = 0; k < lanes; k++) {
          const i = e.first + k;
          expect(graph.edge(graph.lane(i).edge).laneSrc).toBe('draw');
          for (let s = 0.25; s < e.length; s++) {
            const p = net.pose(i, s);
            const along = toLocal(draw, p.x, p.z)[1];
            if (along < draw.openNorth || along > draw.openSouth) continue;
            expect(p.y).toBeCloseTo(bridgeSurface([draw], p.x, p.z)!.h, 5);
            paths.add(k);
          }
        }
      }
      expect(paths.size).toBe(lanes);
    }
  });
  it('retains four structural lanes and both single playable paths through Brickell Key, including the island joins', () => {
    for (const id of ['brickell-key-in', 'brickell-key-out']) {
      const deck = decks.find((c) => c.data.id === id)!,
        surface = new ViaductIndex([deck.viaduct]);
      const rows = g.edges.filter((e) => e.deck?.cw === id);
      expect(rows.some((e) => e.bridge && e.structural === 4)).toBe(true);
      let curves = 0;
      for (const e of rows) {
        expect(e.count).toBe(1);
        expect(active(e.first), e.osm).toBe(true);
        for (let m = 0; m < e.length; m += 0.5) {
          const p = net.pose(e.first, m);
          if (!surface.surfaceAt(p.x, p.z, p.y)) throw new Error(id + ' off surface at ' + m);
        }
        for (const j of graph.through(e.first)) {
          if (g.edges[g.lanes[j]!.edge]!.deck?.cw !== id) continue;
          const t = net.turn(e.first, j);
          curves++;
          for (let k = 0; k <= 16; k++) {
            const p = turnPose(t, (k * t.length) / 16);
            if (!surface.surfaceAt(p.x, p.z)) throw new Error('off deck turn ' + id);
          }
        }
      }
      expect(curves).toBeGreaterThan(2);
    }
  });
  it('keeps the island entries on a playable deck or a drawn asphalt strip and all joins finite', () => {
    const surface = new ViaductIndex(decks.filter((c) => c.data.id.startsWith('brickell-key-')).map((c) => c.viaduct));
    const { streetStart, streetKind, streetWidth, streetXz } = strips;
    function paved(x: number, z: number) {
      if (surface.surfaceAt(x, z)) return true;
      for (let k = 0; k < streetKind.length; k++) {
        if (streetKind[k] !== 0) continue;
        for (let j = streetStart[k]! + 1; j < streetStart[k + 1]!; j++) {
          if (segDistance(x, z, streetXz[2 * j - 2]!, streetXz[2 * j - 1]!, streetXz[2 * j]!, streetXz[2 * j + 1]!) <= streetWidth[k]! / 2)
            return true;
        }
      }
      return false;
    }
    const sides = new Set<string>();
    for (const [i, l] of g.lanes.entries())
      for (const j of l.turns) {
        const t = net.turn(i, j);
        if (!(t.length > 0 && Number.isFinite(t.length))) throw new Error('invalid turn ' + i + ' to ' + j);
        const from = g.edges[l.edge]!.deck?.cw,
          to = g.edges[g.lanes[j]!.edge]!.deck?.cw;
        if (from === to || !(from ?? to)?.startsWith('brickell-key-')) continue;
        sides.add((from ?? to)!);
        for (let k = 0; k <= 16; k++) {
          const p = turnPose(t, (k * t.length) / 16);
          if (!paved(p.x, p.z)) throw new Error('uncovered entry ' + i + ' to ' + j + ' sample ' + k);
        }
      }
    expect([...sides].sort()).toEqual(['brickell-key-in', 'brickell-key-out']);
  });
  it('finds every public lane in the shared grid including lateral offsets and shifted decks', () => {
    for (let i = 0; i < graph.laneCount; i++) {
      const lane = graph.lane(i);
      if (!lane.public) continue;
      const step = graph.edge(lane.edge).deck ? 1 : 4;
      for (let s = 0; s <= lane.length; s += step) {
        const p = net.pose(i, s);
        if (!graph.nearby(p.x, p.z, 0).has(i)) throw new Error(`Lane ${i} missing from cell at ${s} m`);
      }
    }
  });
  it('reuses search pages across directions and independent simultaneous cross-bay plans', () => {
    const a = names('Washington Avenue').find((e) => active(e.first))!.first;
    const b = names('Brickell Avenue').find((e) => active(e.first))!.first;
    const first = new RoadSearch(graph), second = new RoadSearch(graph);
    expect(first.previous.length).toBe(graph.laneCount);
    expect(a in first.previous).toBe(false);
    expect(b in second.previous).toBe(false);
    function finish(plan: RoadSearch, from: number, to: number) {
      let status = plan.advance();
      for (let n = 0; n < 1000 && status === 'pending'; n++) status = plan.advance();
      expect(status).toBe('found');
      const path = [to];
      while (path.at(-1) !== from && path.length <= graph.laneCount) path.push(plan.previous[path.at(-1)!]!);
      expect(path.at(-1)).toBe(from);
      expect(plan.previous[from]).toBe(-1);
      return path;
    }
    first.begin(a, b);
    second.begin(b, a);
    const outbound = finish(first, a, b);
    const inbound = finish(second, b, a);
    first.begin(b, a);
    expect(finish(first, b, a)).toEqual(inbound);
    first.begin(a, b);
    expect(finish(first, a, b)).toEqual(outbound);
  });
  it('supports a complete 5 km cross-bay plan, local turns and tile release without changing city lanes', () => {
    const search = new RoadSearch(graph);
    const from = names('Washington Avenue').find((e) => active(e.first))!.first,
      to = names('Brickell Avenue').find((e) => active(e.first))!.first;
    search.begin(from, to);
    let rounds = 0;
    while (search.advance() === 'pending' && rounds < 1000) rounds++;
    expect(rounds).toBeLessThan(1000);
    let length = 0;
    for (let j = to; j !== from; j = search.previous[j]!) {
      if (length > 50000 || !graph.through(search.previous[j]!).includes(j)) throw new Error('broken route');
      length += graph.lane(j).length;
    }
    expect(length).toBeGreaterThan(5000);
    const p = graph.node(graph.lane(from).end),
      t = tileAt(p.x, p.z);
    net.hold(new Set([tileKey(t.tx, t.tz)]));
    net.turn(from, graph.through(from)[0]!);
    expect(net.turnTiles).toBe(1);
    net.hold(new Set());
    expect(net.turnTiles).toBe(0);
    const city = buildLanes(CITY);
    expect(buildLanes({ ...CITY, lands: [...CITY.lands.filter((l) => !l.zone), ...MIAMI_LANDS] })).toEqual(city);
    const original = buildRoadGraph(CITY.roads);
    const pos = new Set(original.nodes.map((n) => n.x + ',' + n.z));
    expect(
      g.nodes.some((n) => {
        const p = miamiToWorld(n.x, n.z);
        return pos.has(p.x + ',' + p.z);
      }),
    ).toBe(false);
  });
});

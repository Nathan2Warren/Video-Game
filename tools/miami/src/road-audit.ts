/** MI12 reproducible lane/coverage report. Does not read the county comparison. */
import { RoadGraph, RoadNetwork } from '../../../packages/shared/src/world/miami/road-network';
import { type RoadInputs, type StreetTags } from '../../../packages/shared/src/world/miami/road-graph';
import { miamiCrossings, decodeCrossings } from '../../../packages/shared/src/world/miami/crossings';
import { MIAMI_CROSSINGS_DATA } from '../../../packages/shared/src/world/miami/crossings-data';
import { ViaductIndex } from '../../../packages/shared/src/viaduct';
import { bridgeSurface } from '../../../packages/shared/src/bridge';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { shippedGround } from '../../../packages/shared/src/world/miami/shipped-ground.fixture';
import { MIAMI_DATA_DIR, readLocal } from './data';
import { bakeRoads } from './road-graph';

const { graph: g, index, bytes } = bakeRoads();
const graph = new RoadGraph(bytes, index.meta.lengths);
const decks = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
const surfaces = new Map(decks.map((c) => [c.data.id, { fixed: new ViaductIndex([c.viaduct]), draw: c.draw && [c.draw] }]));
const network = new RoadNetwork(graph, decks, shippedGround(MIAMI_DATA_DIR + '/ground'));
const tags = readLocal<StreetTags & { missing: string[] }>('street-tags.json');
const survey = readLocal<{ crossings: { id: string; intervals: { id: string; nearestDeckNavd88: number[]; lanesBasis: string }[] }[] }>(
  'crossings.json',
);
const islands = new Map(readLocal<RoadInputs['islands']>('island-streets.json').items.map((i) => [i.street, i.island]));
function counts(items: string[]) {
  const summary: Record<string, number> = {};
  for (const key of items) summary[key] = (summary[key] ?? 0) + 1;
  return summary;
}
const samples = [];

// Ticket AC7 locations in the original packet, in metres relative to Ocean Drive and Fifth.
for (const [name, x, z] of [
  ['Collins Avenue', 18.01, -655.31],
  ['Washington Avenue', 7, -1360],
  ['Alton Road', -876, 30],
  ['Brickell Avenue', -5931, 1196],
  ['Biscayne Boulevard', -5630, -355],
  ['Biscayne Boulevard', -5678, -352],
] as const) {
  const rows = g.edges
    .filter((e) => e.name === name)
    .map((e) => ({ e, d: Math.min(...e.points.slice(1).map(([u, v], i) => segDistance(x, z, ...e.points[i]!, u, v))) }))
    .sort((a, b) => a.d - b.d);
  for (const { e, d } of rows.filter((r) => r.d <= rows[0]!.d + 20)) {
    samples.push({
      name,
      d: +d.toFixed(1),
      osm: e.osm,
      tag: tags.ways[e.osm]?.lanes,
      lanes: [e.fwd, e.back, e.centre],
      source: e.laneSrc,
      width: e.widthM,
      dir: Math.sign(e.points.at(-1)![1] - e.points[0]![1]),
    });
  }
}
const mac = g.edges
  .filter((e) => e.deck?.cw.startsWith('macarthur') && e.bridge)
  .map((e) => [e.deck!.cw, e.osm, e.count, e.laneSrc, e.structural, tags.ways[e.osm]?.lanes]);
const components = new Map<number, Set<string>>();
let publicLanes = 0,
  deckSamples = 0,
  leafSamples = 0,
  off = 0,
  maxDelta = 0,
  returnTurns = 0;
const offDeck = new Set<string>();
for (const [i, l] of g.lanes.entries()) {
  const e = g.edges[l.edge]!,
    view = graph.lane(i);
  if (view.public) publicLanes++;
  if (g.sizes[l.component]! > 1) {
    if (!components.has(l.component)) components.set(l.component, new Set());
    components.get(l.component)!.add(islands.get(e.street) ?? (e.points[0]![0] > -1300 ? 'Beach' : 'Mainland'));
  }
  if (!e.deck || e.closed) continue;
  const surface = surfaces.get(e.deck.cw)!;
  for (let s = 0.25; s < e.length; s += 1) {
    const p = network.pose(i, s);
    const fixed = surface.fixed.surfaceAt(p.x, p.z, p.y);
    const draw = surface.draw && bridgeSurface(surface.draw, p.x, p.z);
    const hit = draw && (!fixed || draw.h > fixed.h) ? draw : fixed;
    if (draw && !fixed) leafSamples++;
    deckSamples++;
    if (!hit) {
      off++;
      offDeck.add(e.deck.cw + '/' + e.osm);
    } else maxDelta = Math.max(maxDelta, Math.abs(p.y - hit.h));
  }
  returnTurns += graph.through(i).length;
}

// Count each group in its view tile, including graph coverage outside the current district build.
const owners = new Map<string, string>();
for (const district of readLocal<{ districts: { chunk: string; viewTiles: number[][] }[] }>('tiles/index.json').districts)
  for (const tile of district.viewTiles) owners.set(tile.join(','), district.chunk);
const byDistrict: Record<string, string[]> = {};
const defaults: string[] = [];
for (let i = 0; i < graph.junctionCount; i++) {
  const { tile, id, control } = graph.junction(i);
  const { kind, offset } = network.junctionControl.at(i);
  const district = owners.get([tile.tx, tile.tz].join(',')) ?? 'outside';
  const source = control === 'none' ? 'default' : 'osm';
  (byDistrict[district] ??= []).push(source + '/' + kind);
  if (source === 'default') defaults.push([id, district, kind, offset].join(' '));
}
console.log(
  JSON.stringify(
    {
      sha256: index.meta.sha256,
      inputs: index.meta.inputs,
      bytes: bytes.length,
      streets: new Set(g.edges.filter((e) => e.kind !== 10).map((e) => e.street)).size,
      nodes: graph.nodeCount,
      edges: graph.edgeCount,
      junctions: graph.junctionCount,
      lanes: graph.laneCount,
      turns: graph.data.turns.length,
      controls: counts(g.junctions.map((_, i) => graph.junction(i).control)),
      junctionsByDistrict: Object.fromEntries(Object.entries(byDistrict).map(([k, rows]) => [k, counts(rows)])),
      defaults,
      osmWays: Object.keys(tags.ways).length,
      missingWays: tags.missing.length,
      via: tags.restrictions.length,
      laneSources: counts(g.edges.map((e) => e.laneSrc)),
      widthSources: counts(g.edges.map((e) => e.widthSrc)),
      closed: g.edges.filter((e) => e.closed).length,
      noCars: g.edges.filter((e) => e.noCars).length,
      private: g.edges.filter((e) => e.private).length,
      gated: g.edges.filter((e) => e.gated).length,
      publicLanes,
      sinks: g.lanes.filter((l) => l.sink).length,
      wall: g.nodes.filter((n) => n.wall).length,
      singletons: g.sizes.filter((n) => n === 1).length,
      connected: components.size,
      largest: [...components]
        .sort(([a], [b]) => g.sizes[b]! - g.sizes[a]!)
        .slice(0, 14)
        .map(([k, v]) => [g.sizes[k], [...v]]),
      deckSamples,
      leafSamples,
      off,
      offDeck: [...offDeck],
      maxDelta,
      returnTurns,
      samples,
      mac,
      bridgeRows: counts(survey.crossings.flatMap((c) => c.intervals.flatMap((r) => r.nearestDeckNavd88.map(() => r.lanesBasis)))),
      bridgeFallbacks: survey.crossings.flatMap((c) =>
        c.intervals.filter((r) => r.lanesBasis !== 'published').map((r) => [c.id, r.id, r.lanesBasis, r.nearestDeckNavd88.length]),
      ),
      deckCoverage: counts(g.edges.filter((e) => e.bridge).map((e) => e.deck?.cw ?? 'closed-no-deck')),
      fallback: [...new Set(g.edges.filter((e) => e.laneSrc === 'class').map((e) => e.street))].sort(),
    },
    null,
    2,
  ),
);

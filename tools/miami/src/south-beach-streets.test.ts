import { describe, expect, it } from 'vitest';
import { miamiToLocal, miamiToWorld, MIAMI_SEA } from '../../../packages/shared/src/world/miami/frame';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { segDistance } from '../../../packages/shared/src/world/miami/street-lights';
import { crossings } from './beach-sections';
import { type Pt, readLocal, readPlaced } from './data';
import { data, decks, items, measure, meta, motor, type Road, wallAt } from './streets.fixture';

// The ticket's inventory uses the mean of the vertices in packet-local metres.
// Retain the whole way, including its portion on any canal or causeway deck.
function inArea({ points }: Road) {
  const mean = (k: 0 | 1) => points.reduce((sum, p) => sum + p[k], 0) / points.length;
  const { x, z } = miamiToLocal(mean(0), mean(1));
  return x >= -1100 && x <= 600 && z >= -2250 && z <= 900;
}
const beach = motor.filter(inArea);
const ends = [0, -1] as const;
const northCut = (r: Road, i: number) => r.clipped && r.points.at(i)![1] === MIAMI_SEA.north;
const turns: Pt[] = [];
for (let i = 0; i < data.apronXz.length; i += 2) {
  const x = data.apronXz[i]!, z = data.apronXz[i + 1]!;
  if (miamiToLocal(x, z).x > -1100) turns.push([x, z]);
}
function turnAt(r: Road, i: number) {
  const { length, at } = measure(r);
  for (let m = 0; m <= Math.min(50, length); m++) {
    const [x, z] = at(i ? 1 - m / length : m / length);
    const turn = turns.find(([u, v]) => Math.hypot(u - x, v - z) < 0.08);
    if (turn) return turn;
  }
  throw new Error('No paved turn on ' + r.osm);
}

describe('South Beach surface streets (#1220)', () => {
  it('reaches every public way from Ocean Drive and back without driving against traffic', () => {
    expect(beach).toHaveLength(1114);
    const out = new Map<string, string[]>(), back = new Map<string, string[]>();
    const edge = (a: string, b: string) => {
      if (!out.has(a)) out.set(a, []);
      if (!back.has(b)) back.set(b, []);
      out.get(a)!.push(b);
      back.get(b)!.push(a);
    };
    // Clipped Overture segments inherit connectors outside the playable cut.
    // Two ends sharing one there are not necessarily joined on the ground.
    const nodes = (r: Road) => r.connectors.map(([n, t]) =>
      (t === 0 || t === 1) && northCut(r, -t) ? r.id + ':' + t : String(n));
    for (const r of motor) {
      if ((r.level || r.bridge) && !decks.has(r.id)) continue;
      const keys = nodes(r);
      for (let i = 1; i < keys.length; i++) {
        const lo = r.connectors[i - 1]![1], hi = r.connectors[i]![1];
        if (r.tunnel && (!r.tunnelAt || r.tunnelAt.some(([u, v]) => u < hi && v > lo))) continue;
        const a = keys[i - 1]!, b = keys[i]!;
        if (r.oneway !== 'backward') edge(a, b);
        if (r.oneway !== 'forward') edge(b, a);
      }
    }
    for (const name of ['Alton Road', 'Washington Avenue']) {
      const pair = beach.filter(r => r.name === name && r.clipped);
      const up = pair.find(r => northCut(r, -1))!, down = pair.find(r => northCut(r, 0))!;
      const [x, z] = turnAt(up, -1), [u, v] = turnAt(down, 0);
      // The three overlapping 4 m radius pads must join both carriageways.
      expect(turns.some(([p, q]) => Math.max(Math.hypot(x - p, z - q), Math.hypot(u - p, v - q)) < 7)).toBe(true);
      expect(up.oneway).toBe('forward');
      expect(down.oneway).toBe('forward');
      edge(nodes(up).at(-1)!, nodes(down)[0]!);
    }
    const start = nodes(beach.find(r => r.id === OCEAN_DRIVE_BLOCKS[0].streetId)!)[0]!;
    function reachable(graph: Map<string, string[]>) {
      const seen = new Set([start]);
      for (const n of seen) for (const k of graph.get(n) ?? []) seen.add(k);
      return seen;
    }
    const from = reachable(out), to = reachable(back);
    const exceptions = beach.filter(r => nodes(r).some(k => !from.has(k) || !to.has(k)));
    expect(exceptions.filter(r => r.class !== 'service').map(r => r.osm)).toEqual([]);
    const access = { inbound: [], outbound: [], separate: [], below: [] } as Record<string, string[]>;
    for (const r of exceptions) {
      const enters = nodes(r).every(k => from.has(k)), leaves = nodes(r).every(k => to.has(k));
      const kind = r.level || r.tunnel ? 'below' : enters ? 'inbound' : leaves ? 'outbound' : 'separate';
      access[kind]!.push(r.osm);
    }
    for (const list of Object.values(access)) list.sort();
    expect(access).toEqual({
      inbound: ['w117915472', 'w1499810709', 'w564824292', 'w586107995', 'w612306507', 'w763515812', 'w764471585', 'w810283536'],
      outbound: ['w1202535434', 'w1206861926', 'w1337867926', 'w564824298', 'w565575688', 'w586107986', 'w587787079', 'w913189591', 'w913189592'],
      separate: ['w117915452', 'w117915473', 'w565576206', 'w565576206'],
      below: ['w117915445', 'w1193595611', 'w564841328', 'w647382251', 'w738255401', 'w772370669', 'w775875363', 'w788736227', 'w810363442', 'w856346924'],
    });
  });

  it('accounts for both ends of every way, including service lots and the northern map cut', () => {
    const arms = new Map<number, number>();
    for (const r of motor) for (const [n, t] of r.connectors) arms.set(n, (arms.get(n) ?? 0) + (t === 0 || t === 1 ? 1 : 2));
    const counts = { junction: 0, clipped: 0, dead: 0, service: 0 };
    const obstacles = [
      ...readLocal<{ lamps: Pt[] }>('street-lights.json').lamps,
      ...readLocal<{ trees: number[][] }>('street-trees.json').trees.filter(row => row.at(-1)),
      ...readLocal<{ items: Pt[] }>('street-furniture-poses.json').items,
    ];
    expect(turns).toHaveLength(31);
    for (const [x, z] of turns) {
      const p = miamiToLocal(x, z);
      const obstacle = obstacles.find(([u, v]) => Math.hypot(p.x - u!, p.z - v!) < 4.5);
      expect(obstacle, 'turn at ' + [p.x, p.z]).toBeUndefined();
      expect(wallAt(x, z, 3.9)).toBeUndefined();
      expect(z - 4).toBeGreaterThan(MIAMI_SEA.north);
    }
    for (const r of beach) for (const i of ends) {
      const [n, t] = r.connectors.at(i)!;
      expect(t).toBe(i ? 1 : 0);
      if (northCut(r, i)) {
        turnAt(r, i);
        counts.clipped++;
      } else if (arms.get(n)! > 1) counts.junction++;
      else if (r.class !== 'service') {
        expect(r.oneway, r.osm).toBeUndefined();
        turnAt(r, i);
        counts.dead++;
      } else {
        // Back out from a door or a narrow stub to a clear multi-point turn
        // on that same drive or the apron where it meets the through street.
        const { at, length } = measure(r);
        let clear = false;
        for (let m = 0; m <= Math.ceil(length) && !clear; m++) {
          const f = Math.min(1, m / length);
          const [x, z] = at(i ? 1 - f : f);
          clear = !wallAt(x, z, 3.6);
        }
        if (!clear) {
          // These two OSM service spurs end inside the garages at 1111
          // Lincoln and Ten30. Turning space is outside, on the linked aisle.
          const aisle = new Map([['w587787079', 'w589992206'], ['w565491758', 'w560720623']]).get(r.osm);
          expect(aisle, r.osm).toBeDefined();
          expect(wallAt(...r.points.at(i)!, 0)).toBeDefined();
          const link = beach.find(b => b.osm === aisle)!;
          const node = r.connectors.at(i ? 0 : -1)![0];
          const join = link.connectors.find(([id]) => id === node)![1];
          const drive = measure(link);
          for (let m = -20; m <= 20 && !clear; m++) {
            const f = join + m / drive.length;
            if (f >= 0 && f <= 1) clear = !wallAt(...drive.at(f), 3.6);
          }
        }
        expect(clear, r.osm).toBe(true);
        counts.service++;
      }
    }
    expect(counts).toEqual({ junction: 1986, clipped: 20, dead: 9, service: 213 });
  });

  it('keeps junctions at the shared connector, including ways shortened by the map cut', () => {
    const links = new Map<number, { point: Pt; clipped?: Pt[] }[]>();
    for (const r of beach) {
      const { at } = measure(r);
      for (const [id, t] of r.connectors) {
        if ((t === 0 || t === 1) && northCut(r, -t)) continue;
        if (!links.has(id)) links.set(id, []);
        // On the clipped approaches, interior fractions still refer to the
        // original length. Locate the join on the surviving polyline.
        const point = at(t);
        links.get(id)!.push(r.clipped && t > 0 && t < 1 ? { point, clipped: r.points } : { point });
      }
    }
    let pairs = 0;
    for (const [id, arms] of links) {
      for (const [i, a] of arms.entries()) for (const b of arms.slice(i + 1)) {
        const line = a.clipped ?? b.clipped;
        const point = a.clipped ? b.point : a.point;
        const gap = line
          ? Math.min(...line.slice(1).map((p, j) => segDistance(...point, ...line[j]!, ...p)))
          : Math.hypot(a.point[0] - b.point[0], a.point[1] - b.point[1]);
        // Allow another 8 cm of quantisation per built ribbon.
        expect(gap, String(id)).toBeLessThan(0.34);
        pairs++;
      }
    }
    expect(pairs).toBe(2474);
  });

  it('tracks the source in order, matching pavement, clearances and sidewalk widths', () => {
    const { streetXz: xz, streetStart, streetWidth, streetKind, sidewalk } = data;
    const furniture = readLocal<{
      sections: { streetIds: string[]; sidewalkWidthM: Pt | null }[];
      classDefaults: Record<string, { sidewalkWidthM: Pt | null }>;
    }>('street-furniture.json');
    const byStart = new Map<number, number[]>();
    for (let i = 0; i < streetKind.length; i++) {
      const x = Math.floor(xz[2 * streetStart[i]!]!);
      if (!byStart.has(x)) byStart.set(x, []);
      byStart.get(x)!.push(i);
    }
    const { widths } = readLocal<{ widths: Record<string, [number, number, number][]> }>('road-graph.json');
    const malls = items.filter(r => ['w425093890', 'w45126145', 'w1017291502'].includes(r.osm));
    expect(malls.map(r => r.class).sort()).toEqual(['footway', 'footway', 'pedestrian']);
    expect(items.filter(r => inArea(r) && r.class === 'footway')).toHaveLength(1144);
    for (const r of [...beach, ...malls]) {
      if (r.level || r.tunnel && !r.tunnelAt) {
        expect(r.class).toBe('service');
        continue;
      }
      const paved = malls.includes(r);
      if (paved) expect(motor).not.toContain(r);
      if (r.bridge) expect(decks.has(r.id), r.osm).toBe(true);
      const width = meta.classDefaultsM[r.link ? '*_link' : r.class]!;
      expect(r.widthM, r.osm).toBe(r.oneway ? width.oneWay : width.twoWay);
      const { length, at } = measure(r);
      if (!paved && r.class !== 'service') {
        for (let m = 0; m <= Math.ceil(length); m++) {
          const hit = wallAt(...at(Math.min(1, m / length)), 1.2);
          if (hit) throw new Error(r.osm + ' blocked by ' + hit);
        }
      }
      // Bridges are provided by MI4. Underground service links have no
      // surface ribbon. Check each remaining piece, including both landings.
      const cuts = [...(r.bridgeAt ?? []), ...(r.tunnelAt ?? []), [1, 1] as Pt];
      let start = 0;
      for (const [lo, hi] of cuts) {
        const from = start;
        start = hi;
        if ((lo - from) * length < 1) continue;
        const bands = paved ? [[0, 1, r.widthM] as [number, number, number]] : widths[r.id]!;
        for (const [a0, b0, widthM] of bands) {
          const begin = Math.max(from, a0), end = Math.min(lo, b0);
          if ((end - begin) * length < 1) continue;
          const first = at(begin), last = at(end);
          const nearby = [-1, 0, 1].flatMap(dx => byStart.get(Math.floor(first[0]) + dx) ?? []);
          const match = nearby.find((i) => {
            if (streetKind[i] !== Number(paved) || Math.abs(streetWidth[i]! - widthM) > 0.051) return false;
            const a = streetStart[i]!, b = streetStart[i + 1]! - 1;
            const near = (j: number, p: Pt) => Math.hypot(xz[2 * j]! - p[0], xz[2 * j + 1]! - p[1]) < 0.08;
            if (!near(a, first) || !near(b, last)) return false;
            for (let j = a; j <= b; j++) {
              if (!r.points.some((p, k) => k && segDistance(xz[2 * j]!, xz[2 * j + 1]!, ...r.points[k - 1]!, ...p) < 0.08)) return false;
            }
            if (begin === 0 && end === 1) return r.points.length === b - a + 1 && r.points.every((p, k) => near(a + k, p));
            return true;
          });
          expect(match, r.osm).toBeDefined();
          const walk = sidewalk[match!]!;
          if (paved) continue;
          if (OCEAN_DRIVE_BLOCKS.some(b => b.streetId === r.id)) {
            expect(walk & 128, r.osm).toBe(128);
          } else {
            const section = r.name === 'Ocean Drive' ? null : furniture.sections.find(s => s.streetIds.includes(r.id));
            const range = section?.sidewalkWidthM ?? furniture.classDefaults[r.class]!.sidewalkWidthM;
            expect(Math.abs(walk - (range ? (range[0] + range[1]) * 5 : 0)), r.osm).toBeLessThanOrEqual(0.50001);
          }
        }
      }
    }
  });

  it('keeps Flamingo inland and follows the actual street and park at each coastal section', () => {
    const parks = readPlaced<{ items: { name?: string; osm: string; outline: Pt[] }[] }>('landuse.json').items;
    const flamingo = parks.find(p => p.name === 'Flamingo Park')!;
    const washington = beach.filter(r => r.name === 'Washington Avenue');
    for (const [x, z] of flamingo.outline) {
      const avenues = washington.flatMap(r => crossings(r.points, z));
      expect(avenues.length).toBeGreaterThan(0);
      expect(x).toBeLessThan(Math.min(...avenues));
    }
    const lawn = parks.find(p => p.name === 'Lummus Park' && p.osm === 'w76677464')!;
    const buildings = readPlaced<{ items: { outline: Pt[] }[] }>('buildings.json').items;
    for (const localZ of [-39.54, -594.19, -1702.59]) {
      const z = miamiToWorld(0, localZ).z;
      const east = (name: string) => Math.max(...items.filter(r => r.name === name).flatMap(r => crossings(r.points, z)));
      // The third control is past the end of both Ocean Drive and Lummus.
      // #1218 continues the same transects from the walk to dune, sand and sea.
      const north = localZ < -1500;
      const drive = east(north ? 'Collins Avenue' : 'Ocean Drive');
      const path = east(north ? 'South Beach Boardwalk' : 'Lummus Park Boardwalk');
      const frontage = Math.max(...buildings.flatMap(b => crossings(b.outline, z, true)).filter(x => x < drive));
      const verge = drive - (north ? 6.6 : 4.9);
      expect(frontage).toBeGreaterThan(drive - 60);
      expect(frontage).toBeLessThan(verge);
      expect(drive).toBeLessThan(path);
      expect(Number.isFinite(path)).toBe(true);
      const grass = crossings(lawn.outline, z, true);
      if (north) expect(grass).toEqual([]);
      else {
        expect(grass[0]).toBeGreaterThan(drive);
        expect(grass[0]).toBeLessThan(path);
        expect(grass.at(-1)).toBeGreaterThan(path);
      }
    }
  });
});

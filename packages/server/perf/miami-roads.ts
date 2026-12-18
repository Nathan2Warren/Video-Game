/** PERF_LAYOUT=roads pnpm --filter @game/server perf:miami (after assets).
 * Isolate AI setup from physics/mesh fill. Exercise the same per-process table and
 * zone view, including an actual resident Lane[] consumer without spawning NPCs. */
import { performance } from 'node:perf_hooks';
import { CITY_WITH_BASE, createRng, miamiToWorld, type Lane } from '@game/shared';
import { RoadNetwork, RoadSearch } from '@game/shared/miami-roads';
import { miamiCrossings, decodeCrossings } from '@game/shared/miami-crossings-code';
import { MIAMI_CROSSINGS_DATA } from '@game/shared/miami-crossings';
import { tilesWithin } from '@game/shared/miami-tables';
import { MiamiTables } from '../src/miami-tables';
import { Traffic } from '../src/traffic';
import { Pursuit } from '../src/pursuit';
import { Room } from '../src/room';

function mem() {
  global.gc!();
  global.gc!();
  const m = process.memoryUsage();
  return { heap: m.heapUsed, buffers: m.arrayBuffers, rss: m.rss };
}
const stats = (v: number[]) => {
  v.sort((a, b) => a - b);
  return { count: v.length, mean: v.reduce((a, b) => a + b, 0) / v.length, p99: v[Math.floor(v.length * 0.99)]!, worst: v.at(-1)! };
};

function residentLanes(net: RoadNetwork, ids: number[]): Lane[] {
  const index = new Map(ids.map((id, i) => [id, i]));
  return ids.map((id, i) => {
    const l = net.graph.lane(id),
      [start, end] = net.limits(id),
      a = net.pose(id, start),
      b = net.pose(id, end);
    return {
      id: i,
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      ya: a.y,
      yb: b.y,
      dx: a.dx,
      dz: a.dz,
      yaw: a.yaw,
      length: end - start,
      junction: net.graph.node(l.end).junction,
      entry: false,
      group: Math.abs(a.dx) > 0.7 ? 1 : 0,
      speed: l.speedKmh / 3.6,
      turns: Array.from(net.graph.through(id))
        .filter((j) => index.has(j))
        .map((j) => ({ ...net.turn(id, j), to: index.get(j)! })),
    };
  });
}

export async function roadBench(dir: string) {
  const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: true });
  const tables = new MiamiTables(dir);
  const crossings = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
  const pos = miamiToWorld(0, -1359),
    keys = new Set(tilesWithin(pos.x, pos.z, 600));
  const cold = mem();
  await tables.load('miami/roads'); // Compressed MIAT bytes are shared across wakes.
  const cached = mem();
  let sleep = cached;
  const setup: number[] = [],
    slices: number[] = [],
    totals: number[] = [],
    rounds: number[] = [];
  async function run(warm: boolean) {
    const begin = performance.now();
    const graph = await tables.holdRoads(room);
    const inflateMs = performance.now() - begin;
    for (let i = 0; i < (warm ? 1 : 200); i++) {
      const owner = {};
      const t = performance.now();
      const ready = tables.holdRoads(owner);
      setup.push(performance.now() - t);
      const g = await ready;
      const make = performance.now();
      const view = new RoadNetwork(g, crossings, tables.groundField);
      view.hold(keys);
      const planner = new RoadSearch(g);
      setup[i]! += performance.now() - make;
      if (planner.previous.length !== g.laneCount) throw new Error('Planner capacity');
      view.dispose();
      tables.releaseRoads(owner);
      // One wake per simulated tick. Let released planners and the libuv
      // inflate callback retire between samples, as on the room loop.
      await new Promise((resolve) => setTimeout(resolve, 1000 / 30));
    }
    const net = new RoadNetwork(graph, crossings, tables.groundField);
    net.hold(keys);
    const local = [...graph.nearby(pos.x, pos.z, 160)].filter((i) => graph.lane(i).public);
    const lanes = residentLanes(net, local);
    const traffic = new Traffic(room.sim, new Map(), 1, 0, undefined, 0, { lanes, ids: [0x8000, 0x9000] });
    const pursuit = new Pursuit(room.sim, room.police, lanes);
    // The inflate callback still owns its temporary zlib chunks until we yield.
    // Report that peak separately from the live graph retained on the next tick.
    const callbackBuffers = process.memoryUsage().arrayBuffers;
    await new Promise((resolve) => setImmediate(resolve));
    const awake = mem();
    const laneBytes = awake.buffers - sleep.buffers + awake.heap - sleep.heap - graph.landmarks.bytes;
    if (!warm)
      console.log({
        cold,
        cached,
        sleep,
        awake,
        callbackBuffers,
        inflateMs,
        lanes: graph.laneCount,
        landmarks: graph.landmarks.bytes,
        laneBytes,
        local: lanes.length,
        traffic: traffic.lanes.length,
        pursuit: pursuit.isCruiser(-1),
        curves: net.turnTiles,
      });
    if (!lanes.length || (!warm && laneBytes > 10_000_000)) throw new Error('Miami lane budget');
    const main = graph.data.sizes.indexOf(Math.max(...graph.data.sizes));
    const points: { i: number; x: number; z: number }[] = [];
    for (let i = 0; i < graph.laneCount; i++) if (graph.lane(i).component === main) points.push({ i, ...net.pose(i, 0) });
    const search = new RoadSearch(graph),
      rng = createRng(1450);
    const pick = () => points[Math.floor(rng.next() * points.length)]!;
    for (let q = 0; q < (warm ? 20 : 400); q++) {
      let a = pick(),
        b = pick(),
        tries = 0;
      while (Math.abs(Math.hypot(a.x - b.x, a.z - b.z) - 5000) > 350) {
        a = pick();
        b = pick();
        if (++tries > 10000) throw new Error('No 5 km public plan');
      }
      const t = performance.now();
      search.begin(a.i, b.i);
      let n = 0;
      for (;;) {
        const start = performance.now(),
          status = search.advance();
        slices.push(performance.now() - start);
        n++;
        if (status === 'found') break;
        if (status === 'unreachable' || n > 1000) throw new Error('Broken public component');
      }
      totals.push(performance.now() - t);
      rounds.push(n);
    }
    traffic.dispose();
    net.dispose();
    tables.releaseRoads(room);
  }
  // Prime constructor code and the file cache before attributing persistent bytes to a room.
  await run(true);
  await new Promise((resolve) => setImmediate(resolve));
  setup.length = slices.length = totals.length = rounds.length = 0;
  sleep = mem();
  await run(false);
  await new Promise((resolve) => setImmediate(resolve));
  const after = mem();
  console.log({
    after,
    retainedHeap: after.heap - sleep.heap,
    retainedBuffers: after.buffers - sleep.buffers,
    setupMs: stats(setup),
    sliceMs: stats(slices),
    wholeMs: stats(totals),
    rounds: stats(rounds),
  });
  room.dispose();
  if (stats(setup).worst >= 1 || stats(slices).p99 >= 0.5) throw new Error('Road setup or search over budget');
  if (after.buffers - sleep.buffers > 500000 || after.heap - sleep.heap > 500000) throw new Error('Road heap not released');
}

import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Buttons, FERRY_DOCKS, FERRY_FADE_TICKS, TICK_HZ, PropKind, createVehicle, VEHICLE_HEALTH, boatSpec, SPEEDBOAT, seabedY, SWIM_REST_Y, MoveMode, VehicleModel, WATER_LEVEL, initPhysics, miamiGroundY, miamiToWorld, resolvePlace, TICK_DT, tileAt, tileKey, tileOf, MIAMI_TILE } from '@game/shared';
import { shippedGround } from '../../shared/src/world/miami/shipped-ground.fixture';
import { BAYWALK, PEPPER } from '@game/shared/miami-bayfront';
import { buildMiamiTables } from '../../../tools/assets/src/miami/build';
import { readMiamiFurniture, readMiamiLamps, placeLincolnPosts } from '@game/shared/miami-tables';
import { beachFurniture, beachLamps } from '@game/shared/miami-furniture-physics';
import { MiamiTables, miamiTablesDir, inflate } from './miami-tables';
import { drives, driveStreet } from './miami-drive.fixture';
import { Room } from './room';
import { RETURN_SECONDS } from './marina';
import { DECK_TOP, harbourLayout, MIAMARINA_IDS } from '@game/shared/miami-crossings-code';
import { startGameServer } from './game-server';
import { oceanRoute } from './ocean-route.fixture';

/** #1551: the server reads Miami's tables from its own built files, once a process, only when a zone wakes. */
const repo = resolve(import.meta.dirname, '../../..');
const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0 } as const;
let staticDir = '';
let assets = '';

beforeAll(async () => {
  await initPhysics();
  // A production-shaped static dir: the client's dist with the built assets under game-assets/.
  staticDir = mkdtempSync(join(tmpdir(), 'miami-static-'));
  assets = join(staticDir, 'game-assets');
  mkdirSync(assets);
  const miami = buildMiamiTables(repo, assets, {}, () => {});
  writeFileSync(join(assets, 'manifest.json'), JSON.stringify({ version: 1, models: {}, miami }));
});
afterAll(() => rmSync(staticDir, { recursive: true, force: true }));

describe('Miami data tables on the server (#1551)', () => {
  it('lands all eight ferries together on the built terrain with someone waiting at each place link', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables });
    try {
      const groups = new Map<string, number[]>();
      for (const dock of FERRY_DOCKS) {
        await room.prepareStart(dock.place);
        const start = room.startAt(dock.place)!;
        expect(start, dock.place).toMatchObject({ ...dock.arrival, sea: false });
        const x = dock.boarding[0].x;
        const z = dock.arrival.z;
        const bed = seabedY(room.sim.physics.lands, x, z);
        if (dock.zone) expect(bed, dock.place).toBe(tables.groundField.bathymetry!.bedY(x, z));
        expect(WATER_LEVEL - bed, dock.place).toBeGreaterThanOrEqual(2);
        groups.set(dock.id, [room.addPlayer(start).id]);
      }
      expect(tables.groundField.tiles.size).toBeGreaterThan(0);
      for (const dock of FERRY_DOCKS) for (const spot of dock.boarding) {
        const { id } = room.addPlayer({ x: spot.x, z: spot.z, yaw: dock.arrival.yaw, y: 0, exact: true, sea: false });
        groups.get(spot.to)!.push(id);
        room.receiveInputs(id, [{ seq: 1, buttons: Buttons.Use, yaw: dock.arrival.yaw, moveX: 0, moveZ: 0 }]);
      }
      room.step();
      for (const ids of groups.values()) {
        expect(ids).toHaveLength(3);
        expect(ids.map((id) => room.ferries.riding(id))).toEqual([false, true, true]);
      }
      for (const ticks of [FERRY_FADE_TICKS, 5 * TICK_HZ]) {
        for (let t = 0; t < ticks; t++) room.step();
        expect(room.ferries.active).toBe(false);
        for (const dock of FERRY_DOCKS) {
          const people = groups.get(dock.id)!.map((id) => room.state(id)!);
          expect(people[0]).toMatchObject({ x: dock.arrival.x, z: dock.arrival.z });
          for (const [i, p] of people.entries()) {
            expect(p.mode ?? MoveMode.Walk, dock.place).toBe(MoveMode.Walk);
            expect(p.y, dock.place).toBeCloseTo(0, 2);
            expect(Math.hypot(p.x - dock.arrival.x, p.z - dock.arrival.z)).toBeLessThanOrEqual(3);
            for (const q of people.slice(0, i)) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(1);
          }
        }
      }
    } finally {
      room.dispose();
    }
  });

  it.each(drives)('drives a player along $name end to end (#1221, #1233)', async ({ ids, metres }) => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      await room.miami.ready();
      await driveStreet(room, ids, metres);
    } finally {
      room.dispose();
    }
  }, 120_000);

  it('matches the South Beach client rows and drives through Ocean Drive props, denting the car once at a lamp', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables });
    const sim = room.sim;
    try {
      await room.prepareStart('ocean-drive');
      const lights = placeLincolnPosts(await readMiamiLamps(await tables.load('miami/south-beach-lamps'), inflate));
      const furniture = await readMiamiFurniture(await tables.load('miami/south-beach-furniture'), inflate);
      expect([...sim.props.streetLights!.values()]).toEqual([...beachLamps(lights, 'south-beach').props.values()]);
      expect([...sim.props.streetFurniture!.values()]).toEqual([...beachFurniture(furniture, 'south-beach').props.values()]);
      const targets = [
        [PropKind.StreetLight, 70.13, -335.08, 1.381],
        [PropKind.Bin, 74.29, -336.34, 1.381],
        [PropKind.Bench, 75.72, -343.55, 1.381],
        // Follow the kerb through two tables. A perpendicular approach
        // here would also hit the hotel immediately behind the chairs.
        [PropKind.ParasolTable, 55.75, -307.63, -0.189],
      ] as const;
      for (const [kind, x, z, facing] of targets) {
        const at = miamiToWorld(x, z);
        const list = kind === PropKind.StreetLight ? sim.props.streetLights! : sim.props.streetFurniture!;
        const target = [...list.values()].find((p) => p.kind === kind && Math.hypot(p.x - at.x, p.z - at.z) < 0.02)!;
        expect(target).toBeDefined();
        room.miami.wakeFor(at.x, at.z);
        const dx = Math.sin(facing), dz = Math.cos(facing);
        const run = () => {
          const car = createVehicle(999, at.x - dx * 4, at.z - dz * 4, facing + Math.PI);
          car.speed = 15;
          sim.setVehicle(car);
          const v = sim.vehicles.get(car.id)!;
          for (let i = 0; i < 13; i++) sim.driveAI(v, { throttle: 0, steer: 0 }, TICK_DT);
          sim.removeVehicle(car.id);
          return v;
        };
        const car = run();
        expect(sim.props.isStanding(target.id), 'missed kind ' + kind).toBe(false);
        expect((car.x - at.x) * dx + (car.z - at.z) * dz, 'blocked at ' + kind).toBeGreaterThan(0);
        expect(car.speed).toBeGreaterThan(8);
        if (kind === PropKind.StreetLight) {
          expect(car.health).toBeLessThan(VEHICLE_HEALTH);
          expect(car.health).toBeGreaterThan(VEHICLE_HEALTH - 9);
          expect(car.dents?.[0]).toBeGreaterThan(0);
          expect(run().health ?? VEHICLE_HEALTH).toBe(VEHICLE_HEALTH);
        }
      }
      const fallen = [...sim.props.knocked.keys()].map((id) => sim.props.get(id)?.kind);
      expect(fallen.filter((kind) => kind === PropKind.ParasolTable)).toHaveLength(2);
      expect(fallen.filter((kind) => kind === PropKind.CafeChair)).toHaveLength(4);
    } finally {
      room.dispose();
    }
  }, 120_000);

  it('finds the built tables under STATIC_DIR and reads a table by its manifest id', async () => {
    expect(miamiTablesDir(staticDir)).toBe(assets);
    const tables = new MiamiTables(assets);
    expect(await tables.has('miami/ground')).toBe(true);
    const ground = await tables.load('miami/ground');
    expect(ground.records).toBeGreaterThan(400);
    expect(ground.meta['stepM']).toBe(4);
    await expect(new MiamiTables(join(staticDir, 'nowhere')).load('miami/ground')).rejects.toThrow();
  });

  it.each(['missing', 'malformed'])('recovers from a %s manifest on the next wake, then keeps sharing it', async (fault) => {
    const dir = mkdtempSync(join(staticDir, 'retry-'));
    const manifest = join(dir, 'manifest.json');
    cpSync(join(assets, 'miami'), join(dir, 'miami'), { recursive: true });
    if (fault === 'malformed') writeFileSync(manifest, '{');
    const tables = new MiamiTables(dir);

    // Concurrent room requests share the failed attempt, without permanently losing any table.
    const failed = await Promise.allSettled([tables.groundStore(), tables.groundStore(), tables.lamps(), tables.bathymetry(), tables.has('miami/trees')]);
    expect(failed.map((r) => r.status)).toEqual(['rejected', 'rejected', 'rejected', 'rejected', 'rejected']);
    expect(tables.reads).toBe(0);

    copyFileSync(join(assets, 'manifest.json'), manifest);
    const [a, b] = await Promise.all([tables.groundStore(), tables.groundStore()]);
    expect(a).toBe(b);
    expect(tables.reads).toBe(1);
    // A different table should reuse the recovered manifest, even with the file gone.
    rmSync(manifest);
    expect(await tables.has('miami/trees')).toBe(true);
    expect(await tables.lamps()).toBe(await tables.lamps());
    expect(tables.reads).toBe(2);
    expect(tables.groundField.bathymetry).toBeNull();
    await tables.bathymetry();
    expect(tables.groundField.bathymetry).toBeTruthy();
    expect(tables.reads).toBe(3);
  });

  it('two rooms waking Miami read and decode each table once, and share the ground tiles', async () => {
    const tables = new MiamiTables(assets);
    const a = new Room(undefined, { ...quiet, miamiTables: tables });
    const b = new Room(undefined, { ...quiet, miamiTables: tables });
    const open = new Set([a, b]);
    const drop = (r: Room) => open.delete(r) && r.dispose();
    try {
      expect(tables.reads).toBe(0);
      const at = miamiToWorld(80, -335); // Ocean Drive at 8th Street
      a.miami.wakeFor(at.x, at.z);
      b.miami.wakeFor(at.x, at.z);
      await Promise.all([a.miami.ready(), b.miami.ready()]);
      // The ground, bathymetry, street lights, district index, trees, roads and furniture, each once for both rooms.
      expect(tables.reads).toBe(7);
      expect(a.miami.roads?.graph.laneCount).toBeGreaterThan(25000);
      expect(a.miami.roads?.graph).toBe(b.miami.roads?.graph);
      expect(a.miami.roads).not.toBe(b.miami.roads);
      expect(a.miami.groundField?.bathymetry).toBeTruthy();
      expect(a.miami.groundField?.bathymetry).toBe(b.miami.groundField?.bathymetry);
      expect(await tables.lamps()).toBe(await tables.lamps());
      expect(a.miami.tiles.lamps.total).toBeGreaterThan(100);
      expect(a.miami.tiles.furniture.total).toBeGreaterThan(0);
      expect(b.miami.tiles.furniture.total).toBe(a.miami.tiles.furniture.total);
      // A tick later each zone holds the tiles round its player.
      const store = await tables.groundStore();
      // wakeFor starts asynchronous tile loads. Wait for both rooms' own requests
      // without adding a third holder or assuming how long decoding takes.
      const holds = vi.spyOn(store, 'want');
      a.miami.wakeFor(at.x, at.z);
      b.miami.wakeFor(at.x, at.z);
      expect(holds).toHaveBeenCalledTimes(2);
      await Promise.all(holds.mock.results.map((result) => result.value));
      holds.mockRestore();
      const here = tileAt(at.x, at.z);
      const key = tileKey(here.tx, here.tz);
      expect(store.has(key)).toBe(true);
      expect(a.miami.groundField?.tiles.has(key)).toBe(true);
      expect(b.miami.groundField).toBe(a.miami.groundField);
      // A bounded arrival must not wait forever on the successfully cached ground promise.
      expect(a.miami.wakeFor(at.x, at.z, true)).toBe(true);
      const decoded = store.decoded;
      expect(decoded).toBe(store.size);
      // The Ocean Drive tile is real ground: about 1 to 2 m above the sea.
      const h = a.miami.groundField!.tiles.get(key)!;
      expect(Math.max(...h)).toBeGreaterThan(0.5);
      // One room leaves: the other still holds the tiles. Both gone: nothing decoded is kept.
      drop(a);
      expect(store.size).toBe(decoded);
      drop(b);
      expect(store.size).toBe(0);
    } finally {
      for (const r of [...open]) drop(r);
    }
  });

  it('keeps the fountain and baywalk walkable when the blockout loads before Downtown', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables });
    try {
      await room.miami.ready();
      expect(tables.groundField.tiles.size).toBe(0);
      await room.prepareStart('bayfront-skyline');
      const start = room.startAt('bayfront-skyline')!;
      expect(start).toMatchObject({ exact: true, sea: false });
      // Joins build only the first 12 m immediately. The middle of the
      // fountain is about 36 m away and streams in during the first second.
      const player = room.addPlayer(start);
      for (let i = 0; i < Math.round(1 / TICK_DT); i++) room.step();
      const physics = room.sim.physics;
      const surface = (x: number, z: number) => {
        const p = miamiToWorld(x, z);
        return 3 - physics.surfaceRay(p.x, 3, p.z, 0, -1, 0, 5)!.t;
      };
      const [x, z] = PEPPER;
      const floor = surface(x, z);
      expect(floor).toBeGreaterThan(0.8);
      expect(surface(x + 23.9, z) - floor).toBeCloseTo(0.42, 2);
      const bank = miamiToWorld(-5329.5, 70.6);
      expect(surface(-5329.5, 70.6)).toBeGreaterThan(miamiGroundY(bank.x, bank.z, tables.groundField) + 0.044);
      let at: { x: number; y: number } = start;
      for (let i = 0; i < 88; i++) at = physics.moveCharacter(player.id, 0.1, 0);
      expect(Math.abs(at.x - start.x - 8.8)).toBeLessThan(0.15);
      expect(at.y).toBeGreaterThan(0.7);
    } finally {
      room.dispose();
    }
  });

  it.each([
    { name: 'south quay across the surveyed strip', from: [-5728, 591.2], to: [-5711, 585.6] },
    { name: 'north quay beside the Epic podium', from: [-5805, 531.8], to: [-5787, 531.9] },
    { name: 'Brickell Key east shore', from: [-5157.96, 880.99], to: [-5163, 899] },
  ] as const)('walks the $name on the streamed terrain (#1219)', async ({ from, to }) => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      const a = miamiToWorld(from[0], from[1]), b = miamiToWorld(to[0], to[1]);
      const link = [a.x, a.z].join(',');
      await room.prepareStart(link);
      const start = room.startAt(link)!;
      expect(start).toMatchObject({ ...a, exact: true, sea: false });
      const { id } = room.addPlayer(start);
      room.miami.wakeFor(b.x, b.z);
      const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1);
      const dx = (b.x - a.x) / steps, dz = (b.z - a.z) / steps;
      let p = { x: a.x, y: start.y, z: a.z };
      for (let i = 1; i <= steps; i++) {
        const x = a.x + dx * i, z = a.z + dz * i;
        p = room.sim.physics.moveCharacter(id, x - p.x, z - p.z);
        expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(0.05);
        expect(Math.abs(p.y - miamiGroundY(p.x, p.z, room.miami.groundField))).toBeLessThan(0.08);
      }
    } finally {
      room.dispose();
    }
  });

  it.each([
    { name: 'a speedboat', model: VehicleModel.Speedboat, approach: [[-4650, 480], [-5120, 420], [-5310, 450], [-5500, 510]] },
    // The deeper-draft cruiser takes the direct approach past the 0.608 m shoal at Brickell Key.
    { name: 'the Paloma', model: VehicleModel.Paloma, approach: [[-4650, 630], [-5150, 490], [-5500, 525]] },
  ])('runs $name from Government Cut across the bay and under I-95 without grounding (#1344, #1219)', async ({ model, approach }) => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      // Enter from the Atlantic, take the south side of the port and pass north of Brickell Key.
      // Local metres. Steer through the actual channel, including the river bridges.
      const start = miamiToWorld(620, 1540);
      const route = [
        [100, 1316], [-300, 1133], [-550, 1030], [-1600, 1050], [-2600, 1040], [-3400, 970],
        [-4100, 870], ...approach, [-5800, 564], [-6000, 518],
        [-6100, 532], [-6200, 618], [-6300, 683], [-6400, 703], [-6500, 705], [-6600, 673],
        // Continue through both I-95 decks on the same streamed run, past the bend at SW 2nd.
        [-6700, 580], [-6718, 540], [-6795, 450],
      ].map(([x, z]) => miamiToWorld(x!, z!));
      const yaw = Math.atan2(start.x - route[0]!.x, start.z - route[0]!.z);
      await room.miami.readyAt(start.x, start.z);
      const id = room.sim.parkVehicle({ ...start, yaw, model });
      const boat = room.sim.vehicles.get(id)!;
      const spec = boatSpec(boat);
      const lands = room.sim.physics.lands;
      const survey = room.miami.groundField!.bathymetry!;
      expect(seabedY(lands, boat.x, boat.z)).toBe(survey.bedY(boat.x, boat.z));
      let leg = 0;
      let shallowest = Infinity;
      let minSpeed = Infinity;
      let maxLift = 0;
      let missing = 0;
      const decks = new Set<string>();
      for (let i = 0; i < 8500 / spec.ahead / TICK_DT && leg < route.length; i++) {
        const target = route[leg]!;
        const dx = boat.x - target.x, dz = boat.z - target.z;
        if (Math.hypot(dx, dz) < 12) {
          leg++;
          continue;
        }
        const error = Math.atan2(dx, dz) - boat.yaw;
        const steer = -2.5 * Math.atan2(Math.sin(error), Math.cos(error));
        // Stream collisions every 2.7 m at most. The boat itself runs every tick.
        if (i % 5 === 0) room.miami.update([boat]);
        room.sim.driveAI(boat, { throttle: 1, steer: Math.max(-1, Math.min(1, steer)) }, TICK_DT);
        const index = room.sim.physics.viaducts;
        const road = index.surfaceAt(boat.x, boat.z);
        if (road) decks.add(index.viaducts[road.viaduct]!.id);
        const bed = survey.bedY(boat.x, boat.z);
        if (bed === null) missing++;
        shallowest = Math.min(shallowest, WATER_LEVEL - seabedY(lands, boat.x, boat.z));
        if (i > 10 / TICK_DT) minSpeed = Math.min(minSpeed, boat.speed);
        maxLift = Math.max(maxLift, boat.y - WATER_LEVEL);
        // Give the streaming zone time to decode ground tiles and cut meshes between simulation ticks.
        if (i % 10 === 0) await new Promise<void>((done) => setImmediate(done));
      }
      expect(leg, 'next waypoint ' + JSON.stringify(route[leg])).toBe(route.length);
      expect([...decks]).toEqual(expect.arrayContaining(['miami:i-95-nb', 'miami:i-95-sb']));
      expect(missing).toBe(0);
      expect(maxLift).toBe(0);
      expect(boat.wrecked).toBeFalsy();
      expect(shallowest).toBeGreaterThan(WATER_LEVEL - spec.keel);
      expect(minSpeed).toBe(spec.ahead);
    } finally {
      room.dispose();
    }
  }, 90_000);

  it.each([
    { direction: 'north', boat: 'speedboat', model: VehicleModel.Speedboat },
    { direction: 'south', boat: 'speedboat', model: VehicleModel.Speedboat },
    { direction: 'north', boat: 'Paloma', model: VehicleModel.Paloma },
    { direction: 'south', boat: 'Paloma', model: VehicleModel.Paloma },
  ])('checks the $boat going $direction at the Brickell Key bridge (#1230)', async ({ direction, model }) => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      // A straight game route between modeled supports. The charted opening remains unlocated.
      const north = direction === 'north';
      const sign = north ? -1 : 1;
      const yaw = north ? 0 : Math.PI;
      const start = miamiToWorld(-5582, north ? 1110 : 980);
      const end = miamiToWorld(-5582, north ? 980 : 1110);
      await room.miami.readyAt(start.x, start.z);
      expect(room.miami.wakeFor(start.x, start.z)).toBe(true);
      const survey = room.miami.groundField!.bathymetry!;
      const { lands, viaducts } = room.sim.physics;
      const id = room.sim.parkVehicle({ ...start, yaw, model });
      const hull = room.sim.vehicles.get(id)!;
      const spec = boatSpec(hull);
      const player = room.addPlayer({ x: start.x + spec.halfWidth + 0.8, z: start.z, yaw, exact: true, sea: true, y: SWIM_REST_Y });
      let seq = 0;
      const input = (moveZ = 0, buttons = 0) => {
        room.receiveInputs(player.id, [{ seq: ++seq, moveX: 0, moveZ, buttons, yaw }]);
        room.step();
      };
      input();
      input(0, Buttons.Use);
      input();
      expect(hull.driver).toBe(player.id);

      const sides = [-spec.halfWidth, 0, spec.halfWidth];
      const decks = sides.map(() => new Set<string>());
      const first = north ? 'miami:brickell-key-in' : 'miami:brickell-key-out';
      const second = north ? 'miami:brickell-key-out' : 'miami:brickell-key-in';
      const deckAt = (x: number, z: number) => {
        const road = viaducts.surfaceAt(x, z);
        return road && viaducts.viaducts[road.viaduct]!.id;
      };
      let consecutiveEdgeTicks = 0;
      for (let tick = 0; tick < 15 / TICK_DT && sign * (end.z - hull.z) > 0; tick++) {
        const previousZ = hull.z;
        input(-1);
        if (model === VehicleModel.Speedboat) expect(sign * (hull.z - previousZ), `forward progress at tick ${tick}`).toBeGreaterThan(0);
        expect(hull.x).toBeCloseTo(start.x, 2);
        expect(hull.y).toBe(WATER_LEVEL);
        let near = false;
        for (const [i, offset] of sides.entries()) {
          const x = hull.x + offset;
          const bed = seabedY(lands, x, hull.z);
          expect(bed).toBe(survey.bedY(x, hull.z));
          expect(bed).toBeLessThan(spec.keel);
          if (model === VehicleModel.Paloma) {
            // Require the bow to reach the leading edge and remain outside under sustained throttle.
            const bow = hull.z + sign * spec.halfLength;
            expect(deckAt(x, bow)).toBeUndefined();
            if (deckAt(x, bow + sign * 0.1) === first) near = true;
          } else {
            const deck = deckAt(x, hull.z);
            if (deck) decks[i]!.add(deck);
          }
        }
        consecutiveEdgeTicks = near ? consecutiveEdgeTicks + 1 : 0;
      }
      expect(hull.driver).toBe(player.id);
      expect(hull.wrecked).toBeFalsy();
      if (model === VehicleModel.Paloma) {
        expect(consecutiveEdgeTicks).toBeGreaterThan(3 / TICK_DT);
        expect(Math.abs(hull.speed)).toBeLessThan(0.1);
      } else {
        for (const seen of decks) expect([...seen]).toEqual([first, second]);
        expect(sign * (hull.z - end.z)).toBeGreaterThanOrEqual(0);
      }
    } finally {
      room.dispose();
    }
  });

  it('lifts and slows the speedboat at full throttle on the flats south of the port (#1344)', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables });
    try {
      const start = miamiToWorld(-1905, 1055);
      const shoal = miamiToWorld(-1905, 1295);
      const lands = room.sim.physics.lands;
      const depth = (p: { x: number; z: number }) => WATER_LEVEL - seabedY(lands, p.x, p.z);
      const draft = WATER_LEVEL - SPEEDBOAT.keel;
      expect(depth(shoal)).toBeGreaterThan(draft);
      await room.miami.readyAt(start.x, start.z);
      room.miami.wakeFor(start.x, start.z);
      expect(depth(shoal)).toBeLessThan(draft);
      const id = room.sim.parkVehicle({ ...start, yaw: Math.PI, model: VehicleModel.Speedboat });
      const boat = room.sim.vehicles.get(id)!;
      let lifted = false;
      let slowest = SPEEDBOAT.ahead;
      for (let i = 0; i < 30 / TICK_DT && boat.z < shoal.z + 30; i++) {
        room.sim.driveAI(boat, { throttle: 1, steer: 0 }, TICK_DT);
        if (boat.y > WATER_LEVEL + 0.001) {
          if (!lifted) expect(boat.speed).toBe(SPEEDBOAT.ahead);
          lifted = true;
          slowest = Math.min(slowest, boat.speed);
        }
      }
      expect(boat.z).toBeGreaterThan(shoal.z);
      expect(boat.wrecked).toBeFalsy();
      expect(lifted).toBe(true);
      expect(slowest).toBeLessThan(SPEEDBOAT.ahead / 2);
    } finally {
      room.dispose();
    }
  });

  it('starts on the Bayfront pier facing the river and stays on the deck for the first ten metres', async () => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      await room.prepareStart('bayfront-river');
      const start = room.startAt('bayfront-river')!;
      const river = resolvePlace(room.sim.layout, 'miami-river')!;
      expect(start).toMatchObject({ exact: true, sea: false });
      expect(start.yaw).toBeCloseTo(Math.atan2(start.x - river.x, start.z - river.z), 5);
      const player = room.addPlayer(start);
      const dx = -Math.sin(start.yaw), dz = -Math.cos(start.yaw);
      let pos: { x: number; y: number; z: number } = start;
      for (let i = 0; i < 100; i++) {
        pos = room.sim.physics.moveCharacter(player.id, dx * 0.1, dz * 0.1);
        expect(pos.y).toBeCloseTo(0.75, 1);
      }
      expect(Math.hypot(pos.x - start.x - dx * 10, pos.z - start.z - dz * 10)).toBeLessThan(0.1);
    } finally {
      room.dispose();
    }
  });

  it('walks back onto the south end of the Baywalk from the lower river path', async () => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      const landing = miamiToWorld(...BAYWALK.at(-1)!);
      for (const inland of [1.95, 2.65, 3.45]) {
        const link = [landing.x - inland, landing.z + 3].join(',');
        await room.prepareStart(link);
        const start = room.startAt(link)!;
        expect(start).toMatchObject({ exact: true, sea: false });
        const player = room.addPlayer(start);
        let pos: { y: number; z: number } = start;
        for (const direction of [-1, 1]) {
          for (let i = 0; i < 90; i++) pos = room.sim.physics.moveCharacter(player.id, 0, direction * 0.1);
          const end = direction < 0 ? start.z - 9 : start.z;
          expect(Math.abs(pos.z - end), `lane ${inland} m from the wall`).toBeLessThan(0.12);
        }
        room.removePlayer(player.id);
      }
    } finally {
      room.dispose();
    }
  });

  it('starts on foot at the Riverwalk bend looking across the river to Brickell', async () => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      await room.prepareStart('bayfront-riverwalk');
      const start = room.startAt('bayfront-riverwalk')!;
      expect(start).toMatchObject({ ...miamiToWorld(-5564.39, 464.89), exact: true, sea: false });
      const brickell = miamiToWorld(-5735, 650);
      expect(start.yaw).toBeCloseTo(Math.atan2(start.x - brickell.x, start.z - brickell.z), 5);
      const player = room.addPlayer(start);
      const dx = -Math.sin(start.yaw), dz = -Math.cos(start.yaw);
      let pos: { x: number; z: number } = start;
      for (let i = 0; i < 40; i++) pos = room.sim.physics.moveCharacter(player.id, dx * 0.1, dz * 0.1);
      expect(Math.hypot(pos.x - start.x - dx * 4, pos.z - start.z - dz * 4)).toBeLessThan(0.1);
    } finally {
      room.dispose();
    }
  });

  it('joins the east sidewalk from SE 4th Street and walks south up the Brickell ramp', async () => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      await room.prepareStart('bayfront-crossing');
      const start = room.startAt('bayfront-crossing')!;
      expect(start).toMatchObject({ ...miamiToWorld(-5815.91, 477.86), exact: true, sea: false });
      const player = room.addPlayer(start);
      const dx = -Math.sin(start.yaw), dz = -Math.cos(start.yaw);
      let pos = { x: start.x, y: start.y, z: start.z };
      for (let i = 0; i < 100; i++) pos = room.sim.physics.moveCharacter(player.id, dx * 0.1, dz * 0.1);
      const sidewalk = miamiToWorld(-5815.54, 487.85);
      expect(Math.hypot(pos.x - sidewalk.x, pos.z - sidewalk.z)).toBeLessThan(0.35);
      expect(pos.y).toBeGreaterThan(start.y + 0.4);
    } finally {
      room.dispose();
    }
  });

  it('walks straight off the bridge across SE 5th without the palm or hydrant deflecting the player', async () => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      await room.prepareStart('brickell-southbound');
      const start = room.startAt('brickell-southbound')!;
      expect(start).toMatchObject({ ...miamiToWorld(-5815.19, 716.48), exact: true, sea: false });
      const player = room.addPlayer(start);
      const end = miamiToWorld(-5819.31, 734.32);
      // Joins only guarantee solids within 12 m. Load the far kerb for
      // this 18 m physics walk, which doesn't step the room's streaming loop.
      room.miami.wakeFor(end.x, end.z);
      const dx = -Math.sin(start.yaw), dz = -Math.cos(start.yaw);
      for (let i = 1; i <= 183; i++) {
        const pos = room.sim.physics.moveCharacter(player.id, dx * 0.1, dz * 0.1);
        const t = i / 183;
        expect(Math.hypot(pos.x - start.x - t * (end.x - start.x), pos.z - start.z - t * (end.z - start.z))).toBeLessThan(0.12);
      }
    } finally {
      room.dispose();
    }
  });

  it('walks past both former Brickell stops with the shipped street colliders loaded', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, {
      ...quiet, miamiTables: tables, miamiLamps: () => tables.lamps(),
      miamiTrees: () => tables.trees(), miamiFurniture: () => tables.furniture(),
    });
    try {
      // The old west approach is still usable. The east walk rounds the
      // south face of the podium before straightening up beside the door.
      const walks = [
        [[-5935.2, 1122.36], [-5937.36, 1132.36]],
        [[-5893.71, 1074], [-5893.78, 1067.12], [-5892.31, 1060.87]],
      ] as const;
      for (const walk of walks) for (const side of [-0.25, 0.25]) {
        const points = walk.map(([x, z]) => miamiToWorld(x + side, z));
        if (side < 0) points.reverse();
        const first = points[0]!;
        const link = [first.x, first.z].join(',');
        await room.prepareStart(link);
        const start = room.startAt(link)!;
        expect(start.exact).toBe(true);
        const player = room.addPlayer(start);
        for (const point of points) room.miami.wakeFor(point.x, point.z);
        expect(room.sim.physics.zonePostCount('miami')).toBeGreaterThan(0);
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1]!, b = points[i]!;
          const dx = b.x - a.x, dz = b.z - a.z;
          const steps = Math.ceil(Math.hypot(dx, dz) / 0.1);
          for (let j = 1; j <= steps; j++) {
            const p = room.sim.physics.moveCharacter(player.id, dx / steps, dz / steps);
            expect(Math.hypot(p.x - a.x - dx * j / steps, p.z - a.z - dz * j / steps)).toBeLessThan(0.13);
          }
        }
        room.removePlayer(player.id);
      }
    } finally {
      room.dispose();
    }
  });

  it('walks both ways between the north-bank podium and the river without hitting the seawall', async () => {
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      // The narrowest part of w387368664. Keep both ends inside the 12 m loaded on join.
      const mid = miamiToWorld(-5796.6, 531.85);
      const link = [mid.x, mid.z].join(',');
      await room.prepareStart(link);
      const start = room.startAt(link)!;
      expect(start).toMatchObject({ exact: true, sea: false });
      const player = room.addPlayer(start);
      let pos: { x: number; z: number } = start;
      for (const end of [-9, 9, 0]) {
        const dx = end + mid.x > pos.x ? 0.1 : -0.1;
        const steps = Math.round(Math.abs(mid.x + end - pos.x) / 0.1);
        for (let i = 0; i < steps; i++) pos = room.sim.physics.moveCharacter(player.id, dx, 0);
        expect(Math.hypot(pos.x - mid.x - end, pos.z - mid.z)).toBeLessThan(0.12);
      }
    } finally {
      room.dispose();
    }
  });

  it('walks onto the first amphitheater row from the low end of the apron', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables });
    try {
      const angle = -5 * Math.PI / 180;
      const at = (r: number) => miamiToWorld(-5429.76 + Math.sin(angle) * r, -136.66 - Math.cos(angle) * r);
      const p = at(15), end = at(18.6);
      const link = [p.x.toFixed(3), p.z.toFixed(3)].join(',');
      await room.prepareStart(link);
      const start = room.startAt(link)!;
      expect(start).toMatchObject({ exact: true, sea: false });
      const player = room.addPlayer(start);
      let pos: { x: number; y: number; z: number } = start;
      for (let i = 0; i < 45; i++) {
        const dx = end.x - pos.x, dz = end.z - pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 0.1) break;
        pos = room.sim.physics.moveCharacter(player.id, 0.1 * dx / dist, 0.1 * dz / dist);
      }
      expect(Math.hypot(end.x - pos.x, end.z - pos.z)).toBeLessThan(0.1);
      expect(pos.y - start.y).toBeGreaterThan(0.4);
    } finally {
      room.dispose();
    }
  });

  it("decodes the same ground as the shipped table, and a room stands its colliders and its players on it, then frees them (#1338)", async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables, miamiLingerSeconds: 2 });
    try {
      // The server's field is the shipped table, sample for sample (the client's is checked the same way:
      // client miami-tables.test.ts), at 1,000 random points over the tiles it holds.
      const store = await tables.groundStore();
      const holder = {};
      await store.want(holder, store.keys());
      const shipped = shippedGround(join(repo, 'assets/miami/ground'));
      const keys = [...shipped.tiles.keys()];
      expect(store.field.tiles.size).toBe(keys.length);
      let seed = 7;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      const served = { ...store.field, cut: () => { throw new Error('no mesh in a height query'); } };
      for (let i = 0; i < 1000; i++) {
        const { tx, tz } = tileOf(keys[Math.floor(rnd() * keys.length)]!);
        const [x, z] = [(tx + rnd()) * MIAMI_TILE, (tz + rnd()) * MIAMI_TILE];
        expect(miamiGroundY(x, z, served)).toBe(miamiGroundY(x, z, shipped));
      }
      store.release(holder);

      // A start on Miami Beach waits for its ground, stands on it, and the player stays there.
      const physics = room.sim.physics;
      const idle = physics.colliderCount;
      await room.prepareStart('miami');
      const start = room.startAt('miami')!;
      expect(start.sea).toBe(false);
      const ground = miamiGroundY(start.x, start.z, shipped);
      expect(ground).toBeGreaterThan(0.5);
      expect(Math.abs(start.y - ground)).toBeLessThan(0.1);
      const p = room.addPlayer(start);
      for (let i = 0; i < 90; i++) room.step();
      const at = room.sim.players.get(p.id)!;
      expect(Math.abs(at.y - miamiGroundY(at.x, at.z, shipped))).toBeLessThan(0.15);
      expect(physics.zoneMeshCount('miami')).toBeGreaterThan(0);
      // They leave: once the zone has lingered, every collider it stood on the ground is gone.
      room.removePlayer(p.id);
      for (let i = 0; i < Math.round(3 / TICK_DT); i++) room.step();
      expect(room.miami.active).toBe(false);
      expect(physics.colliderCount).toBe(idle);
      expect(physics.zoneMeshCount('miami')).toBe(0);
      expect(resolvePlace(room.sim.layout, 'miami')).not.toBeNull();
    } finally {
      room.dispose();
    }
  }, 120_000);

  it('cuts the zone ground on the field between ticks, never in one, and grows Rapier\'s heap ahead of it (#1338 part 2)', async () => {
    const tables = new MiamiTables(assets);
    const room = new Room(undefined, { ...quiet, miamiTables: tables, miamiLingerSeconds: 2 });
    try {
      const field = tables.groundField;
      const meshes = room.sim.physics.groundMeshes!;
      expect(meshes).not.toBeNull();
      await tables.groundStore();
      // Every cut of the ground counted, and those made while a tick runs said apart.
      let inTick = false;
      let cuts = 0;
      let tickCuts = 0;
      const cut = field.cut;
      field.cut = (...args) => {
        cuts++;
        if (inTick) tickCuts++;
        cut(...args);
      };
      await room.prepareStart('miami');
      const start = room.startAt('miami')!;
      room.addPlayer(start);
      for (let i = 0; i < 2000 && !room.miami.filled; i++) {
        inTick = true;
        room.step();
        inTick = false;
        await new Promise((resolve) => setImmediate(resolve));
      }
      expect(room.miami.filled).toBe(true);
      expect(cuts).toBeGreaterThan(50);
      expect(tickCuts).toBe(0);
      // Each mesh made ahead was handed to Rapier once and let go: nothing is held once the zone is whole.
      expect(meshes.made).toBeGreaterThan(50);
      expect(meshes.taken).toBe(meshes.made);
      expect(meshes.bytes).toBe(0);
      expect(tables.groundHeapGrows).toBeGreaterThan(0);
    } finally {
      room.dispose();
    }
  }, 120_000);

  it('reads nothing at start-up or in the warm-up rooms', async () => {
    const server = await startGameServer({ port: 0, host: '127.0.0.1', staticDir, warmUpTicks: 30 });
    try {
      expect(server.miamiTables?.dir).toBe(assets);
      expect(server.miamiTables?.reads).toBe(0);
    } finally {
      await server.close();
    }
  });
});

describe('Miamarina boarding pier (#1511)', () => {
  it.each(MIAMARINA_IDS)('walks to boat %i, drives clear, swims back and sees it return to its own slip', async (id) => {
    const second = Math.round(1 / TICK_DT);
    const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
    try {
      await room.prepareStart('miamarina');
      const start = room.startAt('miamarina')!;
      expect(start).toMatchObject({ ...miamiToWorld(-5249, -337), exact: true, sea: false });
      const p = room.addPlayer(start);
      let seq = 1;
      const send = (moveZ = 0, yaw = 0, buttons = 0) => {
        room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ, yaw, buttons }]);
        room.step();
      };
      const { slips, berths, ladders } = harbourLayout();
      const berth = berths.find((b) => b.id === id)!;
      const slip = slips.find((s) => s.id === berth.slip)!;
      const ladder = ladders.at(-1)!;
      const player = () => room.sim.players.get(p.id)!;
      const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
      const go = (target: { x: number; z: number }, radius = 0.22) => {
        for (let i = 0; i < 30 * second && distance(player(), target) > radius; i++) {
          const q = player();
          const yaw = Math.atan2(q.x - target.x, q.z - target.z);
          send(-Math.min(1, distance(q, target)), yaw);
        }
        expect(distance(player(), target), JSON.stringify({ target, player: player() })).toBeLessThanOrEqual(radius);
      };
      expect(berths.map((b) => b.model)).toEqual([VehicleModel.Paloma, VehicleModel.Speedboat]);
      expect(slip.boat).toBeNull();
      // Enter across the ramp, follow the centreline, then step up to the stern.
      // The terrain-following parapet used to pitch a fresh arrival under the ramp.
      go(miamiToWorld(-5250.5, -338));
      go(miamiToWorld(-5255, -339.6));
      expect(player().mode ?? 0).toBe(0);
      go({ x: slip.x - slip.nx * 1.65, z: slip.z - slip.nz * 1.65 });
      go({ x: slip.x - slip.nx * 0.35, z: slip.z - slip.nz * 0.35 });
      expect(player().y).toBeCloseTo(DECK_TOP, 1);
      send(0, 0, Buttons.Use);
      send();
      expect(room.state(p.id)!.vehicle).toBe(id);
      const boat = () => room.sim.vehicles.get(id)!;
      for (let i = 0; i < second * 12 && distance(boat(), berth) < 16; i++) send(-0.5);
      expect(distance(boat(), berth)).toBeGreaterThanOrEqual(16);
      expect(boat().wrecked).toBeFalsy();
      send(0, 0, Buttons.Use);
      send();
      expect(player().vehicle).toBe(0);
      expect(player().mode).toBe(MoveMode.Swim);
      go({ x: ladder.x + ladder.nx * 2, z: ladder.z + ladder.nz * 2 });
      let climbed = false;
      for (let i = 0; i < 6 * second; i++) {
        send(-1, Math.atan2(ladder.nx, ladder.nz));
        if (player().mode === MoveMode.Climb) climbed = true;
        if (climbed && !player().mode) break;
      }
      expect(climbed).toBe(true);
      expect(player().y).toBeCloseTo(DECK_TOP, 1);
      // Follow the finger back to the pier, then leave both the boat and
      // its berth unwatched without sleeping the zone or moving the player by fiat.
      go({ x: ladder.x - ladder.nx * 11, z: ladder.z - ladder.nz * 11 });
      go(miamiToWorld(-5361, -389.5), 1);
      expect(distance(player(), berth)).toBeGreaterThan(70);
      expect(distance(player(), boat())).toBeGreaterThan(70);
      for (let i = 0; i < (RETURN_SECONDS - 12) * second; i++) send();
      expect(distance(boat(), berth)).toBeGreaterThan(2);
      for (let i = 0; i < 15 * second; i++) send();
      expect(boat()).toMatchObject({ x: berth.x, z: berth.z, yaw: berth.yaw, model: berth.model, y: WATER_LEVEL, driver: 0 });
      expect(room.snapshotVehicles().find((v) => v.id === id)).toMatchObject({ x: berth.x, z: berth.z, model: berth.model });
    } finally {
      room.dispose();
    }
  }, 120_000);
});

it.each(['car', 'bike', 'walk'] as const)('traverses all eleven Ocean Drive blocks (%s) with streamed colliders (#1220)', async (mode) => {
  const room = new Room(undefined, { ...quiet, miamiTables: new MiamiTables(assets) });
  try {
    await oceanRoute(room, mode);
  } finally {
    room.dispose();
  }
}, 120_000);

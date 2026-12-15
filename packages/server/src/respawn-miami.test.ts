import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BOAT_ID_BASE, CITY_WITH_BASE, createBoat, initPhysics, insideLand, isBoat, isDead, MAX_HEALTH,
  MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_SEA, MIAMI_SPAWNS, MIAMI_ZONE_REACH, miamiDistance, miamiToWorld,
  RESPAWN_TICKS, TICK_DT, tileAt, tileKey, WATER_LEVEL,
} from '@game/shared';
import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { Room } from './room';

type Point = { x: number; z: number };
const [beach, downtown] = MIAMI_SPAWNS;
const ocean = miamiToWorld(124, -635);
const brickell = miamiToWorld(-5931, 1196);
// The corner is inside the region but outside the wake radius of every island.
const sea = { x: MIAMI_SEA.east - 25, z: MIAMI_SEA.south - 25 };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const nearest = (p: Point) => distance(p, beach) <= distance(p, downtown) ? beach : downtown;

beforeAll(() => initPhysics());

describe('Miami respawn after damage', () => {
  let room: Room;
  let id: number;
  beforeEach(() => {
    room = new Room(CITY_WITH_BASE, {
      traffic: 0, peds: 0, police: false, dogs: 0, marine: false, warships: 0, truck: false, smuggling: false,
      miamiLingerSeconds: 1,
    });
    id = room.addPlayer().id;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    room.dispose();
  });

  function kill(at: Point, player = id, aboard = false): void {
    const { x, z } = at;
    const vehicle = aboard ? BOAT_ID_BASE : 0;
    if (aboard) {
      room.sim.setVehicle({ ...createBoat(vehicle, x, z, 0), driver: player });
      const boat = room.sim.vehicles.get(vehicle)!;
      expect(isBoat(boat)).toBe(true);
      expect(boat.driver).toBe(player);
    }
    room.sim.setPlayer(player, { x, z, y: aboard ? WATER_LEVEL : 0, yaw: 0, vx: 0, vz: 0, vehicle, health: MAX_HEALTH });
    expect(room.combat.hurt(player, MAX_HEALTH * 2, room.tick)).toBe(true);
  }

  /** A second player 30 m off the stand keeps the zone awake, so update's background fill runs before the respawn. */
  function bystander(stand: Point): void {
    const other = room.addPlayer().id;
    room.sim.setPlayer(other, { x: stand.x, z: stand.z - 30, y: 0, yaw: 0, vx: 0, vz: 0, vehicle: 0, health: MAX_HEALTH });
  }

  function beforeRespawn(): void {
    for (let i = 1; i < RESPAWN_TICKS; i++) room.step();
    expect(isDead(room.state(id)!)).toBe(true);
  }

  function checkMiami(pose: typeof beach | typeof downtown, player = id): void {
    const p = room.state(player)!;
    expect(p).toMatchObject({ health: MAX_HEALTH, vehicle: 0 });
    expect(distance(p, pose), pose.id).toBeLessThan(3);
    expect(p.yaw).toBeCloseTo(pose.yaw, 5);
    expect(room.miami.active).toBe(true);
    const { tx, tz } = tileAt(p.x, p.z);
    expect(room.sim.physics.zoneTileLoaded('miami', tileKey(tx, tz))).toBe(true);
    const stand = room.sim.physics.standingAt(p.x, p.z);
    expect(stand.clear).toBe(true);
    expect(stand.feet).toBeGreaterThan(WATER_LEVEL);
    expect(Math.abs(p.y - stand.feet!)).toBeLessThanOrEqual(0.05);
  }

  it('chooses the nearest Miami spawn or the original mainland spawn on successive deaths in one room', async () => {
    await room.prepareStart('miami');
    // Ocean Drive at 10th Street and Brickell Avenue at SE 10th Street.
    for (const [point, spawn] of [[ocean, beach], [brickell, downtown]] as const) {
      kill(point);
      beforeRespawn();
      room.step();
      checkMiami(spawn);
    }

    const watson = miamiToWorld(-4200, -1000);
    expect(insideLand(MIAMI_LANDS.find((l) => l.name === 'Watson Island')!, watson.x, watson.z)).toBe(true);
    // The ticket's boat point now falls on Dodge Island. Keep that coordinate and also test open water just south.
    const quoted = miamiToWorld(-2500, 900);
    const water = miamiToWorld(-2500, 1100);
    expect(miamiDistance(water.x, water.z)).toBeGreaterThan(0);
    for (const point of [watson, quoted, water]) {
      kill(point, id, point !== watson);
      beforeRespawn();
      const expected = nearest(room.state(id)!);
      expect(expected).toBe(nearest(point));
      room.step();
      checkMiami(expected);
    }

    const home = room.spawnPoint(id);
    // Translating the original sample puts it north of the sea. The channel moved to the opposite side.
    const oldSample = miamiToWorld(-1500, -2900);
    const channel = { x: oldSample.x, z: (MIAMI_CHANNEL.north + MIAMI_CHANNEL.south) / 2 };
    expect(oldSample.z).toBeLessThan(MIAMI_SEA.north);
    expect(channel.z).toBeGreaterThan(MIAMI_SEA.south);
    for (const point of [home, oldSample, channel]) {
      kill(point);
      beforeRespawn();
      room.step();
      expect(room.state(id)).toMatchObject({ ...home, y: 0, health: MAX_HEALTH, vehicle: 0 });
    }
  });

  it('starts loading collision data during the death delay on a cold open-water arrival', async () => {
    expect(room.miami.needsLoad(beach.x, beach.z)).toBe(true);
    const ready = vi.spyOn(room.miami, 'ready');
    kill(sea);
    expect(ready).toHaveBeenCalledOnce();
    await ready.mock.results[0]!.value;
    expect(room.miami.needsLoad(beach.x, beach.z)).toBe(false);
    beforeRespawn();
    expect(room.miami.active).toBe(false);
    room.step();
    checkMiami(nearest(sea));
    // The immediate stand is bare sand. Building data is resident before the first normal fill tick.
    expect(room.miami.tiles.buildings.loaded).toBeGreaterThan(0);
    expect(room.sim.physics.zoneBuilt('miami')).toBeGreaterThan(0);
    room.step();
    expect(room.sim.physics.zoneMeshCount('miami')).toBeGreaterThan(0);
  });

  it('waits on a cold import if the body crossed into Miami on the very last tick', async () => {
    kill(room.spawnPoint(id));
    beforeRespawn();
    room.sim.setPlayer(id, { ...room.state(id)!, ...brickell });
    room.step();
    expect(isDead(room.state(id)!)).toBe(true);
    await room.miami.ready();
    // The cold Brickell tiles and the destination share one immediate budget.
    for (let t = 0; t < 1 / TICK_DT && isDead(room.state(id)!); t++) room.step();
    checkMiami(downtown);
  });

  it('wakes a sleeping zone and makes the destination resident before placing the only player', async () => {
    await room.prepareStart('miami');
    expect(miamiDistance(sea.x, sea.z)).toBeGreaterThan(MIAMI_ZONE_REACH);
    room.miami.wakeFor(beach.x, beach.z);
    expect(room.miami.active).toBe(true);
    kill(sea);
    beforeRespawn();
    expect(room.miami.active).toBe(false);
    expect(room.sim.physics.zoneBuilt('miami')).toBe(0);
    const set = room.sim.setPlayer.bind(room.sim);
    const placing = vi.spyOn(room.sim, 'setPlayer').mockImplementationOnce((player, state) => {
      expect(room.miami.active).toBe(true);
      expect(room.sim.physics.zoneBuilt('miami')).toBeGreaterThan(0);
      const { tx, tz } = tileAt(state.x, state.z);
      expect(room.sim.physics.zoneTileLoaded('miami', tileKey(tx, tz))).toBe(true);
      set(player, state);
    });
    room.step();
    expect(placing).toHaveBeenCalledOnce();
    checkMiami(nearest(sea));
  });

  it('spreads simultaneous deaths along the same spawn', async () => {
    await room.prepareStart('miami');
    const second = room.addPlayer().id;
    kill(ocean);
    kill(ocean, second);
    beforeRespawn();
    expect(isDead(room.state(second)!)).toBe(true);
    room.step();
    checkMiami(beach);
    checkMiami(beach, second);
    const a = room.state(id)!;
    const b = room.state(second)!;
    expect(distance(a, b)).toBeGreaterThanOrEqual(1);
    expect(b.z - a.z).toBeCloseTo(1.2, 3);
  });

  it('does not stack players even when their preferred offsets coincide', async () => {
    await room.prepareStart('miami');
    let ninth = id;
    for (let i = 0; i < 8; i++) ninth = room.addPlayer().id;
    expect(ninth - id).toBe(8);
    kill(ocean);
    kill(ocean, ninth);
    beforeRespawn();
    room.step();
    checkMiami(beach);
    checkMiami(beach, ninth);
    expect(distance(room.state(id)!, room.state(ninth)!)).toBeGreaterThanOrEqual(1);
  });

  it('defers placement if the immediate ground build runs out of budget', async () => {
    await room.prepareStart('miami');
    kill(sea);
    beforeRespawn();
    const fill = vi.spyOn(room.sim.physics, 'fillZone').mockImplementationOnce((_zone, _at, _budget, _now, _reach, cap) => {
      expect(cap).toBe(40);
      room.sim.physics.zoneHeld = true;
      return cap!;
    });
    room.step();
    expect(fill).toHaveBeenCalledOnce();
    expect(isDead(room.state(id)!)).toBe(true);
    room.step();
    checkMiami(nearest(sea));
  });

  it('places the player when the tick\'s background fill overran the shared cap but the stand is already built', async () => {
    // #1864: update's fill can overrun the immediate triangle cap by a part. A respawn whose own pieces are all made
    // must not wait on caps the background spent.
    await room.prepareStart('miami');
    const stand = nearest(sea);
    bystander(stand);
    kill(sea);
    beforeRespawn();
    expect(room.miami.wakeFor(stand.x, stand.z)).toBe(true);
    const build = vi.spyOn(BlockoutColliders.prototype, 'build').mockImplementationOnce((_physics, _at, _budget, _now, _reach, cap) => {
      expect(cap).toBe(300);
      return cap! + 48;
    });
    room.step();
    expect(build.mock.calls.length).toBeGreaterThan(1);
    checkMiami(stand);
  });

  it('still defers placement when a building piece of the stand itself is cut off by the spent cap', async () => {
    await room.prepareStart('miami');
    bystander(nearest(sea));
    kill(sea);
    beforeRespawn();
    const respawned = vi.spyOn(BlockoutColliders.prototype, 'build');
    respawned.mockImplementationOnce((_physics, _at, _budget, _now, _reach, cap) => cap! + 48).mockImplementationOnce(function (this: BlockoutColliders) {
      this.held = true;
      return 0;
    });
    room.step();
    expect(respawned).toHaveBeenCalledTimes(2);
    expect(isDead(room.state(id)!)).toBe(true);
    room.step();
    checkMiami(nearest(sea));
  });

  it('steps around a blocked stand and uses the actual raised floor at the clear spot', async () => {
    await room.prepareStart('miami');
    room.miami.wakeFor(beach.x, beach.z);
    const physics = room.sim.physics;
    // The post catches the capsule but misses the centre ray. The first clear candidate is on a raised landing.
    physics.addZonePosts('miami', -1, [{ x: beach.x + 0.25, z: beach.z, y: 0, height: 2, radius: 0.1 }]);
    physics.addZoneMesh('miami', {
      key: -1, x: beach.x + 1.5, z: beach.z,
      vertices: new Float32Array([-0.5, 1, -0.5, -0.5, 1, 0.5, 0.5, 1, 0.5, 0.5, 1, -0.5]),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    expect(physics.standingAt(beach.x, beach.z).clear).toBe(false);
    kill(ocean);
    beforeRespawn();
    room.step();
    checkMiami(beach);
    expect(room.state(id)).toMatchObject({ x: beach.x + 1.5, y: 1, z: beach.z });
  });
});

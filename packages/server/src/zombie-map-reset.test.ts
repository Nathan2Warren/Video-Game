import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics, MAX_HEALTH, MessageType, type RebuildMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * Regression: a Zombie Survival room kept every building the last game blew up, its fires and soot, broken windows,
 * mansion walls and knocked props into the next game (the 10-minute rebuild never came while players stayed near).
 * Once the result screen goes, the whole map stands up again.
 */
describe('Zombie Survival map reset between games', () => {
  let room: Room;
  afterEach(() => room.dispose());

  /** Ends the room's game and steps past the result screen. */
  function endGame(r: Room): void {
    Object.assign(r.zombies.waves, { phase: 'over', nextAt: r.tick + 2 });
    for (let i = 0; i < 4; i++) r.step();
    // Past the result screen (a player on the start marker may already have the next countdown going).
    expect(['idle', 'countdown']).toContain(r.zombies.waves.phase);
  }

  function wreck(r: Room) {
    const sim = r.sim;
    const house = sim.destruction.buildings.find((b) => b.id === 'house-1')!;
    const shop = sim.destruction.buildings.find((b) => b.id === 'shops-s1')!;
    // A whole building down and a hole in another.
    sim.breakChunks(sim.destruction.chunks.filter((c) => c.building === house.id).map((c) => c.id));
    sim.breakChunks(sim.destruction.near(shop.footprint.x + shop.footprint.w / 2, 1, shop.footprint.z, 3));
    // A fire in a third, broken windows, a mansion wall and a sunbed.
    const deco = sim.destruction.buildings.find((b) => b.id === 'deco-w1')!;
    const cell = r.buildingFire.cells.inBuilding(deco.index)[0]!;
    expect(r.buildingFire.light(cell, r.tick)).toBe(true);
    r.glass.breakNear(deco.footprint.x, 3, deco.footprint.z, 30);
    const wall = sim.walls.panels[0]!;
    sim.blastWalls(wall.x, 1, wall.z, 50);
    const prop = sim.props.props[0]!;
    sim.blastProps(prop.x, prop.z, 4, 10);
    r.step();
    expect(sim.destruction.downIn(house)).toBe(house.count);
    expect(sim.destruction.downIn(shop)).toBeGreaterThan(0);
    expect(r.buildingFire.burningCount).toBeGreaterThan(0);
    expect(r.glass.count).toBeGreaterThan(0);
    expect(sim.walls.broken.size).toBeGreaterThan(0);
    expect(sim.props.knocked.size).toBeGreaterThan(0);
    return { house, shop, deco };
  }

  it('stands every building up, puts out fires, mends glass, walls and props once the result screen goes', () => {
    room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, peds: 0, traffic: 0, mode: 'zombies' });
    const watcher = room.addPlayer();
    const { house, shop } = wreck(room);
    // Someone stands by (they'd hold any ordinary rebuild) and another stands in the ruin.
    room.sim.setPlayer(watcher.id, { x: house.footprint.x, y: 0, z: house.footprint.z + house.footprint.d / 2 + 6, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const inside = room.addPlayer();
    room.sim.setPlayer(inside.id, { x: house.footprint.x, y: 0, z: house.footprint.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const sent: RebuildMessage[] = [];
    room.rebuilds.flush([watcher.id], () => {});
    endGame(room);
    room.rebuilds.flush([watcher.id], (_id, m) => sent.push(m));

    expect(room.sim.destruction.downIn(house)).toBe(0);
    expect(room.sim.destruction.downIn(shop)).toBe(0);
    // (The burning one counts as damaged too, so it stands up fresh with them.)
    expect(sent.flatMap((m) => m.buildings)).toEqual(expect.arrayContaining([house.index, shop.index]));
    expect(sent.every((m) => m.type === MessageType.Rebuild)).toBe(true);
    expect(room.buildingFire.burningCount).toBe(0);
    expect(room.buildingFire.state().cells).toEqual([]);
    expect(room.glass.count).toBe(0);
    expect(room.sim.walls.broken.size).toBe(0);
    expect(room.sim.props.knocked.size).toBe(0);
    // Both players return to the lobby, clear of rising walls.
    const p = room.sim.players.get(inside.id)!;
    expect(room.rebuilds.inFootprint(house, p.x, p.y, p.z)).toBe(false);
    expect(room.sim.players.get(watcher.id)!.z).toBeCloseTo(room.spawnPoint(watcher.id).z, 0);
    // A newcomer hears of no losses.
    const late = room.addPlayer();
    expect(room.takeChunks(late.id)).toEqual([]);
  });

  it('resets the squad, bought equipment and damaged vehicles even without a collapsed building', () => {
    room = new Room(CITY_WITH_BASE, { mode: 'zombies', traffic: 0, peds: 0 });
    const { id } = room.addPlayer();
    room.step();
    const kit = room.combat.kit(id);
    const [car, home] = [...room.sim.spawns][0]!;
    const vehicle = room.sim.vehicles.get(car)!;
    Object.assign(vehicle, { x: home.x + 15, health: 0, wrecked: true });
    room.combat.wrecks.set(car, room.tick);
    room.combat.arms.get(id)!.bought = 8;
    room.sim.players.get(id)!.x += 22;
    room.combat.hurt(id, 999, room.tick);
    room.step();
    expect(room.zombies.waves.phase).toBe('over');
    expect(vehicle.wrecked).toBe(true);
    endGame(room);
    expect(room.combat.wrecks.has(car)).toBe(false);
    expect(vehicle.wrecked).toBeFalsy();
    expect(vehicle.x).toBeCloseTo(home.x, 0);
    expect(room.sim.players.get(id)!.health).toBe(MAX_HEALTH);
    expect(room.sim.players.get(id)!.x).toBeCloseTo(room.spawnPoint(id).x, 0);
    expect(room.combat.kit(id)).toEqual(kit);
    expect(room.zombies.isPlaying(id)).toBe(true);
  });

  it('leaves a free roam room to its usual 10-minute rebuild', () => {
    room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, peds: 0, traffic: 0 });
    room.addPlayer();
    const { house } = wreck(room);
    for (let i = 0; i < 4; i++) room.step();
    expect(room.sim.destruction.downIn(house)).toBe(house.count);
  });
});

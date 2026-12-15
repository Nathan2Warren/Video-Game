import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, CITY_WITH_BASE, initPhysics, MAX_HEALTH, MAX_OFFICERS, POLICE_LOOK, TICK_HZ, ZOMBIE_ALLIES } from '@game/shared';
import { POPULATION, populationLimit } from './city-population';
import { BANK_RESPAWN_SECONDS } from './bank';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup(mode: 'free' | 'zombies' = 'zombies', layout = CITY) {
  const room = new Room(layout, { mode, peds: 8, police: true, cruisers: false });
  onTestFinished(() => room.dispose());
  const id = room.addPlayer().id;
  room.step();
  const { peds, police, zombies } = room;
  const walkers = () => [...peds.peds.values()].filter((p) => !p.posted && !p.isle);
  const refill = () => {
    for (let i = 0; i < 10; i++) {
      room.tick += 20 - room.tick % 20;
      peds.step(room.tick);
    }
  };
  const newGame = () => {
    room.state(id)!.health = 0;
    zombies.step(++room.tick);
    expect(zombies.waves.phase).toBe('over');
    room.tick = zombies.waves.nextAt;
    zombies.step(room.tick);
    room.state(id)!.health = MAX_HEALTH;
    zombies.step(++room.tick);
    expect(zombies.waves.phase).toBe('countdown');
  };
  return { room, id, peds, police, zombies, walkers, refill, newGame };
}

describe('Survival population', () => {
  it('drains each configured pool at the city transitions, isolated from Free Roam', () => {
    const room = new Room(CITY, { mode: 'zombies', traffic: 20, peds: 20, police: true });
    onTestFinished(() => room.dispose());
    const free = setup('free');
    const id = room.addPlayer().id;
    room.step();
    const { zombies, traffic, peds, police } = room;
    const player = room.state(id)!;
    player.x = player.z = 4000;
    for (const [wave, resolved, cars, walkers, response] of [
      [1, 0, 20, 20, 20], [2, 18, 14, 15, 15], [4, 0, 7, 8, 8],
      [5, 36, 2, 3, 0], [7, 0, 0, 1, 0], [8, 54, 0, 0, 0],
    ] as const) {
      Object.assign(zombies.waves, { phase: 'wave', wave, quota: 12 * (wave + 1), resolved, toSpawn: 1, nextAt: 9999 });
      room.tick += 60;
      zombies.step(room.tick);
      traffic.step(room.tick - 1);
      peds.step(room.tick - 1);
      expect(traffic.drivers.size).toBe(cars);
      expect([...peds.peds.values()].filter((p) => !p.posted)).toHaveLength(walkers);
      expect(police.responseLimit(20)).toBe(response);
      expect(police.canReinforce(id, 5)).toBe(response > 0);
      expect(free.police.responseLimit(20)).toBe(20);
      expect(free.walkers()).toHaveLength(8);
      expect(populationLimit(0, traffic.population.traffic)).toBe(0);
    }
    player.health = 0;
    zombies.step(++room.tick);
    expect(traffic.population).toBe(POPULATION.isolation);
    zombies.step(zombies.waves.nextAt);
    expect(traffic.population).toBe(POPULATION.outbreak);
    expect(peds.population).toBe(POPULATION.outbreak);
    expect(police.responseLimit(20)).toBe(20);
  });

  it('leaves stolen and occupied cars in place through Isolation', () => {
    const room = new Room(CITY, { mode: 'zombies', traffic: 8 });
    onTestFinished(() => room.dispose());
    const player = room.addPlayer();
    const { traffic, sim } = room;
    const [taken, occupied] = [...traffic.drivers.keys()];
    const car = sim.vehicles.get(taken!)!;
    car.ai = false;
    car.driver = player.id;
    const p = room.state(player.id)!;
    p.x = p.z = 4000;
    p.vehicle = occupied!;
    traffic.population = POPULATION.isolation;
    traffic.step(60);
    expect(sim.vehicles.has(taken!)).toBe(true);
    expect(sim.vehicles.has(occupied!)).toBe(true);
    p.vehicle = 0;
    traffic.step(75);
    expect(traffic.drivers.size).toBe(0);
    expect(sim.vehicles.has(taken!)).toBe(true);
  });

  it('lets visible walkers flee, protects an active pursuit and stops fresh dispatch', () => {
    const { room, id, police, peds, walkers, zombies } = setup();
    police.record(id, 'shooting', room.tick);
    police.hold(id, 91);
    police.step(91);
    expect(police.crewSize(id)).toBe(1);
    const p = walkers()[0]!;
    const player = room.state(id)!;
    player.x = p.x;
    player.z = p.z;
    Object.assign(zombies.waves, { phase: 'wave', wave: 9, toSpawn: 1, nextAt: 9999 });
    zombies.step(92);
    peds.step(100);
    expect(peds.isAlive(p.id)).toBe(true);
    expect(p.fleeUntil).toBeGreaterThan(100);
    police.record(id, 'officer', 188);
    police.hold(id, 190);
    police.step(190);
    expect(police.crewSize(id)).toBe(1);
    expect(police.sessions.get(id)!.heat).toBeGreaterThan(0);
    player.x += 1000;
    peds.step(200);
    expect(peds.isAlive(p.id)).toBe(false);
  });

  it('keeps converted walkers and dead beat officers out across waves, then restores the next game', () => {
    const { room, peds, walkers, refill, zombies, newGame } = setup();
    const [turned, officer, civilian] = walkers();
    peds.take(turned!.id, true);
    officer!.look = POLICE_LOOK;
    peds.damage(officer!.id, 999, room.tick);
    civilian!.look = 0;
    peds.damage(civilian!.id, 999, room.tick);
    room.tick += 60 * TICK_HZ;
    Object.assign(zombies.waves, { phase: 'breather', nextAt: room.tick });
    zombies.step(room.tick);
    expect(zombies.waves.wave).toBe(2);
    refill();
    expect(walkers()).toHaveLength(6);
    newGame();
    refill();
    expect(walkers()).toHaveLength(8);
  });

  it('keeps a turned bank employee out of their fixed post and never duplicates their id', () => {
    const { room, id: player, peds, zombies, newGame } = setup();
    const id = room.bank.site.pedBase;
    const employee = peds.peds.get(id)!;
    zombies.waves.nextAt = room.tick;
    room.step();
    const attacker = [...zombies.zombies.values()][0]!;
    Object.assign(room.state(player)!, { x: employee.x, z: employee.z + 25 });
    for (let i = 0; i < TICK_HZ && peds.isPed(id); i++) {
      Object.assign(attacker, { x: employee.x, y: employee.y, z: employee.z + 1 });
      zombies.step(++room.tick);
    }
    expect(zombies.isZombie(id)).toBe(true);
    const tryRehire = () => {
      room.bank.step(room.tick);
      room.tick = (Math.ceil(room.tick / 15) + 1) * 15 + BANK_RESPAWN_SECONDS * TICK_HZ;
      room.bank.step(room.tick);
    };
    tryRehire();
    expect(peds.isPed(id)).toBe(false);
    expect(room.snapshotPeds().filter((p) => p.id === id)).toHaveLength(1);
    newGame();
    tryRehire();
    expect(peds.isAlive(id)).toBe(true);
    expect(zombies.isZombie(id)).toBe(false);
  });

  it('distinguishes offscreen unloading from an islander or moving cast member turning', () => {
    const { room, id, peds, refill, walkers, newGame } = setup('zombies', CITY_WITH_BASE);
    const visit = (x: number) => {
      Object.assign(room.state(id)!, { x, z: -4 });
      refill();
      return peds.isleIds([]);
    };
    const islanders = visit(4720);
    expect(islanders).toHaveLength(peds.isleMax);
    peds.take(islanders[0]!, true);
    expect(visit(0)).toHaveLength(0);
    expect(visit(4720)).toHaveLength(peds.isleMax - 1);
    expect(walkers()).toHaveLength(8);
    const post = (x: number) => peds.postPartier(x, 0, 0, 1, 0, 'march:3');
    peds.dismiss(post(25));
    const actor = post(35);
    expect(peds.isAlive(actor)).toBe(true);
    peds.take(actor, true);
    expect(peds.isAlive(post(45))).toBe(false);
    newGame();
    expect(peds.isAlive(post(55))).toBe(true);
    expect(visit(4720)).toHaveLength(peds.isleMax);
  });

  it('does not send another outbreak squad on a timer or on the next wave', () => {
    const { room, zombies, newGame } = setup();
    expect(zombies.allies.size).toBe(ZOMBIE_ALLIES);
    for (const ally of zombies.allies.values()) zombies.damage(ally.id, 999, room.tick);
    room.tick += 30 * TICK_HZ;
    Object.assign(zombies.waves, { phase: 'breather', nextAt: room.tick });
    zombies.step(room.tick);
    expect(zombies.allies.size).toBe(0);
    newGame();
    expect(zombies.allies.size).toBe(ZOMBIE_ALLIES);
  });

  it('counts killed and turned officers against the response, but not a recall', () => {
    const { room, id, police, newGame } = setup();
    const dispatch = () => {
      room.tick += 90;
      police.hold(id, room.tick);
      police.step(room.tick);
      return police.crewSize(id);
    };
    police.record(id, 'shooting', room.tick);
    expect(dispatch()).toBe(1);
    police.remove(police.targets()[0]!.id);
    expect(dispatch()).toBe(1);
    police.take(police.targets()[0]!.id);
    expect(dispatch()).toBe(0);
    police.record(id, 'officer', room.tick);
    expect(dispatch()).toBe(1);
    police.damage(police.targets()[0]!.id, 999, room.tick);
    expect(dispatch()).toBe(0);
    expect(police.canReinforce(id, 2)).toBe(false);
    for (let i = 2; i < MAX_OFFICERS; i++) police.take(police.deploy(id, 0, 0, 0, room.tick));
    const other = room.addPlayer().id;
    expect(police.canReinforce(other, 1)).toBe(false);
    room.removePlayer(other);
    newGame();
    expect(dispatch()).toBe(1);
  });

  it('keeps normal street recruitment and dispatch in Free Roam', () => {
    const { room, id, police, peds, walkers, refill } = setup('free');
    peds.take(walkers()[0]!.id);
    refill();
    expect(walkers()).toHaveLength(8);
    police.record(id, 'shooting', room.tick);
    police.take(police.deploy(id, 0, 0, 0, room.tick));
    police.step(room.tick);
    expect(police.crewSize(id)).toBe(1);
  });
});

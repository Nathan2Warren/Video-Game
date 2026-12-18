import { beforeAll, expect, it, onTestFinished } from 'vitest';
import { CITY, initPhysics, ZOMBIE_ZONE } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function fight() {
  const room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
  onTestFinished(() => room.dispose());
  const { id } = room.addPlayer();
  room.step();
  const game = room.zombies;
  const w = game.waves;
  w.nextAt = room.tick;
  room.step();
  game.allies.clear();
  const p = room.state(id)!;
  room.sim.setPlayer(id, { ...p, x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z });
  const [boomer] = [...game.zombies.values()];
  Object.assign(boomer!, { x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z + 2, strain: 'boomer' });
  const kill = () => game.damage(boomer!.id, 1000, room.tick);
  return { room, game, w, id, kill, boomer: boomer! };
}

it('bursts only once, then keeps the last wave open for five extra runners', () => {
  const { room, game, w, id, kill, boomer } = fight();
  const initial = game.zombies.size;
  w.toSpawn = 0;
  for (const z of game.zombies.values()) if (z !== boomer) game.damage(z.id, 999, room.tick);
  expect(kill()).toBe(true);
  expect(kill()).toBe(false);
  expect(room.state(id)!.health).toBe(85);
  expect(room.combat.takeBlasts()).toHaveLength(1);
  room.step();
  const extra = [...game.zombies.values()].filter(z => z.health > 0);
  expect(extra).toHaveLength(5);
  expect(game.stateFor(id).left).toBe(5);
  for (const z of extra) {
    expect(z).toMatchObject({ strain: 'ordinary', runner: true, scheduled: false });
    game.damage(z.id, 999, room.tick);
  }
  room.step();
  expect(w).toMatchObject({ phase: 'breather', resolved: initial, kills: initial + 5 });
});

it('blocks blast damage behind a wall and queues runners when the street fills', () => {
  const { room, game, w, id, kill } = fight();
  room.sim.physics.addStatic({ x: ZOMBIE_ZONE.x, y: 1.5, z: ZOMBIE_ZONE.z + 1, hx: 2, hy: 1.5, hz: 0.1 });
  for (let i = 0; i < 8; i++) {
    w.nextAt = room.tick;
    room.step();
  }
  expect(kill()).toBe(true);
  expect(room.state(id)!.health).toBe(100);
  room.step();
  const live = [...game.zombies.values()].filter(z => z.health > 0);
  expect(live).toHaveLength(w.releaseLimit);
  expect(live.filter(z => !z.scheduled)).toHaveLength(1);
  expect(game.stateFor(id).left).toBe(w.quota - 1 + 5);
  for (const z of live.slice(0, 4)) game.damage(z.id, 999, room.tick);
  room.step();
  expect([...game.zombies.values()].filter(z => !z.scheduled)).toHaveLength(5);
});

it.each([[4, 5], [4.01, 0]])('only calls runners at most four metres away (%sm)', (distance, runners) => {
  const { room, game, w, id, kill, boomer } = fight();
  boomer.z = room.state(id)!.z + distance;
  kill();
  room.step();
  expect(room.combat.takeBlasts()).toHaveLength(1);
  expect(game.stateFor(id).left).toBe(w.quota - 1 + runners);
  expect(room.state(id)!.health).toBe(100);
});

import { beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import {
  CITY, initPhysics, panelHP, POWER_LIFETIME, POWER_LIMIT, POWER_TICKS, reserveFull, TICK_HZ,
  Weapon, WEAPONS, ZOMBIE_HIT_POINTS, ZOMBIE_KILL_POINTS, ZOMBIE_WAVE_POINTS, type PowerKind,
} from '@game/shared';
import { PowerUps } from './powerups';
import { Room } from './room';

beforeAll(() => initPhysics());
const street = { x: 30, y: 0, z: -216 };

function fight(pair = false, seed = 1) {
  const room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0, seed });
  onTestFinished(() => room.dispose());
  const { id } = room.addPlayer();
  const mate = pair ? room.addPlayer().id : id;
  const game = room.zombies;
  const { powers, waves } = game;
  room.step();
  waves.nextAt = room.tick;
  room.step();
  waves.nextAt += 60 * TICK_HZ;
  game.allies.clear();
  room.sim.setPlayer(id, { ...room.state(id)!, ...street });
  if (pair) room.sim.setPlayer(mate, { ...room.state(mate)!, ...street, x: 35 });
  const collect = (kind: PowerKind) => {
    powers.place(kind, street, room.tick);
    room.step();
    expect(powers.state()?.last?.kind).toBe(kind);
  };
  return { room, id, mate, game, powers, waves, collect, infected: [...game.zombies.values()] };
}

it('rolls only on credited kills and caps a burst at one pickup, including area kills', () => {
  // Seed 18 rolls Nuke on the first qualifying kill.
  const { room, id, game, powers, infected } = fight(false, 18);
  const roll = vi.spyOn(powers, 'roll');
  game.damage(infected[0]!.id, 9999, room.tick);
  game.damage(infected[1]!.id, 1, room.tick, id);
  expect(roll).not.toHaveBeenCalled();
  for (const z of infected.slice(1)) {
    Object.assign(z, street, { x: 34 });
    game.damage(z.id, 9999, room.tick, id, 'other');
  }
  expect(roll).toHaveBeenCalledTimes(infected.length - 1);
  expect(powers.state()?.pickups).toMatchObject([{ kind: 'nuke', x: 34, z: -216, expiresAt: room.tick + POWER_LIFETIME }]);
  for (let i = 0; i < POWER_LIMIT; i++) powers.place('max', street, room.tick);
  expect(powers.state()?.pickups).toHaveLength(POWER_LIMIT);
});

it('enforces a squad cooldown even with a guaranteed drop on every roll', () => {
  const { game, room, waves } = fight();
  const rng = { next: () => 0, int: () => 0 };
  const powers = new PowerUps(room.sim, game.barricades, waves, () => {}, rng);
  powers.roll(street, room.tick);
  powers.roll(street, room.tick);
  powers.roll(street, room.tick + 4 * TICK_HZ - 1);
  expect(powers.state()?.pickups).toHaveLength(1);
  powers.roll(street, room.tick + 4 * TICK_HZ);
  expect(powers.state()?.pickups).toHaveLength(2);
});

it('refuses collection through a barricade, from another floor, down, seated or outside the roster', () => {
  const { room, game, powers, id } = fight();
  const standing = new Set([id]);
  powers.place('double', { ...street, z: street.z + 1.2 }, room.tick);
  const tick = room.tick + 1;
  const p = room.state(id)!;
  game.barricades.panels.push({ id: 1, ...street, z: street.z + 0.6, yaw: 0, hp: 70 });
  powers.step(tick, standing);
  game.barricades.panels.length = 0;
  p.y += 3;
  powers.step(tick + 1, standing);
  p.y = 0;
  p.down = true;
  powers.step(tick + 2, standing);
  p.down = false;
  p.vehicle = 101;
  powers.step(tick + 3, standing);
  p.vehicle = 0;
  powers.step(tick + 4, new Set());
  expect(powers.state()?.pickups).toHaveLength(1);
  powers.step(tick + 5, standing);
  expect(powers.state()?.effects).toEqual([{ kind: 'double', until: tick + 5 + POWER_TICKS.double }]);
});

it('expires on the 15-second boundary before collecting, without streaming countdown updates', () => {
  const { room, powers, waves, id } = fight();
  powers.place('insta', street, room.tick);
  const revision = waves.revision;
  powers.step(room.tick, new Set([id]));
  powers.step(room.tick + POWER_LIFETIME - 1, new Set());
  expect(waves.revision).toBe(revision);
  expect(powers.state()?.pickups).toHaveLength(1);
  powers.step(room.tick + POWER_LIFETIME, new Set([id]));
  expect(powers.state()).toBeUndefined();
  expect(waves.revision).toBe(revision + 1);
});

it.each(['max', 'double'] as const)('announces %s for eight seconds to both players independently of effect duration', kind => {
  const { room, game, id, mate, powers, collect } = fight(true);
  collect(kind);
  const until = room.tick + 8 * TICK_HZ;
  const players = new Set([id, mate]);
  powers.step(until - 1, players);
  for (const player of players) expect(game.stateFor(player).powers?.last).toMatchObject({ kind, until });
  powers.step(until, players);
  expect(powers.state()?.last).toBeUndefined();
  expect(powers.active(kind, until)).toBe(kind === 'double');
});

it('shares timed powers, refreshes instead of stacking, and clears them at game over', () => {
  const { room, game, id, mate, collect, powers } = fight(true);
  collect('adrenaline');
  collect('adrenaline');
  const until = room.tick + POWER_TICKS.adrenaline;
  expect(game.stateFor(mate).powers?.effects).toEqual([{ kind: 'adrenaline', until }]);
  for (const player of [id, mate]) {
    expect(room.sim.adrenaline?.(player)).toBe(true);
    expect(game.powerActive(player, 'adrenaline', until - 1)).toBe(true);
    expect(game.powerActive(player, 'adrenaline', until)).toBe(false);
  }
  expect(game.powerActive(99999, 'adrenaline', room.tick)).toBe(false);
  powers.place('carpenter', { ...street, x: 34 }, room.tick);
  room.removePlayer(mate);
  room.removePlayer(id);
  room.step();
  expect(game.waves.phase).toBe('over');
  expect(powers.state()).toBeUndefined();
});

it('doubles hit, kill and wave scores once and only gives Insta-Kill to survivors', () => {
  const { room, game, mate, id, waves, collect, infected } = fight(true);
  const target = infected[0]!;
  collect('double');
  collect('insta');
  target.strain = 'guard';
  waves.toSpawn = 0;
  expect(game.damage(target.id, 1, room.tick)).toBe(false);
  expect(game.damage(target.id, 1, room.tick, mate, 'body')).toBe(true);
  expect(game.damage(target.id, 1, room.tick, mate, 'body')).toBe(false);
  for (const z of infected.slice(1)) game.damage(z.id, 9999, room.tick);
  room.step();
  expect(game.stateFor(mate)).toMatchObject({
    myKills: 1, points: 2 * (ZOMBIE_HIT_POINTS + ZOMBIE_KILL_POINTS.body + ZOMBIE_WAVE_POINTS),
  });
  expect(game.points(id)).toBe(2 * ZOMBIE_WAVE_POINTS);
  expect(waves.kills).toBe(infected.length);
});

it('never stacks Double Points with Blood Moon on a hit, kill or clear', () => {
  const { waves, id, room, game, collect, infected } = fight();
  collect('double');
  waves.event = 'blood-moon';
  waves.toSpawn = 0;
  game.damage(infected[0]!.id, 9999, room.tick, id, 'body');
  for (const z of infected.slice(1)) game.damage(z.id, 9999, room.tick);
  room.step();
  expect(game.points(id)).toBe(2 * (ZOMBIE_HIT_POINTS + ZOMBIE_KILL_POINTS.body + ZOMBIE_WAVE_POINTS));
});

it('fills both kits once on simultaneous contact and shows only virtual rounds during Infinite Ammo', () => {
  const { room, id, mate, collect, powers } = fight(true);
  const w = Weapon.Sidearm;
  const arms = room.combat.arms;
  room.sim.setPlayer(mate, { ...room.state(mate)!, ...street, x: 30.9 });
  for (const a of arms.values()) a.ammo[w] = a.reserve![w] = 0;
  const fill = vi.spyOn(room.combat, 'maxAmmo');
  collect('max');
  expect(fill).toHaveBeenCalledTimes(2);
  for (const player of [id, mate]) {
    expect(arms.get(player)!.ammo[w]).toBe(WEAPONS[w]!.magazine);
    expect(arms.get(player)!.reserve![w]).toBe(reserveFull(w));
  }
  arms.get(mate)!.ammo[w] = 0;
  collect('infinite');
  const magazine = () => room.snapshotPlayers().find(p => p.id === mate)!.ammo;
  expect(magazine()).toBe(WEAPONS[w]!.magazine);
  expect(arms.get(mate)!.ammo[w]).toBe(0);
  powers.step(room.tick + POWER_TICKS.infinite, new Set([id, mate]));
  expect(magazine()).toBe(0);
  expect(powers.state()).toBeUndefined();
});

it('Carpenter repairs surviving barricades and mounted doors to their own limits', () => {
  const { game, powers, id, room } = fight();
  const panels = game.barricades;
  panels.panels.push({ id: 1, ...street, z: -220, yaw: 0, hp: 11 },
    { id: 2, ...street, z: -224, yaw: 0, hp: 6, socket: 1, open: true });
  const revision = panels.revision;
  powers.place('carpenter', street, room.tick);
  powers.step(room.tick + 1, new Set([id]));
  expect(panels.revision).toBe(revision + 1);
  expect(panels.panels.map(p => p.hp)).toEqual(panels.panels.map(panelHP));
  expect(panels.panels[1]!.open).toBe(true);
});

it('Nuke resolves only living infected, skips Boomer retaliation and never rolls another pickup', () => {
  const { room, game, id, collect, waves, infected, powers } = fight();
  const roll = vi.spyOn(powers, 'roll');
  const queued = waves.toSpawn;
  const health = room.state(id)!.health;
  Object.assign(infected[0]!, street, { strain: 'boomer', x: 32 });
  game.damage(infected[1]!.id, 9999, room.tick);
  collect('nuke');
  expect(room.state(id)!.health).toBe(health);
  expect(room.combat.takeBlasts()).toHaveLength(0);
  expect(roll).not.toHaveBeenCalled();
  expect(waves).toMatchObject({ phase: 'wave', toSpawn: queued, resolved: infected.length, kills: infected.length });
  expect(game.stateFor(id)).toMatchObject({ myKills: 0, left: queued, powers: { pickups: [] } });
  expect(infected.every(z => z.health === 0)).toBe(true);
  waves.nextAt = room.tick;
  room.step();
  expect(waves.toSpawn).toBeLessThan(queued);
  expect(game.stateFor(id).left).toBe(queued);
  expect([...game.zombies.values()].some(z => z.health > 0)).toBe(true);
});

it('keeps the batch due on the pickup tick and the mini-horde queued by an earlier Boomer', () => {
  const { room, game, waves, id, collect, infected } = fight();
  const remaining = waves.toSpawn;
  Object.assign(infected[0]!, street, { strain: 'boomer', x: 33 });
  game.damage(infected[0]!.id, 9999, room.tick);
  waves.nextAt = room.tick + 1;
  collect('nuke');
  const active = [...game.zombies.values()].filter(z => z.health > 0);
  expect(active.filter(z => !z.scheduled)).toHaveLength(5);
  expect(active.some(z => z.scheduled)).toBe(true);
  expect(game.stateFor(id).left).toBe(remaining + 5);
  expect(waves.resolved).toBe(infected.length);
});

it('a Nuke can finish the last active group and still pays the normal clear bonus exactly once', () => {
  const { room, id, game, waves, collect } = fight();
  waves.toSpawn = 0;
  collect('nuke');
  expect(waves.phase).toBe('breather');
  room.step();
  expect(game.points(id)).toBe(ZOMBIE_WAVE_POINTS);
});

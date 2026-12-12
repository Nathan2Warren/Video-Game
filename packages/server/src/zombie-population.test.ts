import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { CITY, CITY_WITH_BASE, initPhysics, MAX_HEALTH, MAX_OFFICERS, POLICE_LOOK, TICK_HZ, ZOMBIE_ALLIES } from '@game/shared';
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

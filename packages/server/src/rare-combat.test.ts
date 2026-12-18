import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import {
  Buttons, CITY, DeathCause, MAX_HEALTH, PERSON_BURN_PERIOD, RARE_PERKS, SHOULDER_OFFSET, WEAPONS, Weapon,
  ZOMBIE_ZONE, burnDamage, idleInput, initPhysics, weaponBit,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

// Let the room enroll the squad and spawn two batches. Then hold everyone still and fire real inputs
// against the recorded targets, so an officer can't accidentally finish one of the test victims.
function squad(weapon: number, rare = true) {
  const room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0 });
  onTestFinished(() => room.dispose());
  const { combat, zombies } = room;
  const id = room.addPlayer().id;
  const ally = room.addPlayer().id;
  const { x, z } = ZOMBIE_ZONE;
  const at = (side: number, distance: number) => ({ x: x + SHOULDER_OFFSET + side, y: 0, z: z - distance });
  const me = room.sim.players.get(id)!;
  const friend = room.sim.players.get(ally)!;
  Object.assign(me, at(-SHOULDER_OFFSET, 0));
  Object.assign(friend, at(-0.8, 5));
  zombies.step(1);
  zombies.step(zombies.waves.nextAt);
  zombies.step(zombies.waves.nextAt);
  const enemies = [...zombies.zombies.values()];
  for (const enemy of enemies) Object.assign(enemy, at(-10, 0), { health: 100, maxHealth: 100, strain: 'ordinary', runner: false });
  const officer = [...zombies.allies.values()][0]!;
  Object.assign(officer, at(-1.6, 5));
  const enemy = (i: number, side: number, distance = 5, health = 100) =>
    Object.assign(enemies[i]!, at(side, distance), { health, maxHealth: health });
  const tick = 1000;
  expect(combat.give(id, weapon, tick - 10, undefined, rare)).toBe(true);
  combat.draw(id, weapon, tick - 10);
  const fire = (head = false, health = MAX_HEALTH) => {
    combat.step(tick);
    combat.takeShots();
    me.health = health;
    combat.input(id, { ...idleInput(1), view: tick, buttons: Buttons.Fire, yaw: 0, pitch: head ? 0.024 : -0.065 }, tick);
    expect(combat.arms.get(id)!.ammo[weapon]).toBe(WEAPONS[weapon]!.magazine - 1);
    return combat.takeShots();
  };
  return { combat, room, zombies, me, friend, officer, id, ally, enemy, fire, at, tick };
}

describe('Rare survival shots', () => {
  it('ignites only the pellet victim once, without spreading to the squad, and expires on time', () => {
    const { combat, friend, ally, enemy, fire, tick } = squad(Weapon.Shotgun);
    const first = enemy(0, 0, 5, 800);
    const nearby = enemy(1, 0.8);
    expect(fire().filter(s => s.target === first.id).length).toBeGreaterThan(1);
    const after = first.health;
    expect(combat.burningList()).toEqual([first.id]);
    for (let i = 1; i <= RARE_PERKS.burnTicks; i++) combat.step(tick + i);
    const pulses = Math.floor((RARE_PERKS.burnTicks - 1) / PERSON_BURN_PERIOD);
    expect(first.health).toBe(after - pulses * burnDamage(first.maxHealth));
    expect(combat.burningList()).toEqual([]);
    expect(combat.isBurning(ally)).toBe(false);
    expect(friend.health).toBe(MAX_HEALTH);
    expect(nearby.health).toBe(100);
  });

  it('credits the burn kill to the shooter after changing weapons', () => {
    const { combat, zombies, id, enemy, fire, tick } = squad(Weapon.Shotgun);
    const victim = enemy(0, 0, 5, 500);
    fire();
    combat.draw(id, Weapon.Sidearm, tick);
    victim.health = 1;
    combat.step(tick + PERSON_BURN_PERIOD);
    expect(victim.health).toBe(0);
    expect(zombies.stateFor(id).myKills).toBe(1);
  });

  it('does not set a cinder on fire', () => {
    const { combat, enemy, fire } = squad(Weapon.Shotgun);
    const first = enemy(0, 0, 5, 500);
    first.strain = 'cinder';
    fire();
    expect(first.health).toBeLessThan(500);
    expect(combat.isBurning(first.id)).toBe(false);
  });

  it('keeps the source of an existing fire when pellets hit someone already alight', () => {
    const { combat, enemy, fire, tick, ally } = squad(Weapon.Shotgun);
    const first = enemy(0, 0, 5, 500);
    combat.ignite(first.id, tick, ally);
    const burn = { ...combat.burningPeople.get(first.id) };
    fire();
    expect(combat.burningPeople.get(first.id)).toEqual(burn);
  });

  it('bursts once on a sniper headshot, caps nearby victims and spares players and officers', () => {
    const { combat, zombies, id, friend, officer, enemy, fire } = squad(Weapon.Rifle);
    const first = enemy(0, 0);
    const bystanders = Array.from({ length: RARE_PERKS.blastTargets + 1 }, (_, i) => enemy(i + 1, 0.6 + i * 0.4));
    bystanders[0]!.health = 1;
    const hp = officer.health;
    expect(fire(true)[0]).toMatchObject({ target: first.id, head: true });
    expect(combat.takeBlasts()).toHaveLength(1);
    expect(zombies.stateFor(id).myKills).toBe(2);
    expect(bystanders[0]!.health).toBe(0);
    expect(bystanders[1]!.health).toBe(100 - RARE_PERKS.blastDamage);
    expect(bystanders.filter(z => z.health < 100)).toHaveLength(RARE_PERKS.blastTargets);
    expect(friend.health).toBe(MAX_HEALTH);
    expect(officer.health).toBe(hp);
  });

  it('does not burst on a sniper body shot', () => {
    const { combat, enemy, fire } = squad(Weapon.Rifle);
    const first = enemy(0, 0);
    expect(fire()[0]).toMatchObject({ target: first.id, head: false });
    expect(combat.takeBlasts()).toHaveLength(0);
  });

  it('chains the SMG to two different infected, measuring each jump from the last and crediting the kills', () => {
    const { friend, zombies, id, enemy, fire } = squad(Weapon.Smg);
    const first = enemy(0, 0);
    const second = enemy(1, 1.5, 5, 1);
    const third = enemy(2, 1.5, 8.5, 1);
    const fourth = enemy(3, 1.5, 10);
    const shots = fire();
    expect(shots.map(s => s.target)).toEqual([first.id, second.id, third.id]);
    expect(shots.map(s => s.effect)).toEqual([undefined, 'arc', 'arc']);
    expect(zombies.stateFor(id).myKills).toBe(2);
    expect(fourth.health).toBe(100);
    expect(friend.health).toBe(MAX_HEALTH);
  });

  it('skips a blocked arc target and cannot jump beyond the chain range', () => {
    const { room, enemy, fire, at } = squad(Weapon.Smg);
    const first = enemy(0, 0);
    const blocked = enemy(1, 0, 6);
    const open = enemy(2, 1.6);
    const far = enemy(3, 1.6, 10);
    room.zombies.barricades.panels.push({ id: 1, ...at(0, 5.5), yaw: 0, hp: 100 });
    expect(fire().map(s => s.target)).toEqual([first.id, open.id]);
    expect(open.health).toBe(100 - RARE_PERKS.chainDamage);
    expect(blocked.health).toBe(100);
    expect(far.health).toBe(100);
  });

  it.each([[100, 0], [1, RARE_PERKS.heal]])('heals a vampire rifle shooter only on a kill against %i hp', (hp, heal) => {
    const { enemy, fire, me } = squad(Weapon.Carbine);
    enemy(0, 0, 5, hp);
    fire(false, 70);
    expect(me.health).toBe(70 + heal);
  });

  it('caps vampire healing at full health and leaves a plain rifle unchanged', () => {
    for (const rare of [false, true]) {
      const { enemy, fire, me } = squad(Weapon.Carbine, rare);
      enemy(0, 0, 5, 1);
      fire(false, MAX_HEALTH - 1);
      expect(me.health).toBe(rare ? MAX_HEALTH : MAX_HEALTH - 1);
    }
  });

  it('attenuates a single LMG round through a line of infected, stopping at the target limit', () => {
    const { enemy, fire } = squad(Weapon.Lmg);
    const line = [5, 6, 7, 8].map((d, i) => enemy(i, 0, d));
    const shots = fire();
    expect(shots.map(s => s.target)).toEqual(line.slice(0, 3).map(z => z.id));
    expect(shots.map(s => s.effect)).toEqual([undefined, 'pierce', 'pierce']);
    for (let i = 0; i < 3; i++) expect(line[i]!.health).toBeCloseTo(100 - WEAPONS[Weapon.Lmg]!.damage * RARE_PERKS.pierceScale ** i);
    expect(line[3]!.health).toBe(100);
  });

  it('stops penetration at the first squadmate without hurting them', () => {
    const { enemy, fire, friend, at } = squad(Weapon.Lmg);
    enemy(0, 0);
    Object.assign(friend, at(0, 6));
    const behind = enemy(1, 0, 7);
    expect(fire()).toHaveLength(1);
    expect(friend.health).toBe(MAX_HEALTH);
    expect(behind.health).toBe(100);
  });

  it.each([Weapon.Smg, Weapon.Lmg, Weapon.Rifle])('stops weapon %i secondary damage at a solid wall', weapon => {
    const { enemy, fire, room, at } = squad(weapon);
    enemy(0, 0);
    const behind = enemy(1, 0, 7);
    room.sim.physics.addStatic({ ...at(0, 6), y: 1.5, hx: 2, hy: 1.5, hz: 0.2 });
    expect(fire(weapon === Weapon.Rifle)).toHaveLength(1);
    expect(behind.health).toBe(100);
  });

  it('loses the variant on death, including after picking up another copy of the ordinary gun', () => {
    const { combat, id, tick } = squad(Weapon.Smg);
    expect(combat.kit(id)?.rare).toBe(weaponBit(Weapon.Smg));
    combat.finishSurvivalDeath(id, tick, 0, DeathCause.Other);
    expect(combat.give(id, Weapon.Smg, tick + 1)).toBe(true);
    expect(combat.kit(id)?.rare).toBeUndefined();
  });

  it('rejects rare grants outside the five base weapons and outside survival', () => {
    const { combat, id, tick } = squad(Weapon.Carbine);
    expect(combat.give(id, Weapon.Launcher, tick, undefined, true)).toBe(false);
    const room = new Room(CITY, { mode: 'free', armory: 'street', peds: 0, traffic: 0 });
    onTestFinished(() => room.dispose());
    const player = room.addPlayer();
    expect(room.combat.give(player.id, Weapon.Smg, tick, undefined, true)).toBe(false);
  });
});

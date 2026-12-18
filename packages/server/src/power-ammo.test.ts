import { beforeAll, expect, it, onTestFinished } from 'vitest';
import { Buttons, CITY, idleInput, initPhysics, reserveFull, Weapon, WEAPONS, weaponBit } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup(mode: 'zombies' | 'free' = 'zombies') {
  const room = new Room(CITY, { mode, traffic: 0, peds: 0 });
  onTestFinished(() => room.dispose());
  const { id } = room.addPlayer();
  const combat = room.combat;
  const effects = { infinite: 0, adrenaline: 0 };
  room.zombies.powerActive = (who, kind, tick) =>
    who === id && (kind === 'infinite' || kind === 'adrenaline') && tick < effects[kind];
  room.step();
  const arms = combat.arms.get(id)!;
  const press = (buttons: number, tick: number) => combat.input(id, { ...idleInput(tick), buttons }, tick);
  return { combat, arms, press, id, effects };
}

it('Infinite Ammo interrupts a reload, keeps shot cadence and restores the empty gun on expiry', () => {
  const { combat, arms, press, effects } = setup();
  const gun = Weapon.Sidearm;
  arms.ammo[gun] = 0;
  const spare = arms.reserve![gun];
  press(Buttons.Reload, 2);
  expect(arms.reloadUntil).toBeGreaterThan(3);
  effects.infinite = 30;
  press(Buttons.Fire | Buttons.Reload, 3);
  press(Buttons.Fire, 4);
  expect(combat.takeShots()).toHaveLength(1);
  expect(arms.ammo[gun]).toBe(0);
  expect(arms.reserve![gun]).toBe(spare);
  expect(arms.reloadUntil).toBe(0);
  press(Buttons.Fire, 30);
  expect(combat.takeShots()).toHaveLength(0);
  expect(arms.reloadUntil).toBe(30 + WEAPONS[gun]!.reloadTicks);
});

it('Infinite Ammo stops an idle teammate spending spare rounds on a pending reload', () => {
  const { combat, arms, press, effects } = setup();
  const gun = Weapon.Sidearm;
  arms.ammo[gun] = 2;
  const spare = arms.reserve![gun];
  press(Buttons.Reload, 2);
  const deadline = arms.reloadUntil;
  effects.infinite = deadline + 10;
  combat.step(3);
  expect(arms.reloadUntil).toBe(0);
  combat.step(deadline);
  press(Buttons.Fire, deadline + 1);
  expect(combat.takeShots()).toHaveLength(1);
  expect(arms.ammo[gun]).toBe(2);
  expect(arms.reserve![gun]).toBe(spare);
});

it.each([Weapon.Launcher, Weapon.Flamethrower])('fires empty weapon %i without auto-reloading or creating rounds', (gun) => {
  const { arms, press, effects } = setup();
  effects.infinite = 100;
  arms.weapon = gun;
  arms.owned |= weaponBit(gun);
  arms.ammo[gun] = arms.reserve![gun] = 0;
  press(Buttons.Fire, 2);
  expect(arms.nextShot).toBe(2 + WEAPONS[gun]!.interval);
  expect(arms.reloadUntil).toBe(0);
  expect(arms.ammo[gun]).toBe(0);
  expect(arms.reserve![gun]).toBe(0);
});

it('Max Ammo refills all carried guns, leaves other slots alone and ends the reload', () => {
  const { combat, arms, press, id } = setup();
  arms.owned |= weaponBit(Weapon.Carbine) | weaponBit(Weapon.Launcher) | weaponBit(Weapon.Grenade);
  arms.ammo.fill(0);
  arms.reserve!.fill(0);
  arms.reserve![Weapon.Sidearm] = 1;
  press(Buttons.Reload, 2);
  expect(arms.reloadUntil).toBeGreaterThan(2);
  combat.maxAmmo(id);
  expect(arms.reloadUntil).toBe(0);
  for (const w of [Weapon.Sidearm, Weapon.Carbine, Weapon.Launcher]) {
    expect(arms.ammo[w]).toBe(WEAPONS[w]!.magazine);
    expect(arms.reserve![w]).toBe(reserveFull(w));
  }
  for (const w of [Weapon.Grenade, Weapon.Shotgun]) {
    expect(arms.ammo[w]).toBe(0);
    expect(arms.reserve![w]).toBe(0);
  }
});

it('ammo powers leave a grenade reload alone', () => {
  const { combat, arms, press, id, effects } = setup();
  effects.infinite = effects.adrenaline = 100;
  arms.weapon = Weapon.Grenade;
  arms.owned |= weaponBit(Weapon.Grenade);
  arms.ammo[Weapon.Grenade] = 0;
  press(Buttons.Fire, 2);
  combat.maxAmmo(id);
  combat.step(3);
  expect(arms.cook).toBeUndefined();
  expect(arms.reloadUntil).toBe(2 + WEAPONS[Weapon.Grenade]!.reloadTicks);
  expect(arms.ammo[Weapon.Grenade]).toBe(0);
});

it('Adrenaline speeds up a reload by 25% without granting spare rounds', () => {
  const { combat, arms, press, effects } = setup();
  effects.adrenaline = 100;
  arms.ammo[Weapon.Sidearm] = arms.reserve![Weapon.Sidearm] = 0;
  press(Buttons.Reload, 2);
  expect(arms.reloadUntil).toBe(0);
  arms.reserve![Weapon.Sidearm] = 3;
  press(Buttons.Fire, 3);
  const deadline = 3 + Math.round(WEAPONS[Weapon.Sidearm]!.reloadTicks * 0.8);
  expect(arms.reloadUntil).toBe(deadline);
  combat.step(deadline);
  expect(arms.ammo[Weapon.Sidearm]).toBe(3);
  expect(arms.reserve![Weapon.Sidearm]).toBe(0);
});

it('leaves Free Roam ammunition and reloads unchanged', () => {
  const { combat, arms, press, id, effects } = setup('free');
  effects.infinite = effects.adrenaline = 100;
  arms.ammo[Weapon.Sidearm] = 2;
  arms.weapon = Weapon.Sidearm;
  combat.maxAmmo(id);
  press(Buttons.Fire, 2);
  expect(arms.ammo[Weapon.Sidearm]).toBe(1);
  press(Buttons.Reload, 3);
  expect(arms.reloadUntil).toBe(3 + WEAPONS[Weapon.Sidearm]!.reloadTicks);
});

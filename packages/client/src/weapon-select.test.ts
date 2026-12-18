import { describe, expect, it } from 'vitest';
import { LOADOUTS, PRIMARY_WEAPONS, SELECT_TOSS_BASE, STARTING_WEAPONS, Weapon, WEAPONS, weaponBit } from '@game/shared';
import { weaponPanel } from './hud';
import { tossSelection, ammoBadge, ammoDetail, CATEGORIES, categoryOf, cycleIn, FLICK_OUT, FLICK_RELAX, FlickStick, shownCategories, startCell, stepCell, usable } from './weapon-select';
import { WEAPON_ICONS } from './weapon-icons';
import { wornAt } from './draw-pose';

const col = (id: string) => CATEGORIES.findIndex((c) => c.id === id);

describe('weapon selector grid', () => {
  it('adds a fourth melee card only to the Survival kit and never treats the knife as out of ammo', () => {
    const { owned } = LOADOUTS.zombies;
    const melee = (mask: number) => shownCategories('body', mask)[col('melee')]!.items.map((item) => item.name);
    expect(melee(owned)).toEqual(['Knife', 'Bat', 'Sword', 'Fists']);
    for (const kit of [LOADOUTS.testing, LOADOUTS.street]) expect(melee(kit.owned)).toEqual(['Bat', 'Sword', 'Fists']);
    expect(cycleIn(3, owned, Weapon.Sidearm, 'body')).toBe(Weapon.Knife);
    expect(cycleIn(3, owned, Weapon.Knife, 'body')).toBe(Weapon.Bat);
    expect(cycleIn(3, owned, Weapon.Bat, 'compact')).toBeNull();
    expect(ammoBadge(Weapon.Knife, { rounds: 0 })).toBeNull();
    expect(weaponPanel({ weapon: Weapon.Knife, ammo: 0, reserve: 0, reloading: false })).toEqual({ html: '<span>KNIFE</span>', out: false });
  });

  it('offers G only on foot in Survival for the exact same primaries counted by the server', () => {
    const column = CATEGORIES[col('primary')]!;
    expect(column.items.map((item) => item.kind === 'weapon' && item.weapon)).toEqual(PRIMARY_WEAPONS);
    for (const w of PRIMARY_WEAPONS) {
      expect(tossSelection(true, 'body', w)).toBe(SELECT_TOSS_BASE + w);
      expect(tossSelection(false, 'body', w)).toBeUndefined();
      expect(tossSelection(true, 'compact', w)).toBeUndefined();
      expect(tossSelection(true, 'off', w)).toBeUndefined();
    }
    for (const w of [Weapon.Sidearm, Weapon.Knife, Weapon.Grenade, Weapon.Launcher]) expect(tossSelection(true, 'body', w)).toBeUndefined();
  });

  it('puts every weapon in exactly one column, each with an icon', () => {
    for (let i = 0; i < WEAPONS.length; i++) {
      const homes = CATEGORIES.filter((c) => c.items.some((it) => it.kind === 'weapon' && it.weapon === i));
      expect(homes, WEAPONS[i]!.name).toHaveLength(1);
      // And every weapon has a place on the body to be drawn from.
      expect(wornAt(i), WEAPONS[i]!.name).not.toBeNull();
    }
    for (const c of CATEGORIES) for (const it of c.items) expect(WEAPON_ICONS[it.icon]).toContain('<path');
    expect(CATEGORIES.map((c) => c.id)).toEqual(['primary', 'pistols', 'melee', 'throwables', 'devices', 'heavy', 'gear', 'rifles', 'special']);
    expect(categoryOf(Weapon.Sidearm)).toBe(col('pistols'));
    expect(categoryOf(Weapon.Rifle)).toBe(col('primary'));
    expect(categoryOf(Weapon.Lmg)).toBe(col('primary'));
    expect(categoryOf(Weapon.RobotDog)).toBe(col('gear'));
    // Number keys reach every weapon in a column: nine at most.
    for (const c of CATEGORIES) expect(c.items.length).toBeLessThanOrEqual(9);
  });

  it('dims what you do not carry instead of hiding it, and in a seat shows only the window weapons', () => {
    const owned = weaponBit(Weapon.Carbine) | weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Grenade) | weaponBit(Weapon.C4);
    const body = shownCategories('body');
    expect(body).toHaveLength(CATEGORIES.length);
    const primary = body[col('primary')]!.items;
    expect(primary.map((i) => i.name)).toEqual(['Carbine', 'SMG', 'Shotgun', 'Sniper', 'LMG']);
    expect(primary.map((i) => usable(i, owned, 'body', false))).toEqual([true, false, false, false, false]);
    const seat = shownCategories('compact');
    expect(seat.map((c) => CATEGORIES[c.index]!.id)).toEqual(['pistols', 'throwables']);
    expect(seat[1]!.items.map((i) => i.name)).toEqual(['Grenade', 'Molotov']);
    expect(usable(seat[0]!.items[0]!, owned, 'compact', false)).toBe(true);
    expect(usable(primary[0]!, owned, 'compact', false)).toBe(false);
    const jetpack = CATEGORIES[col('gear')]!.items[0]!;
    expect(usable(jetpack, owned, 'body', true)).toBe(true);
    expect(usable(jetpack, owned, 'body', false)).toBe(false);
    expect(usable(jetpack, owned, 'compact', true)).toBe(false);
    expect(shownCategories('off')).toEqual([]);
    expect(usable(primary[0]!, owned, 'off', true)).toBe(false);
  });

  it('recalls the last primary when returning from the pistol, skipping unavailable items', () => {
    const owned = STARTING_WEAPONS;
    expect(cycleIn(1, owned, Weapon.Sidearm, 'body')).toBe(Weapon.Carbine);
    expect(cycleIn(1, owned, Weapon.Carbine, 'body')).toBe(Weapon.Shotgun);
    expect(cycleIn(2, owned, Weapon.Shotgun, 'body')).toBe(Weapon.Sidearm);
    expect(cycleIn(1, owned, Weapon.Sidearm, 'body', Weapon.Shotgun)).toBe(Weapon.Shotgun);
    expect(cycleIn(1, owned, Weapon.Shotgun, 'body', Weapon.Shotgun)).toBe(Weapon.Rifle);
    expect(cycleIn(1, owned, Weapon.Rifle, 'body')).toBe(Weapon.Carbine);
    expect(cycleIn(1, owned, Weapon.Sidearm, 'body', Weapon.Smg)).toBe(Weapon.Carbine);
    expect(cycleIn(1, LOADOUTS.zombies.owned, Weapon.Sidearm, 'body', Weapon.Carbine)).toBeNull();
    expect(cycleIn(2, owned, Weapon.Sidearm, 'body')).toBe(Weapon.Sidearm);
  });

  it('keeps throwables, placed devices, heavy weapons and gear separate', () => {
    const owned = STARTING_WEAPONS;
    expect(cycleIn(4, owned, Weapon.Grenade, 'body')).toBe(Weapon.Molotov);
    expect(cycleIn(4, owned, Weapon.Molotov, 'body')).toBe(Weapon.Grenade);
    expect(cycleIn(5, owned, Weapon.Grenade, 'body')).toBe(Weapon.C4);
    expect(cycleIn(5, owned, Weapon.C4, 'body')).toBe(Weapon.Mine);
    expect(cycleIn(6, owned, Weapon.Carbine, 'body')).toBe(Weapon.Launcher);
    expect(cycleIn(6, owned, Weapon.Launcher, 'body')).toBe(Weapon.Flamethrower);
    expect(cycleIn(7, owned, Weapon.Carbine, 'body')).toBe(Weapon.CameraDrone);
    expect(cycleIn(8, owned, Weapon.Carbine, 'body')).toBeNull();
  });

  it('selects every store gun without wrapping slots 32 and above onto starter weapons', () => {
    for (let w = Weapon.M9; w <= Weapon.M82B; w++) {
      const key = categoryOf(w) + 1;
      expect(cycleIn(key, weaponBit(w), Weapon.Fists, 'body')).toBe(w);
      expect(cycleIn(1, weaponBit(w), w, 'body')).toBeNull();
      expect(cycleIn(key, weaponBit(w), w, 'compact')).toBeNull();
    }
  });

  it('keeps the same numbers in a seat and leaves disabled selectors alone', () => {
    const owned = STARTING_WEAPONS;
    expect(cycleIn(1, owned, Weapon.Sidearm, 'compact', Weapon.Carbine)).toBeNull();
    expect(cycleIn(2, owned, Weapon.Grenade, 'compact')).toBe(Weapon.Sidearm);
    expect(cycleIn(4, owned, Weapon.Sidearm, 'compact')).toBe(Weapon.Grenade);
    expect(cycleIn(4, owned, Weapon.Grenade, 'compact')).toBe(Weapon.Molotov);
    expect(cycleIn(5, owned, Weapon.Sidearm, 'compact')).toBeNull();
    expect(cycleIn(1, owned, Weapon.Carbine, 'off')).toBeNull();
  });

  it('starts on what is in hand and steps round the grid, wrapping', () => {
    const cols = shownCategories('body');
    expect(startCell(cols, Weapon.Rifle)).toEqual({ col: col('primary'), row: 3 });
    expect(startCell(cols, -1)).toEqual({ col: 0, row: 0 });
    const last = { col: col('primary'), row: 4 };
    expect(stepCell(cols, last, 1, 0)).toEqual({ col: col('pistols'), row: 4 });
    expect(stepCell(cols, last, 0, 1)).toEqual({ col: 0, row: 0 });
    expect(stepCell(cols, { col: 0, row: 0 }, -1, 0)).toEqual({ col: cols.length - 1, row: 0 });
    expect(stepCell(cols, { col: 0, row: 0 }, 0, -1)).toEqual(last);
  });

  it('turns mouse flicks into one step each, the stick springing back between them', () => {
    const s = new FlickStick();
    expect(s.move(10, 0)).toBeNull();
    expect(s.move(FLICK_OUT, 5)).toEqual({ dx: 1, dy: 0 });
    // Further out the same way doesn't count again until the stick has come back.
    expect(s.move(30, 0)).toBeNull();
    s.relax(1);
    expect(s.move(5, FLICK_OUT)).toEqual({ dx: 0, dy: 1 });
    s.relax(1);
    expect(s.move(0, -FLICK_OUT - 1)).toEqual({ dx: 0, dy: -1 });
    s.relax(1);
    expect(s.move(-FLICK_OUT - 1, 0)).toEqual({ dx: -1, dy: 0 });
    const r = new FlickStick();
    r.move(80, 0);
    r.relax(1 / FLICK_RELAX);
    expect(r.x).toBeCloseTo(80 / Math.E, 3);
  });
});

describe('ammo on the tiles', () => {
  it('counts rounds for guns, fuel for the flamethrower, spares where reloads are finite, and nothing for melee or drones', () => {
    expect(ammoBadge(Weapon.Carbine, { rounds: 17 })).toBe('17');
    expect(ammoBadge(Weapon.Shotgun, { rounds: 3, reserve: 16 })).toBe('3/16');
    expect(ammoBadge(Weapon.Flamethrower, { rounds: WEAPONS[Weapon.Flamethrower]!.magazine / 2 })).toBe('50%');
    expect(ammoBadge(Weapon.Bat, { rounds: 0 })).toBeNull();
    expect(ammoBadge(Weapon.CameraDrone, { rounds: 1 })).toBeNull();
    expect(ammoBadge(Weapon.Carbine, undefined)).toBeNull();
    expect(ammoDetail(Weapon.Sidearm, { rounds: 5 })).toBe(`5 / ${WEAPONS[Weapon.Sidearm]!.magazine}`);
    expect(ammoDetail(Weapon.Sidearm, { rounds: 0, reserve: 0 })).toBe('NO AMMO');
    expect(ammoDetail(Weapon.C4, { rounds: 2 })).toBe(`2 / ${WEAPONS[Weapon.C4]!.magazine}`);
  });
});

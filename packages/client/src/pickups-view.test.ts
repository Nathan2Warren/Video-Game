import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { WATER_LEVEL, Weapon, weaponBit } from '@game/shared';
import { PickupsView } from './pickups-view';

describe('pickups view', () => {
  it('previews only the nearest rare gun within approach range on this floor', () => {
    const view = new PickupsView({ model: () => new THREE.Group() });
    const me = { x: 0, y: 0, z: 0 };
    const pickup = { id: 1001, weapon: Weapon.Smg, x: 5, y: 0, z: 0, rare: true };
    view.sync([
      pickup,
      { ...pickup, id: 1002, weapon: Weapon.Carbine, x: 7 },
      { ...pickup, id: 1003, weapon: Weapon.Lmg, x: 1, y: 3 },
      { ...pickup, id: 1004, weapon: Weapon.Shotgun, x: 1, y: WATER_LEVEL - 0.1 },
      { ...pickup, id: 1005, weapon: Weapon.Rifle, x: 2, rare: false },
    ], weaponBit(Weapon.Smg));
    expect(view.nearbyRare(me)).toBe(Weapon.Smg);
    expect(view.nearbyRare({ ...me, x: 8 })).toBe(Weapon.Carbine);
    expect(view.nearbyRare({ ...me, x: 20 })).toBeUndefined();
    view.sync([{ ...pickup, rare: false }]);
    expect(view.nearbyRare(me)).toBeUndefined();
    view.dispose();
  });

  it('draws a lying weapon only to someone who does not already carry it', () => {
    const view = new PickupsView({ model: () => new THREE.Group() });
    const lying = [{ id: 1001, weapon: Weapon.Mortar, x: 0, y: 0, z: 0 }, { id: 1002, weapon: Weapon.Stinger, x: 2, y: 0, z: 0 }];
    view.sync(lying, weaponBit(Weapon.Mortar));
    expect(view.ids).toEqual([1002]);
    view.sync(lying, 0);
    expect(view.ids.sort()).toEqual([1001, 1002]);
    view.sync(lying, weaponBit(Weapon.Stinger));
    expect(view.ids).toEqual([1001]);
  });
});

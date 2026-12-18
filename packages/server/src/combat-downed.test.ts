import { beforeAll, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  AIM_HEIGHTS, Buttons, CITY, SHOULDER_OFFSET, SIGHT_EYE_LIFT, Stance, WEAPONS, Weapon, ZOMBIE_ZONE,
  idleInput, initPhysics, weaponBit,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const pistol = WEAPONS[Weapon.Sidearm]!;

function squad() {
  const room = new Room(CITY, { mode: 'zombies', peds: 0, traffic: 0 });
  onTestFinished(() => room.dispose());
  const { combat, zombies } = room;
  const id = room.addPlayer().id;
  const helper = room.addPlayer().id;
  const { x, z } = ZOMBIE_ZONE;
  const me = room.sim.players.get(id)!;
  Object.assign(me, { x, y: 0, z });
  Object.assign(room.sim.players.get(helper)!, { x: x - 1, y: 0, z });
  zombies.step(1);
  zombies.step(zombies.waves.nextAt);
  zombies.allies.clear();
  const tick = 1000;
  expect(combat.give(id, Weapon.Carbine, tick - 10)).toBe(true);
  combat.draw(id, Weapon.Carbine, tick - 10);
  const arms = combat.arms.get(id)!;
  combat.hurt(id, 999, tick - 1);
  zombies.care.settle(tick);
  const patient = zombies.care.patients.get(id)!;
  expect(patient).toBeDefined();
  const target = [...zombies.zombies.values()][0]!;
  Object.assign(target, { x: me.x + SHOULDER_OFFSET, y: me.y, z: me.z - 5, strain: 'ordinary', health: 100, maxHealth: 100 });
  combat.step(tick);
  combat.takeShots();
  const press = (at: number, buttons: number) => combat.input(id, { ...idleInput(at), view: at, buttons }, at);
  return { combat, id, arms, me, patient, tick, target, press, room };
}

describe('Downed survival pistol', () => {
  it('fires real sidearm rounds from the prone view at pistol cadence, ignoring switches and detonation', () => {
    const { combat, id, arms, me, tick, target, press } = squad();
    const previous = arms.previousWeapon;
    const detonate = vi.spyOn(combat.charges, 'detonate');
    combat.input(id, { ...idleInput(1), buttons: Buttons.Fire | Buttons.Detonate | Buttons.Switch, select: Weapon.Knife, pitch: 0.13, view: tick }, tick);
    const [shot] = combat.takeShots();
    expect(shot?.from[1]).toBeCloseTo(me.y + AIM_HEIGHTS[Stance.Prone]);
    expect(shot?.target).toBe(target.id);
    expect(target.health).toBe(100 - pistol.damage);
    expect(detonate).not.toHaveBeenCalled();
    expect(arms.weapon).toBe(Weapon.Carbine);
    expect(arms.previousWeapon).toBe(previous);
    expect(arms.ammo[Weapon.Carbine]).toBe(WEAPONS[Weapon.Carbine]!.magazine);
    press(tick + pistol.interval - 1, Buttons.Fire);
    expect(combat.takeShots()).toHaveLength(0);
    press(tick + pistol.interval, Buttons.Fire | Buttons.Sights);
    expect(combat.takeShots()[0]?.from[1]).toBeCloseTo(me.y + AIM_HEIGHTS[Stance.Prone] + SIGHT_EYE_LIFT);
    expect(arms.ammo[Weapon.Sidearm]).toBe(pistol.magazine - 2);
    expect(me.health).toBe(0);
  });

  it('stops a low shot at cover even if standing shots could pass over', () => {
    const { combat, me, tick, target, press, room } = squad();
    room.sim.physics.addStatic({ x: me.x, y: me.y + 0.4, z: me.z - 2, hx: 2, hy: 0.4, hz: 0.1 });
    press(tick, Buttons.Fire);
    const [shot] = combat.takeShots();
    expect(shot?.to[2]).toBeCloseTo(me.z - 1.9);
    expect(target.health).toBe(100);
  });

  it('auto-reloads only the pistol from its actual reserves and cannot regenerate ammo or health', () => {
    const { arms, combat, me, tick, press } = squad();
    arms.ammo[Weapon.Sidearm] = 0;
    arms.reserve![Weapon.Sidearm] = 2;
    press(tick, Buttons.Fire);
    expect(arms.reloadUntil).toBe(tick + pistol.reloadTicks);
    combat.step(tick + pistol.reloadTicks - 1);
    expect(arms.ammo[Weapon.Sidearm]).toBe(0);
    combat.step(tick + pistol.reloadTicks);
    expect(arms.ammo[Weapon.Sidearm]).toBe(2);
    expect(arms.reserve![Weapon.Sidearm]).toBe(0);
    press(tick + pistol.reloadTicks, Buttons.Reload);
    expect(arms.reloadUntil).toBe(0);
    expect(me.health).toBe(0);
  });

  it('an active Infinite Ammo pickup interrupts a pistol reload without giving permanent rounds', () => {
    const { arms, combat, tick, press, room } = squad();
    arms.ammo[Weapon.Sidearm] = 0;
    press(tick, Buttons.Reload);
    expect(arms.reloadUntil).toBeGreaterThan(tick);
    room.zombies.powerActive = (_, kind) => kind === 'infinite';
    press(tick + 1, Buttons.Fire);
    expect(combat.takeShots()).toHaveLength(1);
    expect(arms.reloadUntil).toBe(0);
    expect(arms.ammo[Weapon.Sidearm]).toBe(0);
  });

  it('cancels unfinished pistol reloads on rescue, preserving the primary and magazine', () => {
    const { combat, id, arms, tick, press } = squad();
    arms.ammo[Weapon.Sidearm] = 1;
    press(tick, Buttons.Reload | Buttons.Sights);
    expect(arms.reloadSlot).toBe(Weapon.Sidearm);
    combat.endDowned(id);
    expect(arms.reloadUntil).toBe(0);
    expect(arms.sights).toBe(false);
    expect(arms.ammo[Weapon.Sidearm]).toBe(1);
    expect(arms.weapon).toBe(Weapon.Carbine);
  });

  it('drops the original primary on bleed-out and rejects further pistol shots', () => {
    const { combat, tick, press, patient, room } = squad();
    const drop = vi.fn();
    combat.onDrop = drop;
    press(tick, Buttons.Fire);
    expect(combat.takeShots()).toHaveLength(1);
    room.zombies.care.settle(patient.bleedAt);
    expect(drop.mock.calls.map(call => call[0])).toEqual([Weapon.Carbine]);
    press(patient.bleedAt + 1, Buttons.Fire);
    expect(combat.takeShots()).toHaveLength(0);
  });

  it('never grants a missing pistol or accepts fire at the bleed-out deadline', () => {
    const { arms, combat, tick, press, patient } = squad();
    arms.owned &= ~weaponBit(Weapon.Sidearm);
    press(tick, Buttons.Fire);
    expect(arms.owned & weaponBit(Weapon.Sidearm)).toBe(0);
    arms.owned |= weaponBit(Weapon.Sidearm);
    press(patient.bleedAt, Buttons.Fire);
    expect(combat.takeShots()).toHaveLength(0);
    expect(arms.ammo[Weapon.Sidearm]).toBe(pistol.magazine);
  });
});

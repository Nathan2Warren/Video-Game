import { beforeAll, expect, it } from 'vitest';
import { Buttons, CITY, decode, encode, initPhysics, LOADOUTS, MessageType, nextWeapon, Weapon, weaponBit, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const select: InputCommand = { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, select: Weapon.Knife };

it('adds a distinct knife alongside the existing Survival kit and syncs its selection and swing to teammates', () => {
  const room = new Room(CITY, { peds: 0, mode: 'zombies' });
  const me = room.addPlayer();
  const teammate = room.addPlayer();
  const owned = weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Bat) | weaponBit(Weapon.Fists) | weaponBit(Weapon.Knife);
  expect(LOADOUTS.zombies).toEqual({ weapon: Weapon.Sidearm, owned });
  expect(nextWeapon(owned, Weapon.Fists)).toBe(Weapon.Knife);
  const input = decode(encode({ type: MessageType.Input, inputs: [select] }));
  if (input.type !== MessageType.Input) throw new Error('expected input');
  room.receiveInputs(me.id, input.inputs);
  for (let tick = 0; tick < 10; tick++) room.step(); // Let the ordinary equip animation finish.
  room.receiveInputs(me.id, [{ ...select, seq: 2, buttons: Buttons.Fire }]);
  room.step();
  const state = decode(encode({
    type: MessageType.Snapshot, tick: room.tick, ack: 2, players: room.snapshotPlayers(),
    peds: [], vehicles: [], chunks: [], shots: [], blasts: [], swings: room.combat.takeSwings(), mags: room.magsFor(teammate.id),
  }));
  if (state.type !== MessageType.Snapshot) throw new Error('expected snapshot');
  expect(state.players.find((p) => p.id === me.id)).toMatchObject({ weapon: Weapon.Knife, ammo: 0, owned });
  expect(state.players.find((p) => p.id === teammate.id)).toMatchObject({ weapon: Weapon.Sidearm, owned });
  expect(state.swings).toContainEqual({ kind: 'swing', attacker: me.id, target: 0 });
  expect(state.mags?.map((m) => m.weapon)).not.toContain(Weapon.Knife);
  room.dispose();
});

it.each(['testing', 'street'] as const)('keeps the knife unavailable in a %s Free Roam room', (armory) => {
  const room = new Room(CITY, { peds: 0, armory });
  const me = room.addPlayer();
  room.receiveInputs(me.id, [select]);
  room.step();
  expect(LOADOUTS[armory].owned & weaponBit(Weapon.Knife)).toBe(0);
  expect(room.snapshotPlayers()[0]).toMatchObject(LOADOUTS[armory]);
  room.dispose();
});

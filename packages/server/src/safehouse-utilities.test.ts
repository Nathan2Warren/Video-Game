import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import {
  CITY, decode, encode, FORT_COST, fortTicks, GEAR_USES, hasWeapon, initPhysics, panelHP, reserveFull, TICK_HZ, utilityPowered,
  Weapon, ZombieNotice, type CareOrder, type FieldGear, type GearAction, type GearKind,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());
let room: Room, player: number, teammate: number;
const game = () => room.zombies;
const field = () => game().fort.gear;
const state = (id = player) => game().stateFor(id);
const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, z, y: 0, vx: 0, vz: 0 });

beforeEach(() => {
  room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
  player = room.addPlayer().id;
  teammate = room.addPlayer().id;
  put(player, 30, -216);
  put(teammate, 35, -216);
  room.step();
  game().waves.nextAt = room.tick;
  room.step();
  game().waves.nextAt += 50000;
  game().squad.scrap = 2000;
  game().allies.clear();
  for (const z of game().zombies.values()) Object.assign(z, { x: 35, z: -192, downUntil: room.tick + 50000 });
});
afterEach(() => room.dispose());

function hold(care: GearAction, target = 1, actors = [player], midway?: () => void) {
  const { runId, purchases } = state().squad;
  const q: CareOrder = { care, target, generation: target, runId, purchases, renew: false };
  for (const id of actors) game().care.request(id, q, room.tick);
  game().care.advance(room.tick);
  midway?.();
  for (let i = 0; i < fortTicks(care); i += 15) {
    room.tick += 15;
    for (const id of actors) game().care.request(id, { ...q, renew: true }, room.tick);
    game().care.advance(room.tick);
  }
  return state(actors[0]!).notice;
}
function install(kind: GearKind, x = 30, z = -216): FieldGear {
  put(player, x, z);
  expect(hold(kind), kind).toBe(ZombieNotice.Deployed);
  return field().items.at(-1)!;
}
function advance(seconds: number) {
  for (let t = 0; t < seconds * TICK_HZ; t++) field().step(++room.tick);
}

it('preserves fuel through moves and drains only deployed generators, with no stale purchases or free refills', () => {
  const g = install('genset');
  const z = [...game().zombies.values()][0]!;
  Object.assign(z, { x: g.x, y: g.y, z: g.z + 5 });
  expect(field().lure(z, 6 - z.id % 6)).toBe(g);
  advance(5);
  expect(g.remaining).toBe(115);
  put(player, 30, -217);
  expect(hold('fuelKit', g.id)).toBe(ZombieNotice.TargetChanged);
  expect(hold('pack', g.id)).toBe(ZombieNotice.Packed);
  advance(5);
  expect(g.remaining).toBe(115);
  expect(field().lure(z, 6 - z.id % 6)).toBeUndefined();
  put(player, 30, -216);
  expect(hold('deploy', g.id)).toBe(ZombieNotice.Deployed);
  advance(115);
  expect(g.remaining).toBe(0);
  expect(decode(encode(state()))).toMatchObject({ fort: { gear: [{ kind: 'genset', remaining: 0 }] } });
  put(player, 30, -217);
  expect(hold('fuelKit', g.id)).toBe(ZombieNotice.Powered);
  expect(g.remaining).toBe(120);
  expect(state().scrap).toBe(2000 - FORT_COST.genset - FORT_COST.fuelKit);
});

it('charges the discounted refill only after a valid powered purchase', () => {
  const g = install('ammoPress');
  put(player, g.x, g.z + 1);
  expect(hold('pressAmmo', g.id)).toBe(ZombieNotice.NoPower);
  const source = install('genset', 33);
  put(player, g.x, g.z + 1);
  const before = state().scrap;
  expect(hold('pressAmmo', g.id, [player], () => { source.remaining = 0; })).toBe(ZombieNotice.NoPower);
  source.remaining = 5;
  expect(hold('pressAmmo', g.id)).toBe(ZombieNotice.Refilled);
  expect(hold('pressAmmo', g.id)).toBe(ZombieNotice.AmmoFull);
  expect(state().scrap).toBe(before - 10);
  expect(room.combat.kit(player)!.reserve![Weapon.Sidearm]).toBe(reserveFull(Weapon.Sidearm));
  expect(utilityPowered({ ...g, y: 3 }, field().items, [], 1, 'wave')).toBe(false);
});

it('moves a rare primary between teammates once, preserving exact magazine and reserve through a packed move', () => {
  const g = install('locker');
  put(player, 30, -217);
  expect(hold('stow', g.id)).toBe(ZombieNotice.NeedsPrimary);
  const w = Weapon.Carbine;
  expect(room.combat.give(player, w, room.tick, { ammo: 7, reserve: 11 }, true)).toBe(true);
  room.combat.draw(player, w, room.tick);
  expect(hold('stow', g.id)).toBe(ZombieNotice.Stowed);
  expect(hasWeapon(room.combat.kit(player)!.owned, w)).toBe(false);
  expect(hold('pack', g.id)).toBe(ZombieNotice.Packed);
  put(player, 30, -210);
  expect(hold('deploy', g.id)).toBe(ZombieNotice.Deployed);
  put(player, 29.5, -211);
  put(teammate, 30.5, -211);
  expect(room.combat.give(player, w, room.tick)).toBe(true);
  const old = g.id;
  expect(hold('retrieve', old, [player, teammate])).toBe(ZombieNotice.NoSlot);
  expect(state(teammate).notice).toBe(ZombieNotice.Retrieved);
  expect(hold('retrieve', old)).toBe(ZombieNotice.TargetChanged);
  expect(g.remaining).toBe(0);
  const kit = room.combat.kit(teammate)!;
  expect(hasWeapon(kit.rare!, w)).toBe(true);
  expect(kit.reserve![w]).toBe(11);
  expect(room.combat.arms.get(teammate)!.ammo[w]).toBe(7);
});

it('treats one living survivor per second and never revives or consumes excess medicine', () => {
  const med = install('medStation');
  const gen = install('genset', 33);
  put(player, 30, -217);
  room.state(player)!.health = 94;
  advance(2);
  expect(room.state(player)!.health).toBe(100);
  expect(med.remaining).toBe(GEAR_USES.medStation - 6);
  room.state(player)!.health = 0;
  advance(2);
  expect(room.state(player)!.health).toBe(0);
  room.state(player)!.health = 85;
  gen.remaining = 0;
  advance(1);
  expect(room.state(player)!.health).toBe(85);
  med.remaining = 0;
  expect(hold('stockMed', med.id)).toBe(ZombieNotice.StationStocked);
  expect(med.remaining).toBe(GEAR_USES.medStation);
});

it('spends deposited scrap on damaged barriers only, without drawing on the wallet in combat', () => {
  const shop = install('repairStation');
  install('genset', 33);
  install('bench', 30, -212);
  const panel = { id: 1, x: 30, y: 0, z: -220, yaw: 0, hp: 10 };
  const full = panel.hp = panelHP(panel);
  panel.hp -= 29;
  game().barricades.panels.push(panel);
  const funds = state().scrap;
  advance(3);
  expect(panel.hp).toBe(full);
  expect(shop.remaining).toBe(18);
  expect(state().scrap).toBe(funds);
  expect(field().buildCost(panel, 40)).toBe(30);
  expect(field().buildCost({ ...panel, y: 3 }, 40)).toBe(40);
  shop.remaining = 0;
  put(player, 30, -217);
  expect(hold('loadScrap', shop.id)).toBe(ZombieNotice.StationStocked);
  expect(shop.remaining).toBe(20);
  expect(state().scrap).toBe(funds - 20);
});

it('reports approaching infected and a real breach, clears signals and never alarms on dismantle', () => {
  install('genset');
  const alarm = install('alarm', 33);
  const sensor = install('sensor', 30, -212);
  const z = [...game().zombies.values()][0]!;
  Object.assign(z, { x: 30, y: 0, z: -217.7, health: 70, downUntil: 0, biteAt: 0, nextBite: 0 });
  advance(1);
  expect(sensor.remaining).toBe(1);
  const panel = { id: 17, x: 30, y: 0, z: -217.1, yaw: 0, hp: 1 };
  const barriers = game().barricades;
  barriers.panels.push(panel);
  barriers.remove(panel);
  expect(alarm.remaining).toBe(0);
  barriers.panels.push(panel);
  expect(barriers.attack(z, 30, -216, room.tick, 1)).toBe(true);
  expect(alarm.remaining).toBe(1);
  expect(decode(encode(state()))).toMatchObject({ fort: { gear: field().items } });
  z.z = -192;
  advance(6);
  expect(alarm.remaining).toBe(0);
  expect(sensor.remaining).toBe(0);
});

import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BARRICADE_LIMIT, BODY_HIT, carCabin, CITY, createVehicle, decode, encode, FORT_COST, fortTicks,
  GUARD_HP, initPhysics, lastPowerWave, MAX_HEALTH, paneLevel, PLATE_HP, powered, seatWindow,
  SHATTERED, SHOPS, slideBarricades, SOCKETS, streetCar, VEHICLE_HEALTH, VehicleModel,
  ZOMBIE_LUNGE_TICKS, ZombieNotice, type CareOrder, type FortAction, type Socket,
} from '@game/shared';
import { Room } from './room';
import { blocksShop } from './fortifications';

beforeAll(() => initPhysics());

describe('Harbor Key fortifications', () => {
  let room: Room;
  let first: number, other: number;
  const model = 1555;
  const game = () => room.zombies;
  const pieces = () => game().barricades.panels;
  const state = (id = first) => game().stateFor(id);
  const car = () => room.sim.vehicles.get(model)!;
  const kit = () => game().fort.cars.fitted.get(model)!;
  const step = (n = 1) => { while (n-- > 0) room.step(); };
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, z, y: 0, vx: 0, vz: 0 });
  const at = (s: Socket, side = 1, id = first) => put(id, s.x + Math.sin(s.yaw) * side, s.z + Math.cos(s.yaw) * side);
  function quote(care: FortAction, target: number, generation = target): CareOrder {
    const { runId, purchases } = state().squad;
    return { care, runId, purchases, generation, target, renew: false };
  }
  function order(q: CareOrder, id = first) { game().care.request(id, q, room.tick); }
  function finish(q: CareOrder, n: number) {
    for (let i = 0; i < n; i++) {
      if (!(i % 15)) order({ ...q, renew: true });
      step();
    }
  }
  function buy(care: FortAction, target: number, generation = target) {
    const q = quote(care, target, generation);
    order(q); step();
    if (fortTicks(care)) expect(state().care?.holds, 'start ' + care + ' notice ' + state().notice).toMatchObject([{ action: care }]);
    finish(q, fortTicks(care));
  }
  function park() {
    room.sim.setVehicle(createVehicle(model, 30, -216, 0));
    put(first, 28, -216);
    step(6);
    expect(state().fort?.offer?.id).toBe(model);
    return state().fort!.offer!.generation;
  }
  function boardCar(id: number) {
    car().driver = id;
    Object.assign(room.state(id)!, { vehicle: model, x: 30, z: -216 });
  }

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
    first = room.addPlayer().id; other = room.addPlayer().id;
    put(first, 28, -216); put(other, 34, -216);
    step();
    game().waves.nextAt = room.tick;
    step();
    game().squad.scrap = 1000;
    game().waves.nextAt += 50000;
    game().allies.clear();
    for (const z of game().zombies.values()) z.downUntil = room.tick + 50000;
  });
  afterEach(() => room.dispose());

  it.each([0, 1, 2])('anchors shop %i to its real jambs, keeps the exit operable and removes unsupported hardware', shop => {
    const door = SOCKETS[shop * 3]!, board = SOCKETS[shop * 3 + 1]!, pad = SOCKETS[shop * 3 + 2]!;
    at(door);
    buy('door', door.id);
    const gate = pieces()[0]!;
    expect(gate).toMatchObject({ socket: door.id, hp: 600 });
    const x = Math.sin(door.yaw), z = Math.cos(door.yaw);
    const route = () => slideBarricades(pieces(), door.x + x, 0, door.z + z, door.x - x, door.z - z, 0.3, 1.6);
    expect(route()).not.toEqual([door.x - x, door.z - z]);
    buy('toggle', gate.id, gate.id * 2);
    expect(gate.open).toBe(true);
    expect(route()).toEqual([door.x - x, door.z - z]);
    at(door, -1); at(door, 0, other);
    buy('toggle', gate.id, gate.id * 2 + 1);
    expect(state().notice).toBe(ZombieNotice.DoorBusy);
    expect(gate.open).toBe(true);
    put(other, 34, -216);
    buy('toggle', gate.id, gate.id * 2 + 1);
    expect(gate.open).toBe(false);
    at(board); buy('board', board.id);
    const b = pieces()[1]!;
    expect(b.hp).toBe(300);
    const attacker = { x: board.x + 0.75 * x, y: 0, z: board.z + 0.75 * z, yaw: 0, biteAt: 0, nextBite: 0 };
    expect(game().barricades.attack(attacker, board.x - x, board.z - z, room.tick, 1)).toBe(true);
    expect(b).toMatchObject({ hp: 285, hit: true });
    buy('repair', b.id);
    expect(b).toMatchObject({ hp: 300, hit: true });
    at(pad, -1); buy('generator', pad.id, 2);
    expect(game().fort.power[shop]).toBe(2);
    expect(state().fort?.missing).toBe(0);
    expect(decode(encode(state()))).toEqual(state());
    const building = room.sim.destruction.buildings.find(b => b.id === SHOPS[shop]!.building)!;
    room.sim.breakChunks([building.first + board.mounts[0]!, building.first + pad.mounts[0]!]);
    step();
    expect(pieces().some(p => p.id === b.id)).toBe(false);
    expect(game().fort.power[shop]).toBe(0);
    expect(state().fort!.missing & (1 << (board.id - 1))).toBeTruthy();
    at(board); order(quote('board', board.id)); step();
    expect(state().notice).toBe(ZombieNotice.NoMount);
  });

  it('expires power after the second clear, quotes two upcoming waves in a break, and removes the lure', () => {
    const pad = SOCKETS[2]!;
    at(pad, -1); buy('generator', pad.id, 2);
    expect(game().fort.lure({ x: pad.x + 25, y: 0, z: pad.z })).toBe(pad);
    expect(game().fort.lure({ x: pad.x + 26, y: 0, z: pad.z })).toBeUndefined();
    expect(powered(2, 1, 'breather')).toBe(true);
    Object.assign(game().waves, { wave: 2, phase: 'breather', nextAt: room.tick + 300 });
    expect(game().fort.lure({ ...pad, y: 0 })).toBeUndefined();
    expect(lastPowerWave(2, 'breather')).toBe(4);
    const before = state().scrap;
    buy('refuel', pad.id, 4);
    expect(state().scrap).toBe(before - 40);
    expect(state().fort?.power[0]).toBe(4);
    Object.assign(game().waves, { phase: 'over', nextAt: room.tick });
    step();
    expect(state().fort).toBeUndefined();
  });

  it('requires a fresh generator hold when the wave changes even if the fuel quote stays valid', () => {
    const pad = SOCKETS[2]!;
    at(pad, -1);
    Object.assign(game().waves, { phase: 'breather', nextAt: room.tick + 4 });
    const q = quote('generator', pad.id, 3);
    order(q);
    step();
    expect(state().care?.holds).toMatchObject([{ action: 'generator' }]);
    step(3);
    expect(state()).toMatchObject({ phase: 'wave', wave: 2, notice: ZombieNotice.Interrupted });
    expect(state().care?.holds ?? []).toEqual([]);
    finish(q, fortTicks('generator'));
    expect(state().scrap).toBe(1000);
    expect(game().fort.power[0]).toBe(0);
    buy('generator', pad.id, 3);
    expect(game().fort.power[0]).toBe(3);
    expect(state().scrap).toBe(1000 - FORT_COST.generator);
  });

  it('reserves access, shares the cap, rejects occupied mounts and dismantles without refund', () => {
    for (const s of SOCKETS) expect(blocksShop({ ...s, y: 0, hp: 1 })).toBe(true);
    const door = SOCKETS[0]!;
    at(door); at(door, 0, other);
    order(quote('door', 1)); step();
    expect(state().notice).toBe(ZombieNotice.DoorBusy);
    put(other, 34, -216);
    for (let i = 0; i < BARRICADE_LIMIT; i++) pieces().push({ id: i + 10, x: 30 + 4 * i, y: 0, z: -220, hp: 120, yaw: 0 });
    order(quote('door', 1)); step();
    expect(state().notice).toBe(ZombieNotice.PanelLimit);
    put(first, 30, -219);
    buy('dismantle', 10);
    expect(pieces()).toHaveLength(11);
    expect(state().scrap).toBe(1000);
  });

  it('settles competing holds in player ID order, then revalidates an interrupted quote', () => {
    const a = SOCKETS[1]!, b = SOCKETS[4]!;
    at(a); at(b, 1, other);
    const one = quote('board', a.id), two = quote('board', b.id);
    order(two, other); order(one); step();
    for (let i = 0; i < fortTicks('board'); i++) {
      if (!(i % 15)) { order({ ...two, renew: true }, other); order({ ...one, renew: true }); }
      step();
    }
    expect(pieces()).toMatchObject([{ socket: a.id }]);
    expect(state(other).notice).toBe(ZombieNotice.StaleOrder);
    expect(state().scrap).toBe(970);
    at(b); order(quote('board', b.id)); step();
    room.combat.hurt(first, 1, room.tick);
    step(65);
    expect(state().scrap).toBe(970);
  });

  it('breaks a single side only after the fourth exact guard hit and bites only on a later strike', () => {
    const g = park();
    buy('guards', model, g); buy('plate', model, g);
    expect(kit()).toEqual({ id: model, guard: GUARD_HP, buffer: PLATE_HP });
    boardCar(first);
    const z = [...game().zombies.values()][0]!;
    const strike = () => {
      Object.assign(z, { x: 28.4, y: 0, z: -216 + carCabin(car()).seat[2], downUntil: 0, nextBite: 0, biteAt: 0 });
      step();
      expect(z.biteAt).toBe(room.tick + ZOMBIE_LUNGE_TICKS);
      step(ZOMBIE_LUNGE_TICKS);
    };
    for (let i = 0; i < 4; i++) strike();
    expect(kit().guard).toBe(0);
    expect(kit().buffer).toBe(PLATE_HP - BODY_HIT * 4);
    expect(paneLevel(car().glass, seatWindow(0))).toBe(0);
    strike();
    expect(paneLevel(car().glass, seatWindow(0))).toBe(SHATTERED);
    expect(paneLevel(car().glass, seatWindow(1))).toBe(0);
    expect(room.state(first)!.health).toBe(MAX_HEALTH);
    strike();
    expect(room.state(first)!.health).toBeLessThan(MAX_HEALTH);
    z.downUntil = room.tick + 3000;
    room.sim.exitVehicle(first); put(first, 28, -216);
    buy('refit', model, g);
    expect(kit().guard).toBe(60);
    expect(paneLevel(car().glass, seatWindow(0))).toBe(SHATTERED);
    put(first, 34, -216);
    boardCar(other); strike();
    expect(kit().guard).toBe(45);
    expect(room.state(other)!.health).toBe(MAX_HEALTH);
  });

  it('never charges for motion or occupied cars, protects against crashes only, and invalidates a reused ID', () => {
    const g = park();
    const q = quote('plate', model, g);
    order(q); step();
    car().speed = 2;
    step();
    expect(state().care?.holds ?? []).toEqual([]);
    expect(state().scrap).toBe(1000);
    car().speed = 0;
    put(first, 28, -216);
    buy('plate', model, g);
    room.combat.damageVehicle(model, 20, room.tick);
    expect(kit().buffer).toBe(100);
    room.combat.damageVehicle(model, 125, room.tick, 0, 'crash');
    expect(car().health).toBe(VEHICLE_HEALTH - 45);
    expect(kit().buffer).toBe(0);
    boardCar(other); order(quote('guards', model, g)); step();
    expect(state().notice).toBe(ZombieNotice.CarBusy);
    room.sim.exitVehicle(other);
    room.sim.replaceVehicle(createVehicle(model, 30, -216, 0));
    order(quote('guards', model, g)); step();
    expect(state().notice).toBe(ZombieNotice.TargetChanged);
    expect(kit()).toBeUndefined();
    step(6);
    expect(state().fort?.offer?.generation).not.toBe(g);
    buy('guards', model, state().fort!.offer!.generation);
    car().wrecked = true;
    step();
    expect(kit()).toBeUndefined();
    expect(streetCar({ id: 34, model: VehicleModel.JetSki })).toBe(false);
    expect(streetCar({ id: 34, police: true })).toBe(false);
    expect(state().scrap).toBe(1000 - FORT_COST.plate - FORT_COST.guards);
  });

  it('rejects the opposite door, escaping vehicles and a seat swap during wind-up', () => {
    park(); boardCar(first);
    const z = [...game().zombies.values()][0]!;
    const cars = game().fort.cars;
    Object.assign(z, { x: 31.6, z: -216 + carCabin(car()).seat[2], downUntil: 0, nextBite: 0, biteAt: 0 });
    expect(cars.approach(z, first, room.tick)).toBe(false);
    z.x = 28.4;
    car().speed = 3;
    expect(cars.approach(z, first, room.tick)).toBe(false);
    car().speed = 0;
    const bite = () => { throw new Error('invalid contact'); };
    expect(cars.approach(z, first, room.tick)).toBe(true);
    car().speed = 5;
    cars.resolve(z, z.biteAt, bite);
    expect(car().glass ?? 0).toBe(0);
    car().speed = 0; z.nextBite = 0;
    cars.approach(z, first, room.tick);
    room.state(first)!.seat = 1;
    cars.resolve(z, z.biteAt, bite);
    expect(car().glass ?? 0).toBe(0);
  });
});

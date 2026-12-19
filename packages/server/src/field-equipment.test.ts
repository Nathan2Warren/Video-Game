import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BARRICADE_HP, CITY, decode, encode, FORT_COST, fortTicks, GEAR_CAP, GEAR_LIMIT, GEAR_USES, gearSite, idleInput, initPhysics,
  reserveFull, SOCKETS, TICK_HZ, Weapon, ZombieNotice, type CareOrder, type GearAction,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

describe('Survival field equipment', () => {
  let room: Room;
  let first: number, other: number;
  const game = () => room.zombies;
  const gear = () => game().fort.gear;
  const list = () => gear().items;
  const state = (id = first) => game().stateFor(id);
  const panel = () => ({ id: 17, x: 30, y: 0, z: -217.1, yaw: 0, hp: BARRICADE_HP });
  const target = () => [...game().zombies.values()][0]!;
  const put = (id: number, x: number, z: number) => room.sim.setPlayer(id, { ...room.state(id)!, x, z, y: 0, vx: 0, vz: 0 });
  function quote(care: GearAction, id = 1): CareOrder {
    const { runId, purchases } = state().squad;
    return { care, runId, purchases, target: id, generation: id, renew: false };
  }
  function hold(q: CareOrder, ids = [first], halfway?: () => void) {
    const care = game().care;
    for (const id of ids) care.request(id, q, room.tick);
    care.advance(room.tick);
    halfway?.();
    for (let i = 0; i < fortTicks(q.care as GearAction); i += 15) {
      room.tick += 15;
      for (const id of ids) care.request(id, { ...q, renew: true }, room.tick);
      care.advance(room.tick);
    }
    return state().notice;
  }
  function buy(kind: GearAction, id = 1) {
    expect(hold(quote(kind, id)), kind).toBe(ZombieNotice.Deployed);
    return list().at(-1)!;
  }

  beforeEach(() => {
    room = new Room(CITY, { mode: 'zombies', traffic: 0, peds: 0 });
    first = room.addPlayer().id;
    other = room.addPlayer().id;
    put(first, 30, -216);
    put(other, 35, -216);
    room.step();
    game().waves.nextAt = room.tick;
    room.step();
    game().waves.nextAt += 50000;
    game().squad.scrap = 2000;
    game().allies.clear();
    for (const z of game().zombies.values()) Object.assign(z, { x: 35, z: -192, downUntil: room.tick + 50000 });
  });
  afterEach(() => room.dispose());

  it('keeps the accepted click direction through turns before validation and during deployment', () => {
    const q = quote('turret');
    const { care } = game();
    const yaw = -Math.PI / 2;
    const expected = gearSite('turret', room.state(first)!, yaw);
    room.receiveInputs(first, [idleInput(1, yaw)]);
    care.request(first, q, room.tick);
    room.receiveInputs(first, [idleInput(2, Math.PI)]);
    care.advance(room.tick);
    for (let i = 0; i < fortTicks('turret'); i += 15) {
      room.tick += 15;
      care.request(first, { ...q, renew: true }, room.tick);
      care.advance(room.tick);
    }
    expect(list()).toMatchObject([{ ...expected, y: expect.closeTo(expected.y, 5) }]);
    expect(state().scrap).toBe(2000 - FORT_COST.turret);
    put(first, expected.x, expected.z + 1);
    expect(hold(quote('pack', list()[0]!.id))).toBe(ZombieNotice.Packed);
    put(first, 30, -210);
    const next = gearSite('turret', room.state(first)!, Math.PI);
    const deploy = quote('deploy', list()[0]!.id);
    expect(hold(deploy, [first], () => room.receiveInputs(first, [idleInput(3, 0)]))).toBe(ZombieNotice.Deployed);
    expect(list()).toMatchObject([{ ...next, y: expect.closeTo(next.y, 5) }]);
    expect(state().scrap).toBe(2000 - FORT_COST.turret);
  });

  it('serializes simultaneous pack and deployment holds, retains charges and never refunds scrap', () => {
    const box = buy('ammoBox');
    put(first, 29.5, -217);
    put(other, 30.5, -217);
    expect(hold(quote('resupply', box.id))).toBe(ZombieNotice.Refilled);
    expect(room.combat.kit(first)!.reserve![Weapon.Sidearm]).toBe(reserveFull(Weapon.Sidearm));
    expect(hold(quote('resupply', box.id))).toBe(ZombieNotice.AmmoFull);
    expect(box.remaining).toBe(2);
    const pack = quote('pack', box.id);
    expect(hold(pack, [other, first])).toBe(ZombieNotice.Packed);
    expect(state(other).notice).toBe(ZombieNotice.TargetChanged);
    expect(hold(pack)).toBe(ZombieNotice.TargetChanged);
    expect(list()).toHaveLength(1);
    const packed = list()[0]!;
    expect(packed).toMatchObject({ packed: true, remaining: 2 });
    expect(hold(quote('resupply', packed.id))).toBe(ZombieNotice.TargetChanged);
    const deploy = quote('deploy', packed.id);
    put(first, 29, -207);
    put(other, 33, -207);
    hold(deploy, [other, first]);
    expect(list()).toHaveLength(1);
    expect(list()[0]).toMatchObject({ owner: first, packed: false, remaining: 2, x: 29 });
    expect(hold(deploy)).toBe(ZombieNotice.TargetChanged);
    expect(state().scrap).toBe(2000 - FORT_COST.ammoBox);
    expect(state().squad.purchases).toBe(1);
    room.resetConnection(other);
    expect(decode(encode(state(other)))).toMatchObject({ fort: { gear: list() } });
  });

  it('keeps free holds live when a teammate spends but rejects quotes from a different run', () => {
    const kit = buy('spotlight');
    put(first, 30, -217);
    expect(hold(quote('pack', kit.id), [first], () => { game().squad.spend(20); })).toBe(ZombieNotice.Packed);
    const order = quote('deploy', kit.id);
    hold({ ...order, runId: order.runId + 1 });
    expect(list()[0]!.packed).toBe(true);
    expect(hold(order, [first], () => { game().squad.spend(40); })).toBe(ZombieNotice.Deployed);
    expect(state().scrap).toBe(2000 - FORT_COST.spotlight - 60);
  });

  it('allows one pickup of the final refill and removes the empty box', () => {
    const box = buy('ammoBox');
    box.remaining = 1;
    put(first, 29.5, -217);
    put(other, 30.5, -217);
    const q = quote('resupply', box.id);
    hold(q, [other, first]);
    expect(state().notice).toBe(ZombieNotice.Refilled);
    expect(state(other).notice).toBe(ZombieNotice.TargetChanged);
    expect(list()).toHaveLength(0);
    expect(hold(q)).toBe(ZombieNotice.TargetChanged);
  });

  it('rechecks occupancy, movement, stale wallets and overlapping barricades without charging', () => {
    const q = quote('wire');
    expect(hold(q, [first], () => put(other, 30, -217.8))).toBe(ZombieNotice.GearOccupied);
    room.state(other)!.health = 0;
    expect(hold(q)).toBe(ZombieNotice.GearOccupied);
    room.state(other)!.health = 100;
    put(other, 35, -216);
    expect(hold(q, [first], () => put(first, 30.5, -216))).toBe(ZombieNotice.Moving);
    put(first, 30, -216);
    expect(hold(q, [first], () => { game().squad.spend(1); })).toBe(ZombieNotice.StaleOrder);
    expect(list()).toHaveLength(0);
    expect(state().scrap).toBe(1999);
    buy('wire');
    expect(hold(quote('turret'))).toBe(ZombieNotice.BarricadeBlocked);
    expect(game().barricades.build(room.sim, room.state(first)!, 0, 0, [], game().squad)).toBe('RouteBlocked');
    expect(state().scrap).toBe(1999 - FORT_COST.wire);
  });

  it('keeps all three doors and their outside approaches accessible', () => {
    for (const door of SOCKETS.filter(s => s.kind === 'door')) {
      room.combat.arms.get(first)!.aim = door.yaw;
      put(first, door.x + 2.6 * Math.sin(door.yaw), door.z + 2.6 * Math.cos(door.yaw));
      expect(hold(quote('spotlight'))).toBe(ZombieNotice.RouteBlocked);
    }
    expect(list()).toHaveLength(0);
    expect(state().scrap).toBe(2000);
  });

  it('enforces per-kind and total caps including packed kits and resets with the run', () => {
    for (const kind of ['turret', 'wire', 'spotlight', 'ammoBox'] as const) {
      for (let n = 0; n < GEAR_CAP[kind]; n++) {
        put(first, 30, -216);
        const g = buy(kind);
        put(first, 30, -217);
        expect(hold(quote('pack', g.id))).toBe(ZombieNotice.Packed);
      }
      expect(hold(quote(kind))).toBe(ZombieNotice.GearLimit);
    }
    expect(list()).toHaveLength(GEAR_LIMIT);
    expect(hold(quote('remote'))).toBe(ZombieNotice.GearLimit);
    const old = quote('deploy', list()[0]!.id);
    Object.assign(game().waves, { phase: 'over', nextAt: room.tick });
    room.step();
    expect(list()).toHaveLength(0);
    room.step();
    game().waves.nextAt = room.tick;
    room.step();
    hold(old);
    expect(list()).toHaveLength(0);
  });

  it('electrifies only an existing portable panel and shocks once per actual bite', () => {
    const b = panel();
    expect(hold(quote('electric', b.id))).toBe(ZombieNotice.TargetChanged);
    game().barricades.panels.push(b);
    const g = buy('electric', b.id);
    expect(hold(quote('electric', b.id))).toBe(ZombieNotice.AlreadyFitted);
    expect(hold(quote('pack', g.id))).toBe(ZombieNotice.TargetChanged);
    const z = target();
    Object.assign(z, { x: 30, y: 0, z: -217.7, health: 70, downUntil: 0 });
    for (const t of [0, 1]) expect(game().barricades.attack(z, 30, -216, room.tick + t, 1)).toBe(true);
    expect(z.health).toBe(30);
    expect(g.remaining).toBe(GEAR_USES.electric - 1);
    game().barricades.attack(z, 30, -216, room.tick + 27, 1);
    expect(z.health).toBe(0);
    expect(state().myKills).toBe(1);
    game().barricades.remove(b);
    gear().checkSupport();
    expect(list()).toHaveLength(0);
  });

  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) gear().step(++room.tick);
  };

  it('fits spikes once and retaliates only on actual damage ticks', () => {
    const b = panel();
    game().barricades.panels.push(b);
    expect(hold(quote('shockBars', b.id))).toBe(ZombieNotice.TargetChanged);
    const spikes = buy('spikeWall', b.id);
    expect(hold(quote('electric', b.id))).toBe(ZombieNotice.AlreadyFitted);
    const z = target();
    Object.assign(z, { x: 30, y: 0, z: b.z - 0.6, health: 56, downUntil: 0 });
    for (const t of [0, 3]) game().barricades.attack(z, 30, -216, room.tick + t, 1);
    expect(z.health).toBe(28);
    expect(spikes.remaining).toBe(GEAR_USES.spikeWall - 1);
    game().barricades.attack(z, 30, -216, room.tick + 27, 1);
    expect(z.health).toBe(0);
    expect(state().myKills).toBe(1);
  });

  it('shocks an attacking infected through a window fitting and loses it when the mount breaks', () => {
    const board = SOCKETS[1]!;
    game().barricades.mount(board);
    const piece = game().barricades.panels[0]!;
    put(first, piece.x - 1, piece.z);
    const bars = buy('shockBars', piece.id);
    const z = target();
    Object.assign(z, { x: piece.x + 0.6, y: 0, z: piece.z, health: 100, downUntil: 0 });
    game().barricades.attack(z, piece.x - 1, piece.z, room.tick, 1);
    expect(z.health).toBe(80);
    expect(z.downUntil).toBeGreaterThan(room.tick);
    expect(bars.remaining).toBe(GEAR_USES.shockBars - 1);
    game().barricades.remove(piece);
    gear().checkSupport();
    expect(list()).toHaveLength(0);
  });

  it('alarms on first ground contact only and expires after four seconds', () => {
    const wire = buy('tripwire');
    const z = target();
    Object.assign(z, { x: wire.x, z: wire.z, y: 0, lift: 0.4 });
    run(4);
    expect(wire.remaining).toBe(2);
    z.lift = 0;
    run(4);
    expect(wire.remaining).toBe(1);
    expect(decode(encode(state()))).toMatchObject({ fort: { gear: [wire] } });
    run(4 * TICK_HZ);
    expect(list()).toHaveLength(0);
  });

  it('lets a teammate ignite oil once and protects enemies behind walls', () => {
    const oil = buy('oil');
    const [a, b] = [...game().zombies.values()];
    Object.assign(a!, { x: oil.x, y: 0, z: oil.z, health: 60 });
    Object.assign(b!, { x: oil.x, y: 0, z: oil.z - 1.5, health: 60 });
    game().barricades.panels.push({ ...panel(), z: oil.z - 0.75 });
    run(TICK_HZ);
    expect(a!.health).toBe(60);
    const trigger = quote('detonate', oil.id);
    hold(trigger, [other]);
    expect(state(other).notice).toBe(ZombieNotice.Detonated);
    expect(hold(trigger)).toBe(ZombieNotice.TargetChanged);
    run(TICK_HZ);
    expect(a!.health).toBe(0);
    expect(state().myKills).toBe(1);
    expect(b!.health).toBe(60);
    run(5 * TICK_HZ);
    expect(list()).toHaveLength(0);
  });

  it('sprays a visible cone on approach and lights oil in its path', () => {
    const jet = buy('flameTrap');
    put(first, 30, -219.5);
    const oil = buy('oil');
    const [a, b, c] = [...game().zombies.values()];
    Object.assign(a!, { x: jet.x, y: 0, z: jet.z - 4, health: 100 });
    Object.assign(b!, { x: jet.x, y: 0, z: jet.z + 1, health: 100 });
    Object.assign(c!, { x: jet.x + 1.3, y: 0, z: jet.z - 1, health: 100 });
    const wall = { ...panel(), z: jet.z - 1 };
    game().barricades.panels.push(wall);
    run(TICK_HZ);
    expect(jet.remaining).toBe(GEAR_USES.flameTrap);
    game().barricades.remove(wall);
    run(TICK_HZ / 2);
    expect(jet.remaining).toBe(GEAR_USES.flameTrap - 1);
    expect(oil.remaining).toBe(1);
    expect([a!.health, b!.health, c!.health]).toEqual([45, 100, 100]);
  });

  it('requires a real ceiling, fires behind the builder and falls with the tile', () => {
    expect(hold(quote('ceilingTurret'))).toBe(ZombieNotice.NoMount);
    expect(state().scrap).toBe(2000);
    put(first, 17, -175);
    const turret = buy('ceilingTurret');
    expect(turret.y).toBeGreaterThan(2.5);
    const z = target();
    Object.assign(z, { x: turret.x, y: 0, z: turret.z + 1, health: 24 });
    run(8);
    expect(z.health).toBe(0);
    const hit = room.sim.physics.raycast(turret.x, turret.y - 0.5, turret.z, 0, 1, 0, 0.8);
    room.sim.breakChunks([hit!.chunk!]);
    gear().checkSupport();
    expect(list()).toHaveLength(0);
  });

  it('restricts turret shots to visible infected in the forward arc and credits the builder', () => {
    const g = buy('turret');
    const z = target();
    const fire = () => { for (let i = 0; i < 8; i++) gear().step(++room.tick); };
    Object.assign(z, { x: g.x, y: 0, z: g.z + 4, health: 24 });
    fire();
    expect(z.health).toBe(24);
    z.z = g.z - 4;
    const b = { ...panel(), z: g.z - 2 };
    game().barricades.panels.push(b);
    fire();
    expect(g.remaining).toBe(GEAR_USES.turret);
    game().barricades.remove(b);
    fire();
    fire();
    expect(g.remaining).toBe(GEAR_USES.turret - 1);
    expect(z.health).toBe(0);
    expect(state().myKills).toBe(1);
    expect(state(other).myKills).toBe(0);
    expect(game().waves.kills).toBe(1);
    expect(room.combat.takeShots()).toContainEqual(expect.objectContaining({ target: z.id, shooter: 0 }));
  });

  it.each(['proximity', 'remote'] as const)('consumes a %s once, protects allies and respects cover', kind => {
    const g = buy(kind);
    expect(hold(quote('pack', g.id))).toBe(ZombieNotice.TargetChanged);
    const [z, sheltered] = [...game().zombies.values()];
    Object.assign(z!, { x: g.x + 0.6, z: g.z, y: 0, health: 50 });
    Object.assign(sheltered!, { x: g.x, z: g.z - 2.5, y: 0, health: 50 });
    game().barricades.panels.push({ ...panel(), z: g.z - 1 });
    const health = room.state(first)!.health;
    for (let i = 0; i < 6; i++) gear().step(++room.tick);
    if (kind === 'remote') {
      expect(z!.health).toBe(50);
      const command = quote('detonate', g.id);
      hold(command, [other]);
      expect(state(other).notice).toBe(ZombieNotice.Detonated);
      expect(hold(command)).toBe(ZombieNotice.TargetChanged);
    }
    expect(z!.health).toBe(0);
    expect(sheltered!.health).toBe(50);
    expect(room.state(first)!.health).toBe(health);
    expect(list()).toHaveLength(0);
    expect(state().myKills).toBe(1);
    expect(state(other).myKills).toBe(0);
  });

  it('retires the last enemy from hit history and clears the wave on the detonation tick', () => {
    const g = buy('remote');
    const z = target();
    Object.assign(z, { x: g.x, y: 0, z: g.z, health: 30 });
    for (const enemy of game().zombies.values()) if (enemy !== z) game().damage(enemy.id, 1000, room.tick);
    game().waves.toSpawn = 0;
    game().care.request(other, quote('detonate', g.id), room.tick);
    room.step();
    const end = state().care!.holds[0]!.endsAt;
    while (room.tick < end - 1) room.step();
    expect(game().targets().some(t => t.id === z.id)).toBe(true);
    room.step();
    expect(game().targets().some(t => t.id === z.id)).toBe(false);
    expect(state()).toMatchObject({ left: 0, phase: 'breather', myKills: 1 });
  });

  it('slows a runner without blocking its path or spending every tick', () => {
    const g = buy('wire');
    const z = target();
    Object.assign(z, { x: g.x, z: g.z, y: 0, runner: true, downUntil: 0 });
    put(first, g.x, g.z + 6);
    put(other, g.x, g.z + 12);
    for (let i = 0; i < 4; i++) room.step();
    expect(g.remaining).toBe(GEAR_USES.wire - 1);
    const start = z.z;
    for (let i = 0; i < 6; i++) room.step();
    expect(z.z - start).toBeCloseTo(5 * 0.45 * 6 / TICK_HZ, 2);
    expect(g.remaining).toBe(GEAR_USES.wire - 1);
  });

  it('diverts ordinary pursuers until the speaker is packed, without trapping the final four', () => {
    const g = buy('speaker');
    const z = target();
    Object.assign(z, { x: 30, z: -222, y: 0, downUntil: 0, runner: false, strain: 'ordinary' });
    put(first, 30, -240);
    put(other, 31, -240);
    for (let i = 0; i < 15; i++) room.step();
    expect(z.z).toBeGreaterThan(-222);
    const start = z.z;
    for (const enemy of game().zombies.values()) if (enemy !== z) game().damage(enemy.id, 1000, room.tick);
    game().waves.toSpawn = 0;
    for (let i = 0; i < 10; i++) room.step();
    expect(z.z).toBeLessThan(start);
    put(first, g.x, g.z + 1);
    hold(quote('pack', g.id));
    expect(gear().lure(z, room.tick)).toBeUndefined();
    const remaining = g.remaining;
    for (let i = 0; i < TICK_HZ * 2; i++) gear().step(++room.tick);
    expect(g.remaining).toBe(remaining);
  });
});

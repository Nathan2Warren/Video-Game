import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ARENA_EDGE, arenaInput, Buttons, GUN_TIME, houseAt, inArena, initPhysics, LADDER, PERSON_BURN_PERIOD, SELECT_PREVIOUS, stageItem, stageMask, Weapon } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());
let room: Room;
afterEach(() => room?.dispose());

function step(n = 1) { while (n-- > 0) room.step(); }

function match(count = 2) {
  room = new Room(undefined, { mode: 'gungame', traffic: 6, peds: 3, police: true, startingCash: 100 });
  const game = room.arena!;
  for (let i = 1; i <= count; i++) {
    const { id } = room.addPlayer();
    game.attach(id, 'P' + i);
  }
  step(GUN_TIME.countdown + 1);
  expect(game.phase).toBe('live');
  return game;
}

function elimination(by: number, victim: number, item = stageItem(room.arena!.runners.get(by)!.stage)) {
  const g = room.arena!;
  g.attack(by, item);
  return room.combat.hurt(victim, 100, room.tick, by, 'body', undefined, g.source(by));
}

describe('Gun Game', () => {
  it('keeps a full room in distinct valid starts and rejects outside items and interactions', () => {
    const g = match(10);
    const all = room.snapshotPlayers();
    expect(new Set(all.map(p => [p.x, p.z].join())).size).toBe(10);
    expect(all.every(p => inArena(p.x, p.z) && p.cash === 0 && p.owned === stageMask(1))).toBe(true);
    expect(g.starts).toHaveLength(36);
    for (const a of g.starts) for (const b of g.starts) {
      if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(4);
    }
    expect(room.sim.vehicles.size).toBe(0);
    expect(room.snapshotPeds()).toEqual([]);
    room.receiveInputs(1, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, select: Weapon.Carbine, buttons: Buttons.Use | Buttons.Police }]);
    step();
    expect(room.combat.arms.get(1)!.weapon).toBe(Weapon.Sidearm);
    const p = room.state(1)!;
    room.sim.setPlayer(1, { ...p, x: -49, z: -490 });
    room.receiveInputs(1, [{ seq: 2, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }]);
    step();
    expect(room.state(1)!.z).toBeGreaterThanOrEqual(-490);
  });

  it('handles consecutive keyboard and touch toggles before the client gets another snapshot', () => {
    match();
    const raw = { seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 };
    const first = arenaInput({ ...raw, select: SELECT_PREVIOUS }, 1, true);
    const second = arenaInput({ ...raw, seq: 2, buttons: Buttons.Switch }, 1, true);
    room.receiveInputs(1, [first]);
    step();
    expect(room.combat.arms.get(1)!.weapon).toBe(Weapon.Knife);
    room.receiveInputs(1, [second]);
    step();
    expect(room.combat.arms.get(1)!.weapon).toBe(Weapon.Sidearm);
  });

  it('advances on a real input, respawns protected, cancels immunity on attack, then sets back', () => {
    const g = match();
    room.sim.setPlayer(1, { x: 0, y: 0, z: -454, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 75 });
    room.sim.setPlayer(2, { x: 0, y: 0, z: -466, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 1 });
    room.combat.wound(1, room.tick);
    step();
    room.receiveInputs(1, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0.046, pitch: -0.042, view: room.tick, buttons: Buttons.Fire }]);
    step();
    expect(room.combat.arms.get(1)!.weapon).toBe(Weapon.Smg);
    expect(room.state(1)!.health).toBe(75);
    step(GUN_TIME.respawn);
    expect(room.state(2)!.health).toBe(100);
    expect(room.combat.hurt(2, 100, room.tick)).toBe(false);
    room.receiveInputs(2, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Fire }]);
    step();
    expect(g.vulnerable(2)).toBe(true);
    elimination(2, 1, Weapon.Knife);
    step();
    expect(g.runners.get(1)).toMatchObject({ stage: 1, setback: 2 });
    expect(g.runners.get(2)).toMatchObject({ stage: 1, kills: 1 });
  });

  it('keeps both street loops and the café doorway walkable in the arena', () => {
    const game = match();
    for (const [x, z] of [[0, -443], [0, -437], [0, -431], [25, -407], [25, -408], [25, -409]] as const) {
      expect(inArena(x, z)).toBe(true);
      expect(room.sim.physics.standingAt(x, z).clear).toBe(true);
    }
    for (const { x, z } of game.starts) expect(inArena(x, z)).toBe(true);
    expect(ARENA_EDGE.every(([x, z]) => inArena(x, z))).toBe(true);
    // Casa Luma's dock, the east quay, Palazzo Mare's dock and Lantern Bridge stay out.
    for (const [x, z] of [[-71, -404], [69, -437], [29, -500], [0, -370]] as const) {
      expect(inArena(x, z)).toBe(false);
    }
  });

  it('faces clear walking space inside each house on the intended floor, below the roof', () => {
    const game = match();
    const counts = { casa: [0, 0], palazzo: [0, 0] };
    let seq = 0;
    for (const spot of game.starts) {
      const { x, y, z, yaw } = spot;
      const inside = houseAt(x, z, y);
      if (!inside) continue;
      const floor = inside.room.floor ?? 0;
      counts[inside.house.id][floor ? 1 : 0]!++;
      expect(y).toBeCloseTo(floor, 1);
      // Place links still use the roof. Only the authored indoor start probes below it.
      expect(room.sim.physics.standingAt(x, z).feet).toBeGreaterThan(y + 2);
      room.sim.setPlayer(1, { ...spot, vx: 0, vz: 0, vehicle: 0, health: 100 });
      room.sim.physics.placeCharacter(1, x, y, z);
      for (let i = 0; i < 18; i++) {
        room.receiveInputs(1, [{ seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }]);
        step();
      }
      const p = room.state(1)!;
      expect(Math.hypot(x - p.x, z - p.z)).toBeGreaterThan(1.8);
      expect(p.y).toBeCloseTo(floor, 1);
    }
    expect(counts).toEqual({ casa: [3, 2], palazzo: [3, 2] });
  });

  it('rotates respawns through both houses even with one opponent at the intersection', () => {
    match();
    room.sim.setPlayer(2, { x: 0, y: 0, z: -437, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
    const seen = new Set<string>();
    const houses = new Set<string>();
    for (let i = 0; i < 16; i++) {
      expect(room.combat.hurt(1, 100, room.tick)).toBe(true);
      step(GUN_TIME.respawn + GUN_TIME.shield + 1);
      const { x, y, z } = room.state(1)!;
      expect(Math.hypot(x, z + 437)).toBeGreaterThanOrEqual(40);
      seen.add([x, z].join());
      const inside = houseAt(x, z, y);
      if (inside) houses.add(inside.house.id);
    }
    expect(houses).toEqual(new Set(['casa', 'palazzo']));
    expect(seen.size).toBeGreaterThanOrEqual(10);
  });

  it('walks from the middle street into both houses and back, and reaches both upper floors', () => {
    match();
    type Point = [number, number];
    let seq = 0;
    const start = ([x, z]: Point) => {
      room.sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100 });
      room.sim.physics.placeCharacter(1, x, 0, z);
    };
    const walk = (points: Point[]) => {
      for (const [x, z] of points) {
        for (let i = 0; i < 150; i++) {
          const p = room.state(1)!;
          if (Math.hypot(x - p.x, z - p.z) < 0.32) break;
          room.receiveInputs(1, [{ seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.atan2(p.x - x, p.z - z), buttons: 0 }]);
          step();
        }
        const p = room.state(1)!;
        expect(Math.hypot(x - p.x, z - p.z), 'walk to ' + x + ', ' + z).toBeLessThan(0.4);
      }
      const p = room.state(1)!;
      return houseAt(p.x, p.z, p.y);
    };
    const visit = (id: string, route: Point[], stairs: Point[]) => {
      start(route[0]!);
      expect(walk(route)?.house.id).toBe(id);
      expect(walk(route.slice().reverse())).toBeNull();
      start(stairs[0]!);
      const upstairs = walk(stairs);
      expect(upstairs?.house.id).toBe(id);
      expect(upstairs?.room.floor).toBeGreaterThan(4);
    };
    visit('palazzo', [[30, -437], [30, -446.5], [26.4, -449], [26.4, -454.2], [30, -456.6], [30, -462.5]],
      [[30, -462.5], [30, -469.8], [26, -469.8], [26, -463.5], [26, -461.6], [23.2, -461.6], [22, -462.4]]);
    visit('casa', [[-17, -437], [-17, -422], [-21.4, -418], [-21.4, -409.7], [-28, -409.7]],
      [[-38.7, -412.1], [-30, -412.1], [-35.7, -398.5]]);
  });

  it('applies a same-tick advance before a setback and keeps the assignment on respawn', () => {
    const game = match();
    elimination(1, 2);
    elimination(2, 1, Weapon.Knife);
    step();
    for (const id of [1, 2]) expect(game.runners.get(id)).toMatchObject({ kills: 1, deaths: 1, stage: 1 });
    step(GUN_TIME.respawn);
    expect(room.combat.arms.get(1)!.weapon).toBe(Weapon.Sidearm);
  });

  it('continues a held slot’s respawn in a populated room and preserves the frozen result', () => {
    const game = match(3);
    elimination(1, 2);
    step();
    game.away(2);
    step(GUN_TIME.respawn);
    expect(game.phase).toBe('live');
    expect(room.sim.players.has(2)).toBe(false);
    game.attach(2, 'P2');
    expect(game.runners.get(2)).toMatchObject({ deaths: 1, shield: GUN_TIME.shield });
    game.runners.get(1)!.stage = LADDER.length;
    elimination(1, 3);
    step();
    const frozen = game.state().rows;
    game.away(1);
    game.attach(1, 'Rejoined');
    room.addPlayer();
    expect(game.state().rows).toEqual(frozen);
    expect(game.state().rows.map(p => p.name)).toEqual(['P1', 'P2', 'P3']);
    expect(game.state().rows[0]!.winner).toBe(true);
  });

  it('credits the two delayed stages to their original items after a switch, then requires the final Knife', () => {
    const g = match(3);
    expect(LADDER.slice(-3)).toEqual([Weapon.Launcher, Weapon.Flamethrower, Weapon.Knife]);
    const runner = g.runners.get(1)!;
    runner.stage = 6;
    elimination(1, 3);
    step();
    const arms = room.combat.arms.get(1)!;
    expect(arms.weapon).toBe(Weapon.Launcher);
    const place = (id: number, z: number, health: number) => {
      room.sim.setPlayer(id, { x: 0, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health });
      room.combat.wound(id, room.tick);
    };
    place(1, -454, 100);
    place(2, -466, 10);
    step();
    const fire = (seq: number) => {
      room.receiveInputs(1, [{ seq, moveX: 0, moveZ: 0, yaw: 0.046, pitch: -0.042, view: room.tick, buttons: Buttons.Fire }]);
      step();
    };
    const swap = (seq: number) => {
      room.receiveInputs(1, [{ seq, moveX: 0, moveZ: 0, yaw: 0, select: SELECT_PREVIOUS, buttons: 0 }]);
      step();
      expect(arms.weapon).toBe(Weapon.Knife);
    };
    runner.shield = GUN_TIME.shield;
    fire(1);
    expect(runner.shield).toBe(0);
    expect(room.combat.rocketList()).toHaveLength(1);
    swap(2);
    step(16);
    expect(arms.weapon).toBe(Weapon.Flamethrower);
    expect(runner.stage).toBe(8);
    step(GUN_TIME.respawn + GUN_TIME.shield);
    place(2, -459, 2);
    step();
    fire(3);
    expect(room.combat.isBurning(2)).toBe(true);
    swap(4);
    step(PERSON_BURN_PERIOD);
    expect(runner.stage).toBe(9);
    expect(g.phase).toBe('live');
    expect(arms.owned).toBe(stageMask(9));
    elimination(1, 3);
    step();
    expect(g.state().outcome).toBe('win');
  });

  it('freezes effects on pause, respects spawn protection and clears pending damage on results', () => {
    const g = match();
    const runner = g.runners.get(1)!;
    runner.stage = 8;
    g.attack(1, Weapon.Flamethrower);
    const source = g.source(1);
    const target = g.runners.get(2)!;
    target.shield = 2;
    room.combat.ignite(2, room.tick, 1, source);
    expect(room.combat.isBurning(2)).toBe(false);
    step(2);
    room.combat.ignite(2, room.tick, 1, source);
    const burn = room.combat.burningPeople.get(2)!;
    const until = burn.until;
    g.away(1);
    step(12);
    expect(burn.until - until).toBe(12);
    g.attach(1, 'P1');
    runner.version++;
    step();
    expect(room.combat.isBurning(2)).toBe(false);
    g.attack(1, Weapon.Flamethrower);
    room.combat.ignite(2, room.tick, 1, g.source(1));
    expect(room.combat.isBurning(2)).toBe(true);
    const before = room.sim.destruction.destroyedCount;
    room.combat.blast(30, 1.5, -456, room.tick);
    expect(room.sim.destruction.destroyedCount).toBe(before);
    for (let i = g.state().live; i > 0; i--) g.finishTick();
    expect(g.phase).toBe('results');
    expect(room.combat.burningList()).toEqual([]);
    expect(room.combat.rocketList()).toEqual([]);
  });

  it('wins only on the ninth elimination, freezes names, then resets', () => {
    const g = match();
    for (let i = 0; i < LADDER.length; i++) {
      expect(g.phase).toBe('live');
      expect(room.combat.arms.get(1)!.weapon).toBe(LADDER[i]);
      expect(elimination(1, 2)).toBe(true);
      expect(elimination(1, 2)).toBe(false);
      step();
      if (i + 1 < LADDER.length) step(GUN_TIME.respawn + GUN_TIME.shield);
    }
    expect(g.state()).toMatchObject({ phase: 'results', outcome: 'win' });
    room.removePlayer(1);
    expect(g.state().rows[0]).toMatchObject({ name: 'P1', kills: LADDER.length, winner: true });
    room.addPlayer();
    step(GUN_TIME.results);
    expect(g.phase).toBe('countdown');
    expect(g.state().rows.every(p => p.stage === 1 && !p.deaths && !p.kills)).toBe(true);
  });

  it('applies at most one advance per tick, rejects stale credit and floors setbacks', () => {
    const g = match(5);
    elimination(1, 2);
    const old = g.source(1);
    elimination(1, 3);
    elimination(4, 5, Weapon.Knife);
    step();
    expect(g.runners.get(1)).toMatchObject({ stage: 2, kills: 2 });
    expect(g.runners.get(5)!.stage).toBe(1);
    room.combat.hurt(4, 100, room.tick, 1, 'body', undefined, old);
    step();
    expect(g.runners.get(1)).toMatchObject({ stage: 2, kills: 2 });
    expect(g.runners.get(4)!.deaths).toBe(1);
    const late = room.addPlayer();
    expect(g.runners.get(late.id)).toMatchObject({ stage: 1, shield: GUN_TIME.shield });
  });

  it('lets a final-stage player be set back and keeps both last-tick finishers', () => {
    const g = match(5);
    for (const id of [1, 2, 3]) g.runners.get(id)!.stage = LADDER.length;
    elimination(4, 3, Weapon.Knife);
    step();
    expect(stageItem(g.runners.get(3)!.stage)).toBe(Weapon.Flamethrower);
    for (let ticks = g.state().live - 1; ticks > 0; ticks--) g.finishTick();
    expect(g.state().live).toBe(1);
    elimination(1, 4);
    elimination(2, 5);
    step();
    expect(g.state().outcome).toBe('win');
    expect(g.state().rows.filter(r => r.winner).map(r => r.id)).toEqual([1, 2]);
  });

  it('draws without a finish and cancels a countdown that loses its second player', () => {
    const g = match();
    elimination(1, 2);
    for (let i = 0; i < GUN_TIME.live; i++) g.finishTick();
    expect(g.state().outcome).toBe('draw');
    step(GUN_TIME.results);
    room.removePlayer(2);
    step();
    expect(g.phase).toBe('waiting');
    expect(room.combat.hurt(1, 100, room.tick)).toBe(false);
  });

  it('keeps a single pause budget across reconnects and restores the same life', () => {
    const g = match();
    elimination(1, 2);
    step();
    g.away(1);
    step(90);
    expect(g.phase).toBe('paused');
    expect(g.runners.get(2)!.respawn).toBe(GUN_TIME.respawn - 1);
    g.attach(1, 'P1');
    step();
    expect(g.runners.get(1)!.stage).toBe(2);
    g.away(1);
    step(GUN_TIME.paused - 90);
    expect(g.state().outcome).toBe('abandoned');
  });
});

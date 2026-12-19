import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BARRICADE_HP, BARRICADE_LIMIT, Buttons, CITY, createVehicle, MAX_HEALTH, MoveMode, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_ZONE, ZombieNotice, type BarricadesMessage } from '@game/shared';
import { Barricades } from './barricades';
import { Room } from './room';

describe('Zombie Survival barricades', () => {
  let room: Room;
  let walls: Barricades;
  let balance: number;
  const p = { x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z };
  const fund = {
    spend(price: number) {
      if (balance < price) return false;
      balance -= price;
      return true;
    },
  };
  beforeEach(() => {
    room = new Room(CITY, { peds: 0, mode: 'zombies' });
    walls = new Barricades();
    balance = 120;
  });
  afterEach(() => room.dispose());

  it('removes an unsupported panel on a collapse and broadcasts the removal', () => {
    expect(walls.build(room.sim, p, 0, 0, [], fund)).toBe('Built');
    walls.flush([1], () => {});
    walls.checkSupport(room.sim);
    expect(walls.panels).toHaveLength(1);
    // Model loss of the floor under a raised build without relying on a particular authored tower.
    walls.panels[0]!.y += 5;
    walls.checkSupport(room.sim);
    const sent: BarricadesMessage[] = [];
    walls.flush([1], (_, m) => sent.push(m));
    expect(sent.map((m) => m.panels)).toEqual([[]]);
  });

  it('prices placement, damage, a repair from the other side, a breach and a stale repair', () => {
    expect(walls.build(room.sim, p, 0, 0, [], fund)).toBe('Built');
    const panel = walls.panels[0]!;
    expect(panel).toMatchObject({ x: p.x, z: p.z - 2.25, hp: BARRICADE_HP });
    expect(walls.build(room.sim, p, 0, panel.id, [], fund)).toBe('BarricadeFull');
    expect(balance).toBe(80);
    const z = { ...p, z: panel.z - 0.6, yaw: 0, biteAt: 18, nextBite: 0 };
    expect(walls.blocked(z, p)).toBe(true);
    expect(walls.attack(z, p.x, p.z, 10, 2)).toBe(true);
    expect(z.biteAt).toBe(0);
    expect(panel.hp).toBe(BARRICADE_HP - 16);
    expect(walls.attack(z, p.x, p.z, 11, 2)).toBe(true);
    expect(panel.hp).toBe(BARRICADE_HP - 16);
    expect(walls.build(room.sim, p, Math.PI, panel.id, [], fund)).toBe('BarricadeMoved');
    expect(walls.build(room.sim, z, Math.PI, panel.id, [], fund)).toBe('Repaired');
    expect(panel.hp).toBe(BARRICADE_HP);
    expect(balance).toBe(65);
    expect(walls.attack(z, p.x, p.z, 36, 20, true)).toBe(true);
    expect(panel.hp).toBe(BARRICADE_HP - 90);
    panel.hp = 30;
    expect(walls.attack(z, p.x, p.z, 62, 20, true)).toBe(true);
    expect(walls.panels).toHaveLength(0);
    expect(walls.attack(z, p.x, p.z, 90, 20)).toBe(false);
    expect(walls.build(room.sim, p, 0, panel.id, [], fund)).toBe('BarricadeMoved');
    expect(balance).toBe(65);
  });

  it('rejects a drop, an occupied span, a vehicle and a purchase the squad cannot afford', () => {
    expect(walls.build(room.sim, { ...p, y: 5 }, 0, 0, [], fund)).toBe('BarricadeBlocked');
    const infected = [{ ...p, x: p.x + 1, z: p.z - 2.25, health: 50 }];
    expect(walls.build(room.sim, p, 0, 0, infected, fund)).toBe('BarricadeOccupied');
    room.sim.setVehicle(createVehicle(1555, p.x + 1.7, p.z - 2, 0));
    expect(walls.build(room.sim, p, 0, 0, [], fund)).toBe('BarricadeBlocked');
    expect(balance).toBe(120);
    balance = 39;
    expect(walls.build(room.sim, p, Math.PI, 0, [], fund)).toBe('ScrapPoor');
    expect(walls.panels).toHaveLength(0);
    expect(balance).toBe(39);
  });

  it('checks overlap and refuses the 13th build without retiring another piece or charging', () => {
    for (let id = 1; id <= BARRICADE_LIMIT; id++) walls.panels.push({ id, ...p, z: p.z + 4 * id, yaw: 0, hp: 50 });
    walls.panels[1]!.x = p.x + 2;
    walls.panels[1]!.z = p.z - 2.25;
    expect(walls.build(room.sim, p, 0, 0, [], fund)).toBe('BarricadeBlocked');
    expect(walls.panels[0]!.id).toBe(1);
    expect(balance).toBe(120);
    walls.panels[1]!.z = p.z + 8;
    expect(walls.build(room.sim, p, 0, 0, [], fund)).toBe('PanelLimit');
    expect(walls.panels).toHaveLength(BARRICADE_LIMIT);
    expect(walls.panels[0]!.id).toBe(1);
    expect(balance).toBe(120);
  });

  it('builds along the newest queued turn without applying future movement or stale input', () => {
    const { id } = room.addPlayer();
    room.step();
    const game = room.zombies;
    const { runId, purchases } = game.stateFor(id).squad;
    const click = { seq: 2, yaw: -Math.PI / 2, buttons: 0, moveX: 1, moveZ: 0 };
    room.receiveInputs(id, [{ ...click, seq: 1, yaw: 0 }, click]);
    room.receiveInputs(id, [{ ...click, seq: 1, yaw: Math.PI }]);
    expect(game.order(id, { supply: 'build', repairId: 0, runId, purchases }, room.tick)).toBe(true);
    expect(game.barricades.panels).toMatchObject([{ x: p.x + 2.25, z: p.z }]);
    expect(room.state(id)!.x).toBe(p.x);
    expect(game.stateFor(id).scrap).toBe(80);
  });

  it('uses the last accepted look, rejects ineligible survivors, and leaves personal points alone', () => {
    const player = room.addPlayer();
    const game = room.zombies;
    const quote = { supply: 'build', repairId: 0, runId: 1, purchases: 0 } as const;
    expect(game.order(player.id, quote, room.tick)).toBe(false);
    room.receiveInputs(player.id, [{ seq: 1, yaw: -Math.PI / 2, buttons: 0, moveX: 0, moveZ: 0 }]);
    room.step();
    const me = room.sim.players.get(player.id)!;
    me.down = true;
    expect(game.order(player.id, quote, room.tick)).toBe(false);
    expect(game.stateFor(player.id).notice).toBe(ZombieNotice.BarricadeOnFoot);
    me.down = false;
    expect(game.order(player.id, quote, room.tick)).toBe(true);
    expect(game.order(player.id, quote, room.tick)).toBe(false);
    expect(game.barricades.panels).toMatchObject([{ x: p.x + 2.25, z: p.z }]);
    expect(game.stateFor(player.id)).toMatchObject({ scrap: 80, points: 0, squad: { purchases: 1 }, notice: ZombieNotice.StaleOrder });
  });

  it('blocks the builder and a teammate from opposite sides until the panel breaks', () => {
    const a = room.addPlayer();
    const b = room.addPlayer();
    room.step();
    const game = room.zombies;
    expect(game.order(a.id, { supply: 'build', repairId: 0, runId: 1, purchases: 0 }, room.tick)).toBe(true);
    const panel = game.barricades.panels[0]!;
    room.sim.setPlayer(b.id, { ...room.state(b.id)!, x: panel.x, z: panel.z - 2 });
    const advance = () => {
      const seq = room.tick;
      room.receiveInputs(a.id, [{ seq, yaw: 0, buttons: Buttons.Sprint, moveX: 0, moveZ: -1 }]);
      room.receiveInputs(b.id, [{ seq, yaw: Math.PI, buttons: 0, moveX: 0, moveZ: -1 }]);
      room.step();
    };
    for (let i = 0; i < 30; i++) advance();
    expect(room.state(a.id)!.z).toBeGreaterThan(panel.z);
    expect(room.state(b.id)!.z).toBeLessThan(panel.z);
    expect(panel.hp).toBe(BARRICADE_HP);
    panel.hp = 1;
    const attacker = { ...p, z: panel.z - 0.6, yaw: 0, biteAt: 0, nextBite: 0 };
    expect(game.barricades.attack(attacker, p.x, p.z, room.tick, 1)).toBe(true);
    for (let i = 0; i < 15; i++) advance();
    expect(room.state(a.id)!.z).toBeLessThan(panel.z);
    expect(room.state(b.id)!.z).toBeGreaterThan(panel.z);
  });

  it('does not place a solid panel on a teammate or spend the scrap', () => {
    const { id } = room.addPlayer();
    room.sim.setPlayer(id, { ...room.state(id)!, x: p.x, z: p.z - 2.25 });
    expect(walls.build(room.sim, p, 0, 0, [], fund)).toBe('BarricadeBlocked');
    expect(walls.panels).toHaveLength(0);
    expect(balance).toBe(120);
  });

  it('keeps a single held jump on the near side and vaults on a second press', () => {
    const { id } = room.addPlayer();
    room.step();
    const game = room.zombies;
    expect(game.order(id, { supply: 'build', repairId: 0, runId: 1, purchases: 0 }, room.tick)).toBe(true);
    const panel = game.barricades.panels[0]!;
    const forward = (buttons = 0) => {
      room.receiveInputs(id, [{ seq: room.tick, yaw: 0, buttons, moveX: 0, moveZ: -1 }]);
      room.step();
      return room.state(id)!;
    };
    room.sim.setPlayer(id, { ...room.state(id)!, z: panel.z + 0.7 });
    expect(forward(Buttons.Jump | Buttons.Handbrake).mode).toBe(MoveMode.Jump);
    for (let i = 0; i < 30; i++) expect(forward(Buttons.Handbrake).z).toBeGreaterThan(panel.z);
    expect(forward(Buttons.Jump).mode).toBe(MoveMode.Jump);
    for (let i = 0; i < 4; i++) forward();
    expect(forward(Buttons.Jump).mode).toBe(MoveMode.Ledge);
    for (let i = 0; i < 40; i++) forward();
    expect(room.state(id)!.z).toBeLessThan(panel.z);
    expect(room.state(id)!.y).toBeCloseTo(panel.y);
    expect(panel.hp).toBe(BARRICADE_HP);
  });

  it('stops an actual lunge at the panel, charges the second survivor for a shared repair and resets on replay', () => {
    const a = room.addPlayer();
    const b = room.addPlayer();
    const game = room.zombies;
    room.step();
    const build = { supply: 'build', repairId: 0, runId: 1, purchases: 0 } as const;
    expect(game.order(a.id, build, room.tick)).toBe(true);
    const panel = game.barricades.panels[0]!;
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 5; i++) room.step();
    const z = [...game.zombies.values()][0]!;
    Object.assign(z, { x: panel.x, y: panel.y, z: panel.z - 0.5, nextBite: 0, biteAt: room.tick + 1 });
    for (const player of [a, b]) room.sim.setPlayer(player.id, { ...room.state(player.id)!, x: panel.x, z: panel.z + 0.5 });
    room.step();
    expect(panel.hp).toBe(BARRICADE_HP - 15);
    expect(z.biteAt).toBe(0);
    expect(room.state(a.id)!.health ?? MAX_HEALTH).toBe(MAX_HEALTH);
    const repair = { ...build, repairId: panel.id, purchases: 1 };
    expect(game.order(b.id, repair, room.tick)).toBe(true);
    expect(game.order(a.id, repair, room.tick)).toBe(false);
    expect(panel.hp).toBe(BARRICADE_HP);
    expect(game.stateFor(a.id).scrap).toBe(65);
    for (const player of [a, b]) room.combat.hurt(player.id, 999, room.tick);
    for (let i = 0; i < 30 * 11; i++) room.step();
    expect(game.barricades.panels).toHaveLength(0);
    expect(game.stateFor(a.id).scrap).toBe(120);
    expect(game.order(a.id, build, room.tick)).toBe(false);
  });

  it('sends only changes and join baselines, including an empty reset', () => {
    const sent: [number, number][] = [];
    const send = (id: number, event: BarricadesMessage) => void sent.push([id, event.panels.length]);
    walls.join(1);
    walls.flush([1], send);
    walls.build(room.sim, p, 0, 0, [], fund);
    walls.flush([1, 2], send);
    walls.flush([1, 2], send);
    walls.join(3);
    walls.flush([1, 2, 3], send);
    walls.reset();
    walls.flush([1, 2, 3], send);
    walls.flush([1, 2, 3], send);
    expect(sent).toEqual([[1, 0], [1, 1], [2, 1], [3, 1], [1, 0], [2, 0], [3, 0]]);
  });
});

import { beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { ALL_SUPPLIES, Buttons, CITY, initPhysics, MAX_HEALTH, reserveFull, SUPPLY_CHANNEL_TICKS, SUPPLY_SITES, TICK_HZ, Weapon, WEAPONS } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup() {
  const room = new Room(CITY, { peds: 0, mode: 'zombies' });
  onTestFinished(() => room.dispose());
  const a = room.addPlayer().id;
  const b = room.addPlayer().id;
  room.step();
  const z = room.zombies;
  // Hold the first wave until a test needs it. Only advance the survival clock between renewals.
  z.waves.nextAt = Number.MAX_SAFE_INTEGER;
  const put = (id: number, site: number, y = 0) => {
    const { x, z } = SUPPLY_SITES[site]!;
    room.sim.setPlayer(id, { ...room.state(id)!, x, y, z, vx: 0, vz: 0, vehicle: 0 });
  };
  const hold = (id: number, site: number, ticks = SUPPLY_CHANNEL_TICKS) => {
    const end = room.tick + ticks;
    while (room.tick < end) {
      z.holdUpgrade(id, site, room.tick);
      room.tick = Math.min(end, room.tick + TICK_HZ / 2);
      z.step(room.tick);
    }
  };
  return { room, a, b, put, hold, z };
}

describe('Building supply runs', () => {
  it('claims a case once even with two scouts, shares capped reserves and quietly syncs late arrivals', () => {
    const { room, a, b, put, z } = setup();
    const first = room.combat.arms.get(a)!;
    const second = room.combat.arms.get(b)!;
    first.reserve![Weapon.Sidearm] = 0;
    first.weapon = Weapon.Bat;
    second.reserve![Weapon.Sidearm] = reserveFull(Weapon.Sidearm) - 1;
    put(a, 0);
    put(b, 0);
    room.step();
    expect(first.reserve![Weapon.Sidearm]).toBe(WEAPONS[Weapon.Sidearm]!.magazine);
    expect(second.reserve![Weapon.Sidearm]).toBe(reserveFull(Weapon.Sidearm));
    expect(z.stateFor(a)).toMatchObject({ points: 0, scrap: 135, squad: { searched: 1, upgraded: 0, channel: null, purchases: 0 } });
    expect(z.squad.shotBonus).toBe(0);
    const sent: number[] = [];
    const flush = () => z.flush(room.players.keys(), (id) => { sent.push(id); });
    flush();
    expect(sent).toEqual([a, b]);
    sent.length = 0;
    room.step();
    flush();
    expect(sent).toEqual([]);
    expect(z.squad.scrap).toBe(135);
    const late = room.addPlayer().id;
    room.step();
    expect(z.stateFor(late).squad.searched).toBe(1);
  });

  it('needs a living scout on foot indoors, heals across the map, caps health and never revives', () => {
    const { room, a, b, put, z } = setup();
    put(a, 1, 4);
    z.step(room.tick);
    expect(z.squad.scrap).toBe(120);
    put(a, 1);
    const scout = room.sim.players.get(a)!;
    scout.vehicle = 1;
    z.step(room.tick);
    scout.vehicle = 0;
    scout.down = true;
    z.step(room.tick);
    expect(z.squad.scrap).toBe(120);
    scout.down = false;
    room.combat.hurt(a, 10, room.tick);
    room.combat.hurt(b, 55, room.tick);
    room.step();
    expect(room.state(a)!.health).toBe(MAX_HEALTH);
    expect(room.state(b)!.health).toBe(MAX_HEALTH - 25);
    room.combat.hurt(b, 999, room.tick);
    put(a, 3);
    room.step();
    expect(room.state(b)!.health).toBe(0);
    expect(z.squad.scrap).toBe(150);
  });

  it('requires a searched case within reach on the same floor, even if a teammate found it', () => {
    const { room, a, b, put, z } = setup();
    put(a, 0);
    z.holdUpgrade(a, 0, room.tick);
    expect(z.squad.channel).toBeNull();
    room.step();
    z.holdUpgrade(b, 0, room.tick);
    put(b, 0, 4);
    z.holdUpgrade(b, 0, room.tick);
    put(b, 0);
    z.holdUpgrade(b, 1, room.tick);
    expect(z.squad.channel).toBeNull();
    z.holdUpgrade(b, 0, room.tick);
    expect(z.squad.channel).toMatchObject({ player: b, site: 0 });
  });

  it('takes 30 continuous seconds from one player, regardless of extra requests or teammates', () => {
    const { room, a, b, put, hold, z } = setup();
    put(a, 0);
    put(b, 0);
    room.step();
    const channel = { player: a, site: 0, endsAt: room.tick + 30 * TICK_HZ };
    z.holdUpgrade(a, 0, room.tick);
    expect(z.stateFor(b).squad.channel).toEqual(channel);
    for (let i = 0; i < 100; i++) {
      z.holdUpgrade(a, 0, room.tick);
      z.holdUpgrade(b, 0, room.tick);
    }
    z.holdUpgrade(b, -1, room.tick);
    put(b, 1);
    room.step();
    z.holdUpgrade(b, 1, room.tick);
    expect(z.squad.channel).toEqual(channel);
    hold(a, 0, channel.endsAt - room.tick - 1);
    expect(z.stateFor(b).squad).toMatchObject({ channel, upgraded: 0 });
    expect(z.squad.shotBonus).toBe(0);
    room.step();
    expect(z.stateFor(b).squad).toMatchObject({ channel: null, upgraded: 1 });
    expect(z.squad.shotBonus).toBe(5);
  });

  it.each(['release', 'movement', 'fire', 'damage', 'leaving range', 'disconnect', 'resume'])('discards progress on %s just before completion', (cause) => {
    const { room, a, b, put, hold, z } = setup();
    put(a, 0);
    room.step();
    hold(a, 0, SUPPLY_CHANNEL_TICKS - 1);
    expect(z.squad.channel?.endsAt).toBe(room.tick + 1);
    if (cause === 'release') z.holdUpgrade(a, -1, room.tick);
    if (cause === 'movement' || cause === 'fire') {
      room.receiveInputs(a, [{ seq: 1, moveX: cause === 'movement' ? 1 : 0, moveZ: 0, yaw: 0, buttons: cause === 'fire' ? Buttons.Fire : 0 }]);
    }
    if (cause === 'damage') room.combat.hurt(a, 5, room.tick);
    if (cause === 'leaving range') put(a, 1);
    if (cause === 'disconnect') room.removePlayer(a);
    if (cause === 'resume') room.resetConnection(a);
    room.step();
    expect(z.stateFor(b).squad).toMatchObject({ channel: null, upgraded: 0 });
    put(b, 0);
    z.holdUpgrade(b, 0, room.tick);
    expect(z.squad.channel).toEqual({ player: b, site: 0, endsAt: room.tick + SUPPLY_CHANNEL_TICKS });
  });

  it('expires a silent owner even when another player keeps sending renewals', () => {
    const { room, a, b, put, z } = setup();
    put(a, 0);
    put(b, 0);
    room.step();
    z.holdUpgrade(a, 0, room.tick);
    for (let i = 0; i < 4; i++) {
      z.holdUpgrade(b, 0, room.tick);
      room.tick += TICK_HZ / 2;
      z.step(room.tick);
    }
    expect(z.squad.channel).toBeNull();
    z.holdUpgrade(a, 0, room.tick);
    expect(z.squad.channel?.endsAt).toBe(room.tick + SUPPLY_CHANNEL_TICKS);
  });

  it('carries partial circuits and restocks only on the wave after a full clear, keeping upgrades', () => {
    const { room, a, put, hold, z } = setup();
    const wave = () => {
      z.waves.phase = 'breather';
      z.waves.nextAt = room.tick;
      room.step();
    };
    put(a, 0);
    room.step();
    hold(a, 0);
    wave();
    expect(z.stateFor(a).squad.searched).toBe(1);
    for (let i = 1; i < SUPPLY_SITES.length; i++) {
      put(a, i);
      if (i === SUPPLY_SITES.length - 1) wave();
      else room.step();
      expect(z.squad.shotBonus).toBe(5);
    }
    expect(z.stateFor(a).squad).toMatchObject({ searched: ALL_SUPPLIES, upgraded: 1 });
    const balance = z.squad.scrap;
    room.step();
    expect(z.squad.scrap).toBe(balance);
    wave();
    expect(z.squad.scrap).toBe(balance + 15);
    expect(z.stateFor(a).squad.searched).toBe(1 << (SUPPLY_SITES.length - 1));
    expect(z.squad.shotBonus).toBe(5);
    put(a, 0);
    room.step();
    z.holdUpgrade(a, 0, room.tick);
    expect(z.squad.channel).toBeNull();
  });

  it('caps the damage bonus at six distinct upgrades and clears it with the run', () => {
    const { room, a, put, hold, z } = setup();
    for (let site = 0; site < SUPPLY_SITES.length; site++) {
      put(a, site);
      room.step();
      hold(a, site);
      z.holdUpgrade(a, site, room.tick);
      expect(z.squad.channel).toBeNull();
      expect(z.squad.shotBonus).toBe((site + 1) * 5);
    }
    expect(z.stateFor(a).squad.upgraded).toBe(ALL_SUPPLIES);
    expect(z.squad.shotBonus).toBe(30);
    z.squad.start();
    expect(z.stateFor(a).squad).toMatchObject({ searched: 0, upgraded: 0, channel: null });
    expect(z.squad.shotBonus).toBe(0);
  });

  it('improves another squad member’s shots against infected, leaving other damage alone', () => {
    const { room, a, b, put, hold, z } = setup();
    put(a, 0);
    room.step();
    hold(a, 0);
    z.waves.nextAt = room.tick;
    // The first spawn attempt can miss the street nodes near these two players.
    for (let i = 0; i < 100 && !z.zombies.size; i++) room.step();
    const target = [...z.zombies.values()][0]!;
    const health = target.health;
    z.damage(target.id, 10, room.tick, b, 'body');
    expect(target.health).toBeCloseTo(health - 10.5);
    z.damage(target.id, 10, room.tick, b, 'other');
    z.damage(target.id, 10, room.tick, 0, 'body');
    expect(target.health).toBeCloseTo(health - 30.5);
  });
});

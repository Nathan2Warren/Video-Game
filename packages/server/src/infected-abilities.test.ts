import { beforeAll, describe, expect, it } from 'vitest';
import {
  CITY, INFECTED_STRAINS, initPhysics, MessageType, stepPlayer, TICK_DT, TICK_HZ, ZOMBIE_CAP, zombieBite, zombieRoundEvent,
  type InfectedStateMessage, type InfectedStrain, type SimPlayer,
} from '@game/shared';
import { InfectedAbilities } from './infected-abilities';
import { Room } from './room';
import type { Zombie } from './zombies';

beforeAll(() => initPhysics());

function role(strain: InfectedStrain, z: number, id = 0xea00): Zombie {
  return {
    id, strain, scheduled: true, x: 0, y: 0, z, yaw: 0, maxHealth: 100, health: 100, crawling: strain === 'mire',
    runner: false, nextBite: 0, biteAt: 0, downUntil: 0, diedAt: 0, wore: -1,
    lure: 0, lureUntil: 0, body: 1,
  };
}

function arena(strain: InfectedStrain, gap: number) {
  const p: SimPlayer = { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, health: 100, vehicle: 0 };
  const players = new Map([[1, p]]);
  const z = role(strain, gap);
  let blocked = false;
  const fx = new InfectedAbilities({
    players,
    playing: (id) => players.has(id),
    clear: () => !blocked,
    move: (z, x, depth) => {
      if (blocked) return false;
      z.x = x;
      z.z = depth;
      return true;
    },
    strike: (id, amount) => { const p = players.get(id)!; p.health = p.health! - amount; },
  });
  let tick = 17;
  fx.spawn(z, 0);
  let state: InfectedStateMessage = { type: MessageType.InfectedState, infected: [], zones: [], marks: [] };
  const flush = () => fx.flush([1], new Set(), (_, m) => { state = m; });
  const step = (n = 1): void => {
    for (let i = 0; i < n; i++) {
      tick++;
      const input = fx.input(1, { seq: tick, yaw: 0, moveX: 0, moveZ: 0, buttons: 0 }, tick);
      Object.assign(p, stepPlayer(p, input, TICK_DT));
      fx.advance(tick);
      fx.act(z, { ...p, kind: 'player', vehicle: !!p.vehicle, id: 1 }, Math.hypot(z.x - p.x, z.z - p.z), tick, 2);
      flush();
    }
  };
  return { z, p, fx, players, step, flush, block: () => { blocked = true; }, state: () => state, action: () => state.infected[0]?.action };
}

describe('the evolving horde', () => {
  it('locks the Siege Brute shockwave to the warned patch, hitting only survivors still exposed at impact', () => {
    const s = arena('brute', 8);
    const target = { ...s.p, kind: 'player' as const, vehicle: false, id: 1 };
    const impact = 18 + 1.5 * TICK_HZ;
    const cast = (tick: number) => s.fx.shockwave(s.z, target, 8, tick, 9);
    expect(cast(18)).toBe(true);
    s.flush();
    expect(s.state().infected[0]).toMatchObject({ action: 'call', victim: 1, until: impact });
    expect(s.state().zones).toEqual([{ kind: 'warning', r: 3.2, x: 0, y: 0, z: 0, start: 18, end: impact }]);
    s.players.set(2, { ...s.p, x: 3 });
    s.players.set(3, { ...s.p, vehicle: 1 });
    s.p.x = 4;
    expect(cast(impact - 1)).toBe(true);
    expect(s.players.get(2)!.health).toBe(100);
    s.fx.advance(impact);
    expect(cast(impact)).toBe(true);
    expect(s.players.get(2)!.health).toBe(100 - zombieBite(9));
    expect(s.players.get(3)!.health).toBe(100);
    expect(s.p.health).toBe(100);
    expect(cast(impact + 1)).toBe(false);
    s.flush();
    expect(s.state().zones).toEqual([]);
    expect(s.action()).toBe('idle');
  });

  it('cancels a delayed shockwave on death, knockdown, reset or new cover', () => {
    for (const cause of ['defeat', 'knockdown', 'reset', 'cover']) {
      const s = arena('brute', 8);
      expect(s.fx.shockwave(s.z, { ...s.p, kind: 'player', vehicle: false, id: 1 }, 8, 18, 9)).toBe(true);
      if (cause === 'defeat') s.fx.defeated(s.z, 19);
      if (cause === 'knockdown') s.fx.interrupt(s.z.id, 19, true);
      if (cause === 'reset') s.fx.reset();
      if (cause === 'cover') s.block();
      s.fx.shockwave(s.z, undefined, Infinity, 18 + 1.5 * TICK_HZ, 9);
      s.flush();
      expect(s.state().zones).toEqual([]);
      expect(s.p.health).toBe(100);
    }
  });

  it('only the boss encounter calls a shockwave at range, even on a resumed connection', () => {
    for (const boss of [true, false]) {
      const room = new Room(CITY, { mode: 'zombies' });
      try {
        const { id } = room.addPlayer();
        room.step();
        const game = room.zombies;
        const wave = boss ? Array.from({ length: 64 }, (_, i) => i + 1).find(n => zombieRoundEvent(n, game.waves.runId) === 'boss')! : 5;
        Object.assign(game.waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
        room.step();
        game.waves.toSpawn = 0;
        for (const officer of game.allies.values()) officer.nextShot = room.tick + 120;
        const [brute] = [...game.zombies.values()].filter(z => z.strain === 'brute');
        expect(brute?.scheduled).toBe(true);
        expect(brute?.maxHealth).toBe(boss ? 4125 : 3000);
        expect(brute?.bodySize).toMatchObject({ height: 2, width: 2.6 });
        const p = room.state(id)!;
        for (let i = 0; i < 20; i++) {
          Object.assign(brute!, { x: p.x, y: p.y, z: p.z + 7 });
          room.step();
        }
        game.flushInfected([id], () => {});
        room.resetConnection(id);
        const sent: InfectedStateMessage[] = [];
        game.flushInfected([id], (_, m) => sent.push(m));
        const role = sent[0]!.infected.find(r => r.id === brute!.id)!;
        expect(role.action).toBe(boss ? 'call' : 'idle');
        if (boss) {
          expect(sent[0]!.zones).toContainEqual(expect.objectContaining({ kind: 'warning', end: role.until }));
          while (room.tick < role.until - 1) room.step();
          expect(room.state(id)!.health).toBe(100);
          room.step();
          expect(room.state(id)!.health).toBe(100 - zombieBite(wave));
        }
      } finally {
        room.dispose();
      }
    }
  });

  it.each([
    ['vault', 3, 'pin'], ['reeler', 6, 'pull'], ['hitch', 3, 'ride'], ['ram', 5, 'carry'],
  ] as const)('%s warns, catches and releases a solo survivor', (strain, gap, action) => {
    const s = arena(strain, gap);
    s.step();
    expect(s.state().infected[0]).toMatchObject({ action: 'windup', victim: 1, until: strain === 'vault' ? 36 : 42 });
    for (let i = 0; i < 65 && s.action() !== action; i++) s.step();
    expect(s.action()).toBe(action);
    expect(s.p.health).toBe(action === 'pull' ? 100 : 92);
    s.step(55);
    if (action === 'pull') expect(s.p.health).toBe(100);
    expect(s.action()).toBe('idle');
    if (action === 'pull') expect(s.p.z).toBeGreaterThan(1);
    else if (action === 'pin') expect(s.p.z).toBeCloseTo(0);
    else expect(s.p.z).toBeLessThan(-1);
  });

  it('cancels across new cover, on an ally interrupt, and when the victim enters a vehicle or leaves', () => {
    const s = arena('reeler', 6);
    s.step();
    s.block();
    s.step(24);
    expect(s.action()).toBe('idle');
    expect(s.p.health).toBe(100);
    for (const cause of ['hit', 'vehicle', 'leave']) {
      const held = arena('reeler', 6);
      held.step(25);
      expect(held.action()).toBe('pull');
      if (cause === 'hit') held.fx.interrupt(held.z.id, 42, false);
      if (cause === 'vehicle') held.p.vehicle = 5;
      if (cause === 'leave') {
        held.players.delete(1);
        held.fx.removePlayer(1);
      }
      held.step();
      expect(held.action()).toBe('idle');
      expect(held.p.z).toBe(0);
    }
  });

  it.each([0.4, 1, 4.8])('Vault pounces two metres high from %s m, pinning only on landing unless dodged', (gap) => {
    for (const evade of [false, true]) {
      const s = arena('vault', gap);
      s.step(18);
      expect(s.action()).toBe('windup');
      expect(s.z.z).toBe(gap);
      const takeoff = s.state().infected[0]!.until;
      if (evade) s.p.x += 2;
      s.step();
      expect(s.state().infected[0]).toMatchObject({ action: 'leap', until: takeoff + 24 });
      expect(s.fx.lift(s.z.id, takeoff)).toBe(0);
      s.step(12);
      expect(s.fx.lift(s.z.id, takeoff + 12)).toBeCloseTo(2);
      s.step(11);
      expect(s.action()).toBe('leap');
      expect(s.fx.lift(s.z.id, takeoff + 23)).toBeGreaterThan(0);
      expect(s.p.health).toBe(100);
      s.step();
      expect(s.z.z).toBeCloseTo(Math.min(gap, 0.5));
      expect(s.action()).toBe(evade ? 'idle' : 'pin');
      expect(s.p.health).toBe(evade ? 100 : 92);
      expect(s.fx.lift(s.z.id, takeoff + 24)).toBe(0);
    }
  });

  it('aborts a Vault when new cover stops its flight', () => {
    const s = arena('vault', 4);
    s.step(21);
    expect(s.action()).toBe('leap');
    s.block();
    s.step();
    expect(s.action()).toBe('idle');
    expect(s.p.health).toBe(100);
    expect(s.fx.lift(s.z.id, 39)).toBe(0);
  });

  it('lets a player sidestep a locked rush and stops a follow-up hold during recovery', () => {
    const miss = arena('ram', 5);
    miss.step();
    miss.p.x = 3;
    miss.step(62);
    expect(miss.p.health).toBe(100);
    const s = arena('reeler', 6);
    s.step(25);
    s.fx.interrupt(s.z.id, 42, false);
    const other = role('reeler', 6, 0xea01);
    s.fx.spawn(other, 42);
    for (const tick of [60, 84]) {
      s.fx.advance(tick);
      s.fx.act(other, { ...s.p, kind: 'player', id: 1, vehicle: false }, 6, tick, 2);
    }
    s.flush();
    expect(s.state().infected.every((r) => r.action === 'idle')).toBe(true);
    expect(s.p.health).toBe(100);
  });

  it('fixes the pool at the warned spot, respects cover and removes the hazard on expiry', () => {
    const s = arena('seep', 6);
    s.step();
    expect(s.state().zones[0]).toMatchObject({ kind: 'warning', r: 2.3, x: 0, z: 0, end: 50 });
    s.p.x = 4;
    s.step(42);
    expect(s.state().zones).toEqual([{ kind: 'seep', r: 2.3, x: 0, y: 0, z: 0, start: 50, end: 155 }]);
    expect(s.p.health).toBe(100);
    s.p.x = 0;
    s.step(15);
    expect(s.p.health).toBe(95);
    s.block();
    s.step(80);
    expect(s.p.health).toBe(95);
    expect(s.state().zones).toEqual([]);
  });

  it('pulses a Bloom on defeat, rallies nearby infected and applies the mud mark', () => {
    const s = arena('bloom', 2);
    s.fx.defeated(s.z, 18);
    s.flush();
    expect(s.state().marks).toEqual([{ kind: 'bloom', id: 1, end: 123 }]);
    expect(s.fx.speed(role('ordinary', 16), 1)).toBe(1.4);
    expect(s.fx.speed(role('muffler', 1), 1)).toBe(1);
    s.fx.advance(123);
    expect(s.fx.marked(1)).toBe(false);
    const call = arena('rattle', 4);
    call.step();
    expect(call.action()).toBe('call');
    expect(call.fx.speed(role('ordinary', 3), 1)).toBe(1.4);
    expect(call.fx.speed(role('ordinary', 15), 1)).toBe(1);
    expect(call.fx.speed(role('muffler', 4), 1)).toBe(1);
    const mire = arena('mire', 2);
    mire.step();
    expect(mire.state().marks[0]).toMatchObject({ id: 1, kind: 'mire' });
  });

  it('slows diagonal sprint input for exactly 42 ticks, preserving aim and actions', () => {
    const s = arena('mire', 2.5);
    const input = { seq: 3, yaw: 1, moveX: 1, moveZ: -1, buttons: 3 };
    s.step();
    const slowed = s.fx.input(1, input, 18);
    expect(Math.hypot(slowed.moveX, slowed.moveZ)).toBeCloseTo(0.65);
    expect(slowed).toMatchObject({ seq: 3, yaw: 1, buttons: 3 });
    const speed = (cmd: Parameters<typeof stepPlayer>[1]) => {
      let p = stepPlayer(s.p, cmd, TICK_DT);
      for (let i = 1; i < 42; i++) p = stepPlayer(p, cmd, TICK_DT);
      return Math.hypot(p.vx, p.vz);
    };
    expect(speed(slowed) / speed(input)).toBeCloseTo(0.65);
    expect(s.fx.input(1, input, 59)).toEqual(slowed);
    expect(s.fx.input(1, input, 60)).toBe(input);
    s.p.vehicle = 1;
    expect(s.fx.input(1, input, 59)).toBe(input);
    const blocked = arena('mire', 2);
    blocked.block();
    blocked.step();
    expect(blocked.fx.input(1, input, 19)).toBe(input);
  });

  it('rouses sleepers and drifters and distinguishes the two fleeing carriers', () => {
    for (const strain of ['sleeper', 'drifter'] as const) {
      const s = arena(strain, 7);
      s.step();
      expect(s.action()).toBe(strain === 'sleeper' ? 'rest' : 'wander');
      s.z.health--;
      s.step();
      expect(s.action()).toBe('rage');
      s.step(120);
      expect(s.action()).toBe('idle');
    }
    for (const strain of ['courier', 'collector'] as const) {
      const s = arena(strain, 5);
      s.step();
      expect(s.action()).toBe('flee');
      expect(s.z.z).toBeGreaterThan(5);
      expect(s.fx.bonus(s.z.id)).toBe(strain === 'courier' ? 25 : 50);
      s.fx.defeated(s.z, 19);
      expect(s.fx.bonus(s.z.id)).toBe(0);
    }
  });

  it.each(['knockdown', 'ceiling'])('keeps Vault hit targets and snapshots aligned through a %s', (cause) => {
    const room = new Room(CITY, { mode: 'zombies' });
    const { id } = room.addPlayer();
    try {
      room.step();
      const game = room.zombies;
      Object.assign(game.waves, { phase: 'breather', wave: 1, nextAt: room.tick });
      room.step();
      game.waves.toSpawn = 0;
      // Keep the officers from staggering this attacker before its scheduled leap.
      for (const officer of game.allies.values()) officer.nextShot = room.tick + 120;
      const z = [...game.zombies.values()][0]!;
      const p = room.state(id)!;
      expect(z.strain).toBe('vault');
      for (let i = 0; i < 18; i++) {
        z.x = p.x;
        z.y = p.y;
        z.z = p.z + 4.7;
        room.step();
      }
      for (let i = 0; i < TICK_HZ && !z.lift; i++) room.step();
      expect(z.lift).toBeGreaterThan(0);
      const ground = room.sim.physics.roadAt(z.x, z.z);
      const snapshot = () => room.snapshotPeds().find(m => m.id === z.id);
      const target = () => game.targets().find(t => t.id === z.id);
      if (cause === 'ceiling') {
        // Clear of the walking capsule, but too low for the new arc.
        room.sim.physics.addBox(9001, { halfWidth: 1, halfHeight: 0.1, halfLength: 3 }, z.x, z.z, 0, ground + 3.1);
      }
      for (let i = 1; i < 12; i++) room.step();
      if (cause === 'knockdown') {
        expect(z.y - ground).toBeCloseTo(2);
        expect(snapshot()).toMatchObject({ y: z.y, running: true });
        expect(target()).toMatchObject({ y: z.y });
        game.knockDown(z.id, room.tick);
        room.step();
        expect(snapshot()).toMatchObject({ down: true, running: false });
      }
      expect(z.lift).toBe(0);
      expect(z.y).toBeCloseTo(ground);
      expect(snapshot()).toMatchObject({ y: z.y });
      expect(target()).toMatchObject({ y: z.y });
    } finally {
      room.dispose();
    }
  });

  it('spawns all 18 roles in real waves, respects the cap, directional plating and fire immunity, then resets', () => {
    const room = new Room(CITY, { mode: 'zombies' });
    const { id } = room.addPlayer();
    const game = room.zombies;
    const seen = new Set<InfectedStrain>();
    const messages: InfectedStateMessage[] = [];
    const flush = () => game.flushInfected([id], (_, m) => messages.push(m));
    const p = room.state(id)!;
    try {
      room.step();
      flush();
      flush();
      expect(messages).toHaveLength(1);
      for (let wave = 1; wave <= 6; wave++) {
        Object.assign(game.waves, { phase: 'breather', wave: wave - 1, nextAt: room.tick });
        do {
          game.waves.nextAt = room.tick;
          room.step();
          flush();
          const snapshot = messages.at(-1)!;
          expect(snapshot.infected.length).toBeLessThanOrEqual(ZOMBIE_CAP);
          for (const z of game.zombies.values()) {
            if (!z.health) continue;
            seen.add(z.strain);
            const cue = snapshot.infected.find((r) => r.id === z.id);
            expect(cue?.strain ?? 'ordinary').toBe(z.strain);
            if (z.strain === 'mire') expect(z.crawling).toBe(true);
            if (z.strain === 'cinder') {
              room.combat.ignite(z.id, room.tick, id);
              expect(room.combat.burningPeople.has(z.id)).toBe(false);
            }
            if (z.strain === 'guard' || z.strain === 'collector') {
              z.x = p.x;
              z.z = p.z + 2;
              z.yaw = 0;
              game.damage(z.id, 20, room.tick, id, 'body');
              expect(z.health).toBe(z.maxHealth - 5);
              z.yaw = Math.PI;
              game.damage(z.id, 20, room.tick, id, 'body');
              expect(z.health).toBe(z.maxHealth - 25);
            }
            const before = game.squad.scrap;
            const payout = z.strain === 'brute' ? 50 : z.strain === 'courier' ? 35 : z.strain === 'collector' ? 60 : 10;
            game.damage(z.id, z.maxHealth, room.tick);
            expect(game.squad.scrap - before).toBe(payout);
          }
        } while (game.waves.toSpawn);
      }
      expect(seen).toEqual(new Set(INFECTED_STRAINS));
      room.step();
      flush();
      expect(messages.at(-1)).toMatchObject({ infected: [], zones: [], marks: [] });
      const count = messages.length;
      flush();
      expect(messages).toHaveLength(count);
      room.resetConnection(id);
      flush();
      expect(messages).toHaveLength(count + 1);
    } finally {
      room.dispose();
    }
  });
});

import { beforeAll, describe, expect, it } from 'vitest';
import { BLEED_TICKS, Buttons, CITY, reserveFull, reserveStart, Weapon, POLICE_LOOK, ZOMBIE_ALLIES, ZOMBIE_CAP, zombieTurnBudget, ZOMBIE_DESPAWN_FAR, ZOMBIE_PLAYER_RISE_TICKS, ZOMBIE_TURN_TICKS, ZOMBIE_ALLY_HEALTH, TICK_HZ, initPhysics, MAX_HEALTH, HitZone, severs, type ShotEvent, ZOMBIE_POLICE_BODY, zombieBody, ZOMBIE_DAMAGE, ZOMBIE_LUNGE_TICKS, MessageType, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_LOOK, ZOMBIE_SPAWN_NEAR, ZOMBIE_RUNNER_HEALTH, ZOMBIE_WALKER_HEALTH, ZOMBIE_ZONE, type ZombieStateMessage } from '@game/shared';
import { AIM_HEIGHT, decode, encode, SHOULDER_OFFSET, TICK_DT, ZOMBIE_BRUTE_BODY, ZOMBIE_PREY_SENSE, ZOMBIE_BRUTE_LOOK, ZOMBIE_HIT_POINTS, ZOMBIE_KILL_POINTS, ZOMBIE_STOMP_RADIUS, ZOMBIE_STOMP_TICKS, zombieBite, zombieHealthScale, zombiesInWave, zombieWalkSpeed } from '@game/shared';
import { PED_LOOKS } from './pedestrians';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A Zombie Survival room with a player at the plaza (peds off, so only the infected are about). */
function setup(options: { police?: boolean } = {}) {
  const room = new Room(CITY, { peds: 0, mode: 'zombies', ...options });
  const player = room.addPlayer();
  const put = (x: number, z: number): void => room.sim.setPlayer(player.id, { ...room.state(player.id)!, x, y: 0, z, vx: 0, vz: 0, vehicle: 0 });
  put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const mine = () => room.sim.players.get(player.id)!;
  return { room, player, put, run, mine };
}

describe('Zombie Survival in a Room', () => {
  it('starts a countdown as soon as someone is in the room, then sends the infected', () => {
    const { room, player, run } = setup();
    expect(room.zombies.waves.phase).toBe('idle');
    run(1);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.isPlaying(player.id)).toBe(true);
    expect(room.zombies.zombies.size).toBe(0);
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    expect(room.zombies.waves.phase).toBe('wave');
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
  });

  it('drops them in at a distance on the street, wearing an infected look on the pedestrian snapshot', () => {
    const { room, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    for (const z of room.zombies.zombies.values()) expect(Math.hypot(z.x - mine().x, z.z - mine().z)).toBeGreaterThanOrEqual(ZOMBIE_SPAWN_NEAR - 1);
    const seen = room.snapshotPeds().filter((p) => p.look >= ZOMBIE_LOOK);
    expect(seen.length).toBe(room.zombies.zombies.size);
    // Each at its own full health, walker or runner (which one a wave's first draws depends on the seeded rolls).
    expect(seen.every((p) => p.health === room.zombies.zombies.get(p.id)?.maxHealth)).toBe(true);
    expect(seen.every((p) => p.health === ZOMBIE_WALKER_HEALTH || p.health === ZOMBIE_RUNNER_HEALTH)).toBe(true);
  });

  it('they come for the player and bite, and a player who stays put goes down', () => {
    const { room, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    const gap = () => Math.min(...[...room.zombies.zombies.values()].map((z) => Math.hypot(z.x - mine().x, z.z - mine().z)));
    const start = gap();
    run(30 * 8);
    expect(gap()).toBeLessThan(start);
    // Left alone long enough, the horde gets them, officers or not (it takes a few waves).
    for (let i = 0; i < 30 * 300 && (mine().health ?? MAX_HEALTH) > 0; i++) room.step();
    expect(mine().health ?? 1).toBeLessThanOrEqual(0);
  });

  it('a kill counts, costs the killer no heat, and pays points (never cash), with a team bonus for the wave', () => {
    const { room, player, run, mine } = setup({ police: true });
    room.police.sessions.get(player.id)!.enabled = true;
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const before = room.economy.cash(player.id);
    for (let guard = 0; guard < 4000 && room.zombies.waves.phase !== 'breather'; guard++) {
      room.step();
      // Keep the player healthy and kill whatever has spawned, credited to the player.
      mine().health = MAX_HEALTH;
      for (const z of room.zombies.zombies.values()) if (z.health > 0) room.combat.hurt(z.id, 999, room.tick, player.id);
    }
    expect(room.zombies.waves.phase).toBe('breather');
    expect(room.zombies.waves.kills).toBeGreaterThan(0);
    expect(room.police.heat(player.id)).toBe(0);
    expect(room.economy.cash(player.id)).toBe(before);
    expect(room.zombies.points(player.id)).toBeGreaterThan(0);
  });

  it('a car or blast knocks one down without killing the game, and the dead stay on the snapshot as bodies, then go', () => {
    const { room, player, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    room.combat.hurt(z.id, 999, room.tick, player.id);
    expect(room.zombies.isAlive(z.id)).toBe(false);
    expect(room.snapshotPeds().find((p) => p.id === z.id)?.health).toBe(0);
    run(30 * 7);
    expect(room.zombies.zombies.has(z.id)).toBe(false);
  });

  it('is over when the player is down, records the game, then clears the street for the next one', () => {
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    room.combat.hurt(player.id, 999, room.tick);
    run(2);
    expect(room.zombies.waves.phase).toBe('over');
    // The result screen, then a clean street; the player has respawned by then, so a new game counts down at once.
    run(30 * 11);
    expect(room.zombies.zombies.size).toBe(0);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(mine().health).toBeGreaterThan(0);
  });

  it('a free-roam room never plays: no game starts and nobody is bitten, even at the plaza', () => {
    const room = new Room(CITY, { peds: 0 });
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z, vx: 0, vz: 0, vehicle: 0 });
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 30 * 20; i++) room.step();
    expect(room.zombies.waves.phase).toBe('idle');
    expect(room.zombies.isPlaying(p.id)).toBe(false);
    expect(room.zombies.waves).toMatchObject({ city: null, quota: 0, resolved: 0, runId: 0 });
    expect(room.zombies.zombies.size).toBe(0);
    // Regression: it sent its idle state on join, and the client showed "the next game is starting" for good.
    const sent: number[] = [];
    room.zombies.join(p.id);
    room.zombies.flush(room.players.keys(), (id) => sent.push(id));
    expect(sent).toEqual([]);
  });

  it('everyone in the room plays; one who goes down sits out the rest of that game and plays the next', () => {
    const { room, player, run } = setup();
    const other = room.addPlayer();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.zombies.isPlaying(player.id)).toBe(true);
    expect(room.zombies.isPlaying(other.id)).toBe(true);
    room.combat.hurt(other.id, 999, room.tick);
    run(2);
    expect(room.zombies.isPlaying(other.id)).toBe(false);
    // The normal respawn timer must not put an unrescued player back in the fight.
    run(5 * TICK_HZ);
    expect(room.sim.players.get(other.id)!.health).toBe(0);
    expect(room.zombies.isPlaying(other.id)).toBe(false);
    expect(room.zombies.waves.phase).not.toBe('over');
    // The game ends when the last player goes down; the next one takes everyone in.
    room.combat.hurt(player.id, 999, room.tick);
    for (let i = 0; i < 30 * 12 && room.zombies.waves.phase !== 'countdown'; i++) {
      room.step();
      for (const id of [player.id, other.id]) room.sim.players.get(id)!.health = MAX_HEALTH;
    }
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.isPlaying(player.id)).toBe(true);
    expect(room.zombies.isPlaying(other.id)).toBe(true);
  });

  it('resends the current wave on reconnect without waiting for a score change', () => {
    const { room, player, run } = setup();
    room.addPlayer();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    const sent: number[] = [];
    const flush = () => room.zombies.flush(room.players.keys(), (id, m) => {
      expect(m.wave).toBe(1);
      sent.push(id);
    });
    flush();
    sent.length = 0;
    flush();
    expect(sent).toEqual([]);
    room.resetConnection(player.id);
    flush();
    flush();
    expect(sent).toEqual([player.id]);
    room.dispose();
  });

  it('tells a newcomer the state once, and everyone when it changes; rooms are separate', () => {
    const { room, player, run } = setup();
    const other = new Room(CITY, { peds: 0 });
    const sent: { id: number; m: ZombieStateMessage }[] = [];
    const send = (id: number, m: ZombieStateMessage): void => void sent.push({ id, m });
    room.zombies.flush(room.players.keys(), send);
    expect(sent.map((s) => s.id)).toEqual([player.id]);
    expect(sent[0]!.m.type).toBe(MessageType.ZombieState);
    sent.length = 0;
    room.zombies.flush(room.players.keys(), send);
    expect(sent).toEqual([]);
    run(1);
    room.zombies.flush(room.players.keys(), send);
    expect(sent[0]!.m.phase).toBe('countdown');
    expect(sent[0]!.m.joined).toBe(true);
    expect(other.zombies.waves.phase).toBe('idle');
  });

  it('a zombie hurt badly drops and crawls, slower, and shows it on its look; a healthy one does not', () => {
    const { room, player, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    const [a, b] = [...room.zombies.zombies.values()];
    expect(room.snapshotPeds().find((p) => p.id === a!.id)!.crawl).toBe(false);
    room.combat.hurt(a!.id, a!.maxHealth * 0.7, room.tick, player.id);
    expect(room.zombies.isAlive(a!.id)).toBe(true);
    expect(a!.crawling).toBe(true);
    const seen = room.snapshotPeds();
    expect(seen.find((p) => p.id === a!.id)!.crawl).toBe(true);
    expect(seen.find((p) => p.id === b!.id)!.crawl).toBe(false);
    // A light hit leaves it on its feet.
    room.combat.hurt(b!.id, 1, room.tick, player.id);
    expect(b!.crawling).toBe(false);
  });

  it('a bite is a lunge you can see coming: it shows first, then lands for its damage', () => {
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    // Stand the zombie next to the player and hold it still.
    Object.assign(z, { x: mine().x + 0.8, z: mine().z, nextBite: 0, biteAt: 0 });
    mine().health = MAX_HEALTH;
    run(1);
    expect(z.biteAt).toBeGreaterThan(0);
    expect(room.snapshotPeds().find((p) => p.id === z.id)!.bite).toBe(true);
    const before = mine().health!;
    run(ZOMBIE_LUNGE_TICKS - 2);
    expect(mine().health).toBe(before);
    run(4);
    expect(mine().health).toBeLessThanOrEqual(before - ZOMBIE_DAMAGE + 1);
    expect(room.snapshotPeds().find((p) => p.id === z.id)!.bite).toBe(false);
    expect(player.id).toBeGreaterThan(0);
  });

  it('when the result screen ends, the next game starts on a clean street', () => {
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    // Down, and straight back up: the player is there when the game resets.
    room.combat.hurt(player.id, 999, room.tick);
    run(2);
    expect(room.zombies.waves.phase).toBe('over');
    for (let i = 0; i < 30 * 12 && room.zombies.waves.phase === 'over'; i++) {
      room.step();
      mine().health = MAX_HEALTH;
    }
    run(3);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.zombies.size).toBe(0);
    expect(room.zombies.isPlaying(player.id)).toBe(true);
  });
  it('gunfire at the infected is never phoned in; the same shot with none about, or into a pedestrian, is', () => {
    // A witness stands 6 m from the shooter. Zombie rooms run the city's police like free roam now.
    const shoot = (opts: { mode: 'zombies' | 'free'; zombieAt?: number; atPed?: boolean }) => {
      const room = new Room(CITY, { peds: 16, police: true, mode: opts.mode });
      const a = room.addPlayer();
      const x = ZOMBIE_ZONE.x;
      const z = ZOMBIE_ZONE.z;
      room.sim.setPlayer(a.id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      for (let i = 0; i < (opts.zombieAt === undefined ? 30 : ZOMBIE_COUNTDOWN_TICKS + 30); i++) room.step();
      const peds = [...room.peds.peds.values()];
      const near = peds[0]!;
      near.x = x + 6;
      near.z = z;
      let pitch = 1.2;
      if (opts.atPed) {
        // A second pedestrian straight ahead (north) at chest height: the round hits them.
        room.peds.post(x + 0.55, z - 4, 0, 0);
        pitch = 0;
      }
      if (opts.zombieAt !== undefined) {
        for (const zb of room.zombies.zombies.values()) zb.health = 0;
        const zb = [...room.zombies.zombies.values()][0]!;
        Object.assign(zb, { health: 50, x: x + opts.zombieAt, z: z + 5 });
        room.step();
      }
      // Whether the shot is reported to the witnesses (who then phone it in, if one sees it).
      let reported = 0;
      const witness = room.peds.witness.bind(room.peds);
      room.peds.witness = (...args) => {
        reported++;
        witness(...args);
      };
      room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch, view: room.tick, buttons: Buttons.Fire }]);
      room.step();
      room.receiveInputs(a.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, pitch, view: room.tick, buttons: 0 }]);
      return { callers: room.peds.callers(), reported, playing: room.zombies.isPlaying(a.id) };
    };
    expect(shoot({ mode: 'free' }).callers.length).toBe(1);
    // In a zombie game with the infected 10 m off, a shot that hits nobody is someone fighting them off.
    const fighting = shoot({ mode: 'zombies', zombieAt: 10 });
    expect(fighting.playing).toBe(true);
    expect(fighting.callers).toEqual([]);
    expect(fighting.reported).toBe(0);
    // With none about (the countdown), gunfire is gunfire, as in free roam.
    expect(shoot({ mode: 'zombies' }).callers.length).toBe(1);
    // And a round into a pedestrian is phoned in even with the infected close by.
    expect(shoot({ mode: 'zombies', zombieAt: 10, atPed: true }).reported).toBe(1);
  });

  it('the city goes on in a zombie room: the wanted switch works, and killing the infected costs no heat', () => {
    const { room, player, run } = setup({ police: true });
    expect(room.police.sessions.get(player.id)!.enabled).toBe(true);
    room.receiveInputs(player.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, view: room.tick, buttons: Buttons.Police }]);
    run(1);
    expect(room.police.sessions.get(player.id)!.enabled).toBe(false);
    room.receiveInputs(player.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, view: room.tick, buttons: Buttons.Police }]);
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.police.sessions.get(player.id)!.enabled).toBe(true);
    for (const z of room.zombies.zombies.values()) room.combat.hurt(z.id, 999, room.tick, player.id);
    run(2);
    expect(room.police.heat(player.id)).toBe(0);
    // Killing an officer on outbreak duty is a crime like any officer.
    const ally = [...room.zombies.allies.values()][0]!;
    room.combat.hurt(ally.id, 999, room.tick, player.id);
    expect(room.police.heat(player.id)).toBeGreaterThan(0);
  });

  it('police officers on outbreak duty arrive with the game, show as officers, and shoot the infected', () => {
    const { room, player, run } = setup({ police: true });
    run(1);
    expect(room.zombies.allies.size).toBe(ZOMBIE_ALLIES);
    const officers = room.snapshotPeds().filter((p) => p.look >= POLICE_LOOK && p.look < ZOMBIE_LOOK);
    expect(officers.length).toBe(ZOMBIE_ALLIES);
    // They patrol near the player (not on their heels) and go after the infected as they come.
    run(ZOMBIE_COUNTDOWN_TICKS + 30 * 40);
    for (const a of room.zombies.allies.values()) if (a.health > 0) expect(Math.hypot(a.x - ZOMBIE_ZONE.x, a.z - ZOMBIE_ZONE.z)).toBeLessThan(60);
    expect(room.zombies.waves.kills).toBeGreaterThan(0);
    expect(room.police.view(player.id, room.tick).stars).toBe(0);
  });

  it('an officer shoots the nearest of the infected and kills it, with shots everyone sees', () => {
    const { room, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    const ally = [...room.zombies.allies.values()][0]!;
    const z = [...room.zombies.zombies.values()][0]!;
    // One of the infected stands 8 m off the officer on the open plaza.
    ally.x = ZOMBIE_ZONE.x;
    ally.z = ZOMBIE_ZONE.z + 2;
    z.x = ally.x;
    z.z = ally.z + 8;
    room.combat.takeShots();
    let mine = 0;
    let last: ShotEvent | undefined;
    for (let i = 0; i < 30 * 20 && z.health > 0; i++) {
      // Hold it in place so the test is about the shooting.
      z.x = ally.x;
      z.z = ally.z + 8;
      room.step();
      for (const s of room.combat.takeShots()) {
        if (s.shooter === ally.id) mine++;
        // Any officer's (another may get the kill).
        if (s.target !== z.id) continue;
        // Every hit lands on a part of the body (gore reads it).
        expect(s.zone).toBeDefined();
        expect(s.head).toBe(s.zone === HitZone.Head);
        last = s;
      }
    }
    expect(z.health).toBe(0);
    expect(mine).toBeGreaterThan(0);
    // The killing round takes off whatever it hit, unless that was the torso.
    expect(last!.sever ?? false).toBe(severs(last!.zone!));
  });

  it('senses a passer-by right on the radius, but not outside the circle or on another floor', () => {
    const { room, run } = setup();
    try {
      run(ZOMBIE_COUNTDOWN_TICKS + 2);
      const first = [...room.zombies.zombies.values()][0]!;
      const move = (dx: number, dz: number, dy = 0) => {
        const z = { ...first, x: 0, y: 0, z: 0 };
        room.zombies['move'](z, [{ id: -1, kind: 'npc', x: dx, y: dy, z: dz, vehicle: false }], room.tick);
        return Math.hypot(z.x, z.z);
      };
      expect(move(ZOMBIE_PREY_SENSE, 0)).toBeGreaterThan(0);
      expect(move(-ZOMBIE_PREY_SENSE, 1)).toBe(0);
      expect(move(0, -ZOMBIE_PREY_SENSE - 1)).toBe(0);
      expect(move(2, 0, 10)).toBe(0);
    } finally {
      room.dispose();
    }
  });

  it('a bitten officer rises as one of the infected and is not replaced', () => {
    const { room, run, put } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    // The player is far off; the officer is the nearest prey for the zombie beside them.
    put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z - 60);
    const ally = [...room.zombies.allies.values()][0]!;
    expect(room.zombies.targets().some((t) => t.id === ally.id)).toBe(true);
    const z = [...room.zombies.zombies.values()][0]!;
    // Isolate the bite from unrelated attacks on the other officers.
    room.zombies.waves.nextAt += 30 * TICK_HZ;
    for (const other of room.zombies.zombies.values()) if (other !== z) other.downUntil = room.tick + 30 * TICK_HZ;
    const counts: number[] = [];
    const flush = () => room.zombies.flush(room.players.keys(), (_, state) => counts.push(state.left));
    flush();
    for (let i = 0; i < 30 * 10 && room.zombies.isAlly(ally.id); i++) {
      z.x = ally.x;
      z.z = ally.z + 1;
      ally.nextShot = room.tick + 100;
      room.step();
    }
    expect(room.zombies.isAlly(ally.id)).toBe(false);
    expect(room.zombies.isZombie(ally.id)).toBe(true);
    expect(room.zombies.zombies.get(ally.id)?.scheduled).toBe(false);
    flush();
    expect(counts).toEqual([zombiesInWave(1), zombiesInWave(1) + 1]);
    // Lying there in uniform while they turn, then up as one of the infected.
    const seen = () => room.snapshotPeds().find((p) => p.id === ally.id)!;
    expect(seen().look).toBeGreaterThanOrEqual(POLICE_LOOK);
    expect(seen().look).toBeLessThan(ZOMBIE_LOOK);
    expect(seen().down).toBe(true);
    const uniform = seen().look;
    run(ZOMBIE_TURN_TICKS + 2);
    expect(seen().look).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
    expect(zombieBody(seen().look)).toBe(ZOMBIE_POLICE_BODY + (uniform - POLICE_LOOK));
    expect(seen().down).toBe(false);
    const other = [...room.zombies.allies.values()].find((a) => a.health > 0)!;
    room.combat.hurt(other.id, 10, room.tick);
    expect(other.health).toBe(ZOMBIE_ALLY_HEALTH - 10);
    const remaining = new Set(room.zombies.allies.keys());
    run(15 * TICK_HZ);
    for (const id of room.zombies.allies.keys()) expect(remaining.has(id)).toBe(true);
  });

  it('a pedestrian near one of the infected is bitten, falls in their own clothes, and rises as one of them', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    put2(room, p.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    stageFight(room, 5);

    const z = [...room.zombies.zombies.values()][0]!;
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    const look = ped.look;
    // The player stands 25 m off the pedestrian (near enough that the infected aren't let go).
    put2(room, p.id, ped.x, ped.z + 25);
    // The pedestrian is 3 m off, the player 80 m: the zombie goes for the pedestrian.
    Object.assign(z, { x: ped.x + 3, z: ped.z, y: ped.y });
    for (let i = 0; i < 30 * 6 && room.peds.isPed(ped.id); i++) {
      ped.speed = 0;
      ped.fleeUntil = 0;
      ped.cowerUntil = 0;
      calm(room);
      room.step();
    }
    expect(room.peds.isPed(ped.id)).toBe(false);
    expect(room.zombies.isZombie(ped.id)).toBe(true);
    const seen = () => room.snapshotPeds().filter((q) => q.id === ped.id);
    expect(seen().length).toBe(1);
    expect(room.combat.takeSwings()).toContainEqual({ attacker: z.id, kind: 'person', target: ped.id });
    expect(seen()[0]!.look).toBe(look);
    expect(seen()[0]!.down).toBe(true);
    run(room, ZOMBIE_TURN_TICKS + 2);
    expect(seen()[0]!.look).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
    // Wearing their own body, so a player who first sees them now draws the same person.
    expect(zombieBody(seen()[0]!.look)).toBe(look);
    expect(seen()[0]!.health).toBeGreaterThan(0);
    // Killing what they became is no crime.
    const resolved = room.zombies.waves.resolved;
    room.combat.hurt(ped.id, 999, room.tick, p.id);
    expect(room.zombies.waves.resolved).toBe(resolved);
    expect(room.police.heat(p.id)).toBe(0);
  });

  it('pedestrians run from the infected', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z, vx: 0, vz: 0, vehicle: 0 });
    stageFight(room, 5);
    const z = [...room.zombies.zombies.values()][0]!;
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    put2(room, p.id, ped.x, ped.z + 25);
    Object.assign(z, { x: ped.x + 6, z: ped.z });
    for (let i = 0; i < 16; i++) {
      calm(room);
      room.step();
    }
    expect(ped.fleeUntil).toBeGreaterThan(room.tick);
  });

  it('a police officer after a suspect turns their gun on one of the infected that comes close', () => {
    const { room, player, run, mine } = setup({ police: true });
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    for (const a of room.zombies.allies.values()) a.health = 0;
    room.police.record(player.id, 'officer', room.tick);
    const id = room.police.deploy(player.id, mine().x + 10, mine().z, 0, room.tick);
    const officer = room.police.officers.get(id)!;
    const z = [...room.zombies.zombies.values()][0]!;
    room.combat.takeShots();
    const shots: number[] = [];
    for (let i = 0; i < 30 && z.health > 0; i++) {
      Object.assign(z, { x: officer.x, z: officer.z + 6, nextBite: room.tick + 99 });
      // Skip the cooldown to test this officer's target choice without waiting for reinforcements.
      officer.nextShot = room.tick;
      mine().health = MAX_HEALTH;
      room.step();
      for (const s of room.combat.takeShots()) if (s.shooter === id) shots.push(s.target);
    }
    expect(z.health).toBe(0);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((t) => t === z.id || t === 0)).toBe(true);
  });

  it('a police officer bitten turns too', () => {
    const { room, player, run, mine } = setup({ police: true });
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    room.police.record(player.id, 'officer', room.tick);
    put2(room, player.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z - 70);
    const id = room.police.deploy(player.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z, 0, room.tick);
    const officer = room.police.officers.get(id)!;
    const z = [...room.zombies.zombies.values()][0]!;
    for (let i = 0; i < 30 * 6 && room.police.isOfficer(id); i++) {
      Object.assign(z, { x: officer.x + 1, z: officer.z });
      officer.nextShot = room.tick + 99;
      mine().health = MAX_HEALTH;
      room.step();
    }
    expect(room.police.isOfficer(id)).toBe(false);
    expect(room.zombies.isZombie(id)).toBe(true);
    expect(room.snapshotPeds().filter((q) => q.id === id).length).toBe(1);
  });

  it('at the cap a bite mauls instead of turning, so the outbreak never outgrows the server', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    put2(room, p.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    stageFight(room, 5);

    const living = () => [...room.zombies.zombies.values()].filter((z) => z.health > 0).length;
    // Fill the street to the cap with risen bodies held lying down out of the way.
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    put2(room, p.id, ped.x, ped.z + 25);
    const z = [...room.zombies.zombies.values()][0]!;
    // Park the rest of the opening batch too. Left at the plaza, they can despawn
    // after the player moves to the pedestrian and free a slot before the bite.
    const parked = { x: ped.x + 50, z: ped.z + 50, downUntil: room.tick + 9999 };
    for (const other of room.zombies.zombies.values()) if (other !== z) Object.assign(other, parked);
    for (let i = 0; living() < ZOMBIE_CAP && i < 100; i++) room.zombies.zombies.set(0xe000 + i, { ...z, ...parked, id: 0xe000 + i });
    // The cap holds through a stretch of the game; the bite only hurts.
    Object.assign(z, { x: ped.x + 1, z: ped.z, y: ped.y });
    for (let i = 0; i < 30 * 3 && ped.health === 40; i++) {
      ped.speed = 0;
      ped.fleeUntil = 0;
      ped.cowerUntil = 0;
      Object.assign(z, { x: ped.x + 1, z: ped.z });
      calm(room);
      room.step();
    }
    expect(room.peds.isPed(ped.id)).toBe(true);
    expect(ped.health).toBeLessThan(40);
    expect(room.combat.takeSwings()).toContainEqual({ attacker: z.id, kind: 'person', target: ped.id });
    expect(living()).toBe(ZOMBIE_CAP);
  });

  it('once a wave has turned its share of bystanders, a bite mauls instead of turning, and the next wave has a fresh share', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    put2(room, p.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    stageFight(room, 5);
    const budget = zombieTurnBudget(1);
    expect(budget).toBeGreaterThanOrEqual(2);
    expect(budget).toBeLessThan(8);
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    put2(room, p.id, ped.x, ped.z + 25);
    const z = [...room.zombies.zombies.values()][0]!;
    // The wave's share is already used up.
    (room.zombies as unknown as { turned: { wave: number; count: number } }).turned = { wave: 1, count: budget };
    Object.assign(z, { x: ped.x + 1, z: ped.z, y: ped.y });
    for (let i = 0; i < 30 * 3 && ped.health === 40; i++) {
      ped.speed = 0;
      ped.fleeUntil = 0;
      ped.cowerUntil = 0;
      Object.assign(z, { x: ped.x + 1, z: ped.z });
      calm(room);
      room.step();
    }
    expect(room.peds.isPed(ped.id)).toBe(true);
    expect(ped.health).toBeLessThan(40);
    expect(room.zombies.isZombie(ped.id)).toBe(false);
    // A later wave turns again.
    expect(zombieTurnBudget(5)).toBeGreaterThan(budget);
  });

  it('has no beach club party at the spawn, where a free-roam room has one', () => {
    expect(new Room(CITY, { peds: 0, mode: 'zombies' }).beachClub).toBeNull();
    expect(new Room(CITY, { peds: 0, mode: 'free' }).beachClub).not.toBeNull();
  });

  it('a turned player rises once as infected and only respawns as a human in the next game', () => {
    const { room, run, mine, player } = setup();
    const other = room.addPlayer();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    mine().health = 1;
    const at = { x: mine().x, z: mine().z };
    for (let i = 0; i < 30 * 3 && mine().health! > 0; i++) {
      Object.assign(z, { x: mine().x + 0.8, z: mine().z });
      room.step();
    }
    expect(mine().health).toBeLessThanOrEqual(0);
    expect(room.zombies.care.patients.has(player.id)).toBe(true);
    room.tick += BLEED_TICKS - 1;
    run(1);
    const before = new Set(room.zombies.zombies.keys());
    run(ZOMBIE_PLAYER_RISE_TICKS + 2);
    // Waves bring more meanwhile, but only one comes up where the player fell.
    const risen = [...room.zombies.zombies.values()].filter((q) => !before.has(q.id) && Math.hypot(q.x - at.x, q.z - at.z) < 1.5);
    expect(risen.length).toBe(1);
    expect(risen[0]!.scheduled).toBe(false);
    expect(mine().health).toBe(0);
    expect(room.zombies.isPlaying(other.id)).toBe(true);
    room.resetConnection(player.id);
    run(10);
    expect(mine().health).toBe(0);
    // The next run restores the same connected player alongside the former survivor.
    room.combat.hurt(other.id, 999, room.tick);
    run(30 * 11);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(mine().health).toBe(MAX_HEALTH);
    expect(room.zombies.isPlaying(player.id)).toBe(true);
  });

  it('admits just one of two simultaneous rises at 99 and never charges a turn to the queue', () => {
    const room = new Room(CITY, { mode: 'zombies', largerHordes: true });
    try {
      const first = room.addPlayer();
      const second = room.addPlayer();
      const survivor = room.addPlayer();
      const game = room.zombies;
      const { x, z } = ZOMBIE_ZONE;
      put2(room, first.id, x, z);
      put2(room, second.id, x, z + 5);
      put2(room, survivor.id, x, z + 10);
      game.step(1);
      game.allies.clear();
      const start = game.waves.nextAt;
      game.step(start);
      const enemies = [...game.zombies.values()];
      for (const [i, player] of [first, second].entries()) {
        room.state(player.id)!.health = 1;
        Object.assign(enemies[i]!, { x: x + 0.8, y: 0, z: z + 5 * i, biteAt: start + 1, biteTarget: player.id });
      }
      game.step(start + 1);
      expect(game.care.patients.size).toBe(2);
      game.waves.nextAt += BLEED_TICKS;
      game.step(start + 1 + BLEED_TICKS);
      expect(game.awaitingNextRun(first.id)).toBe(true);
      expect(game.awaitingNextRun(second.id)).toBe(true);
      const queued = game.waves.toSpawn;
      // Supply 99 held bodies before the two timers expire together.
      for (const enemy of enemies) enemy.downUntil = start + BLEED_TICKS + 999;
      for (let i = enemies.length; i < 99; i++) {
        game.zombies.set(0xe000 + i, { ...enemies[0]!, scheduled: false, id: 0xe000 + i });
      }
      const at = start + 1 + BLEED_TICKS + ZOMBIE_PLAYER_RISE_TICKS;
      game.step(at - 1);
      expect(game.stateFor(survivor.id).left).toBe(queued + 101);
      game.step(at);
      expect(game.zombies.size).toBe(100);
      expect(game.stateFor(survivor.id).left).toBe(queued + 100);
      expect(game.waves).toMatchObject({ toSpawn: queued, resolved: 0 });
      expect(room.snapshotPeds().filter((p) => game.zombies.has(p.id))).toHaveLength(100);
    } finally {
      room.dispose();
    }
  });

  it('waits for a pending rise before clearing and excludes the conversion from the quota', () => {
    const { room, run, mine, player } = setup();
    const survivor = room.addPlayer();
    const game = room.zombies;
    run(ZOMBIE_COUNTDOWN_TICKS + 1);
    game.allies.clear();
    const attacker = [...game.zombies.values()][0]!;
    Object.assign(attacker, { x: mine().x + 0.8, z: mine().z, biteAt: room.tick + 1, biteTarget: player.id });
    put2(room, survivor.id, mine().x + 10, mine().z);
    mine().health = 1;
    run(1);
    expect(game.stateFor(survivor.id).left).toBe(60);
    room.tick += BLEED_TICKS - 1;
    game.waves.nextAt += BLEED_TICKS;
    run(1);
    expect(game.awaitingNextRun(player.id)).toBe(true);
    expect(game.stateFor(survivor.id).left).toBe(61);
    // The final group falls before the four-second delay expires.
    game.waves.toSpawn = 0;
    for (const z of game.zombies.values()) game.damage(z.id, z.health, room.tick);
    const resolved = game.waves.resolved;
    run(ZOMBIE_PLAYER_RISE_TICKS - 1);
    expect(game.stateFor(survivor.id)).toMatchObject({ phase: 'wave', left: 1 });
    run(1);
    const risen = [...game.zombies.values()].find((z) => z.health > 0)!;
    expect(risen.scheduled).toBe(false);
    expect(game.stateFor(survivor.id).left).toBe(1);
    game.damage(risen.id, risen.health, room.tick);
    run(1);
    expect(game.waves).toMatchObject({ phase: 'breather', resolved, kills: resolved + 1 });
    room.dispose();
  });

  it('suppresses a midpoint when a bite wipes the squad after combat in the same tick', () => {
    const { room, run, mine, player } = setup();
    const { waves } = room.zombies;
    run(1);
    waves.wave = 2;
    waves.nextAt = room.tick;
    run(1);
    waves.resolved = 35;
    const [victim, attacker] = room.zombies.zombies.values();
    room.zombies.damage(victim!.id, 999, room.tick);
    mine().health = 1;
    Object.assign(attacker!, { x: mine().x + 0.8, z: mine().z, biteAt: room.tick + 1, biteTarget: player.id });
    run(1);
    expect(waves).toMatchObject({ phase: 'over', resolved: 36, city: { stage: 'outbreak' } });
    const result = waves.result;
    run(2);
    expect(waves.result).toBe(result);
    expect(waves.results).toHaveLength(1);
    room.dispose();
  });

  it('a turned player cannot strand the last infected on a separate sidewalk network', () => {
    const { room, run, mine, put, player } = setup();
    const survivor = room.addPlayer();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    // The survivor stays at the plaza. The other player falls across the water.
    put(355.5, -53.5);
    mine().health = 1;
    const attacker = [...room.zombies.zombies.values()][0]!;
    Object.assign(attacker, { x: mine().x + 0.8, z: mine().z });
    run(ZOMBIE_LUNGE_TICKS + 2);
    const patient = room.zombies.care.patients.get(player.id);
    if (patient) {
      room.tick = patient.bleedAt - 1;
      run(1);
    }
    expect(room.zombies.awaitingNextRun(player.id)).toBe(true);
    run(ZOMBIE_PLAYER_RISE_TICKS + 1);
    const risen = [...room.zombies.zombies.values()].find((z) => z.downUntil > room.tick && Math.hypot(z.x - mine().x, z.z - mine().z) < 1.5);
    expect(risen).toBeDefined();
    // Only the conversion remains. It cannot walk back to the survivor.
    room.zombies.waves.toSpawn = 0;
    for (const z of room.zombies.zombies.values()) if (z !== risen) room.combat.hurt(z.id, 999, room.tick, survivor.id);
    run(ZOMBIE_TURN_TICKS + 45);
    expect(room.zombies.waves.phase).toBe('wave');
    expect(room.zombies.stateFor(survivor.id).left).toBe(1);
    const returned = room.zombies.zombies.get(risen!.id)!;
    expect(returned).toBe(risen);
    expect(Math.hypot(returned.x - ZOMBIE_ZONE.x, returned.z - ZOMBIE_ZONE.z)).toBeLessThanOrEqual(70);
    const resolved = room.zombies.waves.resolved;
    expect(room.zombies.damage(returned.id, 999, room.tick, survivor.id)).toBe(true);
    run(1);
    expect(room.zombies.waves.resolved).toBe(resolved);
    expect(room.zombies.waves.phase).toBe('breather');
    expect(mine().health).toBe(0);
    room.dispose();
  });

  it('keeps a distant crawler counted once, sends one pending update, then restores the same body', () => {
    const { room, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const counts: number[] = [];
    const flush = () => room.zombies.flush(room.players.keys(), (_, state) => counts.push(state.left));
    flush();
    const z = [...room.zombies.zombies.values()][0]!;
    Object.assign(z, { x: ZOMBIE_ZONE.x, z: ZOMBIE_ZONE.z + ZOMBIE_DESPAWN_FAR + 20, health: 7, crawling: true });
    run(1);
    expect(room.zombies.zombies.has(z.id)).toBe(false);
    expect(room.zombies.damage(z.id, 999, room.tick)).toBe(false);
    flush();
    flush();
    expect(counts).toEqual([zombiesInWave(1), zombiesInWave(1)]);
    expect(room.zombies.waves).toMatchObject({ kills: 0, resolved: 0 });
    run(1);
    expect(room.zombies.zombies.get(z.id)).toBe(z);
    expect(z).toMatchObject({ health: 7, crawling: true, scheduled: true, strain: 'ordinary' });
    expect(room.zombies.stateFor(1).trail).toMatchObject({ kind: 'return', until: room.tick + 2 * TICK_HZ });
    expect(room.zombies.snapshot().filter(p => p.id === z.id)).toHaveLength(1);
    flush();
    flush();
    expect(counts).toEqual([48, 48, 48]);
    room.dispose();
  });

  it('a free-roam room has no officers on outbreak duty', () => {
    const room = new Room(CITY, { peds: 0 });
    room.addPlayer();
    for (let i = 0; i < 60; i++) room.step();
    expect(room.zombies.allies.size).toBe(0);
  });
});

function run(room: Room, ticks: number): void {
  for (let i = 0; i < ticks; i++) room.step();
}

/** Keep the seeded pedestrians and officers at the same street positions for combat fixtures. */
function stageFight(room: Room, ticks: number): void {
  room.step();
  room.zombies.waves.nextAt = room.tick + 6 * TICK_HZ;
  run(room, 6 * TICK_HZ + ticks - 1);
}

/** The officers on outbreak duty hold their fire (and keep away), so a test's zombie lives to bite. */
function calm(room: Room): void {
  for (const a of room.zombies.allies.values()) {
    a.nextShot = room.tick + 999;
    a.x = ZOMBIE_ZONE.x + 40;
    a.z = ZOMBIE_ZONE.z + 40;
  }
}

function put2(room: Room, id: number, x: number, z: number): void {
  room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0, vehicle: 0 });
}

describe('Zombie Survival difficulty', () => {
  /** A game under way at `wave`, with one zombie put down `d` metres east of the player. */
  function oneZombie(wave: number, d: number) {
    const s = setup();
    stageFight(s.room, 1);
    s.room.zombies.waves.wave = wave;
    s.room.zombies.waves.toSpawn = 0;
    for (const z of s.room.zombies.zombies.values()) z.health = 0;
    s.room.zombies.zombies.clear();
    s.room.zombies.waves.phase = 'breather';
    s.room.zombies.waves.nextAt = s.room.tick;
    s.room.zombies.waves.wave = wave - 1;
    s.run(2);
    const zs = [...s.room.zombies.zombies.values()];
    expect(zs.length).toBeGreaterThan(0);
    const z = zs[0]!;
    for (const o of zs.slice(1)) o.health = 0;
    z.x = s.mine().x + d;
    z.z = s.mine().z;
    return { ...s, z };
  }

  function crawler(distance: number) {
    const s = oneZombie(1, distance);
    const { room, z } = s;
    room.zombies.waves.toSpawn = 0;
    calm(room);
    z.yaw = Math.PI / 2;
    room.zombies.damage(z.id, z.maxHealth * 0.7, room.tick);
    expect(z.crawling).toBe(true);
    return s;
  }

  it('misses a crawler bite when the survivor backs away during the warning', () => {
    const { room, mine, z, run, put } = crawler(0.9);
    run(1);
    expect(z.biteAt).toBe(room.tick + ZOMBIE_LUNGE_TICKS);
    // Even after chasing for the whole wind-up, the crawler is well short of contact.
    put(z.x - 2, z.z);
    run(ZOMBIE_LUNGE_TICKS);
    expect(z.health).toBeGreaterThan(0);
    expect(z.x - mine().x).toBeGreaterThan(1.6);
    expect(z.x - mine().x).toBeLessThan(2);
    expect(z.biteAt).toBe(0);
    expect(mine().health).toBe(MAX_HEALTH);
    room.dispose();
  });

  it('misses a crawler bite when the survivor jumps above its head', () => {
    const { room, mine, z, run } = crawler(0.9);
    run(ZOMBIE_LUNGE_TICKS);
    expect(z.biteAt).toBe(room.tick + 1);
    mine().y = z.y + 0.8;
    room.zombies.step(z.biteAt);
    expect(mine().health).toBe(MAX_HEALTH);
    room.dispose();
  });

  it('misses when the survivor crosses behind the crawler just before impact', () => {
    const { room, mine, z, run, put } = crawler(0.9);
    run(ZOMBIE_LUNGE_TICKS);
    expect(z.biteAt).toBe(room.tick + 1);
    put(z.x + 0.8, z.z);
    run(1);
    expect(mine().health).toBe(MAX_HEALTH);
    // It can still turn and land a fresh bite.
    run(2 * TICK_HZ);
    expect(mine().health).toBe(MAX_HEALTH - ZOMBIE_DAMAGE);
    room.dispose();
  });

  it('keeps crawling until close enough to bite a stationary survivor', () => {
    const { room, mine, z, run } = crawler(1.35);
    run(1);
    expect(z.biteAt).toBe(0);
    run(TICK_HZ);
    expect(z.x - mine().x).toBeLessThan(1);
    expect(mine().health).toBe(MAX_HEALTH - ZOMBIE_DAMAGE);
    room.dispose();
  });

  it('cancels a standing lunge when the attacker drops to a crawl', () => {
    const { room, mine, z, run } = oneZombie(1, 1.3);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBeGreaterThan(0);
    room.zombies.damage(z.id, z.maxHealth * 0.7, room.tick);
    expect(z.biteAt).toBe(0);
    run(ZOMBIE_LUNGE_TICKS);
    expect(mine().health).toBe(MAX_HEALTH);
    room.dispose();
  });

  it('misses a survivor who steps outside ordinary bite reach during the warning', () => {
    const { room, mine, z } = oneZombie(1, 1);
    room.zombies.waves.toSpawn = 0;
    room.zombies.step(room.tick + 1);
    expect(z.biteAt).toBeGreaterThan(0);
    // Inside the old 2.1 m hit radius even after the final chase step.
    mine().x = z.x - 1.85;
    room.zombies.step(z.biteAt);
    expect(z.biteAt).toBe(0);
    expect(mine().health).toBe(MAX_HEALTH);
    room.dispose();
  });

  it('cannot transfer a bite to a bystander who had no warning', () => {
    const { room, mine, z } = oneZombie(1, 1);
    room.zombies.waves.toSpawn = 0;
    room.zombies.step(room.tick + 1);
    expect(z.biteAt).toBeGreaterThan(0);
    const other = room.addPlayer();
    put2(room, other.id, z.x - 0.8, z.z);
    mine().x = z.x - 4;
    room.zombies.step(z.biteAt);
    expect(room.state(other.id)!.health ?? MAX_HEALTH).toBe(MAX_HEALTH);
    expect(mine().health).toBe(MAX_HEALTH);
    room.dispose();
  });

  it('keeps ordinary bites on the same floor, even when the survivor moves up during the lunge', () => {
    const { room, mine, z } = oneZombie(1, 1);
    room.zombies.waves.toSpawn = 0;
    // Step only the outbreak so the movement system doesn't ground the survivor back on the plaza.
    room.zombies.step(room.tick + 1);
    expect(z.biteAt).toBeGreaterThan(0);
    mine().y = 4;
    room.zombies.step(z.biteAt);
    expect(mine().health).toBe(MAX_HEALTH);
    room.zombies.step(z.nextBite);
    expect(z.biteAt).toBe(0);
    room.dispose();
  });

  it('stops a bite at a solid café wall, even if the target was exposed at the start', () => {
    const { room, mine, z, put } = oneZombie(1, 1);
    room.zombies.waves.toSpawn = 0;
    // Stand beside the west wall. The survivor takes cover on the other side during the wind-up.
    put(8.4, 15);
    Object.assign(z, { x: 8.4, y: 0, z: 16 });
    room.zombies.step(room.tick + 1);
    expect(z.biteAt).toBeGreaterThan(0);
    expect(room.sim.physics.raycast(8.4, 1, 16, 1, 0, 0, 1.2)).not.toBeNull();
    put(9.6, 16);
    room.zombies.step(z.biteAt);
    expect(mine().health).toBe(MAX_HEALTH);
    room.zombies.step(z.nextBite);
    expect(z.biteAt).toBe(0);
    room.dispose();
  });

  it('requires a fresh lunge after a survivor knocks an attacker down', () => {
    const { room, mine, z, run } = oneZombie(1, 1);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBeGreaterThan(0);
    room.zombies.knockDown(z.id, room.tick);
    expect(z.biteAt).toBe(0);
    run(z.downUntil - room.tick);
    expect(mine().health).toBe(MAX_HEALTH);
    expect(z.biteAt).toBe(room.tick + ZOMBIE_LUNGE_TICKS);
    run(ZOMBIE_LUNGE_TICKS);
    expect(mine().health).toBeLessThan(MAX_HEALTH);
    room.dispose();
  });

  it('sends one Brute in the existing wave budget every fifth wave, even if the leader is defeated at once', () => {
    const { room, run } = setup();
    const { waves, zombies } = room.zombies;
    expect(PED_LOOKS).toBeLessThanOrEqual(ZOMBIE_BRUTE_BODY);
    run(1);
    for (const wave of [4, 5, 6, 10]) {
      Object.assign(waves, { wave: wave - 1, phase: 'breather', nextAt: room.tick });
      const leaders: number[] = [];
      let count = 0;
      for (let guard = 0; guard < zombiesInWave(wave) && (waves.toSpawn || !count); guard++) {
        waves.nextAt = room.tick;
        room.step();
        for (const z of zombies.values()) {
          if (z.health <= 0) continue;
          if (z.body === ZOMBIE_BRUTE_BODY) leaders.push(count);
          if (z.scheduled) count++;
          room.zombies.damage(z.id, z.maxHealth, room.tick);
        }
      }
      expect(leaders).toEqual(wave % 5 === 0 ? [0] : []);
      expect(waves.toSpawn).toBe(0);
      expect(count).toBeLessThanOrEqual(zombiesInWave(wave));
      expect(count).toBeGreaterThan(1);
    }
  });

  it('eases runners into the game and restores their former speed by wave seven', () => {
    const { room, z, mine, run } = oneZombie(1, 6);
    z.runner = true;
    for (const [wave, speed] of [[1, 5], [2, 5.2], [4, 5.6], [7, 6.2], [30, 6.2]] as const) {
      room.zombies.waves.wave = wave;
      z.x = mine().x + 6;
      z.z = mine().z;
      const x = z.x;
      run(1);
      expect(x - z.x).toBeCloseTo(speed * TICK_DT);
    }
  });

  it('keeps Brute toughness on critical hits, pays the finisher ten bonuses and counts one defeat', () => {
    const { room, player, z, run } = oneZombie(5, 6);
    expect(z.runner).toBe(false);
    expect(z.maxHealth).toBe(30 * ZOMBIE_WALKER_HEALTH * zombieHealthScale(5));
    const x = z.x;
    run(1);
    expect(x - z.x).toBeCloseTo(0.8 * zombieWalkSpeed(5) * TICK_DT);
    expect(room.zombies.damage(z.id, ZOMBIE_WALKER_HEALTH, room.tick, player.id, 'head')).toBe(false);
    expect(z.health).toBe(z.maxHealth - ZOMBIE_WALKER_HEALTH * zombieHealthScale(5));
    const before = room.zombies.points(player.id);
    expect(room.zombies.damage(z.id, z.health, room.tick, player.id, 'body')).toBe(true);
    expect(room.zombies.damage(z.id, 1, room.tick, player.id, 'body')).toBe(false);
    expect(room.zombies.points(player.id) - before).toBe(ZOMBIE_HIT_POINTS + 10 * ZOMBIE_KILL_POINTS.body);
    expect(room.zombies.stateFor(player.id)).toMatchObject({ kills: 1, myKills: 1 });
  });

  it('rewinds the Brute at full size for a shot aimed above a normal walker', () => {
    const { room, mine, player, z, run } = oneZombie(5, 6);
    room.zombies.waves.toSpawn = 0;
    calm(room);
    Object.assign(z, { x: mine().x + SHOULDER_OFFSET, y: mine().y, z: mine().z - 6 });
    run(2);
    const view = room.tick;
    const pitch = Math.atan2(3.24 - AIM_HEIGHT, mine().z - z.z);
    z.x += 5;
    run(1);
    room.receiveInputs(player.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch, view, buttons: Buttons.Fire }]);
    room.step();
    expect(room.combat.takeShots().find(s => s.shooter === player.id)).toMatchObject({ target: z.id, head: true });
    expect(z.health).toBeLessThan(z.maxHealth);
  });

  it('plants its feet for a visible stomp, lets one player escape and checks both distances at impact', () => {
    const { room, mine, z, run, put } = oneZombie(5, 2.5);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBe(room.tick + ZOMBIE_STOMP_TICKS);
    const x = z.x;
    const seen = decode(encode({ type: MessageType.Snapshot, tick: room.tick, ack: 0, players: [], vehicles: [], chunks: [], shots: [], blasts: [], peds: room.snapshotPeds() }));
    if (seen.type !== MessageType.Snapshot) throw new Error('expected snapshot');
    expect(seen.peds.find((p) => p.id === z.id)).toMatchObject({ look: ZOMBIE_BRUTE_LOOK, bite: true, running: false });
    // Two players join while it winds up. The original player gets out before it lands.
    const near = room.addPlayer().id;
    const edge = room.addPlayer().id;
    put2(room, near, x - 1, z.z);
    put2(room, edge, x - ZOMBIE_STOMP_RADIUS + 0.2, z.z);
    put(x - ZOMBIE_STOMP_RADIUS - 1, z.z);
    const health = (id: number) => room.sim.players.get(id)!.health!;
    run(ZOMBIE_STOMP_TICKS - 1);
    expect(z.x).toBe(x);
    expect(health(near)).toBe(MAX_HEALTH);
    expect(health(edge)).toBe(MAX_HEALTH);
    run(1);
    expect(mine().health).toBe(MAX_HEALTH);
    expect(health(near)).toBe(MAX_HEALTH - 2 * zombieBite(5));
    expect(health(edge)).toBe(MAX_HEALTH - zombieBite(5));
    expect(z.biteAt).toBe(0);
    expect(z.nextBite).toBeGreaterThan(room.tick);
  });

  it('blocks a pending stomp with cover, then lets the Brute break that cover at triple damage', () => {
    const { room, mine, z, run } = oneZombie(5, 2.5);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBe(room.tick + ZOMBIE_STOMP_TICKS);
    const panel = { id: 1, hp: 120, x: z.x - 0.45, y: z.y, z: z.z, yaw: Math.PI / 2 };
    room.zombies.barricades.panels.push(panel);
    run(ZOMBIE_STOMP_TICKS);
    expect(mine().health).toBe(MAX_HEALTH);
    z.nextBite = room.tick;
    run(1);
    expect(panel.hp).toBe(120 - 3 * (14 + 5));
  });

  it('lets a teammate shield a survivor during a stomp warning', () => {
    const { room, mine, z, run } = oneZombie(5, 2.5);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBeGreaterThan(room.tick);
    const helper = room.addPlayer().id;
    run(1);
    const { runId, purchases } = room.zombies.stateFor(helper).squad;
    expect(room.zombies.order(helper, { runId, purchases, supply: 'shelter' }, room.tick)).toBe(true);
    run(ZOMBIE_STOMP_TICKS);
    expect(mine().health).toBe(MAX_HEALTH);
  });

  it('cancels the stomp when knocked down and never delivers it without a fresh warning', () => {
    const { room, mine, z, run } = oneZombie(5, 1);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBeGreaterThan(0);
    room.zombies.knockDown(z.id, room.tick);
    expect(z.biteAt).toBe(0);
    run(ZOMBIE_STOMP_TICKS);
    expect(mine().health).toBe(MAX_HEALTH);
  });

  it('drops the warning and cancels the pending impact when the Brute starts crawling', () => {
    const { room, z, run, mine, put } = oneZombie(5, 2.5);
    room.zombies.waves.toSpawn = 0;
    run(1);
    expect(z.biteAt).toBeGreaterThan(0);
    room.zombies.damage(z.id, z.maxHealth * 0.7, room.tick);
    expect(z.crawling).toBe(true);
    expect(z.biteAt).toBe(0);
    // Stay in the stomp circle, far enough away that a new crawler bite cannot land before the stomp was due.
    put(z.x - (ZOMBIE_STOMP_RADIUS - 0.2), z.z);
    run(ZOMBIE_STOMP_TICKS);
    expect(mine().health).toBe(MAX_HEALTH);
    run(TICK_HZ);
    expect(mine().health).toBe(MAX_HEALTH - 2 * zombieBite(5));
  });

  it('later waves are tougher, but a headshot drops a walker as fast as in wave 1', () => {
    const { room, player, z } = oneZombie(6, 20);
    expect(z.maxHealth).toBeGreaterThan(z.runner ? 30 : ZOMBIE_WALKER_HEALTH);
    const base = z.runner ? 30 : ZOMBIE_WALKER_HEALTH;
    // A body hit worth a wave-1 kill doesn't kill now; the same as a headshot does.
    expect(room.zombies.damage(z.id, base, room.tick, player.id, 'body')).toBe(false);
    z.health = z.maxHealth;
    expect(room.zombies.damage(z.id, base, room.tick, player.id, 'head')).toBe(true);
  });

  it('bites harder in later waves', () => {
    const { room, run, mine, put } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 1);
    room.zombies.waves.wave = 5;
    const z = [...room.zombies.zombies.values()][0]!;
    for (const o of room.zombies.zombies.values()) if (o !== z) o.health = 0;
    put(z.x + 0.5, z.z);
    const before = mine().health!;
    for (let i = 0; i < 60 && mine().health === before; i++) {
      put(z.x + 0.5, z.z);
      room.step();
    }
    expect(before - mine().health!).toBeGreaterThan(ZOMBIE_DAMAGE);
  });

  it('gunfire draws the infected within earshot to the shooter, over a nearer player', () => {
    const { room, player, z, mine } = oneZombie(1, 0);
    const other = room.addPlayer();
    room.step();
    // The other player is nearer the zombie; the shooter is 60 m off.
    room.sim.setPlayer(other.id, { ...room.state(other.id)!, x: mine().x + 20, y: 0, z: mine().z, vx: 0, vz: 0, vehicle: 0 });
    z.x = mine().x + 40;
    z.z = mine().z;
    expect(room.zombies.isPlaying(other.id)).toBe(true);
    room.zombies.hear(player.id, mine().x, mine().z, room.tick);
    expect(z.lure).toBe(player.id);
    const x0 = z.x;
    for (let i = 0; i < 30; i++) {
      room.sim.setPlayer(other.id, { ...room.state(other.id)!, x: mine().x + 20, y: 0, z: mine().z, vx: 0, vz: 0, vehicle: 0 });
      room.step();
    }
    // It walked west, past the nearer player's side, toward the shooter.
    expect(z.x).toBeLessThan(x0);
    // A shot out of earshot draws nobody.
    z.lure = 0;
    room.zombies.hear(player.id, mine().x - 500, mine().z, room.tick);
    expect(z.lure).toBe(0);
  });

  it('ammo is scarce: one spare magazine to start, and kills drop more', () => {
    const { room, player, run } = setup();
    const arms = () => room.combat.arms.get(player.id)!;
    expect(arms().reserve![Weapon.Sidearm]).toBe(reserveStart(Weapon.Sidearm));
    expect(reserveStart(Weapon.Sidearm)).toBeLessThan(reserveFull(Weapon.Sidearm));
    run(ZOMBIE_COUNTDOWN_TICKS + 1);
    const start = arms().reserve![Weapon.Sidearm]!;
    for (let i = 0; i < 400 && arms().reserve![Weapon.Sidearm]! === start; i++) {
      room.step();
      room.sim.players.get(player.id)!.health = MAX_HEALTH;
      for (const z of room.zombies.zombies.values()) if (z.health > 0) room.combat.hurt(z.id, 999, room.tick, player.id);
    }
    expect(arms().reserve![Weapon.Sidearm]!).toBeGreaterThan(start);
    // Never past full.
    for (let i = 0; i < 50; i++) room.combat.scavenge(player.id);
    expect(arms().reserve![Weapon.Sidearm]!).toBe(reserveFull(Weapon.Sidearm));
  });
});

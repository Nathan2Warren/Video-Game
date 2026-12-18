/**
 * pnpm --filter @game/server perf:hordes
 * PERF_GEAR=1 PERF_SECONDS=25 adds twelve continuously armed devices to both caps.
 * PERF_SECONDS=1800 for thirty simulated minutes per profile. CPU and representative
 * snapshot probe only. The renderer and actual sockets are exercised separately.
 */
import { performance } from 'node:perf_hooks';
import {
  CITY_WITH_BASE, decode, DOG_ID_BASE, encode, GEAR_LIMIT, GEAR_USES, initPhysics, MAX_HEALTH, MessageType, TICK_HZ, ZOMBIE_ZONE,
  type FieldGear, type GearKind,
} from '@game/shared';
import { Room } from '../src/room';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';
import type { Zombie } from '../src/zombies';

const seconds = Number(process.env.PERF_SECONDS ?? 60);
if (!Number.isInteger(seconds) || seconds < 1) throw new Error('PERF_SECONDS must be a positive integer');
await initPhysics();

/** Face both approaches up the avenue. Speakers sit beyond melee pursuit, inside turret range.
 * Script replacement turns and charges between steps. All deaths and snapshots remain real. */
function gearProbe(room: Room, owner: number) {
  const { waves, zombies, fort: { gear } } = room.zombies;
  const layout: [GearKind, number, number, number?][] = [
    ['turret', 0, -3], ['turret', 0, 9, Math.PI],
    ['speaker', 0, -14], ['speaker', 0, 20],
    ['wire', 0, -12.8], ['wire', 0, 18.8],
    ['proximity', 2, -14], ['proximity', -2, 20],
    ['spotlight', -5, -2], ['spotlight', 5, 8, Math.PI],
    ['ammoBox', -6, 3], ['remote', 6, 3],
  ];
  const items: FieldGear[] = layout.map(([kind, dx, dz, yaw = 0], i) => {
    const x = ZOMBIE_ZONE.x + dx, z = ZOMBIE_ZONE.z + dz;
    return { kind, owner, id: i + 1, x, y: room.sim.physics.roadAt(x, z), z, yaw, panel: 0, packed: false, remaining: GEAR_USES[kind] };
  });
  const turrets = items.filter(g => g.kind === 'turret').map(g => ({ g, shots: 0 }));
  const speakers = items.filter(g => g.kind === 'speaker').map(g => ({ g, targets: new Set<number>() }));
  let spawns: Zombie[] = [];
  let lastKills = 0, replaced = 0, kills = 0, snares = 0, mines = 0;
  return {
    prepare() {
      if (gear.items.length) throw new Error('gear survived a reset');
      gear.items.push(...items);
      gear.checkSupport();
      if (gear.items.length !== GEAR_LIMIT) throw new Error('unsupported gear in plaza');
      spawns = [...zombies.values()].filter(z => z.scheduled && z.strain === 'ordinary').map(z => ({ ...z, scheduled: false }));
      if (!spawns.length) throw new Error('missing ordinary spawn points');
      lastKills = waves.kills;
      replaced = 0;
    },
    beforeStep() {
      // A real conversion or reinforcement may already have filled a vacancy.
      // Read the settled population, including hidden infected waiting to return.
      const vacancies = waves.livingLimit - room.zombies.population;
      if (vacancies < 0) throw new Error('over cap before scripted turns');
      for (let i = 0; i < vacancies; i++) {
        const id = 0xe110 + replaced;
        if (id >= DOG_ID_BASE || zombies.has(id)) throw new Error('scripted turn id exhausted');
        zombies.set(id, { ...spawns[replaced % spawns.length]!, id });
        replaced++;
      }
    },
    afterStep(measured: boolean) {
      if (measured) {
        kills += waves.kills - lastKills;
        for (const t of turrets) t.shots += GEAR_USES.turret - t.g.remaining;
        for (const z of zombies.values()) {
          if (z.health && z.decoy) for (const s of speakers) if (s.g.id === z.decoy) s.targets.add(z.id);
        }
      }
      lastKills = waves.kills;
      for (const g of items) {
        if (measured && g.kind === 'wire') snares += GEAR_USES.wire - g.remaining;
        if (gear.items.length < GEAR_LIMIT && !gear.items.includes(g)) {
          if (g.kind === 'proximity') {
            if (measured) mines++;
          } else if (g.remaining || !GEAR_USES[g.kind]) throw new Error('lost gear support');
          gear.items.push(g);
        }
        g.remaining = GEAR_USES[g.kind];
      }
    },
    report() {
      return { slots: items.length, shots: turrets.map(t => t.shots), speakerTargets: speakers.map(s => s.targets.size), snares, mines, kills };
    },
  };
}

function run(largerHordes: boolean): void {
  const room = new Room(CITY_WITH_BASE, {
    mode: 'zombies', seed: 3, traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, largerHordes,
  });
  const game = room.zombies;
  const { waves } = game;
  const players = Array.from({ length: 16 }, () => room.addPlayer());
  const gear = process.env.PERF_GEAR === '1' ? gearProbe(room, players[0]!.id) : undefined;
  const samples = new Float64Array(seconds * TICK_HZ);
  let maxBytes = 0;
  let omissions = 0;
  let resets = 0;
  let atCap = 0;
  const heapMiB: number[] = [];
  const memory = () => {
    global.gc?.();
    heapMiB.push(Math.round(process.memoryUsage().heapUsed / 1048576 * 10) / 10);
  };

  // Replay the same plaza formation after each accelerated results screen. Script
  // the trial conversions to saturate both caps without relying on random bites.
  function prepare(): void {
    const turns = largerHordes ? 16 : 0;
    if (waves.phase !== 'idle') {
      Object.assign(waves, { phase: 'over', nextAt: room.tick });
      room.step();
      resets++;
      if (game.zombies.size || waves.city) throw new Error('surviving run state');
    }
    players.forEach(({ id }, i) => room.sim.setPlayer(id, {
      ...room.state(id)!, x: ZOMBIE_ZONE.x - 3 + 2 * (i % 4), y: 0, z: ZOMBIE_ZONE.z + 2 * Math.floor(i / 4),
      health: MAX_HEALTH, vx: 0, vz: 0, vehicle: 0,
    }));
    room.step();
    game.allies.clear();
    Object.assign(waves, { phase: 'breather', wave: 11, nextAt: room.tick });
    for (let n = 0; game.zombies.size < waves.livingLimit - turns; n++) {
      if (n > 30) throw new Error('failed to fill the street');
      waves.nextAt = room.tick;
      room.step();
    }
    const ordinary = [...game.zombies.values()].find((z) => z.strain === 'ordinary')!;
    for (let i = 0; i < turns; i++) {
      const id = 0xe100 + i;
      game.zombies.set(id, { ...ordinary, x: ordinary.x + i * 0.7, id, scheduled: false });
    }
    room.step();
    if (game.zombies.size !== waves.livingLimit) throw new Error('incomplete crowd');
    gear?.prepare();
  }

  try {
    prepare();
    for (let n = -10 * TICK_HZ; n < samples.length; n++) {
      if (n > 0 && n % (300 * TICK_HZ) === 0) prepare();
      if (n >= 0 && n % (60 * TICK_HZ) === 0) {
        memory();
        if (n % (300 * TICK_HZ) === 0) console.log('cap', waves.livingLimit, 'seconds', n / TICK_HZ);
      }
      for (const { id } of players) {
        const p = room.state(id)!;
        p.health = MAX_HEALTH;
        const phase = room.tick / 18 + id;
        room.receiveInputs(id, [{ seq: room.tick, yaw: phase, moveX: Math.cos(phase), moveZ: Math.sin(phase), buttons: 0 }]);
      }
      gear?.beforeStep();
      const t = performance.now();
      room.step();
      if (n >= 0) samples[n] = performance.now() - t;
      gear?.afterStep(n >= 0);
      if (n < 0) continue;
      if (room.tick % 2) continue;
      const frame = encode({
        type: MessageType.Snapshot, tick: room.tick, ack: players[0]!.ack, players: room.snapshotPlayers(),
        vehicles: room.snapshotVehicles(), chunks: room.takeChunks(players[0]!.id), shots: [], blasts: [],
        peds: room.snapshotPeds(), glass: room.takeGlass(players[0]!.id),
      });
      maxBytes = Math.max(maxBytes, frame.byteLength);
      const sent = decode(frame);
      if (sent.type !== MessageType.Snapshot) throw new Error('invalid snapshot');
      const ids = new Set(sent.peds.map((p) => p.id));
      let live = 0;
      for (const z of game.zombies.values()) {
        if (!z.health) continue;
        live++;
        if (!ids.has(z.id)) omissions++;
      }
      if (live > waves.livingLimit) throw new Error('over cap');
      if (live === waves.livingLimit) atCap++;
    }
    memory();
    samples.sort();
    const mean = samples.reduce((a, b) => a + b) / samples.length;
    const p99 = samples[Math.ceil(samples.length * 0.99) - 1]!;
    const activity = gear?.report();
    console.log(JSON.stringify({ cap: waves.livingLimit, seconds, resets, atCap, mean, p99, maxBytes, omissions, heapMiB, activity }));
    if (activity && (activity.shots.includes(0) || activity.speakerTargets.includes(0))) process.exitCode = 1;
    if (!atCap || omissions || mean >= 4 || p99 >= 8) process.exitCode = 1;
  } finally {
    room.dispose();
  }
}

run(false);
run(true);

/**
 * pnpm --filter @game/server perf:hordes
 * PERF_SECONDS=1800 for thirty simulated minutes per profile. CPU and representative
 * snapshot probe only. The renderer and actual sockets are exercised separately.
 */
import { performance } from 'node:perf_hooks';
import { CITY_WITH_BASE, decode, encode, initPhysics, MAX_HEALTH, MessageType, TICK_HZ, ZOMBIE_ZONE } from '@game/shared';
import { Room } from '../src/room';
import { TRAFFIC_COUNT } from '../src/traffic';
import { PED_COUNT } from '../src/pedestrians';

const seconds = Number(process.env.PERF_SECONDS ?? 60);
if (!Number.isInteger(seconds) || seconds < 1) throw new Error('PERF_SECONDS must be a positive integer');
await initPhysics();

function run(largerHordes: boolean): void {
  const room = new Room(CITY_WITH_BASE, {
    mode: 'zombies', seed: 3, traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, largerHordes,
  });
  const game = room.zombies;
  const { waves } = game;
  const players = Array.from({ length: 16 }, () => room.addPlayer());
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
      const t = performance.now();
      room.step();
      if (n < 0) continue;
      samples[n] = performance.now() - t;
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
    console.log(JSON.stringify({ cap: waves.livingLimit, seconds, resets, atCap, mean, p99, maxBytes, omissions, heapMiB }));
    if (!atCap || omissions || mean >= 4 || p99 >= 8) process.exitCode = 1;
  } finally {
    room.dispose();
  }
}

run(false);
run(true);

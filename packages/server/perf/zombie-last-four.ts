import { CITY, initPhysics, TICK_HZ, ZOMBIE_COUNTDOWN_TICKS } from '@game/shared';
import { Room } from '../src/room';

// Matched, assisted pursuit samples. Fixed solo observer, no ambient traffic or roaming pedestrians.
// Only shoot a visible target inside 12 m, at most one defeat every 0.4 seconds.
const sites = [
  { name: 'plaza', x: 30, z: -216, starts: [[30, -244], [29, -241], [31, -193], [32, -190]] },
  { name: 'bank', x: -16.8, z: -164.6, starts: [[-20.2, -171.6], [-20.4, -172.4], [-20.4, -173.1], [-19.5, -174.2]] },
  { name: 'causeway', x: 0, z: -156, starts: [[-1, -181], [1, -184], [2, -178], [-2, -176]] },
] as const;

async function run() {
  await initPhysics();
  for (const site of sites) {
    const times: number[] = [];
    let wipes = 0, stalls = 0, skipped = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const room = new Room(CITY, { mode: 'zombies', seed, traffic: 0, peds: 0 });
      try {
        const id = room.addPlayer().id;
        const game = room.zombies, w = game.waves, player = room.sim.players.get(id)!;
        const live = () => [...game.zombies.values()].filter(z => z.health > 0);
        Object.assign(player, { x: 30, y: 0, z: -216 });
        game.step(1);
        let tick = 1 + ZOMBIE_COUNTDOWN_TICKS;
        for (let i = 0; i < 12; i++) {
          game.step(tick);
          game.allies.clear();
          if (i < 10) for (const z of live()) game.damage(z.id, z.health, tick);
          tick = w.nextAt;
        }
        if (w.kills !== 20 || live().length !== 4 || w.toSpawn) throw Error('Incomplete setup');
        room.sim.setPlayer(id, { ...player, x: site.x, y: 0, z: site.z });
        const defender = room.sim.players.get(id)!;
        for (const [i, z] of live().entries()) {
          const [x, depth] = site.starts[i]!;
          Object.assign(z, { x, y: 0, z: depth });
        }
        let elapsed = 0, ready = 0;
        while (w.phase === 'wave' && elapsed < 60 * TICK_HZ) {
          if (elapsed >= ready) {
            const target = game.threat(defender.x, defender.y, defender.z, 12);
            if (target) {
              game.damage(target.id, target.health, tick, id);
              ready = elapsed + Math.round(0.4 * TICK_HZ);
            }
          }
          room.tick = tick++;
          room.step();
          elapsed++;
        }
        if (w.phase === 'over') wipes++;
        else if (w.phase !== 'breather') stalls++;
        else if (w.kills < 24 || w.resolved !== 24) skipped++;
        else times.push(elapsed);
      } finally {
        room.dispose();
      }
    }
    const ordered = [...times].sort((a, b) => a - b);
    const mid = (ordered.length - 1) / 2;
    console.log(JSON.stringify({ site: site.name, ticks: times, wipes, stalls, skipped,
      median: (ordered[Math.floor(mid)]! + ordered[Math.ceil(mid)]!) / (2 * TICK_HZ),
      worst: ordered.at(-1)! / TICK_HZ }));
  }
}

await run();

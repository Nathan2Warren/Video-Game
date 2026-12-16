import { expect, it } from 'vitest';
import { initPhysics } from '../../physics';
import { Simulation } from '../../sim';
import { TICK_DT } from '../../constants';
import { CITY_WITH_BASE } from '../military';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders } from './blockout-physics';
import { heroPartsOf } from './hero-solids';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { miamiToWorld } from './frame';
import { LINCOLN_WEST_WALK, LINCOLN_EAST_WALK } from './lincoln-route';

// Placement tests cover the actual table rows. Here the live movement solver
// also has to negotiate the mall's site meshes, old prisms and nearby heroes.
it.each([
  ['Alton to Meridian', LINCOLN_WEST_WALK],
  ['Meridian to Washington', LINCOLN_EAST_WALK],
] as const)('walks from %s without teleporting through a collider', async (_, stations) => {
  await initPhysics();
  const sim = new Simulation(CITY_WITH_BASE);
  try {
    const points = stations.map(([x, z]) => miamiToWorld(x, z));
    const solids = heroPartsOf({ records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS });
    sim.physics.buildZone('miami');
    new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA), solids).build(sim.physics, points, 0, 80);
    sim.setPlayer(1, { ...points[0]!, y: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    let seq = 0;
    for (const p of points.slice(1)) {
      const player = sim.players.get(1)!;
      const gap = () => Math.hypot(p.x - player.x, p.z - player.z);
      const bound = Math.ceil((gap() / 2 + 1) / TICK_DT);
      for (let step = 0; step < bound && gap() > 0.28; step++) {
        const yaw = Math.atan2(player.x - p.x, player.z - p.z);
        sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      }
      expect(gap(), 'walk stopped before station ' + points.indexOf(p)).toBeLessThan(0.3);
    }
  } finally {
    sim.physics.dispose();
  }
});

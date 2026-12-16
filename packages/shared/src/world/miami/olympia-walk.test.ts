import { expect, it } from 'vitest';
import { TICK_DT } from '../../constants';
import { initPhysics } from '../../physics';
import { Simulation } from '../../sim';
import { CITY_WITH_BASE } from '../military';
import { decodeBlockout } from './blockout';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { BlockoutColliders } from './blockout-physics';
import { COAST_PIECES } from './coast-data';
import { provideMiamiCoast } from './coast-provide';
import { COAST_LANDINGS } from './crossings-data';
import { miamiToWorld } from './frame';
import { miamiGroundY, withMiamiGround } from './ground';
import { MIAMI_HERO_RECORDS, MIAMI_HERO_FOOTPRINTS } from './hero-data';
import { heroPartsOf } from './hero-solids';
import { shippedGround } from './shipped-ground.fixture';
import { placeStart } from '../places';

it('walks behind the Olympia ticket booth under its canopy but stops at the glass on the shipped terrain', async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const arrival = placeStart(CITY_WITH_BASE, 'olympia-theater-and-office-build')!;
  const path = [
    arrival, miamiToWorld(-5876.5, 88), miamiToWorld(-5876.5, 91.95),
    miamiToWorld(-5869, 91.95), miamiToWorld(-5869, 87), miamiToWorld(-5872, 87),
  ];
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  try {
    const heroes = heroPartsOf({ records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS });
    sim.physics.openZone('miami');
    sim.physics.fillZone('miami', path, Infinity, 100, 100);
    new BlockoutColliders(d, heroes, field).build(sim.physics, path, Infinity, 100, 100);
    const start = path[0]!;
    sim.setPlayer(1, { ...start, y: miamiGroundY(start.x, start.z, field), yaw: 0, vx: 0, vz: 0, vehicle: 0 });
    const player = sim.players.get(1)!;
    let seq = 0;
    for (const target of path.slice(1)) {
      const gap = () => Math.hypot(target.x - player.x, target.z - player.z);
      const limit = Math.ceil((gap() / 2 + 1) / TICK_DT);
      for (let step = 0; step < limit && gap() > 0.2; step++) {
        const yaw = Math.atan2(player.x - target.x, player.z - target.z);
        sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      }
      expect(gap(), 'stopped before waypoint ' + path.indexOf(target) + ' at ' + [player.x, player.y, player.z]).toBeLessThan(0.21);
      expect(Math.abs(player.y - miamiGroundY(player.x, player.z, field))).toBeLessThan(0.15);
    }
    // Keep walking straight toward the counter. The booth projects 3.98 m from the front wall.
    for (let i = 0; i < 2 / TICK_DT; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.PI, buttons: 0 }, TICK_DT);
    }
    expect(player.z).toBeGreaterThan(miamiToWorld(-5872, 88.3).z);
    expect(player.z).toBeLessThan(miamiToWorld(-5872, 89).z);
  } finally {
    sim.physics.dispose();
  }
});

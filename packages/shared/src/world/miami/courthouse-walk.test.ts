import { expect, it } from 'vitest';
import { initPhysics } from '../../physics';
import { TICK_DT } from '../../constants';
import { Simulation } from '../../sim';
import { CITY_WITH_BASE } from '../military';
import { COURTHOUSE_ID } from './courthouse';
import { decodeBlockout } from './blockout';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { BlockoutColliders } from './blockout-physics';
import { provideMiamiCoast } from './coast-provide';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS } from './crossings-data';
import { miamiToWorld } from './frame';
import { MIAMI_HERO_RECORDS, MIAMI_HERO_FOOTPRINTS } from './hero-data';
import { heroPartsOf } from './hero-solids';
import { miamiBaseY, miamiGroundY, withMiamiGround } from './ground';
import { shippedGround } from './shipped-ground.fixture';

it('walks the courthouse steps to the solid portico door on the shipped field', async () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  await initPhysics();
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const base = miamiBaseY(d, d.ids.indexOf(COURTHOUSE_ID), field);
  const start = miamiToWorld(-6338.2, 84);
  const door = miamiToWorld(-6338.2, 74.88);
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  try {
    const heroes = heroPartsOf({ records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS });
    sim.physics.openZone('miami');
    sim.physics.fillZone('miami', [start], Infinity, 80, 100);
    new BlockoutColliders(d, heroes, field).build(sim.physics, [start], Infinity, 80, 100);
    sim.setPlayer(1, { ...start, y: miamiGroundY(start.x, start.z, field), yaw: 0, vx: 0, vz: 0, vehicle: 0 });
    const player = sim.players.get(1)!;
    for (let seq = 1; seq <= 6 / TICK_DT; seq++) sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    expect(player.z - door.z).toBeGreaterThan(0.1);
    expect(player.z - door.z).toBeLessThan(0.7);
    expect(Math.abs(player.y - base - 2)).toBeLessThan(0.12);
  } finally {
    sim.physics.dispose();
  }
});

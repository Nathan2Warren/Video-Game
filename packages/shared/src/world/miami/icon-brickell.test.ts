import { expect, it } from 'vitest';
import { TICK_DT } from '../../constants';
import { initPhysics } from '../../physics';
import { Simulation } from '../../sim';
import { CITY_WITH_BASE } from '../military';
import { PLACES } from '../places';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders } from './blockout-physics';
import { decodeCrossings, miamiCrossings } from './crossings';
import { MIAMI_CROSSINGS_DATA } from './crossings-data';
import { zoneCrossings } from './crossings-physics';
import { miamiToWorld } from './frame';
import { miamiGroundY, withMiamiGround } from './ground';
import { shippedHeroParts } from './hero-solids';
import { miamiDistance } from './lands';
import { shippedGround } from './shipped-ground.fixture';

it('faces the trio from Brickell Avenue and walks from the bridge to the river lawn clear of the six solids', async () => {
  await initPhysics();
  const field = shippedGround((import.meta as unknown as { dirname: string }).dirname + '/../../../../../assets/miami/ground');
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  const spot = PLACES.find(p => p.id === 'icon-brickell')!;
  const river = miamiToWorld(-5796, 609);
  const east = miamiToWorld(-5675, 609);
  expect(spot.look!.x).toBeGreaterThan(spot.x!);
  expect(spot.look!.z).toBeGreaterThan(spot.z!);
  try {
    const roads = zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA)));
    sim.physics.openZone('miami', roads);
    sim.physics.fillZone('miami', [river], Infinity, 400, 400);
    new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA), shippedHeroParts(), field)
      .build(sim.physics, [river], Infinity, 400, 400);
    const me = () => sim.players.get(1)!;
    sim.setPlayer(1, { ...river, y: miamiGroundY(river.x, river.z, field), yaw: 0, vx: 0, vz: 0, vehicle: 0 });
    for (let seq = 1; seq <= 45 / TICK_DT && me().x < east.x; seq++) {
      sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw: -Math.PI / 2, buttons: 0 }, TICK_DT);
      if (seq % 30 === 0) expect(miamiDistance(me().x, me().z)).toBe(0);
    }
    expect(me().x - river.x).toBeGreaterThanOrEqual(121);
    expect(Math.abs(me().z - river.z)).toBeLessThan(1);
    expect(me().y).toBeCloseTo(miamiGroundY(me().x, me().z, field), 1);
  } finally {
    sim.physics.dispose();
  }
});

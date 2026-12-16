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
import { miamiBaseY, miamiGroundY, withMiamiGround } from './ground';
import { MIAMI_HERO_RECORDS, MIAMI_HERO_FOOTPRINTS } from './hero-data';
import { heroPartsOf } from './hero-solids';
import { shippedGround } from './shipped-ground.fixture';
import { ARSHT_PODIUM, CARNIVAL_AXIS, ZIFF } from './arsht';

it('walks across the Carnival Arts Bridge from Ziff to Knight and back on the shipped terrain', async () => {
  await initPhysics();
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  const deck = miamiBaseY(d, d.ids.indexOf(ZIFF), field) + ARSHT_PODIUM;
  const path = [
    miamiToWorld(-5765.3, -1408), miamiToWorld(-5765.3, -1427.4),
    ...CARNIVAL_AXIS.slice(1, -1).map(([x, z]) => miamiToWorld(x, z)),
    miamiToWorld(-5728.4, -1431.2), miamiToWorld(-5728.4, -1412),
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
    for (const target of [...path.slice(1), ...path.slice(0, -1).reverse()]) {
      const gap = () => Math.hypot(target.x - player.x, target.z - player.z);
      const limit = Math.ceil((gap() / 2 + 1) / TICK_DT);
      for (let step = 0; step < limit && gap() > 0.2; step++) {
        const yaw = Math.atan2(player.x - target.x, player.z - target.z);
        sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      }
      expect(gap(), 'stopped before waypoint ' + path.indexOf(target) + ' at ' + [player.x, player.y, player.z]).toBeLessThan(0.21);
      const ground = target === start || target === path.at(-1);
      const height = ground ? miamiGroundY(player.x, player.z, field) : deck;
      expect(Math.abs(player.y - height), 'height at waypoint ' + path.indexOf(target)).toBeLessThan(0.15);
    }
  } finally {
    sim.physics.dispose();
  }
});

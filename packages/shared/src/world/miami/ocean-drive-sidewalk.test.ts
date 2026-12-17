import { expect, it } from 'vitest';
import { TICK_DT } from '../../constants';
import { initPhysics } from '../../physics';
import { Simulation } from '../../sim';
import { CITY_WITH_BASE } from '../military';
import { decodeBlockout } from './blockout';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { BlockoutColliders } from './blockout-physics';
import { miamiToLocal, miamiToWorld } from './frame';
import { beachFurniture, FurnitureColliders, withOceanDriveCafes } from './furniture-physics';
import { furnitureRecordsOf } from './furniture-table';
import { miamiGroundY, withMiamiGround } from './ground';
import { shippedHeroParts } from './hero-solids';
import { LampColliders, PostColliders, TreeColliders } from './lamp-physics';
import { lampRecordsOf } from './lamps-table';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES } from './street-lights';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES } from './street-trees';
import { treeRecordsOf } from './trees-table';
import lights from '../../../../../assets/miami/street-lights.json';
import trees from '../../../../../assets/miami/street-trees.json';
import { OdLine } from './ocean-drive-street';
import { OCEAN_DRIVE_STREET_INPUT } from './ocean-drive-street-data';
import { shippedGround } from './shipped-ground.fixture';

it.each([
  { name: 'the open café at 740 Ocean Drive', x: 51, z: -296, distance: 49, offset: 7.58 },
  { name: 'the Ocean Studios porch and lamp', x: 126.578, z: -685.198, distance: 19.1, offset: 6.68 },
])('walks north past $name without leaving the west sidewalk (#1449)', async ({ x, z, distance, offset }) => {
  await initPhysics();
  const field = shippedGround(`${(import.meta as unknown as { dirname: string }).dirname}/../../../../../assets/miami/ground`);
  const road = new OdLine(OCEAN_DRIVE_STREET_INPUT.oneWay);
  const s = road.project(x, z).s;
  const start = miamiToWorld(...road.at(s, offset));
  const end = miamiToWorld(...road.at(s - distance, offset));
  const path = [start, end];
  const sim = new Simulation(withMiamiGround(CITY_WITH_BASE, field));
  try {
    sim.physics.openZone('miami');
    sim.physics.fillZone('miami', path, Infinity, 100, 100);
    new BlockoutColliders(decodeBlockout(MIAMI_BLOCKOUT_DATA), shippedHeroParts(), field).build(sim.physics, path, Infinity, 100, 100);
    // Include the kerbside poles and trunks along both stretches as well as the café furniture.
    const nearby = ([px, pz]: number[]) => Math.hypot(px! - x, pz! - z) < distance + 12;
    const lamps = lampRecordsOf(lights.lamps.filter(nearby).map(([lx, lz, yaw, type, tint, span, mapped]) => ({
      ...miamiToWorld(lx!, lz!), yaw: yaw!, type: MIAMI_LAMP_TYPES[type!]!, tint: MIAMI_LAMP_TINTS[tint!]!, span: span!, mapped: mapped === 1,
    })));
    new LampColliders(lamps, field).build(sim.physics, path, Infinity, 100, 100);
    const palms = treeRecordsOf(trees.trees.filter(nearby).map(([tx, tz, yaw, species, height, lean, leanYaw, source, solid]) => ({
      ...miamiToWorld(tx!, tz!), yaw: yaw!, species: MIAMI_TREE_SPECIES[species!]!, height: height!, lean: lean!,
      leanYaw: leanYaw!, source: MIAMI_TREE_SOURCES[source!]!, solid: solid === 1,
    })));
    new TreeColliders(palms, field).build(sim.physics, path, Infinity, 100, 100);
    const records = furnitureRecordsOf([]);
    const loose = beachFurniture(records, 'south-beach');
    new PostColliders(loose.source, field, 0.25).build(sim.physics, path, Infinity, 100, 100);
    new FurnitureColliders(withOceanDriveCafes(records), field).build(sim.physics, path, Infinity, 100, 100);

    // The centreline runs south. Forward input faces -z, so holding this yaw walks north.
    const yaw = road.yaw(s);
    sim.setPlayer(1, { ...start, y: miamiGroundY(start.x, start.z, field), yaw, vx: 0, vz: 0, vehicle: 0 });
    const player = sim.players.get(1)!;
    let drift = 0;
    for (let seq = 1; seq <= 20 / TICK_DT && player.z > end.z; seq++) {
      sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
      const { x, z } = miamiToLocal(player.x, player.z);
      drift = Math.max(drift, Math.abs(road.project(x, z).u - offset));
    }
    expect(player.z, 'stopped before the next frontage').toBeLessThanOrEqual(end.z);
    // Allow small lateral movement on the sloped terrain, well short of the kerbside row.
    expect(drift, 'pushed out of the walking path').toBeLessThan(0.5);
  } finally {
    sim.physics.dispose();
  }
});

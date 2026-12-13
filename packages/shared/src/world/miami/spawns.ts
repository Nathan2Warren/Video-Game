import { yawTowards } from '../../heli';
import { miamiToWorld } from './frame';
import { MIAMI_SPOTS } from './map-points';

const sand = miamiToWorld(185, 40);
export const MIAMI_START_LOOK = miamiToWorld(200, -400);

/** The lobby and ?at=miami share the beach pose. Downtown faces east across the bay. */
export const MIAMI_SPAWNS = [
  { id: 'south-beach', name: 'South Beach', ...sand, yaw: yawTowards(sand.x, sand.z, MIAMI_START_LOOK.x, MIAMI_START_LOOK.z) },
  { id: 'downtown', name: 'Bayfront Park', ...MIAMI_SPOTS.bayfrontPark, yaw: -Math.PI / 2 },
] as const;

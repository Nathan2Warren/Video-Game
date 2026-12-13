import { buildRoads } from './district-roads';
import type { DistrictPlan } from './district';

export const plan: DistrictPlan = {
  id: 'crossings',
  models: [],
  *build(d) {
    d.addStreets();
    yield* buildRoads(d, true);
  },
};

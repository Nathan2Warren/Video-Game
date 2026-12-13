import { harbourLayout, MOORED_MODELS } from '@game/shared/miami-crossings-code';
import { buildMarina } from './district-marina';
import { buildRoads } from './district-roads';
import type { DistrictPlan } from './district';

export const plan: DistrictPlan = {
  id: 'brickell-downtown',
  models: MOORED_MODELS,
  *build(d) {
    d.addStreets();
    buildMarina(d, harbourLayout());
    yield;
    yield* buildRoads(d, false);
  },
};

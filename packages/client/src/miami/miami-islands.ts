import type { DistrictPlan } from './district';

/** No island-specific models yet. The island trees and light posts are the
 * current detail pass. Their solid posts use the same tile ownership. */
export const plan: DistrictPlan = {
  id: 'islands',
  models: [],
  *build(d) {
    d.addStreets();
    yield;
  },
};

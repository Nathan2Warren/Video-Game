import { bayfrontPavedAt, baywalkAt } from '@game/shared/miami-bayfront';
import { harbourLayout, MOORED_MODELS } from '@game/shared/miami-crossings-code';
import { BayfrontParkView } from './bayfront-park-view';
import { brickellAvenuePaint } from './brickell-avenue';
import { buildMarina } from './district-marina';
import { buildRoads } from './district-roads';
import { fiscalCenter } from './southeast-financial';
import type { DistrictPlan } from './district';
import { waldorfGlass } from './waldorf-glass';

export const plan: DistrictPlan = {
  id: 'brickell-downtown',
  streetPaint: brickellAvenuePaint,
  models: MOORED_MODELS,
  pavedAt: bayfrontPavedAt,
  raisedWalkAt: baywalkAt,
  *build(d) {
    waldorfGlass(d.options.root, d.group, d.options.kit.deco?.kit.night);
    d.addStreets();
    fiscalCenter(d);
    yield;
    buildMarina(d, harbourLayout());
    yield; // Keep the park footprint decode in a separate build step from marina setup.
    d.park = new BayfrontParkView(d);
    yield* d.park.build(d);
    yield;
    yield* buildRoads(d);
  },
};

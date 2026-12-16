import { miamiToWorld, polygonInside } from '@game/shared';
import { BAYWALK, PEPPER, PEPPER_APRON_RADIUS, walkWidth } from '@game/shared/miami-bayfront';
import { harbourLayout, MOORED_MODELS } from '@game/shared/miami-crossings-code';
import { BayfrontParkView } from './bayfront-park-view';
import { brickellAvenuePaint } from './brickell-avenue';
import { buildMarina } from './district-marina';
import { buildRoads } from './district-roads';
import { fiscalCenter } from './southeast-financial';
import type { DistrictPlan } from './district';
import { waldorfGlass } from './waldorf-glass';

// Both edges follow the same bend points and kiosk widening as the paved baywalk.
const edge = (inland: boolean) => BAYWALK.map(([x, z]) => {
  const p = miamiToWorld(inland ? x - walkWidth(z) : x, z);
  return [p.x, p.z] as const;
});
const baywalk = [...edge(false), ...edge(true).reverse()];
const west = Math.min(...baywalk.map(([x]) => x));
const east = Math.max(...baywalk.map(([x]) => x));
const fountain = miamiToWorld(...PEPPER);

export const plan: DistrictPlan = {
  id: 'brickell-downtown',
  streetPaint: brickellAvenuePaint,
  models: MOORED_MODELS,
  pavedAt(x, z) {
    if ((x - fountain.x) ** 2 + (z - fountain.z) ** 2 <= PEPPER_APRON_RADIUS ** 2) return true;
    return x >= west && x <= east && polygonInside(baywalk, x, z);
  },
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

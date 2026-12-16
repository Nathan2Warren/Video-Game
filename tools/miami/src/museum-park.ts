/**
 * Writes assets/miami/museum-park.json: the Frost Museum of Science's and the Pérez Art Museum's collider prisms (shared
 * world/miami/museum-park.ts) for blockout.py, which builds them in place of the museums' OSM parts (#1475).
 *
 *   pnpm --filter @game/miami museum-park          # then tools/miami/py/blockout.py, pnpm miami:hash
 *   pnpm --filter @game/miami museum-park --check  # fails if the file is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUSEUM_PARK_BUILDING, PAMM_PLINTH, frostCut, museumParkPrisms, pammCut } from '../../../packages/shared/src/world/miami/museum-park.ts';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../assets/miami/museum-park.json');

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The file's text: what blockout.py reads. */
export function museumParkJson(): string {
  const data = {
    meta: {
      frame: 'packet-local',
      description: 'Bespoke collider prisms for the Frost Museum of Science and the Pérez Art Museum (#1475), from packages/shared/src/world/miami/museum-park.ts. blockout.py cuts the building\'s OSM prisms out of each ring of `cuts`, drops the parts in `drop`, builds the parts in `partTops` from the ground to that height (outside the cuts), stands its other parts on the ground, and appends `prisms` in order. Packet-local metres; heights over the building\'s base.',
      generator: 'pnpm --filter @game/miami museum-park',
    },
    buildingId: MUSEUM_PARK_BUILDING,
    // PAMM's canopy, then Frost's site.
    cuts: [pammCut(), frostCut()].map((ring) => ring.map(([x, z]) => [r2(x), r2(z)])),
    // The deck between the two museums (OSM w484587328, a 23.8 m LiDAR roof that is the canopy's) is the plinth's level.
    // The museums' own OSM parts are the bespoke prisms now: PAMM's gallery block and canopy; Frost's lower footprint,
    // its two roofs over the wings and courtyard, and the planetarium.
    drop: ['pt-w484587327', 'pt-w316749780', 'pt-w1381279640', 'pt-w1381279642', 'pt-w484587349', 'pt-w484587351'],
    partTops: { 'pt-w484587328': PAMM_PLINTH },
    prisms: museumParkPrisms().map((p) => ({ role: p.role, bottom: r2(p.bottom), top: r2(p.top), ring: p.ring.map(([x, z]) => [r2(x), r2(z)]) })),
  };
  return `${JSON.stringify(data, null, 1)}\n`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const text = museumParkJson();
  if (process.argv.includes('--check')) {
    if (readFileSync(OUT, 'utf8') !== text) {
      console.error('assets/miami/museum-park.json is stale: run pnpm --filter @game/miami museum-park');
      process.exit(1);
    }
  } else {
    writeFileSync(OUT, text);
    console.log(`museum-park.json: ${museumParkPrisms().length} prisms`);
  }
}

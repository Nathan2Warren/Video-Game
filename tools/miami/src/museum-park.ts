/**
 * Writes assets/miami/museum-park.json: the Pérez Art Museum's collider prisms (shared world/miami/museum-park.ts) for
 * blockout.py, which builds them in place of the museum's OSM parts (#1475).
 *
 *   pnpm --filter @game/miami museum-park          # then tools/miami/py/blockout.py, pnpm miami:hash
 *   pnpm --filter @game/miami museum-park --check  # fails if the file is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MUSEUM_PARK_BUILDING, PAMM_PLINTH, pammCut, pammPrisms } from '../../../packages/shared/src/world/miami/museum-park.ts';

const OUT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../assets/miami/museum-park.json');

const r2 = (n: number) => Math.round(n * 100) / 100;

/** The file's text: what blockout.py reads. */
export function museumParkJson(): string {
  const data = {
    meta: {
      frame: 'packet-local',
      description: 'Bespoke collider prisms for the Pérez Art Museum (#1475), from packages/shared/src/world/miami/museum-park.ts. blockout.py cuts the building\'s OSM prisms out of `cut`, drops the parts in `drop`, builds the parts in `partTops` from the ground to that height (outside `cut`), stands its other parts on the ground, and appends `prisms` in order. Packet-local metres; heights over the building\'s base.',
      generator: 'pnpm --filter @game/miami museum-park',
    },
    buildingId: MUSEUM_PARK_BUILDING,
    cut: pammCut().map(([x, z]) => [r2(x), r2(z)]),
    // The deck between the two museums (OSM w484587328, a 23.8 m LiDAR roof that is the canopy's) is the plinth's level.
    // The museum's own OSM parts (the gallery block and the canopy) are the bespoke prisms now.
    drop: ['pt-w484587327', 'pt-w316749780'],
    partTops: { 'pt-w484587328': PAMM_PLINTH },
    prisms: pammPrisms().map((p) => ({ role: p.role, bottom: r2(p.bottom), top: r2(p.top), ring: p.ring.map(([x, z]) => [r2(x), r2(z)]) })),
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
    console.log(`museum-park.json: ${pammPrisms().length} prisms`);
  }
}

/**
 * Lummus Park's beach dressing (#1446): runs the shared placement (packages/shared/src/world/miami/lummus.ts) over
 * the committed data and writes packages/shared/src/world/miami/lummus-data.ts (packet-local). lummus.test.ts re-runs
 * it and fails if the committed file differs.
 *
 *   pnpm miami:lummus          rewrite the file
 *   pnpm miami:lummus --check  fail unless the committed file is what a run makes
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { lummusDressing, type LummusArea, type LummusDressing, type LummusInput, type LummusXZ } from '../../../packages/shared/src/world/miami/lummus';
import { MIAMI_STATIONS } from '../../../packages/shared/src/world/miami/stations';
import { NORTH_BEACHWALK_OSM } from '../../../packages/shared/src/world/miami/street-lights';
import { LUMMUS_PARK_OSM } from '../../../packages/shared/src/world/miami/street-trees';
import { MIAMI_DATA_DIR } from './data';

export const LUMMUS_DATA_FILE = resolve(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/lummus-data.ts');

interface Item {
  osm?: string;
  class: string;
  subclass?: string | null;
  widthM?: number;
  id?: string;
  outline?: [number, number][];
  holes?: [number, number][][];
  points?: [number, number][];
}

/** The placement's inputs, read from the committed (packet-local) data. */
export function lummusInput(): LummusInput {
  const read = (f: string): { items: Item[] } => JSON.parse(readFileSync(join(MIAMI_DATA_DIR, f), 'utf8')) as { items: Item[] };
  const landuse = read('landuse.json').items;
  const park = landuse.find((i) => i.osm === LUMMUS_PARK_OSM)?.outline;
  if (!park) throw new Error(`landuse.json has no ${LUMMUS_PARK_OSM}`);
  const dune: LummusArea[] = landuse.filter((i) => (i.class === 'heath' || i.class === 'scrub') && i.outline && i.outline.length >= 3).map((i) => ({ class: i.class, outline: i.outline!, holes: i.holes ?? [] }));
  const streets = read('streets.json').items;
  const boardwalk = streets.find(s => s.osm === NORTH_BEACHWALK_OSM)?.points;
  const scrub = landuse.find(a => a.osm === 'w76677485');
  if (!boardwalk?.length || !scrub?.outline) throw new Error('Missing South Beach Boardwalk or dune north of Lummus');
  const excluded = new Set(['beach', 'sand', 'scrub', 'heath', 'swimming_pool', 'commercial', 'retail', 'construction', 'pitch']);
  const north = {
    excluded: landuse.flatMap(a => a.outline && excluded.has(a.class) ? [a.outline] : []),
    limit: Math.min(...boardwalk.map(([, z]) => z)),
    scrub: { class: scrub.class, outline: scrub.outline, holes: scrub.holes ?? [] },
  };
  // The southern tracks and the direct path from the 10th Street service drive cross gaps in the dune polygons.
  // Both arms at 6th Street meet the path from the Beachwalk. Keep both seaward ends in the mask.
  const walkovers = new Set(['w313194266', 'w313194245', 'w150749061', 'w313194230', 'w313194231', 'w313194232', 'w313194233']);
  const fork = streets.find((s) => s.osm === 'w150750842')!.points!;
  const paths = streets.filter((s) => (s.class === 'path' || s.class === 'footway') && s.subclass !== 'crosswalk' && s.subclass !== 'sidewalk' && s.points && s.points.length >= 2)
    .flatMap((s) => {
      const path = { id: s.id!, widthM: s.widthM ?? 2, points: s.points! as LummusXZ[], walkover: walkovers.has(s.osm!) };
      if (s.osm !== 'w150749061') return [path];
      const i = path.points.findIndex(([x, z]) => fork.some(([a, b]) => x === a && z === b));
      if (i <= 0 || i >= path.points.length - 1) throw new Error('Missing 6th Street walkover fork');
      return [{ ...path, points: path.points.slice(0, i + 1) }, { ...path, points: path.points.slice(i) }];
    });
  const stations = MIAMI_STATIONS.map((s) => ({ key: s.key, x: s.x, z: s.z, yaw: s.yaw }));
  // OSM connections to the promenade from the west. The 16th Street hotel loop has no free public verge.
  // Use the nearby cycleway junction and keep the full 6 m of the boardwalk open.
  const entry = (way: number, street: string, kind: 'park' | 'walkway' | 'cycleway') => {
    const points = streets.find(s => s.osm === `w${way}`)?.points;
    if (!points || points.length < 2) throw new Error(`Beach access w${way} missing`);
    const point = points[0]![0] > points.at(-1)![0] ? points[0]! : points.at(-1)!;
    return { street, point, points, park: kind === 'park', kiosk: kind !== 'cycleway' };
  };
  const entries = [
    ...[267807193, 267807169, 267807172, 267807173, 267807175, 267807178, 267807180, 267807182, 267807183, 267807184]
      .map((way, i) => entry(way, `${i + 5}th Street`, 'park')),
    entry(150749446, '14th Place', 'park'),
    entry(267785167, '15th Street', 'walkway'),
    entry(100353764, 'Cycleway south of 16th', 'cycleway'),
    entry(267785174, 'Lincoln Road', 'cycleway'),
    entry(100347238, '17th Street', 'cycleway'),
  ];
  const nearby = ([x, z]: LummusXZ): boolean => x >= -30 && x <= 540 && z >= north.limit - 20 && z <= 60;
  const buildings = read('buildings.json').items.flatMap((b) => b.outline?.some(nearby) ? [b.outline] : []);
  const routes = streets.flatMap((s) => s.points?.some(nearby) ? [{ widthM: s.widthM ?? 2, points: s.points }] : []);
  const points = (file: string, field: string): LummusXZ[] => {
    const table = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, file), 'utf8')) as Record<string, [number, number, ...number[]][]>;
    return table[field]!.map(([x, z]): LummusXZ => [x, z]).filter(nearby);
  };
  const obstacles = [...points('street-lights.json', 'lamps'), ...points('street-trees.json', 'trees'), ...points('street-furniture-poses.json', 'items')];
  // Narrow park footways only. Leave the full-width serpentine promenade and the dune sand tracks as shipped.
  const edges = new Set(['w267807181', 'w267807183', 'w150749448', 'w267807184']);
  const walks = streets.flatMap((s) => s.osm && edges.has(s.osm) && s.points ? [[s.widthM!, ...s.points.flat()]] : []);
  return { park, north, dune, paths, stations, entries, buildings, routes, obstacles, walks };
}

export function formatLummus(d: LummusDressing): string {
  const rows = (a: number[], n: number): string => {
    const lines: string[] = [];
    for (let i = 0; i < a.length; i += n * 8) lines.push('    ' + a.slice(i, i + n * 8).join(', ') + ',');
    return lines.join('\n');
  };
  return `// Generated by tools/miami/src/lummus.ts (pnpm miami:lummus) from packages/shared/src/world/miami/lummus.ts over
// landuse, streets, buildings, street lamps, trees, furniture and stations. Packet-local metres. Don't edit by hand.
import type { LummusDressing } from './lummus';

export const LUMMUS_DRESSING: Readonly<LummusDressing> = {
  park: [
    ${d.park.map(([x, z]) => `[${x}, ${z}]`).join(',\n    ')},
  ],
  tufts: [
${rows(d.tufts, 4)}
  ],
  sets: [
${rows(d.sets, 4)}
  ],
  showers: [
${rows(d.showers, 3)}
  ],
  racks: [
${rows(d.racks, 3)}
  ],
  kiosks: [
${rows(d.kiosks, 3)}
  ],
  walks: [
${d.walks.map((w) => '    [' + w.join(', ') + '],').join('\n')}
  ],
  bollards: [
${rows(d.bollards, 2)}
  ],
};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const d = lummusDressing(lummusInput());
  const text = formatLummus(d);
  if (process.argv.includes('--check')) {
    if (readFileSync(LUMMUS_DATA_FILE, 'utf8') !== text) {
      console.error('lummus-data.ts is stale: run pnpm miami:lummus');
      process.exit(1);
    }
    console.log('lummus-data.ts is up to date');
  } else {
    writeFileSync(LUMMUS_DATA_FILE, text);
    console.log(`wrote ${d.tufts.length / 4} tufts, ${d.sets.length / 4} sets, ${d.showers.length / 3} showers, ${d.bollards.length / 2} bollards`);
  }
}

/**
 * Ocean Drive's street finish (#1451): picks the layout's inputs out of the committed street data (the one-way blocks'
 * centreline, the cycle lane's run, every street that meets them, the mapped crosswalks) and writes
 * packages/shared/src/world/miami/ocean-drive-street-data.ts (packet-local). ocean-drive-street.test.ts re-runs it and
 * fails if the committed file differs.
 *
 *   pnpm miami:od-street          rewrite the file
 *   pnpm miami:od-street --check  fail unless the committed file is what a run makes
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { OdLine, type OceanDriveJunction, type OceanDriveStreetInput, type OdXZ } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { MIAMI_DATA_DIR, readLocal } from './data';

export const OD_STREET_DATA_FILE = resolve(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/ocean-drive-street-data.ts');

/** The protected two-way cycle lane on the park side (OpenStreetMap). */
export const OCEAN_DRIVE_CYCLEWAY_OSM = 'w1336637767';

interface Item {
  id: string;
  osm?: string;
  name?: string;
  class: string;
  subclass?: string | null;
  oneway?: string;
  widthM: number;
  connectors?: [number, number][];
  points: [number, number][];
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export function oceanDriveStreetInput(items: readonly Item[] = readLocal<{ items: Item[] }>('streets.json').items): OceanDriveStreetInput {
  const { widths } = readLocal<{ widths: Record<string, [number, number, number][]> }>('road-graph.json');
  const byId = new Map(items.map((i) => [i.id, i]));
  const oneWayBlocks = OCEAN_DRIVE_BLOCKS.filter((b) => b.carAccess === 'southbound').map((b) => byId.get(b.streetId)!);
  // Travel order: the northernmost block first (each block's points already run southbound).
  const oneWay: OdXZ[] = [];
  for (const b of [...oneWayBlocks].reverse()) {
    for (const p of b.points) {
      const last = oneWay.at(-1);
      if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 0.05) oneWay.push([p[0], p[1]]);
    }
  }
  const line = new OdLine(oneWay);
  const cyclePts = items.find((i) => i.osm === OCEAN_DRIVE_CYCLEWAY_OSM)!.points;
  const ends = [line.project(...cyclePts[0]!).s, line.project(...cyclePts.at(-1)!).s].sort((a, b) => a - b);
  const cycle: [number, number] = [r2(Math.max(0, ends[0]!)), r2(Math.min(line.length, ends[1]!))];

  // Every drivable street meeting the one-way blocks at one of their connectors (their ends: no street crosses them).
  const odIds = new Set(oneWayBlocks.map((b) => b.id));
  const odConnectors = new Set(oneWayBlocks.flatMap((b) => (b.connectors ?? []).map(([c]) => c)));
  const crosswalks = items.filter((i) => i.subclass === 'crosswalk' && i.points.length >= 2);
  const junctions: OceanDriveJunction[] = [];
  for (const it of items) {
    if (odIds.has(it.id) || it.name === 'Ocean Drive' || ['footway', 'path', 'cycleway', 'steps', 'pedestrian'].includes(it.class)) continue;
    for (const [c, frac] of it.connectors ?? []) {
      if (!odConnectors.has(c) || (frac > 0.001 && frac < 0.999)) continue;
      const atStart = frac <= 0.001;
      const [p, q] = atStart ? [it.points[0]!, it.points[1]!] : [it.points.at(-1)!, it.points.at(-2)!];
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      const [dx, dz] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
      const toward = it.oneway === 'forward' ? !atStart : it.oneway === 'backward' ? atStart : null;
      // A mapped crosswalk across its mouth: a crossing whose middle is on the cross street within 15 m.
      let mouth: number | null = null;
      let across: number | null = null;
      let acrossSlope = 0;
      const s = line.project(p[0], p[1]).s;
      const [tx, tz] = (() => {
        const a = line.at(Math.max(0, s - 0.5));
        const b = line.at(Math.min(line.length, s + 0.5));
        const k = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return [(b[0] - a[0]) / k, (b[1] - a[1]) / k];
      })();
      for (const w of crosswalks) {
        const [a, b] = [w.points[0]!, w.points.at(-1)!];
        const [mx, mz] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const along = (mx - p[0]) * dx + (mz - p[1]) * dz;
        const side = Math.abs((mx - p[0]) * -dz + (mz - p[1]) * dx);
        if (along > 1 && along < 15 && side < it.widthM / 2 + 2) mouth = mouth === null ? along : Math.min(mouth, along);
        // Across Ocean Drive: walking roughly across its travel, centred within 20 m of the junction.
        const [wx, wz] = [b[0] - a[0], b[1] - a[1]];
        const across1 = Math.abs(wx * tx + wz * tz) / (Math.hypot(wx, wz) || 1) < 0.4;
        const pr = line.project(mx, mz);
        if (across1 && Math.abs(pr.u) < 8 && Math.abs(pr.s - s) < 20 && Math.abs(pr.s - s) > it.widthM / 2) {
          // The diagonal at the north end reaches the separator well south of the crossing midpoint.
          // Measure its intercept at the road centre and the shift along the road for each metre across.
          acrossSlope = s < 4 ? r3((wx * tx + wz * tz) / (wz * tx - wx * tz)) : 0;
          across = r2(pr.s - s - pr.u * acrossSlope);
        }
      }
      junctions.push({
        name: it.name ?? `${it.class}${it.subclass ? `/${it.subclass}` : ''}`,
        x: r2(p[0]), z: r2(p[1]), dx: r3(dx), dz: r3(dz), width: it.widthM,
        approach: toward === null ? 'half' : toward ? 'all' : 'none',
        mouth: mouth === null ? null : r2(mouth),
        across,
        ...(acrossSlope ? { acrossSlope } : {}),
      });
    }
  }
  junctions.sort((a, b) => a.z - b.z || a.x - b.x);
  const last = byId.get(OCEAN_DRIVE_BLOCKS.at(-1)!.streetId)!;
  return { oneWay, cycle, junctions, twoWay: last.points.map(([x, z]) => [x, z] as const), twoWayWidth: widths[last.id]?.[0]?.[2] ?? last.widthM };
}

export function formatOceanDriveStreet(d: OceanDriveStreetInput): string {
  const pts = (a: readonly OdXZ[]): string => a.map(([x, z]) => `[${x}, ${z}]`).join(', ');
  return `// Generated by tools/miami/src/ocean-drive-street.ts (pnpm miami:od-street) from assets/miami/streets.json and
// ocean-drive.ts. Packet-local metres. Don't edit by hand.
import type { OceanDriveStreetInput } from './ocean-drive-street';

export const OCEAN_DRIVE_STREET_INPUT: OceanDriveStreetInput = {
  oneWay: [${pts(d.oneWay)}],
  cycle: [${d.cycle[0]}, ${d.cycle[1]}],
  junctions: [
${d.junctions.map((j) => `    ${JSON.stringify(j).replace(/"(\w+)":/g, '$1: ').replace(/,(?=\w)/g, ', ').replace(/"/g, "'")},`).join('\n')}
  ],
  twoWay: [${pts(d.twoWay)}],
  twoWayWidth: ${d.twoWayWidth},
};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const d = oceanDriveStreetInput();
  const text = formatOceanDriveStreet(d);
  if (process.argv.includes('--check')) {
    if (readFileSync(OD_STREET_DATA_FILE, 'utf8') !== text) {
      console.error('ocean-drive-street-data.ts is stale: run pnpm miami:od-street');
      process.exit(1);
    }
    console.log('ocean-drive-street-data.ts is up to date');
  } else {
    writeFileSync(OD_STREET_DATA_FILE, text);
    console.log(`wrote ${d.oneWay.length} centreline points, cycle ${d.cycle.join('..')}, ${d.junctions.length} junctions`);
  }
}

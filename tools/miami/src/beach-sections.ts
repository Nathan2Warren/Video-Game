/**
 * #1218 AC2: measure the generated sand polygon against the three 2023 sections. It includes the dunes, so
 * report both edges and the independent vegetation and waterline estimates alongside the requested visible width.
 * All comparisons are in packet-local metres. No generated file or game land is rewritten.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { COAST_PIECES } from '../../../packages/shared/src/world/miami/coast-data';
import { provideMiamiCoast } from '../../../packages/shared/src/world/miami/coast-provide';
import { COAST_LANDINGS } from '../../../packages/shared/src/world/miami/crossings-data';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_BEACH_SAND } from '../../../packages/shared/src/world/miami/lands';
import { readLocal, type Pt } from './data';

/** Half-open edges count a crossing at a vertex once. Only the land polygon closes back to its first point. */
export function crossings(points: readonly Pt[], z: number, closed = false): number[] {
  const xs: number[] = [];
  for (let i = closed ? 0 : 1; i < points.length; i++) {
    const [ax, az] = points[i ? i - 1 : points.length - 1]!;
    const [bx, bz] = points[i]!;
    if ((az <= z) !== (bz <= z)) xs.push(ax + (bx - ax) * (z - az) / (bz - az));
  }
  return xs.sort((a, b) => a - b);
}

/** #1218 AC2 allows five metres on the whole span, even though each interpreted edge has its own uncertainty. */
export const withinWidth = (error: number): boolean => Math.abs(error) <= 5;

export function beachSections() {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  const sand = MIAMI_BEACH_SAND.outline!.map(([x, z]): Pt => {
    const local = miamiToLocal(x, z);
    return [local.x, local.z];
  });
  const shore = readLocal<{ items: { id: string; points: Pt[] }[] }>('shoreline.json');
  const cusp = shore.items.find((p) => p.id === 'cusp-20261022-28815-1-1')!;
  const { lines } = readLocal<{ lines: { kind: string; pts: Pt[] }[] }>('water/beach.json');
  const at = (kind: string, z: number) => {
    const xs = crossings(lines.find((l) => l.kind === kind)!.pts, z);
    if (xs.length !== 1) throw new Error(`Expected one ${kind} at z=${z}, found ${xs.length}`);
    return xs[0]!;
  };

  const csv = new URL('../../../docs/miami-recreation/data/coastal-section-controls.csv', import.meta.url);
  const rows = readFileSync(csv, 'utf8').trim().split(/\r?\n/);
  const columns = rows.shift()!.split(',');
  if (rows.length !== 3) throw new Error('Expected all three South Beach controls');
  return rows.map((row) => {
    const fields = row.split(',');
    const id = fields[columns.indexOf('id')]!;
    const value = (name: string) => {
      const raw = fields[columns.indexOf(name)];
      if (!raw || !Number.isFinite(Number(raw))) throw new Error(`${id}: missing ${name}`);
      return Number(raw);
    };
    const z = value('landward_z_m');
    const west = value('landward_x_m');
    const east = value('waterline_x_m');
    const target = value('visible_sand_width_m');
    if (z !== value('waterline_z_m') || Math.abs(east - west - target) > 0.01) throw new Error(`${id}: inconsistent section`);
    const xs = crossings(sand, z, true);
    const coast = crossings(cusp.points, z).at(-1);
    if (xs.length !== 2 || coast === undefined) throw new Error(`${id}: expected one continuous sand band and an Atlantic edge`);
    const width = xs[1]! - xs[0]!;
    const error = width - target;
    const photo = at('as_imaged_waterline', z) - at('vegetation_line', z);
    return { id, target, width, error, westDelta: xs[0]! - west, eastDelta: xs[1]! - east, cuspDelta: xs[1]! - coast, photo, within: withinWidth(error) };
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const rows = beachSections();
  console.log('Metres. Width includes dunes. Edge deltas are positive eastward. Photo is the inferred vegetation-to-water span.');
  console.table(rows.map((row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, typeof v === 'number' ? v.toFixed(2) : v]))));
  const misses = rows.filter((row) => !row.within);
  if (misses.length) {
    console.error(`${misses.length} of ${rows.length} sand sections fall outside the ±5 m width tolerance (#1218 AC2).`);
    if (process.argv.includes('--check')) process.exitCode = 1;
  }
}

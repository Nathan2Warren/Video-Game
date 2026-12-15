/**
 * Ocean Drive's sidewalk café terraces (#1449): reads the placement's inputs out of the committed data (Ocean Drive's
 * one-way centreline and junctions, the hero hotels' records and solids, Overture's places, the street palms, lamps and
 * furniture), runs the shared placement (packages/shared/src/world/miami/ocean-drive-cafes.ts) and writes
 * packages/shared/src/world/miami/ocean-drive-cafes-data.ts (packet-local). ocean-drive-cafes.test.ts re-runs it and
 * fails if the committed file differs.
 *
 *   pnpm miami:od-cafes          rewrite the file
 *   pnpm miami:od-cafes --check  fail unless the committed file is what a run makes
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colourOf, heroColliders, placeFacade, placeFootprint, type FacadeShape, type Feature } from '../../../packages/shared/src/world/miami/deco-facade';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_HERO_RECORDS } from '../../../packages/shared/src/world/miami/hero-data';
import { MIAMI_HEROES } from '../../../packages/shared/src/world/miami/hero-list';
import { MIAMI_HERO_FOOTPRINTS } from '../../../packages/shared/src/world/miami/hero-records/collision';
import { OD_CAFE_BUILDING_STEP, oceanDriveCafes, type OceanDriveCafes, type OdCafeHotel, type OdCafeInput } from '../../../packages/shared/src/world/miami/ocean-drive-cafes';
import { OdLine } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { OCEAN_DRIVE_STREET_INPUT } from '../../../packages/shared/src/world/miami/ocean-drive-street-data';
import { MIAMI_DATA_DIR, readLocal } from './data';

export const OD_CAFES_DATA_FILE = resolve(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/ocean-drive-cafes-data.ts');

/** Overture storefronts that serve at tables (places.json `storefront`). */
export const OD_CAFE_STOREFRONTS: ReadonlySet<string> = new Set(['restaurant', 'cafe', 'bar']);
/** The hero records' ground-floor uses that do. */
export const OD_CAFE_USES: ReadonlySet<string> = new Set(['restaurant', 'cafe', 'bar']);

/** Clearances (m) round what stands in the band: a palm's trunk, a lamp post, a street furniture item. */
const PALM_R = 0.35;
const LAMP_R = 0.5;
const ITEM_R = 0.5;

const hex = (h: string): number => parseInt(h.replace('#', '').slice(0, 6), 16);
const r2 = (v: number): number => Math.round(v * 100) / 100;

export interface OdCafeSource extends OdCafeInput {
  /** The hotels on the run that serve food or drink, whether or not a terrace fitted (tests). */
  readonly serving: readonly string[];
}

export function oceanDriveCafeInput(): OdCafeSource {
  const line = new OdLine(OCEAN_DRIVE_STREET_INPUT.oneWay);
  const L = line.length;
  // The cross streets (west junctions) and their crossings, as the street finish finds them (ocean-drive-street.ts).
  const streets: { name: string; s: number }[] = [];
  const cut: [number, number][] = [[-10, 6], [L - 6, L + 10]];
  for (const j of OCEAN_DRIVE_STREET_INPUT.junctions) {
    const { s } = line.project(j.x, j.z);
    if (s < 4 || s > L - 4) continue;
    const [a, b] = [line.at(Math.max(0, s - 0.5)), line.at(Math.min(L, s + 0.5))];
    const [tx, tz] = [b[0] - a[0], b[1] - a[1]];
    if (j.dx * -tz + j.dz * tx <= 0) continue;
    const half = j.width / 2;
    streets.push({ name: j.name, s });
    cut.push([s - half - 5, s + half + 5]);
    const across = s + (j.across ?? -(half + 2.5));
    cut.push([across - 3, across + 3]);
  }
  streets.sort((p, q) => p.s - q.s);
  if (streets.at(-1)!.s < L - 1) streets.push({ name: '5th Street', s: L });

  // Every hero's solids on the ground (porches, steps, rails, site walls, palms, cars, the building): the building line.
  const building = new Array<number>(Math.ceil(L / OD_CAFE_BUILDING_STEP) + 1).fill(99);
  const obstacles: number[] = [];
  const places = readLocal<{ places: { buildingId: string; storefront: string; floor: string; gameName: string }[] }>('places.json').places;
  const hotels: OdCafeHotel[] = [];
  const serving: string[] = [];
  const local = (x: number, z: number): { s: number; u: number; x: number; z: number } => {
    const p = miamiToLocal(x, z);
    return { ...line.project(p.x, p.z), x: p.x, z: p.z };
  };
  for (const h of MIAMI_HEROES) {
    const record = MIAMI_HERO_RECORDS.find((r) => r.buildingId === h.buildingId) as FacadeShape | undefined;
    const fp = MIAMI_HERO_FOOTPRINTS.find((f) => f.id === h.buildingId);
    if (!record || !fp) continue;
    const foot = placeFootprint(fp);
    const ring = foot.outline.map(([x, z]) => local(x, z));
    const fu = Math.min(...ring.map((p) => p.u));
    const s0 = Math.min(...ring.map((p) => p.s));
    const s1 = Math.max(...ring.map((p) => p.s));
    // On Ocean Drive's west side, along the one-way run.
    if (fu < 2.5 || fu > 30 || s1 <= 0 || s0 >= L) continue;
    const solids = heroColliders(placeFacade(record), foot);
    let entrance: { s: number; u: number } | null = null;
    const coves: number[] = [];
    for (const solid of solids) {
      if (solid.y0 > 2.2) continue;
      const pts = solid.rings[0]!;
      for (let i = 0; i < pts.length; i++) {
        const [ax, az] = pts[i]!;
        const [bx, bz] = pts[(i + 1) % pts.length]!;
        const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.2));
        for (let k = 0; k <= n; k++) {
          const p = local(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
          if (p.u < 2.6 || p.s < 0 || p.s > L) continue;
          const bin = Math.round(p.s / OD_CAFE_BUILDING_STEP);
          building[bin] = Math.min(building[bin]!, r2(p.u));
        }
      }
      const proj = pts.map(([x, z]) => local(x, z));
      if (solid.kind === 'step') {
        const s = proj.reduce((a, p) => a + p.s, 0) / proj.length;
        const u = Math.min(...proj.map((p) => p.u));
        if (!entrance || u < entrance.u) entrance = { s, u };
      }
      // A porch's front: its edge nearest the street, if it faces it (the cove strip under its lip).
      if (solid.kind === 'porch') {
        let best: { i: number; u: number } | null = null;
        for (let i = 0; i < proj.length; i++) {
          const [p, q] = [proj[i]!, proj[(i + 1) % proj.length]!];
          const u = (p.u + q.u) / 2;
          if (Math.abs(q.s - p.s) > 1.5 && Math.abs(q.u - p.u) < 0.6 && (!best || u < best.u)) best = { i, u };
        }
        if (best && best.u < fu - 0.5) {
          // (Just proud of the porch's face, toward the street.)
          const [p, q] = [proj[best.i]!, proj[(best.i + 1) % proj.length]!].map((e) => line.at(e.s, e.u - 0.06));
          coves.push(r2(p![0]), r2(p![1]), r2(q![0]), r2(q![1]), r2(solid.y1));
        }
      }
    }
    // (Placed: the record's site items are in its own frame, placeFacade moves them into the world as it does the solids.)
    for (const it of placeFacade(record).site ?? []) {
      if (it.type !== 'umbrella') continue;
      const p = miamiToLocal(it.x, it.z);
      obstacles.push(r2(p.x), r2(p.z), r2(it.r ?? 1.3));
    }
    const use = record.groundUse;
    const served = places.filter((p) => p.buildingId === h.buildingId && p.floor === 'ground' && OD_CAFE_STOREFRONTS.has(p.storefront));
    const overture = served.length > 0;
    if (!(use && OD_CAFE_USES.has(use)) && !overture) continue;
    serving.push(h.key);
    // The umbrellas in the porch's own umbrella colour, else the awning's; the seats in the accent.
    const porch = record.faces?.flatMap((f) => f.features ?? []).find((f): f is Extract<Feature, { type: 'porch' }> => f.type === 'porch' && !!f.umbrella);
    hotels.push({
      hotel: h.key,
      // A generic frontage record's name is the street's: there the board names Overture's restaurant inside.
      name: record.gameName === 'Ocean Drive' && served.length ? served[0]!.gameName : record.gameName,
      s0: r2(Math.max(0, s0)),
      s1: r2(Math.min(L, s1)),
      entrance: r2(entrance ? entrance.s : (s0 + s1) / 2),
      umbrella: hex(colourOf(record, porch?.umbrella, 'awning')),
      seat: hex(colourOf(record, 'accent', 'trim')),
      coves,
    });
  }
  hotels.sort((a, b) => a.s0 - b.s0);

  // The band's own street furniture: palms, lamps and any item standing in it.
  const near = (x: number, z: number): boolean => {
    const p = line.project(x, z);
    return p.s > 0 && p.s < L && p.u > 1.5 && p.u < 9;
  };
  for (const r of readLocal<{ trees: number[][] }>('street-trees.json').trees) if (near(r[0]!, r[1]!)) obstacles.push(r[0]!, r[1]!, PALM_R);
  for (const r of readLocal<{ lamps: number[][] }>('street-lights.json').lamps) if (near(r[0]!, r[1]!)) obstacles.push(r[0]!, r[1]!, LAMP_R);
  for (const r of readLocal<{ items: number[][] }>('street-furniture-poses.json').items) if (near(r[0]!, r[1]!)) obstacles.push(r[0]!, r[1]!, ITEM_R);
  return { line: OCEAN_DRIVE_STREET_INPUT.oneWay, streets, hotels, building, obstacles, cut, cycleEnd: OCEAN_DRIVE_STREET_INPUT.cycle[1], serving };
}

export function formatOceanDriveCafes(c: OceanDriveCafes): string {
  const rows = (a: readonly number[], n: number): string => {
    const out: string[] = [];
    for (let i = 0; i < a.length; i += n) out.push(`    ${a.slice(i, i + n).join(', ')},`);
    return out.join('\n');
  };
  const hx = (v: number): string => `0x${v.toString(16).padStart(6, '0')}`;
  return `// Generated by tools/miami/src/ocean-drive-cafes.ts (pnpm miami:od-cafes) from ocean-drive-street-data.ts, the hero
// records, assets/miami/places.json, street-trees.json, street-lights.json and street-furniture-poses.json.
// Packet-local metres. Don't edit by hand.
import type { OceanDriveCafes } from './ocean-drive-cafes';

// prettier-ignore
export const OCEAN_DRIVE_CAFES: OceanDriveCafes = {
  terraces: [
${c.terraces.map((t) => `    { hotel: '${t.hotel}', name: '${t.name.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}', block: '${t.block}', umbrella: ${hx(t.umbrella)}, seat: ${hx(t.seat)} },`).join('\n')}
  ],
  // x, z, yaw, chairs, terrace
  tables: [
${rows(c.tables, 5)}
  ],
  // the tight sidewalks' two-tops in a row along the kerb, by table
  kerbside: [${c.kerbside.join(', ')}],
  // x, z, yaw, terrace
  stands: [
${rows(c.stands, 4)}
  ],
  boards: [
${rows(c.boards, 4)}
  ],
  // x0, z0, x1, z1, height
  coves: [
${rows(c.coves, 5)}
  ],
};
`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const input = oceanDriveCafeInput();
  const c = oceanDriveCafes(input);
  const text = formatOceanDriveCafes(c);
  if (process.argv.includes('--check')) {
    if (readFileSync(OD_CAFES_DATA_FILE, 'utf8') !== text) {
      console.error('ocean-drive-cafes-data.ts is stale: run pnpm miami:od-cafes');
      process.exit(1);
    }
    console.log('ocean-drive-cafes-data.ts is up to date');
  } else {
    writeFileSync(OD_CAFES_DATA_FILE, text);
    const per = new Map<string, number>();
    for (let i = 0; i < c.tables.length; i += 5) {
      const t = c.terraces[c.tables[i + 4]!]!;
      per.set(t.hotel, (per.get(t.hotel) ?? 0) + 1);
    }
    console.log(`wrote ${c.terraces.length} terraces of ${input.serving.length} serving hotels, ${c.tables.length / 5} tables (${c.kerbside.length} kerbside), ${c.coves.length / 5} coves`);
    for (const t of c.terraces) console.log(`  ${t.block}\t${t.hotel}\t${t.name}\t${per.get(t.hotel)}`);
    console.log('  none:', input.serving.filter((k) => !c.terraces.some((t) => t.hotel === k)).join(' '));
  }
}

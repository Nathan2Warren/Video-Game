/**
 * Ocean Drive's street finish (#1451 criterion 4): the shipped inputs are what the generator makes, and the layout
 * keeps the city's 2025 cross-section block by block, 5th Street to 15th Street: kerb parking on the west clear of the
 * cross streets and crossings, the green cycle lane on the park side, a crosswalk at every junction, and the park side's
 * palms, lamps, benches and bins out of the traffic and cycle lanes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { miamiToLocal, miamiToWorld } from '../../../packages/shared/src/world/miami/frame';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { decodeBlockout } from '../../../packages/shared/src/world/miami/blockout';
import { MIAMI_BLOCKOUT_DATA } from '../../../packages/shared/src/world/miami/blockout-data';
import { heroKeepOut } from '../../../packages/shared/src/world/miami/hero-solids';
import { bikeSymbol, OCEAN_DRIVE_SECTION, OD_GREEN, OD_WHITE, OdLine, oceanDriveKerbOffset, oceanDriveParkLandings, oceanDriveStreet, oceanDriveWestClearance, oceanDriveWestKerbAt, odSpans } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { OCEAN_DRIVE_STREET_INPUT } from '../../../packages/shared/src/world/miami/ocean-drive-street-data';
import { furnitureRect, MIAMI_FURNITURE_KINDS, MIAMI_FURNITURE_LANDING_CLEAR, MIAMI_FURNITURE_SPACING, MIAMI_FURNITURE_SPECS, rectDistance, rectsOverlap, segDistance } from '../../../packages/shared/src/world/miami/street-furniture';
import { Footprints, MIAMI_LAMP_SPECS, MIAMI_LAMP_TYPES } from '../../../packages/shared/src/world/miami/street-lights';
import { MIAMI_TRUNK_RADIUS } from '../../../packages/shared/src/world/miami/street-trees';
import { formatOceanDriveStreet, OD_STREET_DATA_FILE, oceanDriveStreetInput } from './ocean-drive-street';
import { readLocal } from './data';
import type { StreetFurniturePosesDoc } from './street-furniture';
import type { StreetLightsDoc } from './street-lights';
import type { StreetTreesDoc } from './street-trees';

const input = oceanDriveStreetInput();
const layout = oceanDriveStreet(input);
const line = new OdLine(input.oneWay);
const S = OCEAN_DRIVE_SECTION;
/** A paint record's quad (its 4 points) as (s, u) along the one-way line. */
const paintSU = (i: number): { s: number; u: number }[] => [2, 4, 6, 8].map((k) => line.project(layout.paint[i + k]!, layout.paint[i + k + 1]!));
const world = ([x, z]: readonly [number, number]): [number, number] => {
  const w = miamiToWorld(x, z);
  return [w.x, w.z];
};
const inQuad = (q: readonly number[], at: number, x: number, z: number): boolean => {
  let sign = 0;
  for (let k = 0; k < 4; k++) {
    const [ax, az, bx, bz] = [q[at + k * 2]!, q[at + k * 2 + 1]!, q[at + ((k + 1) % 4) * 2]!, q[at + ((k + 1) % 4) * 2 + 1]!];
    const c = Math.sign((bx - ax) * (z - az) - (bz - az) * (x - ax));
    if (c === 0) continue;
    if (sign && c !== sign) return false;
    sign = c;
  }
  return true;
};
const westJoins = input.junctions.map((j) => ({ j, s: line.project(j.x, j.z).s })).filter(({ j, s }) => s < line.length - 4 && j.dx < 0);

describe('Ocean Drive street finish (#1451)', () => {
  it('ships the inputs the generator makes', () => {
    expect(readFileSync(OD_STREET_DATA_FILE, 'utf8')).toBe(formatOceanDriveStreet(input));
    expect(OCEAN_DRIVE_STREET_INPUT.oneWay.length).toBe(input.oneWay.length);
  });

  it('runs the cycle lane the length of the one-way blocks', () => {
    const oneWay = OCEAN_DRIVE_BLOCKS.filter((b) => b.carAccess === 'southbound');
    expect(oneWay.length).toBe(10);
    expect(input.cycle[0]).toBeLessThan(5);
    // To just short of 6th Street's corner (the block south of it bends into 5th Street).
    expect(input.cycle[1]).toBeGreaterThan(line.project(21.91, -100.64).s + 30);
    expect(westJoins.map((k) => k.j.name)).toEqual(['14th Place', '14th Street', '13th Street', '12th Street', '11th Street', '10th Street', '9th Street', '8th Street', '7th Street', '6th Street']);
  });

  it('marks kerb parking in every one-way block, clear of each cross street and crossing by 6 m', () => {
    const at = [] as number[];
    for (let i = 0; i < layout.bays.length; i += 3) at.push(line.project(layout.bays[i]!, layout.bays[i + 1]!).s);
    // Every block from 6th Street north has bays (between its two cross streets).
    const stations = westJoins.map((k) => k.s);
    for (let b = 0; b + 1 < stations.length; b++) expect(at.some((s) => s > stations[b]! && s < stations[b + 1]!), `block ${b}`).toBe(true);
    for (const s of at) {
      for (const { j, s: sj } of westJoins) expect(Math.abs(s - sj)).toBeGreaterThan(j.width / 2 + S.parkingClear + S.bay / 2 - 0.01);
      // On the west, between the lane line and the kerb.
      const u = line.project(layout.bays[at.indexOf(s) * 3]!, layout.bays[at.indexOf(s) * 3 + 1]!).u;
      expect(u).toBeGreaterThan(S.parkingLine);
      expect(u).toBeLessThan(S.westKerb);
    }
    expect(at.length).toBeGreaterThan(80);
  });

  it('paints the cycle lane green on the park side and puts a bike symbol each way every 50 m', () => {
    let green = 0;
    for (let i = 0; i < layout.paint.length; i += 10) {
      if (layout.paint[i] !== OD_GREEN) continue;
      for (let k = 2; k < 10; k += 2) {
        const { u } = line.project(layout.paint[i + k]!, layout.paint[i + k + 1]!);
        expect(u).toBeGreaterThan(S.eastKerb - 0.01);
        expect(u).toBeLessThan(S.islandEast + 0.01);
      }
      green++;
    }
    expect(green).toBeGreaterThan(5);
    const n = layout.symbols.length / 3;
    expect(n).toBeGreaterThan(((input.cycle[1] - input.cycle[0]) / S.symbolEvery) * 2 * 0.7);
    expect(S.islandEast - S.eastKerb).toBeGreaterThanOrEqual(1.5);
  });

  it('paints a crosswalk across Ocean Drive and across the mouth of every cross street, and stops traffic toward it', () => {
    // One across Ocean Drive and one across the mouth per west junction.
    expect(layout.crossings.length / 2).toBe(westJoins.length * 2);
    const toward = westJoins.filter(({ j }) => j.approach !== 'none').length;
    expect(layout.stops.length / 2).toBe(toward);
  });

  it('keeps furniture clear of the ten painted crossings all the way onto the Lummus sidewalk (#1446)', () => {
    const items = readLocal<StreetFurniturePosesDoc>('street-furniture-poses.json').items;
    const blocked: string[] = [];
    const landings = oceanDriveParkLandings();
    expect(landings).toHaveLength(10);
    for (const [wx, wz] of landings) {
      const { x: a, z: b } = miamiToLocal(wx, wz);
      for (const [x, z, yaw, id] of items) {
        if (Math.hypot(x - a, z - b) > 10) continue;
        const kind = MIAMI_FURNITURE_KINDS[id]!;
        const { halfX, halfZ } = MIAMI_FURNITURE_SPECS[kind];
        const d = rectDistance(furnitureRect(x, z, yaw, halfX, halfZ), a, b);
        // Poses are rounded to the nearest centimetre.
        if (d < MIAMI_FURNITURE_LANDING_CLEAR - 0.01) blocked.push(`${kind} at ${x}, ${z} leaves ${d.toFixed(2)} m`);
      }
    }
    expect(blocked).toEqual([]);
  });

  it('follows the mapped 14th Place crossing through the separator and the two-way cycle lane', () => {
    const streets = readLocal<{ items: { osm: string; points: [number, number][] }[] }>('streets.json').items;
    const way = streets.find(w => w.osm === 'w1044493567')!.points;
    const [ax, az] = way[0]!, [bx, bz] = way.at(-1)!;
    const gap = (x: number, z: number) => segDistance(x, z, ax, az, bx, bz);
    // The bars stay parallel to traffic, but their centres should follow the diagonal all the way across.
    const bars = [];
    for (let i = 0; i < layout.paint.length; i += 10) {
      if (layout.paint[i] !== OD_WHITE || layout.paint[i + 1] !== 2) continue;
      const x = (layout.paint[i + 2]! + layout.paint[i + 6]!) / 2;
      const z = (layout.paint[i + 3]! + layout.paint[i + 7]!) / 2;
      if (line.project(x, z).s < 14 && gap(x, z) < 0.1) bars.push(line.project(x, z).u);
    }
    expect(bars).toHaveLength(9);
    expect(Math.max(...bars) + 0.3).toBeGreaterThan(S.westKerb - 0.6);
    expect(Math.min(...bars) - 0.3).toBeLessThan(S.eastKerb + 0.6);
    for (let i = 0; i < layout.islands.length; i += 2) {
      expect(gap(layout.islands[i]!, layout.islands[i + 1]!)).toBeGreaterThan(1.5);
    }
    for (let i = 0; i < layout.bays.length; i += 3) {
      expect(gap(layout.bays[i]!, layout.bays[i + 1]!)).toBeGreaterThan(S.parkingClear + S.bay / 2);
    }
  });

  it('leaves the separator open at every crossing', () => {
    for (let i = 0; i < layout.crossings.length; i += 2) {
      const { s, u } = line.project(layout.crossings[i]!, layout.crossings[i + 1]!);
      if (u > S.westKerb) continue;
      for (let k = 0; k < layout.islands.length; k += 8) {
        const [a, b] = [line.project(layout.islands[k]!, layout.islands[k + 1]!).s, line.project(layout.islands[k + 2]!, layout.islands[k + 3]!).s];
        expect(s > Math.min(a, b) && s < Math.max(a, b)).toBe(false);
      }
    }
  });

  it('keeps the park side palms and lamps on the separator, and its benches and bins past the cycle lane', () => {
    const [c0, c1] = input.cycle;
    const onRun = (x: number, z: number): { s: number; u: number } | null => {
      const p = line.project(x, z);
      return p.s > c0 + 10 && p.s < c1 - 10 && p.u < 0 && p.u > -14 ? p : null;
    };
    const trees = readLocal<{ trees: number[][] }>('street-trees.json').trees;
    const lamps = readLocal<{ lamps: number[][] }>('street-lights.json').lamps;
    for (const r of [...trees, ...lamps]) {
      const p = onRun(r[0]!, r[1]!);
      if (!p || p.u < S.eastKerb - 0.3) continue;
      expect(p.u, `at ${r[0]}, ${r[1]}`).toBeGreaterThan(S.islandEast);
      expect(p.u, `at ${r[0]}, ${r[1]}`).toBeLessThan(S.laneLeft);
    }
    const bench = MIAMI_FURNITURE_KINDS.indexOf('bench');
    const bin = MIAMI_FURNITURE_KINDS.indexOf('bin');
    const items = readLocal<{ items: number[][] }>('street-furniture-poses.json').items;
    let parkSide = 0;
    for (const r of items) {
      if (r[3] !== bench && r[3] !== bin) continue;
      const p = onRun(r[0]!, r[1]!);
      if (!p) continue;
      expect(p.u, `furniture at ${r[0]}, ${r[1]}`).toBeLessThan(S.eastKerb);
      parkSide++;
    }
    expect(parkSide).toBeGreaterThan(30);
  });

  it('keeps the full cycle lane clear of furniture footprints, posts and trunks through both ends', () => {
    // The same quads as the green paint, extended to include both edge lines. Projecting the
    // centre alone misses overhangs and clamps items beyond the lane to its first or last point.
    const lane = line.band(...input.cycle, S.eastKerb, S.islandEast);
    const items = readLocal<StreetFurniturePosesDoc>('street-furniture-poses.json').items;
    const lamps = readLocal<StreetLightsDoc>('street-lights.json').lamps;
    const trees = readLocal<StreetTreesDoc>('street-trees.json').trees;
    const conflicts = new Set<string>();
    for (let i = 0; i < lane.length; i += 8) {
      const edges = [0, 2, 4, 6].map(k => {
        const ax = lane[i + k]!, az = lane[i + k + 1]!;
        const bx = lane[i + (k + 2) % 8]!, bz = lane[i + (k + 3) % 8]!;
        const edge = furnitureRect((ax + bx) / 2, (az + bz) / 2, Math.atan2(az - bz, bx - ax), Math.hypot(bx - ax, bz - az) / 2, 0);
        return { ax, az, bx, bz, edge };
      });
      const west = Math.min(...edges.map(e => e.ax)), east = Math.max(...edges.map(e => e.ax));
      const north = Math.min(...edges.map(e => e.az)), south = Math.max(...edges.map(e => e.az));
      const near = (x: number, z: number, r: number) => x + r >= west && x - r <= east && z + r >= north && z - r <= south;
      for (const [x, z, yaw, id] of items) {
        const kind = MIAMI_FURNITURE_KINDS[id]!;
        const { halfX, halfZ } = MIAMI_FURNITURE_SPECS[kind];
        if (!near(x, z, halfX + halfZ)) continue;
        const item = furnitureRect(x, z, yaw, halfX, halfZ);
        if (inQuad(lane, i, x, z) || edges.some(e => rectsOverlap(item, e.edge))) conflicts.add(`${kind} at ${x},${z}`);
      }
      const overlaps = (x: number, z: number, r: number) => r > 0 && near(x, z, r) &&
        (inQuad(lane, i, x, z) || edges.some(e => segDistance(x, z, e.ax, e.az, e.bx, e.bz) < r));
      for (const [x, z, , type] of lamps) {
        if (overlaps(x, z, MIAMI_LAMP_SPECS[MIAMI_LAMP_TYPES[type]!].radius)) conflicts.add(`lamp at ${x},${z}`);
      }
      for (const [x, z, , , , , , , solid] of trees) {
        if (solid && overlaps(x, z, MIAMI_TRUNK_RADIUS)) conflicts.add(`trunk at ${x},${z}`);
      }
    }
    expect([...conflicts]).toEqual([]);
  });

  it('retains hydrants at 10th Street and the adjoining Lummus service entrance', () => {
    const items = readLocal<StreetFurniturePosesDoc>('street-furniture-poses.json').items;
    const hydrants = items.filter(row => MIAMI_FURNITURE_KINDS[row[3]] === 'hydrant');
    for (const name of ['10th Street', 'service']) {
      const j = input.junctions.find(j => j.name === name)!;
      expect(hydrants.some(([x, z]) => Math.hypot(x - j.x, z - j.z) <= MIAMI_FURNITURE_SPACING.hydrantJunction), name).toBe(true);
    }
  });

  it('lays the roadway at its real width: kerb parking and one wide lane west of the separator', () => {
    expect(S.westKerb).toBeCloseTo(4.9);
    expect(S.westKerb - S.parkingLine).toBeCloseTo(2.4);
    expect(S.parkingLine - S.laneLeft).toBeCloseTo(5.3);
    // Kerb to kerb about 37 ft (11.3 m), the pre-2020 roadway; the east side is as #1451 painted it.
    expect(S.westKerb - S.eastKerb).toBeCloseTo(11.3);
    expect([S.laneLeft, S.islandEast, S.eastKerb]).toEqual([-2.8, -3.9, -6.4]);
  });

  it('lays asphalt kerb to kerb along the cycle lane\'s run, out to the west kerb, and tapers it back at both ends', () => {
    const [, c1] = input.cycle;
    const covered = (x: number, z: number): boolean => {
      for (let i = 0; i < layout.asphalt.length; i += 8) if (inQuad(layout.asphalt, i, x, z)) return true;
      return false;
    };
    // Kerb to kerb: the mapped road too, so no ground paving poking through its ribbon shows in the lane (11th Street).
    for (let s = 1; s < c1 - 1; s += 3.7) for (const u of [S.eastKerb + 0.05, -S.mappedHalf, 0, 1.0, S.mappedHalf + 0.05, 3.7, S.westKerb - 0.05]) expect(covered(...line.at(s, u)), `s ${s} u ${u}`).toBe(true);
    // Nothing past the kerb: every vertex on the one-way run is between the two kerbs.
    for (let i = 0; i < layout.asphalt.length; i += 2) {
      const { s, u } = line.project(layout.asphalt[i]!, layout.asphalt[i + 1]!);
      if (s < 0.5 || s > line.length - 0.5) continue;
      expect(u).toBeGreaterThan(S.eastKerb - 0.01);
      expect(u).toBeLessThan(oceanDriveWestKerbAt(s, c1) + 0.02);
    }
    // South of the run the kerb comes back to the mapped edge, which then holds to 5th Street.
    expect(oceanDriveWestKerbAt(c1 + S.westTaper, c1)).toBeCloseTo(S.mappedHalf);
    expect(covered(...line.at(c1 + S.westTaper / 2, S.mappedHalf + 0.1))).toBe(true);
    expect(covered(...line.at(c1 + S.westTaper + 5, S.mappedHalf + 0.1))).toBe(false);
    // North of 14th Place, the taper into the two-way block's edge: half way along, past its mapped half width.
    const two = new OdLine(input.twoWay);
    const half = input.twoWayWidth / 2;
    const mid = [two.at(S.westTaper / 4, half + 0.2), two.at(S.westTaper / 4, -half - 0.2)].find(([x, z]) => line.project(x, z).u > 0)!;
    expect(covered(mid[0]!, mid[1]!)).toBe(true);
  });

  it('marks the parking with T ticks inside it and leaves the lane unpainted, with no line left at the old edge', () => {
    const [, c1] = input.cycle;
    let ticks = 0;
    for (let i = 0; i < layout.paint.length; i += 10) {
      if (layout.paint[i] !== OD_WHITE) continue;
      const q = paintSU(i);
      if (q.some((p) => p.s < 1 || p.s > c1 - 1)) continue;
      const us = q.map((p) => p.u);
      const [lo, hi] = [Math.min(...us), Math.max(...us)];
      // A T's stem: across the bay's end, from the parking line into the bay.
      if (lo > S.parkingLine && hi < S.westKerb && hi - lo > 0.5) ticks++;
      // Regression: a hatched door buffer read as a ladder down the lane. Inside the lane only crosswalk bars (square to
      // the road) are painted, never a diagonal.
      if (lo > S.laneLeft && hi < S.parkingLine + 0.01) {
        const slanted = q.some((p, k) => {
          const n = q[(k + 1) % q.length]!;
          return Math.abs(n.s - p.s) > 0.05 && Math.abs(n.u - p.u) > 0.05;
        });
        expect(slanted, `diagonal lane paint at s ${q[0]!.s.toFixed(1)}`).toBe(false);
      }
      // Nothing along the old 5 m road's edge (+2.3 to +2.4 m) but the parking edge line's own width.
      expect(lo > 2.15 && hi < 2.45 && hi - lo < 0.2, `paint at s ${q[0]!.s.toFixed(1)}`).toBe(false);
    }
    expect(ticks).toBeGreaterThan(80);
    // Every bay's centre is in the parking lane.
    for (let i = 0; i < layout.bays.length; i += 3) expect(line.project(layout.bays[i]!, layout.bays[i + 1]!).u).toBeCloseTo((S.parkingLine + S.westKerb) / 2, 1);
  });

  it('runs the crosswalks across Ocean Drive kerb to kerb and the cross streets\' past the west kerb', () => {
    const [, c1] = input.cycle;
    for (let i = 0; i < layout.crossings.length; i += 2) {
      const { s, u } = line.project(layout.crossings[i]!, layout.crossings[i + 1]!);
      // A cross street's crossing stands past the widened kerb.
      if (u > 3) expect(u).toBeGreaterThan(oceanDriveWestKerbAt(s, c1) + 1.5);
    }
    // The bars across Ocean Drive: 3 m along it, 0.6 m across.
    let reach = 0;
    for (let i = 0; i < layout.paint.length; i += 10) {
      if (layout.paint[i] !== OD_WHITE || layout.paint[i + 1] !== 2) continue;
      const q = paintSU(i);
      const [ss, us] = [q.map((p) => p.s), q.map((p) => p.u)];
      if (Math.max(...ss) > c1 || Math.abs(Math.max(...ss) - Math.min(...ss) - 3) > 0.1 || Math.max(...us) - Math.min(...us) > 0.7) continue;
      reach = Math.max(reach, ...us);
    }
    // (Whole bars, centred: the last stops at most a bar and its gap short of the kerb.)
    expect(reach).toBeGreaterThan(S.westKerb - 0.7);
    expect(reach).toBeLessThan(S.westKerb + 4);
  });

  it('answers the placements\' kerb and roadway questions (world metres) on the hotel side only', () => {
    const [x, z] = world(line.at(300, 0));
    const [wx, wz] = world(line.at(300, 1));
    const [ex, ez] = world(line.at(300, -1));
    const block = OCEAN_DRIVE_BLOCKS.find((b) => b.carAccess === 'southbound')!.streetId;
    expect(oceanDriveKerbOffset(block, x, z, wx - x, wz - z)).toBeCloseTo(S.westKerb);
    expect(oceanDriveKerbOffset(block, x, z, ex - x, ez - z)).toBeNull();
    expect(oceanDriveKerbOffset(OCEAN_DRIVE_BLOCKS.at(-1)!.streetId, x, z, wx - x, wz - z)).toBeNull();
    expect(oceanDriveWestClearance(...world(line.at(300, 3.7)))).toBeLessThan(0);
    expect(oceanDriveWestClearance(...world(line.at(300, 6)))).toBeCloseTo(6 - S.westKerb);
    expect(oceanDriveWestClearance(...world(line.at(300, -3.3)))).toBe(Infinity);
    expect(oceanDriveWestClearance(...line.at(300, 3.7))).toBe(Infinity);
  });

  // Regression (the road widening): the hotel side's palms, lamps and furniture moved out with the kerb.
  it('stands no hotel-side palm, lamp or street furniture in the widened roadway or in a building or hero\'s site', () => {
    const [, c1] = input.cycle;
    const footprints = new Footprints(decodeBlockout(MIAMI_BLOCKOUT_DATA));
    const hero = heroKeepOut(undefined, 0);
    const bad: string[] = [];
    let near = 0;
    const check = (what: string, x: number, z: number, onBuilding: boolean): void => {
      const { s, u } = line.project(x, z);
      if (s <= 0.5 || s >= line.length - 0.5 || u <= 0 || u > 14) return;
      if (u < oceanDriveWestKerbAt(s, c1) + 0.4) bad.push(`${what} in the roadway at s ${s.toFixed(1)} u ${u.toFixed(2)}`);
      if (onBuilding && (footprints.inside(...world([x, z])) || hero(...world([x, z])))) bad.push(`${what} on a building at s ${s.toFixed(1)} u ${u.toFixed(2)}`);
      if (u < 8) near++;
    };
    const trees = readLocal<{ meta: { columns: string[]; sources_enum: string[] }; trees: number[][] }>('street-trees.json');
    const source = trees.meta.columns.indexOf('source');
    const street = trees.meta.sources_enum.indexOf('street');
    for (const r of trees.trees) if (r[source] === street) check('street tree', r[0]!, r[1]!, true);
    const lamps = readLocal<{ meta: { columns: string[] }; lamps: number[][] }>('street-lights.json');
    const mapped = lamps.meta.columns.indexOf('mapped');
    const type = lamps.meta.columns.indexOf('type');
    for (const r of lamps.lamps) if (r[mapped] !== 1 && r[type] === 0) check('lamp', r[0]!, r[1]!, true);
    for (const r of readLocal<{ items: number[][] }>('street-furniture-poses.json').items) check(MIAMI_FURNITURE_KINDS[r[3]!]!, r[0]!, r[1]!, true);
    expect(bad).toEqual([]);
    // (It saw the hotel side's palms and lanterns: a few per block.)
    expect(near).toBeGreaterThan(100);
  });

  it('cuts spans', () => {
    expect(odSpans(0, 10, [[2, 3], [5, 12]])).toEqual([[0, 2], [3, 5]]);
  });

  it('is packet-local', () => {
    // (The frame's origin is Ocean Drive and 5th Street.)
    const w = miamiToLocal(4500, -8188);
    expect(Math.hypot(input.oneWay.at(-1)![0], input.oneWay.at(-1)![1])).toBeLessThan(40);
    expect(Number.isFinite(w.x)).toBe(true);
  });
});

describe('bike lane symbol', () => {
  it('draws round wheels: 28-sided rings, not the old 10-sided octagons', () => {
    // 2 wheel rings (28) + head (16) + 5 bars + arrow shaft and head = 79 quads; the octagon version had 33.
    const quads = bikeSymbol();
    expect(quads.length).toBe(79);
    // Every quad is a 4-point polygon in the symbol's frame, and the wheels stay inside the 0.7 m wide stencil.
    for (const q of quads) expect(q).toHaveLength(8);
    expect(Math.max(...quads.flatMap((q) => [q[0]!, q[2]!, q[4]!, q[6]!].map(Math.abs)))).toBeLessThan(0.4);
  });
});

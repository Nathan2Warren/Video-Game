/**
 * Ocean Drive's street finish (#1451 criterion 4): the shipped inputs are what the generator makes, and the layout
 * keeps the city's 2025 cross-section block by block, 5th Street to 15th Street: kerb parking on the west clear of the
 * cross streets and crossings, the green cycle lane on the park side, a crosswalk at every junction, and the park side's
 * palms, lamps, benches and bins out of the traffic and cycle lanes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { OCEAN_DRIVE_BLOCKS } from '../../../packages/shared/src/world/miami/ocean-drive';
import { OCEAN_DRIVE_SECTION, OD_GREEN, OdLine, oceanDriveStreet, odSpans } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { OCEAN_DRIVE_STREET_INPUT } from '../../../packages/shared/src/world/miami/ocean-drive-street-data';
import { MIAMI_FURNITURE_KINDS } from '../../../packages/shared/src/world/miami/street-furniture';
import { formatOceanDriveStreet, OD_STREET_DATA_FILE, oceanDriveStreetInput } from './ocean-drive-street';
import { readLocal } from './data';

const input = oceanDriveStreetInput();
const layout = oceanDriveStreet(input);
const line = new OdLine(input.oneWay);
const S = OCEAN_DRIVE_SECTION;
const westJoins = input.junctions.map((j) => ({ j, s: line.project(j.x, j.z).s })).filter(({ j, s }) => s > 4 && s < line.length - 4 && j.dx < 0);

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
    expect(westJoins.map((k) => k.j.name)).toEqual(['14th Street', '13th Street', '12th Street', '11th Street', '10th Street', '9th Street', '8th Street', '7th Street', '6th Street']);
  });

  it('marks kerb parking in every one-way block, clear of each cross street and crossing by 6 m', () => {
    const at = [] as number[];
    for (let i = 0; i < layout.bays.length; i += 3) at.push(line.project(layout.bays[i]!, layout.bays[i + 1]!).s);
    // Every block from 6th Street north has bays (between its two cross streets).
    const stations = [0, ...westJoins.map((k) => k.s)];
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

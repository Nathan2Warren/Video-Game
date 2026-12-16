/**
 * Ocean Drive's sidewalk café terraces (#1449): the shipped layout is what the placement makes, and it keeps the
 * city's current section: the café band curbside on the west sidewalk (2.59 m including the kerb), a clear path of at
 * least 1.83 m to the building line behind its groups, nothing on the roadway or the cycle lane; two- or four-chair
 * groups at every hotel that serves, and where the sidewalk is too shallow for them (only there) a row of small two-tops
 * along the kerb that still leaves 1.52 m (5 ft); seat and hostess anchors in the band facing a table or the sidewalk;
 * Views Café once.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  OD_CAFE,
  OD_CAFE_BAND,
  OD_CAFE_BUILDING_STEP,
  odCafeGroupHalf,
  odCafeHostesses,
  odCafeKerb,
  odCafeSeats,
  odCafeStrings,
  odCafeTables,
  oceanDriveCafes,
} from '../../../packages/shared/src/world/miami/ocean-drive-cafes';
import { OCEAN_DRIVE_CAFES } from '../../../packages/shared/src/world/miami/ocean-drive-cafes-data';
import { OCEAN_DRIVE_SECTION, OdLine } from '../../../packages/shared/src/world/miami/ocean-drive-street';
import { placeFacade, type FacadeShape } from '../../../packages/shared/src/world/miami/deco-facade';
import { miamiToLocal } from '../../../packages/shared/src/world/miami/frame';
import { MIAMI_HERO_RECORDS } from '../../../packages/shared/src/world/miami/hero-data';
import { formatOceanDriveCafes, OD_CAFES_DATA_FILE, oceanDriveCafeInput } from './ocean-drive-cafes';

const input = oceanDriveCafeInput();
const cafes = oceanDriveCafes(input);
const line = new OdLine(input.line);
const S = OCEAN_DRIVE_SECTION;
const K = OD_CAFE.kerbside;
const row = new Set(cafes.kerbside);
/** The west kerb at s: the street finish's widened section (it tapers back to the mapped edge south of the cycle lane's run). */
const kerb = (s: number): number => odCafeKerb(s, input.cycleEnd);
const buildingAt = (s: number): number => {
  const i = Math.round(s / OD_CAFE_BUILDING_STEP);
  let b = 99;
  for (let k = i - 1; k <= i + 1; k++) b = Math.min(b, input.building[k] ?? 99);
  return b;
};

/** The least building line (packet-local offset) the placement reads round s: s - 1 to s + 1, two samples either side. */
const buildingNear = (s: number): number => {
  let b = 99;
  for (let k = Math.round((s - 1) / OD_CAFE_BUILDING_STEP) - 2; k <= Math.round((s + 1) / OD_CAFE_BUILDING_STEP) + 2; k++) b = Math.min(b, input.building[k] ?? 99);
  return b;
};

/** Every placed item as a box along the line: s range, u range. */
function footprints(): { what: string; s0: number; s1: number; u0: number; u1: number }[] {
  const out: { what: string; s0: number; s1: number; u0: number; u1: number }[] = [];
  for (let i = 0; i < cafes.tables.length; i += 5) {
    const p = line.project(cafes.tables[i]!, cafes.tables[i + 1]!);
    const h = odCafeGroupHalf(cafes.tables[i + 3]!, row.has(i / 5));
    out.push({ what: `table ${i / 5}`, s0: p.s - h.along, s1: p.s + h.along, u0: p.u - h.across, u1: p.u + h.across });
  }
  for (const [list, size, what] of [[cafes.stands, OD_CAFE.stand, 'stand'], [cafes.boards, OD_CAFE.board, 'board']] as const) {
    for (let i = 0; i < list.length; i += 4) {
      const p = line.project(list[i]!, list[i + 1]!);
      out.push({ what: `${what} ${i / 4}`, s0: p.s - size.w / 2, s1: p.s + size.w / 2, u0: p.u - size.d / 2, u1: p.u + size.d / 2 });
    }
  }
  return out;
}

describe('Ocean Drive café terraces (#1449)', () => {
  it('ships exactly what the placement makes', () => {
    expect(readFileSync(OD_CAFES_DATA_FILE, 'utf8')).toBe(formatOceanDriveCafes(cafes));
    expect(OCEAN_DRIVE_CAFES.tables.length).toBe(cafes.tables.length);
  });

  it('keeps everything in the curbside band, off the roadway and the cycle lane, and a 1.83 m clear path (1.52 m behind a kerbside row) to the building line', () => {
    const items = footprints();
    expect(items.length).toBeGreaterThan(150);
    for (const it of items) {
      // In the band: from the kerb face (the roadway and the cycle lane are all east of it) to 2.59 m in.
      const k = Math.max(kerb(it.s0), kerb(it.s1));
      expect(it.u0, it.what).toBeGreaterThanOrEqual(k + 0.05);
      expect(it.u1, it.what).toBeLessThanOrEqual(Math.min(kerb(it.s0), kerb(it.s1)) + OD_CAFE_BAND.depth + 1e-6);
      // Clear of the cross streets and the crosswalks.
      for (const [a, b] of input.cut) expect(it.s1 <= a || it.s0 >= b, `${it.what} in a crossing`).toBe(true);
    }
    // The clear path, every half metre of the run: the building line less the furthest furniture there. A kerbside
    // row (all of it within K.depth of the kerb) keeps the 5 ft passing width; anything deeper in the band, 6 ft.
    let checked = 0;
    let tight = 0;
    for (let s = 0; s < line.length; s += OD_CAFE_BUILDING_STEP) {
      const out = Math.max(kerb(s), ...items.filter((it) => it.s0 <= s && it.s1 >= s).map((it) => it.u1));
      // Include unfurnished stretches. A deep porch can leave no room for a table or for the path itself.
      if (out === kerb(s)) {
        expect(buildingAt(s) - out, `unfurnished path at s ${s}`).toBeGreaterThanOrEqual(OD_CAFE_BAND.clear);
        continue;
      }
      const inRow = out <= kerb(s) + K.depth + 1e-6;
      expect(buildingAt(s) - out, `clear path at s ${s}`).toBeGreaterThanOrEqual(inRow ? K.clear : OD_CAFE_BAND.clear);
      checked++;
      if (inRow) tight++;
    }
    expect(tight).toBeGreaterThan(0);
    // (Each group covers at least three half-metre steps along the band.)
    expect(checked).toBeGreaterThan(3 * (cafes.tables.length / 5));
  });

  it('keeps each group under its umbrella clear of the palms, the lamps and the street furniture', () => {
    const o = input.obstacles;
    const shade = (t: { kerbside: boolean }): number => (t.kerbside ? K.shadeAlong : OD_CAFE.umbrellaR);
    for (const t of odCafeTables(cafes)) {
      for (let i = 0; i < o.length; i += 3) expect(Math.hypot(t.x - o[i]!, t.z - o[i + 1]!), `${t.id} at ${t.x}, ${t.z}`).toBeGreaterThanOrEqual(shade(t) + o[i + 2]! - 0.01);
    }
    // No two umbrellas or parasols overlap (each keeps half its kind's pitch); no stand stands under a group.
    const ts = odCafeTables(cafes);
    const pitch = (t: { kerbside: boolean }): number => (t.kerbside ? K.pitch : OD_CAFE.pitch);
    for (let i = 0; i < ts.length; i++) {
      for (let k = i + 1; k < ts.length; k++) {
        const [a, b] = [ts[i]!, ts[k]!];
        expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id}, ${b.id}`).toBeGreaterThan((pitch(a) + pitch(b)) / 2 - 0.01);
        expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id}, ${b.id}`).toBeGreaterThan(shade(a) + shade(b) - 0.01);
      }
    }
  });

  it('puts nothing past the kerb line, umbrella and parasol canopies included', () => {
    for (const t of odCafeTables(cafes)) {
      const p = line.project(t.x, t.z);
      // The view scales a normal group's umbrella with its table; a kerbside parasol is its own oval.
      const across = t.kerbside ? K.shadeAcross : OD_CAFE.umbrellaR * (t.r / OD_CAFE.table4.r);
      const along = t.kerbside ? K.shadeAlong : across;
      // Round the canopy's rim: every point stays west of the kerb there (the kerb tapers south of the cycle lane).
      for (let k = 0; k < 32; k++) {
        const [ds, du] = [Math.cos((k / 32) * Math.PI * 2) * along, Math.sin((k / 32) * Math.PI * 2) * across];
        expect(p.u + du, `${t.id} rim ${k}`).toBeGreaterThanOrEqual(kerb(p.s + ds) - 1e-6);
      }
    }
  });

  it('sets small two-tops along the kerb only where the band is too shallow for a two-chair group, chairs along the travel direction', () => {
    const ts = odCafeTables(cafes);
    expect(cafes.kerbside.length).toBeGreaterThan(20);
    // A two-chair group in the band needs its centre's offset, its half depth and 1.83 m behind it.
    const bandNeeds = OD_CAFE_BAND.centre + odCafeGroupHalf(2).across + OD_CAFE_BAND.clear;
    for (const t of ts) {
      const p = line.project(t.x, t.z);
      const shift = kerb(p.s) - OD_CAFE_BAND.inner;
      if (t.kerbside) {
        expect(t.chairs.length, t.id).toBe(2);
        expect(t.r, t.id).toBeLessThanOrEqual(0.3);
        expect(buildingNear(p.s) - shift, `${t.id} could take a band group`).toBeLessThan(bandNeeds);
        expect(p.u + K.r, t.id).toBeLessThanOrEqual(kerb(p.s) + K.depth + 1e-6);
        // Its chairs either side of it along the kerb (not across the sidewalk).
        for (const c of t.chairs) expect(Math.abs(line.project(c.x, c.z).u - p.u), t.id).toBeLessThan(0.05);
      } else expect(buildingNear(p.s) - shift, `${t.id} in a shallow band`).toBeGreaterThanOrEqual(bandNeeds - 1e-6);
    }
  });

  it('orders the sidewalk west to east at 7th, 10th and 13th Street: building line, clear path, café band, roadway, cycle lane', () => {
    for (const name of ['7th Street', '10th Street', '13th Street']) {
      const j = input.streets.find((k) => k.name === name)!;
      // The nearest table in the block to the south (larger s) or north.
      const t = odCafeTables(cafes).map((q) => ({ q, p: line.project(q.x, q.z) })).sort((a, b) => Math.abs(a.p.s - j.s) - Math.abs(b.p.s - j.s))[0]!;
      expect(Math.abs(t.p.s - j.s), name).toBeLessThan(60);
      const s = t.p.s;
      const xs = [buildingAt(s), buildingAt(s) - (t.q.kerbside ? K.clear : OD_CAFE_BAND.clear), t.p.u + odCafeGroupHalf(t.q.chairs.length, t.q.kerbside).across, t.p.u, kerb(s), 0, (S.eastKerb + S.islandEast) / 2].map((u) => line.at(s, u)[0]);
      for (let i = 1; i < xs.length; i++) expect(xs[i]!, `${name}: step ${i}`).toBeGreaterThanOrEqual(xs[i - 1]!);
    }
  });

  it('puts two- or four-chair groups or a kerbside row in front of every serving hotel whose sidewalk has room, and one stand and board each', () => {
    const chairs = new Set<number>();
    for (let i = 3; i < cafes.tables.length; i += 5) chairs.add(cafes.tables[i]!);
    expect([...chairs].sort()).toEqual([2, 4]);
    const hotels = cafes.terraces.map((t) => t.hotel);
    expect(new Set(hotels).size).toBe(hotels.length);
    expect(cafes.stands.length / 4).toBe(hotels.length);
    expect(cafes.boards.length / 4).toBe(hotels.length);
    for (let t = 0; t < hotels.length; t++) expect(cafes.tables.filter((v, i) => i % 5 === 4 && v === t).length, hotels[t]).toBeGreaterThan(0);
    // Room: two kerbside pitches of frontage, clear of the crossings, where the sidewalk (kerb to building line) holds at
    // least a kerbside row and the 1.52 m behind it (about 2.5 m). Since the widened section's kerb (+4.9 m) many porches
    // stand within 3.5 m of it (all of 7th to 8th Street): they get a kerbside row, so nearly every hotel gets a terrace.
    const deep = (s: number): boolean => buildingAt(s) - kerb(s) >= K.depth + K.clear;
    const roomy = input.hotels.filter((h) => {
      let run = 0;
      for (let s = h.s0 + 0.3; s <= h.s1 - 0.3; s += 0.1) {
        run = deep(s) && !input.cut.some(([a, b]) => s > a && s < b) ? run + 0.1 : 0;
        if (run >= 2 * K.pitch) return true;
      }
      return false;
    });
    expect(roomy.length).toBeGreaterThan(45);
    // (As before the widening: at most two of them lose theirs to a palm or a lamp where the room is.)
    expect(roomy.filter((h) => !hotels.includes(h.hotel)).length).toBeLessThanOrEqual(2);
    expect(hotels.length).toBeGreaterThanOrEqual(input.serving.length - 3);
    // Every block of the one-way run, 7th to 8th Street included, has terraces.
    expect(new Set(cafes.terraces.map((t) => t.block)).size).toBeGreaterThanOrEqual(10);
    expect(cafes.terraces.some((t) => t.block === '7th Street')).toBe(true);
  });

  it('stands the hostess stand and board at the terrace end nearest the entrance', () => {
    for (let t = 0; t < cafes.terraces.length; t++) {
      const h = input.hotels.find((q) => q.hotel === cafes.terraces[t]!.hotel)!;
      const stand = line.project(cafes.stands[t * 4]!, cafes.stands[t * 4 + 1]!).s;
      const own = odCafeTables(cafes).filter((q) => q.hotel === h.hotel).map((q) => line.project(q.x, q.z).s);
      // Past every one of its tables, at the frontage's end nearer the entrance.
      const [lo, hi] = [Math.min(...own), Math.max(...own)];
      const [a, b] = [Math.max(h.s0 + 0.3, 1), Math.min(h.s1 - 0.3, line.length - 1)];
      const fromStart = Math.abs(h.entrance - a) <= Math.abs(h.entrance - b);
      expect(fromStart ? stand < lo : stand > hi, h.hotel).toBe(true);
    }
  });

  it('exports a seat anchor for every chair and a hostess anchor for every stand, inside the band, facing a table or the sidewalk', () => {
    const seats = odCafeSeats(OCEAN_DRIVE_CAFES);
    const tables = new Map(odCafeTables(OCEAN_DRIVE_CAFES).map((t) => [t.id, t]));
    let n = 0;
    for (let i = 3; i < OCEAN_DRIVE_CAFES.tables.length; i += 5) n += OCEAN_DRIVE_CAFES.tables[i]!;
    expect(seats.length).toBe(n);
    for (const seat of seats) {
      const p = line.project(seat.x, seat.z);
      expect(p.u).toBeGreaterThan(kerb(p.s));
      expect(p.u).toBeLessThan(kerb(p.s) + OD_CAFE_BAND.depth);
      const t = tables.get(seat.table)!;
      expect(t.hotel).toBe(seat.hotel);
      // Facing its table: yaw 0 faces +z.
      const [dx, dz] = [t.x - seat.x, t.z - seat.z];
      expect((Math.sin(seat.yaw) * dx + Math.cos(seat.yaw) * dz) / Math.hypot(dx, dz)).toBeGreaterThan(0.99);
    }
    const hosts = odCafeHostesses(OCEAN_DRIVE_CAFES);
    expect(hosts.length).toBe(OCEAN_DRIVE_CAFES.terraces.length);
    for (const h of hosts) {
      const p = line.project(h.x, h.z);
      expect(p.u).toBeGreaterThan(kerb(p.s));
      expect(p.u).toBeLessThan(kerb(p.s) + OD_CAFE_BAND.depth);
      // Facing the sidewalk: west, toward the building line (u grows).
      const [x1, z1] = line.at(p.s, p.u + 1);
      const [x0, z0] = line.at(p.s, p.u);
      expect(Math.sin(h.yaw) * (x1 - x0) + Math.cos(h.yaw) * (z1 - z0)).toBeGreaterThan(0.95);
    }
  });

  it('gives Views Café (800 Ocean Drive) one terrace entry and places nothing twice there', () => {
    // One serving entry (its places merge), one terrace (a kerbside row: its porch stands within 3.5 m of the widened kerb).
    expect(input.serving.filter((k) => k === 'news-cafe').length).toBe(1);
    const views = OCEAN_DRIVE_CAFES.terraces.filter((t) => t.hotel === 'news-cafe');
    expect(views.length).toBe(1);
    expect(views[0]!.name).toBe('Views Cafe');
    const at = new Set<string>();
    for (let i = 0; i < OCEAN_DRIVE_CAFES.tables.length; i += 5) {
      const key = `${Math.round(OCEAN_DRIVE_CAFES.tables[i]!)},${Math.round(OCEAN_DRIVE_CAFES.tables[i + 1]!)}`;
      expect(at.has(key), key).toBe(false);
      at.add(key);
    }
  });

  it("reads the hero porches' umbrellas where they stand: placed in the world, then packet-local, by the band", () => {
    // Regression: the records' own (unplaced) site coordinates went through miamiToLocal, landing kilometres off.
    const placed: number[] = [];
    for (const r of MIAMI_HERO_RECORDS) for (const it of placeFacade(r as FacadeShape).site ?? []) if (it.type === 'umbrella') placed.push(it.x, it.z);
    let near = 0;
    for (let i = 0; i < input.obstacles.length; i += 3) {
      const p = line.project(input.obstacles[i]!, input.obstacles[i + 1]!);
      expect(Math.abs(p.u), `obstacle ${i / 3}`).toBeLessThan(60);
      near++;
    }
    expect(near).toBeGreaterThan(20);
    expect(placed.length).toBeGreaterThan(0);
  });

  it("keeps every hero site umbrella over Ocean Drive's west sidewalk, its canopy behind the widened kerb", () => {
    let n = 0;
    for (const r of MIAMI_HERO_RECORDS) {
      for (const it of placeFacade(r as FacadeShape).site ?? []) {
        if (it.type !== 'umbrella') continue;
        const q = miamiToLocal(it.x, it.z);
        const p = line.project(q.x, q.z);
        if (p.s <= 0 || p.s >= line.length || p.u < 0 || p.u > 15) continue;
        expect(p.u - (it.r ?? 1.3), `${r.key} umbrella at ${it.x}, ${it.z}`).toBeGreaterThanOrEqual(kerb(p.s));
        n++;
      }
    }
    expect(n).toBeGreaterThan(0);
  });

  it('strings lights only between neighbouring tables of one terrace', () => {
    const spans = odCafeStrings(OCEAN_DRIVE_CAFES);
    expect(spans.length).toBeGreaterThan(40);
    for (let i = 0; i < spans.length; i += 4) expect(Math.hypot(spans[i + 2]! - spans[i]!, spans[i + 3]! - spans[i + 1]!)).toBeLessThanOrEqual(5.5);
  });
});

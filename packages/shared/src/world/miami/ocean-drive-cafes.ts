/**
 * Ocean Drive's sidewalk café terraces, 5th Street to 14th Place (#1449): the hotels' tables, chairs and umbrellas in the
 * curbside café band of the west (building-side) sidewalk, a hostess stand and a menu board at each terrace, string
 * lights over them and a cove strip along each terrace hotel's porch. The city's current Ocean Drive (the 2021 café
 * plan, one-way since 2025): the band runs 2.59 m in from the kerb face, including the kerb; a clear walking path at
 * least 1.83 m wide stays free between it and the building line (the hotels' porches, steps, rails and site walls).
 *
 * One pure placement (oceanDriveCafes) over inputs tools/miami/src/ocean-drive-cafes.ts reads out of the committed data
 * (the street's centreline and junctions, the hero hotels' solids, Overture's places, the street palms, lamps and
 * furniture); its result ships as ocean-drive-cafes-data.ts (packet-local). The client draws it
 * (client/miami/ocean-drive-cafes-view.ts); the tables and hostess stands are solid (furniture-physics.ts
 * withOceanDriveCafes); every chair is a seat anchor and every stand a hostess anchor (odCafeSeats, odCafeHostesses).
 * Per-block counts are estimates (docs/miami/approximations.md, "Ocean Drive café terraces").
 */
import { OdLine, OCEAN_DRIVE_SECTION, oceanDriveWestKerbAt, type OdXZ } from './ocean-drive-street';
import type { MiamiFurnitureSolid } from './street-furniture';

/**
 * The café band and the clear path (m), measured right of travel (west) from the mapped centreline where the kerb
 * stands at the widened section's OCEAN_DRIVE_SECTION.westKerb; where it tapers back to the mapped edge (south of the
 * cycle lane's run) the band follows it: odCafeKerb gives the kerb at an arc length, and every offset shifts with it.
 */
export const OD_CAFE_BAND = {
  /** The kerb face: the band starts here (it includes the kerb). */
  inner: OCEAN_DRIVE_SECTION.westKerb,
  /** The band's depth including the kerb (ocean-drive-2021-cafe: 8.5 ft). */
  depth: 2.59,
  /** The clear walking path kept between the band and the building line (ocean-drive-2021-ped-clear: 6 ft). */
  clear: 1.83,
  /** Where each table group's centre stands across the band. */
  centre: OCEAN_DRIVE_SECTION.westKerb + 1.35,
} as const;
export const OD_CAFE_BAND_OUTER = OD_CAFE_BAND.inner + OD_CAFE_BAND.depth;

/** The west kerb's offset at arc length s (the street finish's widened section, tapering south of the cycle lane's run at cycleEnd). */
export function odCafeKerb(s: number, cycleEnd: number): number {
  return oceanDriveWestKerbAt(s, cycleEnd);
}

/** The furniture (m): tables (Caffè Lanterna's bistro tables), chairs, umbrellas, stands and boards. */
export const OD_CAFE = {
  /** Table radius and the chairs' distance from the table's centre (lantern-cafe.ts: r + 0.32), by chairs. */
  table4: { r: 0.4, seat: 0.72 },
  table2: { r: 0.35, seat: 0.67 },
  /** A chair's half depth (its seat and back). */
  chairHalf: 0.25,
  /** The fabric umbrella's canopy radius, its rim height and its pole top. */
  umbrellaR: 1.2,
  umbrellaRim: 2.22,
  poleTop: 2.7,
  /** The light mast the pole carries on above the canopy, where the string lights hang from (they clear the canopies). */
  mastTop: 3.05,
  /** Table centres at least this far apart along the band (the umbrellas don't touch). */
  pitch: 2.65,
  /** The hostess stand (a podium: width along the band, depth, height) and the menu board (an A-frame). */
  stand: { w: 0.62, d: 0.46, h: 1.12 },
  board: { w: 0.6, d: 0.55, h: 0.95 },
  /** Across the band: where the stand and the board stand (the stand toward the clear path, the board toward the kerb). */
  standU: OD_CAFE_BAND_OUTER - 0.5,
  boardU: OCEAN_DRIVE_SECTION.westKerb + 0.9,
  /** Where the sidewalk is shallow: the board this far along the band beyond the stand (their half widths and a gap). */
  boardStep: 0.85,
  /** String lights: their bulbs' spacing and their sag mid-span (m). */
  bulbEvery: 0.42,
  /** Sag per 4 m of span (at most 0.4 m), and the longest span strung (across a palm or a lamp between two groups). */
  sag: 0.3,
  stringSpan: 14,
  /**
   * Tight sidewalks (an estimate, docs/miami/approximations.md): where a two-chair group in the band would leave less
   * than the clear path to the building line, a single row of small two-tops set along the kerb instead, each table's
   * chairs either side of it along the travel direction, under a small oval parasol (along x across, m) that stays
   * behind the kerb line. The row (tables, stand and board) reaches `depth` in from the kerb face; it goes in only where
   * at least `clear` (5 ft, the ADA passing width) stays between it and the building line. `u`: the tables' and the
   * board's offset in from the kerb face, `standU` the stand's (its host stands half a metre kerbside of it).
   */
  kerbside: { r: 0.3, seat: 0.62, u: 0.6, standU: 0.75, depth: 1.0, clear: 1.52, pitch: 2.0, shadeAlong: 0.95, shadeAcross: 0.55 },
} as const;

export interface OdCafeHotel {
  /** The hero's key (hero-list.ts): the terrace's hotel id. */
  readonly hotel: string;
  /** Its parody name (the facade record's gameName), on the menu board. */
  readonly name: string;
  /** Its frontage along the line (arc lengths, m). */
  readonly s0: number;
  readonly s1: number;
  /** Where its entrance is along the line (its porch steps, else its frontage's middle). */
  readonly entrance: number;
  /** Umbrella fabric and chair seat colours (0xRRGGBB). */
  readonly umbrella: number;
  readonly seat: number;
  /** Its porch fronts facing the street, for the terrace cove strips: x0, z0, x1, z1, height over the ground (5 each). */
  readonly coves: readonly number[];
}

export interface OdCafeInput {
  /** Ocean Drive's one-way centreline in travel order (ocean-drive-street-data.ts). */
  readonly line: readonly OdXZ[];
  /** The cross streets: name and arc length, north (0) to south. */
  readonly streets: readonly { name: string; s: number }[];
  /** The hotels with a ground-floor restaurant, café or bar, north to south. */
  readonly hotels: readonly OdCafeHotel[];
  /** The building line: the least offset (m right of travel) of any hotel solid on the ground, per BUILDING_STEP of arc length from 0 (99: none). */
  readonly building: readonly number[];
  /** Points to stay clear of: x, z, radius (palms, lamps, street furniture, the hotels' own umbrellas): 3 each. */
  readonly obstacles: readonly number[];
  /** Stretches of the line kept free: the cross streets' mouths and the crosswalks over Ocean Drive. */
  readonly cut: readonly (readonly [number, number])[];
  /** The cycle lane's run's south end (arc length, m): the west kerb tapers back to the mapped edge past it (odCafeKerb). */
  readonly cycleEnd: number;
}

/** The building line's sampling along the line (m). */
export const OD_CAFE_BUILDING_STEP = 0.5;

export interface OdCafeTerrace {
  readonly hotel: string;
  readonly name: string;
  /** The block it's in: its cross street to the south (OCEAN_DRIVE_BLOCKS' `south`). */
  readonly block: string;
  readonly umbrella: number;
  readonly seat: number;
}

export interface OceanDriveCafes {
  readonly terraces: readonly OdCafeTerrace[];
  /** Table groups: x, z, yaw (travel's heading there), chairs (2 or 4), terrace index: 5 numbers each. */
  readonly tables: readonly number[];
  /** The tables (by index, ascending) that are tight-sidewalk two-tops in a row along the kerb (OD_CAFE.kerbside). */
  readonly kerbside: readonly number[];
  /** Hostess stands: x, z, yaw (facing the sidewalk), terrace index: 4 each. */
  readonly stands: readonly number[];
  /** Menu boards: x, z, yaw (facing the sidewalk), terrace index: 4 each. */
  readonly boards: readonly number[];
  /** Cove strips along the terraces' porch fronts: x0, z0, x1, z1, height over the ground: 5 each. */
  readonly coves: readonly number[];
}

/** A small deterministic hash (0..1) of a string and a salt. */
function hash01(s: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

const r2 = (v: number): number => Math.round(v * 100) / 100;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** A group's half extents (m): along the band and across it, by its chairs (and whether it's a kerbside two-top). */
export function odCafeGroupHalf(chairs: number, kerbside = false): { along: number; across: number } {
  if (kerbside) return { along: OD_CAFE.kerbside.seat + OD_CAFE.chairHalf, across: OD_CAFE.kerbside.r };
  const t = chairs === 4 ? OD_CAFE.table4 : OD_CAFE.table2;
  return chairs === 4 ? { along: t.seat + OD_CAFE.chairHalf, across: t.seat + OD_CAFE.chairHalf } : { along: t.seat + OD_CAFE.chairHalf, across: t.r };
}

export function oceanDriveCafes(input: OdCafeInput): OceanDriveCafes {
  const line = new OdLine(input.line);
  const B = OD_CAFE_BAND;
  const terraces: OdCafeTerrace[] = [];
  const tables: number[] = [];
  const kerbside: number[] = [];
  const stands: number[] = [];
  const boards: number[] = [];
  const coves: number[] = [];

  /** How far the band (and every offset in it) shifts from the full section's at s: the kerb's taper. */
  const shift = (s: number): number => odCafeKerb(s, input.cycleEnd) - B.inner;
  /** The outermost offset furniture may reach at s, in the full section's offsets: the band's edge, or the building line less the clear path. */
  const reach = (s: number): number => {
    const i = Math.round(s / OD_CAFE_BUILDING_STEP);
    let b = 99;
    for (let k = i - 2; k <= i + 2; k++) b = Math.min(b, input.building[k] ?? 99);
    return Math.min(OD_CAFE_BAND_OUTER, b - shift(s) - B.clear);
  };
  const K = OD_CAFE.kerbside;
  /** Where the band can't take a two-chair group: does a kerbside row (K.depth deep) still leave K.clear to the building line, s - 1 to s + 1? */
  const rowFits = (s: number): boolean => {
    const [i0, i1] = [Math.round((s - 1) / OD_CAFE_BUILDING_STEP) - 2, Math.round((s + 1) / OD_CAFE_BUILDING_STEP) + 2];
    let b = 99;
    for (let k = i0; k <= i1; k++) b = Math.min(b, input.building[k] ?? 99);
    return b - shift(s) - K.clear >= B.inner + K.depth;
  };
  const bandFits = (s: number, chairs: number): boolean => B.centre + odCafeGroupHalf(chairs).across <= Math.min(reach(s - 1), reach(s), reach(s + 1));
  /** What this placement has stood so far (x, z, radius: a group's umbrella, a stand, a board): neighbours' terraces meet. */
  const taken: number[] = [];
  const clearOf = (x: number, z: number, r: number): boolean => {
    for (const o of [input.obstacles, taken]) for (let i = 0; i < o.length; i += 3) if (Math.hypot(x - o[i]!, z - o[i + 1]!) < r + o[i + 2]! - 1e-6) return false;
    return true;
  };
  const cutAt = (s: number, half: number): boolean => input.cut.some(([a, b]) => s + half > a && s - half < b);
  const blockOf = (s: number): string => input.streets.find((k) => k.s >= s)?.name ?? input.streets.at(-1)!.name;
  /** Facing the sidewalk (the building side, +u): the yaw (about +y, +z forward) of the right normal at s. */
  const facing = (s: number): number => {
    const [a, b] = [line.at(s, 0), line.at(s, 1)];
    return Math.atan2(b[0] - a[0], b[1] - a[1]);
  };

  for (const h of input.hotels) {
    const a = Math.max(h.s0 + 0.3, 1);
    const b = Math.min(h.s1 - 0.3, line.length - 1);
    if (b - a < 3) continue;
    // The hostess stand and the menu board: at the band's end nearest the entrance, clear of everything. Where the
    // sidewalk is too shallow for the stand behind the board (toward the clear path), the two stand side by side along
    // the band's middle instead, the board beyond the stand (toward the tables).
    const fromStart = Math.abs(h.entrance - a) <= Math.abs(h.entrance - b);
    const dir = fromStart ? 1 : -1;
    // A kerbside row's stand and board (side by side along the kerb, in the row's depth) come last; if the stand a
    // deeper stretch takes leaves no room for a table, they're tried alone again, nearer the entrance.
    const end = fromStart ? b : a;
    let host: { s: number; stand: OdXZ; board: OdXZ; first: number } | null = null;
    const slots: { s: number; x: number; z: number; fits4: boolean; row: boolean }[] = [];
    for (const modes of [['band', 'tight', 'kerbside'], ['kerbside']] as const) {
      host = null;
      slots.length = 0;
      for (const mode of modes) {
        for (let d = 0.6; d < b - a - 0.6 && !host; d += 0.1) {
          const s = fromStart ? a + d : b - d;
          if (mode === 'kerbside') {
            const sb = s + dir * OD_CAFE.boardStep;
            if (cutAt(s, 0.6) || cutAt(sb, 0.6) || !rowFits(s) || !rowFits(sb)) continue;
            const st = line.at(s, B.inner + K.standU + shift(s));
            const bd = line.at(sb, B.inner + K.u + shift(sb));
            if (clearOf(st[0], st[1], 0.55) && clearOf(bd[0], bd[1], 0.5)) host = { s, stand: st, board: bd, first: sb };
          } else if (mode === 'tight') {
            const sb = s + dir * OD_CAFE.boardStep;
            if (cutAt(s, 0.6) || cutAt(sb, 0.6) || Math.min(reach(s), reach(sb)) < B.centre + OD_CAFE.board.d / 2) continue;
            const st = line.at(s, B.centre + shift(s));
            const bd = line.at(sb, B.centre + shift(sb));
            if (clearOf(st[0], st[1], 0.55) && clearOf(bd[0], bd[1], 0.5)) host = { s, stand: st, board: bd, first: s + dir * OD_CAFE.boardStep };
          } else {
            if (cutAt(s, 0.6) || reach(s) < OD_CAFE.standU + OD_CAFE.stand.d / 2) continue;
            const st = line.at(s, OD_CAFE.standU + shift(s));
            const bd = line.at(s, OD_CAFE.boardU + shift(s));
            if (clearOf(st[0], st[1], 0.55) && clearOf(bd[0], bd[1], 0.5)) host = { s, stand: st, board: bd, first: s };
          }
        }
        if (host) break;
      }
      if (host === null) continue;
      // Table slots: greedy from the stand's end (the first group clear of it), where a group fits in the band (four
      // chairs, else two); only where the band is too shallow for even two, a kerbside two-top if its row leaves K.clear.
      for (let s = host.first + dir * 1.55; dir * (end - s) >= 0.9; s += dir * 0.1) {
        const prev = slots.at(-1);
        const row = !bandFits(s, 2);
        if (row && !rowFits(s)) continue;
        // (Each kind keeps half its pitch to its neighbours: the umbrellas don't touch.)
        const pitch = ((prev ? (prev.row ? K.pitch : OD_CAFE.pitch) : 0) + (row ? K.pitch : OD_CAFE.pitch)) / 2;
        if (prev && dir * (s - prev.s) < pitch) continue;
        if (cutAt(s, row ? odCafeGroupHalf(2, true).along + 0.1 : 1.3)) continue;
        const [x, z] = line.at(s, (row ? B.inner + K.u : B.centre) + shift(s));
        const shade = row ? K.shadeAlong : OD_CAFE.umbrellaR;
        if (!clearOf(x, z, shade)) continue;
        if (!clearOf(x, z, (row ? K.pitch : OD_CAFE.pitch) - shade)) continue;
        // (Round a bend the band's centre runs shorter than the line: the pitch is a straight distance too.)
        if (prev && Math.hypot(x - prev.x, z - prev.z) < pitch) continue;
        slots.push({ s, x, z, fits4: !row && bandFits(s, 4), row });
      }
      if (slots.length) break;
    }
    if (host === null || !slots.length) continue;
    // Permits vary: a seeded share of the slots taken (60 to 100 %), spread along the frontage; four chairs where they fit, mostly.
    const share = 0.6 + 0.4 * hash01(h.hotel, 1);
    const n = Math.max(1, Math.round(slots.length * share));
    const t = terraces.length;
    terraces.push({ hotel: h.hotel, name: h.name, block: blockOf((a + b) / 2), umbrella: h.umbrella, seat: h.seat });
    for (let k = 0; k < n; k++) {
      const slot = slots[Math.floor((k * slots.length) / n)]!;
      const four = slot.fits4 && hash01(h.hotel, 10 + k) < 0.6;
      if (slot.row) kerbside.push(tables.length / 5);
      tables.push(r2(slot.x), r2(slot.z), r3(line.yaw(slot.s)), four ? 4 : 2, t);
      taken.push(slot.x, slot.z, slot.row ? K.shadeAlong : OD_CAFE.umbrellaR);
    }
    const [[sx, sz], [bx, bz]] = [host.stand, host.board];
    stands.push(r2(sx), r2(sz), r3(facing(host.s)), t);
    taken.push(sx, sz, 0.45, bx, bz, 0.45);
    boards.push(r2(bx), r2(bz), r3(facing(host.s)), t);
    coves.push(...h.coves);
  }
  return { terraces, tables, kerbside, stands, boards, coves };
}

/** A seat anchor: a chair (CafeTable's `{x, z, yaw}`, yaw 0 facing +z, toward its table), its table and its hotel. Packet-local. */
export interface OdCafeSeat {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly table: string;
  readonly hotel: string;
}

/** A café table in Caffè Lanterna's CafeTable shape, with its id and hotel (packet-local). */
export interface OdCafeTable {
  readonly id: string;
  readonly hotel: string;
  readonly x: number;
  readonly z: number;
  readonly r: number;
  readonly yaw: number;
  /** A tight-sidewalk two-top in the row along the kerb (OD_CAFE.kerbside). */
  readonly kerbside: boolean;
  readonly chairs: readonly { x: number; z: number; yaw: number }[];
}

/** Every table with its chairs (CafeTable format: each chair faces its table). */
export function odCafeTables(c: OceanDriveCafes): OdCafeTable[] {
  const out: OdCafeTable[] = [];
  const row = new Set(c.kerbside);
  for (let i = 0; i < c.tables.length; i += 5) {
    const [x, z, yaw, n, t] = c.tables.slice(i, i + 5) as [number, number, number, number, number];
    const kerbside = row.has(i / 5);
    const spec = kerbside ? OD_CAFE.kerbside : n === 4 ? OD_CAFE.table4 : OD_CAFE.table2;
    // Along travel (tx, tz) and across it to the west (-tz, tx).
    const [tx, tz] = [Math.sin(yaw), Math.cos(yaw)];
    const offs: [number, number][] = n === 4 ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 0], [-1, 0]];
    const chairs = offs.map(([al, ac]) => {
      const cx = x + (tx * al - tz * ac) * spec.seat;
      const cz = z + (tz * al + tx * ac) * spec.seat;
      return { x: r3(cx), z: r3(cz), yaw: r3(Math.atan2(x - cx, z - cz)) };
    });
    out.push({ id: `odc-${i / 5}`, hotel: c.terraces[t]!.hotel, x, z, r: spec.r, yaw, kerbside, chairs });
  }
  return out;
}

/** Seat anchors for every chair (#1518's anchored diners, #1555's sit-and-order). */
export function odCafeSeats(c: OceanDriveCafes): OdCafeSeat[] {
  return odCafeTables(c).flatMap((t) => t.chairs.map((ch) => ({ x: ch.x, z: ch.z, yaw: ch.yaw, table: t.id, hotel: t.hotel })));
}

/** A hostess anchor: where the host stands behind the stand, facing the sidewalk (#1555's barks). Packet-local. */
export interface OdCafeHostess {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly hotel: string;
}

/** The hostess anchors: half a metre behind each stand (toward the kerb), facing the sidewalk as the stand does. */
export function odCafeHostesses(c: OceanDriveCafes): OdCafeHostess[] {
  const out: OdCafeHostess[] = [];
  for (let i = 0; i < c.stands.length; i += 4) {
    const [x, z, yaw, t] = c.stands.slice(i, i + 4) as [number, number, number, number];
    out.push({ x: r3(x - Math.sin(yaw) * 0.5), z: r3(z - Math.cos(yaw) * 0.5), yaw, hotel: c.terraces[t]!.hotel });
  }
  return out;
}

/** String-light spans: pole top to pole top between neighbouring umbrella tables of a terrace, not the kerbside rows' parasols (x0, z0, x1, z1: 4 each). */
export function odCafeStrings(c: OceanDriveCafes, maxSpan = 5.5, starts?: number[]): number[] {
  const out: number[] = [];
  const row = new Set(c.kerbside);
  for (let i = 5; i < c.tables.length; i += 5) {
    if (c.tables[i + 4] !== c.tables[i - 1] || row.has(i / 5) || row.has(i / 5 - 1)) continue;
    const [x0, z0, x1, z1] = [c.tables[i - 5]!, c.tables[i - 4]!, c.tables[i]!, c.tables[i + 1]!];
    if (Math.hypot(x1 - x0, z1 - z0) <= maxSpan) {
      starts?.push(i / 5 - 1);
      out.push(x0, z0, x1, z1);
    }
  }
  return out;
}

/**
 * The solid parts (furniture-physics.ts withOceanDriveCafes): a table's pedestal and top as an upright prism, a hostess
 * stand as a box. Chairs, umbrellas (their poles are inside the table's prism) and menu boards are walk-through, as the
 * Lanterna terrace's chairs are.
 */
export const OD_CAFE_SOLIDS: readonly { kind: 'table' | 'stand' | 'kerbside'; solid: MiamiFurnitureSolid; reach: number }[] = [
  { kind: 'table', solid: { type: 'cylinder', radius: 0.38, height: 0.76 }, reach: 0.4 },
  { kind: 'stand', solid: { type: 'boxes', boxes: [[0, OD_CAFE.stand.h / 2, 0, OD_CAFE.stand.w / 2, OD_CAFE.stand.h / 2, OD_CAFE.stand.d / 2]] }, reach: 0.4 },
  { kind: 'kerbside', solid: { type: 'cylinder', radius: OD_CAFE.kerbside.r - 0.02, height: 0.76 }, reach: OD_CAFE.kerbside.r },
];

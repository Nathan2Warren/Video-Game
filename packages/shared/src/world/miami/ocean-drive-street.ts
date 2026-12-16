/**
 * Ocean Drive's street finish (#1451 criterion 4, the Ocean Drive slice): the city's 2025 cross-section painted on the
 * road, 5th Street to 15th Street. One pure layout over the committed street data (tools/miami/src/ocean-drive-street.ts
 * picks the inputs into ocean-drive-street-data.ts); the client lays it on the ground (client/miami/ocean-drive-street-view.ts).
 *
 * The one-way blocks (5th Street to 14th Place, southbound, ocean-drive.ts), measured across from OpenStreetMap's
 * centreline, `u` metres to the right of travel (west):
 *
 *   west kerb  +4.9 | parking 2.4 m | +2.5 | travel lane 5.3 m | -2.8 | separator island 1.1 m | -3.9 | two-way cycle lane 2.5 m | -6.4 park
 *
 * - The roadway at its real width: OpenStreetMap's 5 m is its one-way default (no width tag); the separately mapped
 *   sidewalks put the west kerb at +4.9 (docs/miami/approximations.md), so asphalt widens the road west to it as well.
 *   South of the cycle lane's run it tapers back to the mapped edge (a mapped building stands 4.6 m from the centreline
 *   by 5th Street).
 * - Kerb parking on the west, marked with white "T" ticks every 6.7 m, clear of each cross street and crossing by 6 m,
 *   and a solid white edge line between it and the lane (no painted door buffer: the city's retrofit has none).
 * - The travel lane with a yellow left edge line (a one-way road's left edge, MUTCD 3B.06).
 * - A raised concrete separator holding the east palms and lamps (they already stand at -3.1 to -3.4 m).
 * - The protected two-way cycle lane painted green (#2B8A3A: the ticket's #3FAE49 from the 2023 photo rendered pastel under the game's light) with white edge
 *   lines, a dashed yellow centre line and a bike symbol with an arrow every 50 m in each direction.
 * - High-visibility continental crosswalks across Ocean Drive at every junction (where OpenStreetMap maps one, on that
 *   side; else on the junction's north side) and across each cross street's mouth, with a stop bar on every cross street
 *   approach that runs toward Ocean Drive (minor road stop: no junction-control table yet, #1500).
 *
 * The two-way block north of the city's project (14th Place to 15th Street) gets a double yellow centre line and white
 * edge lines. Every offset and width here is an estimate (docs/miami/approximations.md, "Ocean Drive street finish").
 */

import { miamiToWorld } from './frame';
import { OCEAN_DRIVE_BLOCKS } from './ocean-drive';
import { OCEAN_DRIVE_STREET_INPUT } from './ocean-drive-street-data';

export type OdXZ = readonly [number, number];

/** The cross-section's edges, metres right of travel (west) from the mapped centreline. */
export const OCEAN_DRIVE_SECTION = {
  westKerb: 4.9,
  parkingLine: 2.5,
  laneLeft: -2.8,
  islandEast: -3.9,
  eastKerb: -6.4,
  /** The separator's height over the road (m). */
  islandHeight: 0.15,
  bay: 6.7,
  /** Parking stops this far short of a cross street's kerb line or a crossing (m). */
  parkingClear: 6,
  symbolEvery: 50,
  /** The mapped road's half width (OpenStreetMap's 5 m default): the west kerb comes back to it south of the cycle lane's run. */
  mappedHalf: 2.5,
  /** Over this run (m) south of the cycle lane's run the west kerb tapers back to the mapped edge; north of 14th Place, to the two-way block's. */
  westTaper: 15,
} as const;

/** The west kerb's offset at arc length s along the one-way blocks (cycle lane's run [c0, c1]). */
export function oceanDriveWestKerbAt(s: number, c1: number): number {
  const S = OCEAN_DRIVE_SECTION;
  if (s <= c1) return S.westKerb;
  const k = Math.min(1, (s - c1) / S.westTaper);
  return S.westKerb + (S.mappedHalf - S.westKerb) * k;
}

/** Paint colours (indices into OCEAN_DRIVE_PAINT). */
export const OD_WHITE = 0;
export const OD_YELLOW = 1;
export const OD_GREEN = 2;
export const OCEAN_DRIVE_PAINT = [0xe8e8e2, 0xe0b42c, 0x2b8a3a] as const;

export interface OceanDriveJunction {
  readonly name: string;
  /** Where it meets Ocean Drive's centreline (packet-local). */
  readonly x: number;
  readonly z: number;
  /** Unit direction along the cross street, away from Ocean Drive. */
  readonly dx: number;
  readonly dz: number;
  readonly width: number;
  /** Traffic toward Ocean Drive: on its whole width (one-way toward), on its right half (two-way), or none (one-way away). */
  readonly approach: 'all' | 'half' | 'none';
  /** A mapped crosswalk across its mouth: its distance from the junction along the cross street (m), or null. */
  readonly mouth: number | null;
  /** A mapped crosswalk across Ocean Drive beside it: its offset along Ocean Drive's travel from the junction (m), or null. */
  readonly across: number | null;
  /** At the one-way entrance, change in longitudinal station per metre to the right across the carriageway. */
  readonly acrossSlope?: number;
}

export interface OceanDriveStreetInput {
  /** The one-way blocks' centreline in travel order (14th Place south to 5th Street). */
  readonly oneWay: readonly OdXZ[];
  /** The cycle lane's run along oneWay (arc lengths, m). */
  readonly cycle: readonly [number, number];
  readonly junctions: readonly OceanDriveJunction[];
  /** The two-way block (14th Place to 15th Street): centreline and width. */
  readonly twoWay: readonly OdXZ[];
  readonly twoWayWidth: number;
}

export interface OceanDriveStreet {
  /**
   * Asphalt kerb to kerb, the mapped 5 m road widened east (the lane's last 0.3 m, under the separator and the cycle
   * lane) and west (the parking and the lane's widened strip, out to the west kerb): quads, 8 numbers each.
   */
  readonly asphalt: number[];
  /** Paint: colour, layer (drawn that many steps over the road), then a quad's 4 points: 10 numbers each. */
  readonly paint: number[];
  /** The separator island's pieces (top outline quads, 8 numbers each). */
  readonly islands: number[];
  /** Parking bays: centre x, z and travel heading (yaw about +y of the bay's length, +z forward). For parked cars (#1502). */
  readonly bays: number[];
  /** Bike symbols: x, z, yaw (the direction it reads toward). */
  readonly symbols: number[];
  /** Crosswalks: centre x, z (one per crossing painted). */
  readonly crossings: number[];
  /** Stop bars: centre x, z (for the stop signs, #1441). */
  readonly stops: number[];
}

/** A polyline measured by arc length: points, tangents and offsets at any s. */
export class OdLine {
  readonly length: number;
  private readonly cum: number[] = [0];
  constructor(readonly pts: readonly OdXZ[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]));
    this.length = this.cum.at(-1)!;
  }

  private seg(s: number): number {
    let i = 0;
    while (i < this.pts.length - 2 && this.cum[i + 1]! < s) i++;
    return i;
  }

  /** The unit tangent of segment i. */
  private dir(i: number): OdXZ {
    const [a, b] = [this.pts[i]!, this.pts[i + 1]!];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  }

  /** The point s along, `u` to the right of travel. */
  at(s: number, u = 0): OdXZ {
    const i = this.seg(s);
    const [tx, tz] = this.dir(i);
    const t = s - this.cum[i]!;
    const [x, z] = [this.pts[i]![0] + tx * t, this.pts[i]![1] + tz * t];
    return [x - tz * u, z + tx * u];
  }

  /** The point at vertex i, `u` to the right, on the mitred normal (so bands stay whole round bends). */
  private vertex(i: number, u: number): OdXZ {
    const a = this.dir(Math.max(0, i - 1));
    const b = this.dir(Math.min(this.pts.length - 2, i));
    let [nx, nz] = [-(a[1] + b[1]), a[0] + b[0]];
    const l = Math.hypot(nx, nz) || 1;
    [nx, nz] = [nx / l, nz / l];
    const k = Math.max(0.5, nx * -b[1] + nz * b[0]);
    return [this.pts[i]![0] + (nx * u) / k, this.pts[i]![1] + (nz * u) / k];
  }

  /** The heading (yaw about +y, +z forward) of travel at s. */
  yaw(s: number): number {
    const [tx, tz] = this.dir(this.seg(s));
    return Math.atan2(tx, tz);
  }

  /** Quads (8 numbers each) of the band between u0 and u1 from s0 to s1, split at the line's vertices. */
  band(s0: number, s1: number, u0: number, u1: number): number[] {
    const out: number[] = [];
    if (s1 - s0 < 1e-3) return out;
    const cuts: number[] = [s0];
    for (let i = 1; i < this.pts.length - 1; i++) if (this.cum[i]! > s0 + 1e-3 && this.cum[i]! < s1 - 1e-3) cuts.push(this.cum[i]!);
    cuts.push(s1);
    const edge = (s: number, u: number): OdXZ => {
      const i = this.cum.findIndex((c) => Math.abs(c - s) < 1e-6);
      return i > 0 && i < this.pts.length - 1 ? this.vertex(i, u) : this.at(s, u);
    };
    for (let k = 0; k + 1 < cuts.length; k++) {
      const [a, b] = [cuts[k]!, cuts[k + 1]!];
      out.push(...edge(a, u0), ...edge(b, u0), ...edge(b, u1), ...edge(a, u1));
    }
    return out;
  }

  /** The arc length of the point nearest (x, z), and its offset right of travel. */
  project(x: number, z: number): { s: number; u: number } {
    let best = { d: Infinity, s: 0, u: 0 };
    for (let i = 0; i + 1 < this.pts.length; i++) {
      const [tx, tz] = this.dir(i);
      const l = this.cum[i + 1]! - this.cum[i]!;
      const t = Math.max(0, Math.min(l, (x - this.pts[i]![0]) * tx + (z - this.pts[i]![1]) * tz));
      const [px, pz] = [this.pts[i]![0] + tx * t, this.pts[i]![1] + tz * t];
      const d = Math.hypot(x - px, z - pz);
      if (d < best.d) best = { d, s: this.cum[i]! + t, u: (x - px) * -tz + (z - pz) * tx };
    }
    return { s: best.s, u: best.u };
  }
}

/** Removes the ranges `cut` from [s0, s1]: what is left, in order. */
export function odSpans(s0: number, s1: number, cut: readonly (readonly [number, number])[]): [number, number][] {
  let spans: [number, number][] = s1 > s0 ? [[s0, s1]] : [];
  for (const [c0, c1] of cut) {
    const next: [number, number][] = [];
    for (const [a, b] of spans) {
      if (c1 <= a || c0 >= b) next.push([a, b]);
      else {
        if (c0 > a) next.push([a, c0]);
        if (c1 < b) next.push([c1, b]);
      }
    }
    spans = next;
  }
  return spans;
}

/** Continental crosswalk bars (m): bar, gap, length along traffic. */
const BAR = 0.6;
const BAR_LONG = 3.0;
/** Lines (m): width, and the dashed centre's dash and gap. */
const LINE = 0.1;
const DASH = [3, 9] as const;

/**
 * A bike symbol and its arrow, as quads in the symbol's own frame (x right, z along its reading direction, centred on
 * the bicycle): two wheels as 28-sided elliptical rings, the frame and the rider in bars, and the arrow 1.4 m ahead.
 */
export function bikeSymbol(): number[][] {
  const q: number[][] = [];
  const bar = (ax: number, az: number, bx: number, bz: number, w: number): void => {
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const [nx, nz] = [(-(bz - az) / l) * (w / 2), ((bx - ax) / l) * (w / 2)];
    q.push([ax - nx, az - nz, bx - nx, bz - nz, bx + nx, bz + nz, ax + nx, az + nz]);
  };
  // Painted on the road the symbol is stretched along travel (read from a low eye): wheels are ellipses 0.2 m across.
  const ring = (cz: number, rx: number, rz: number, w: number, n = 28): void => {
    for (let k = 0; k < n; k++) {
      const [a, b] = [(k / n) * Math.PI * 2, ((k + 1) / n) * Math.PI * 2];
      const [xi, zi, xo, zo] = [rx - w / 2, rz - w / 2, rx + w / 2, rz + w / 2];
      q.push([Math.sin(a) * xi, cz + Math.cos(a) * zi, Math.sin(b) * xi, cz + Math.cos(b) * zi, Math.sin(b) * xo, cz + Math.cos(b) * zo, Math.sin(a) * xo, cz + Math.cos(a) * zo]);
    }
  };
  // A filled disc (the rider's head) as a fan of quads, 16 sides.
  const disc = (cz: number, rx: number, rz: number, n = 16): void => {
    for (let k = 0; k < n; k++) {
      const [a, b] = [(k / n) * Math.PI * 2, ((k + 1) / n) * Math.PI * 2];
      q.push([0, cz, Math.sin(a) * rx, cz + Math.cos(a) * rz, Math.sin(b) * rx, cz + Math.cos(b) * rz, 0, cz]);
    }
  };
  ring(-0.62, 0.17, 0.46, 0.07);
  ring(0.62, 0.17, 0.46, 0.07);
  // Frame between the hubs, the handlebar, then the rider: torso leaning forward, arms to the bars, head ahead.
  bar(0, -0.62, 0, 0.62, 0.06);
  bar(-0.25, 0.5, 0.25, 0.5, 0.06);
  bar(0, -0.15, 0, 0.55, 0.2);
  bar(-0.06, 0.45, -0.22, 0.5, 0.06);
  bar(0.06, 0.45, 0.22, 0.5, 0.06);
  disc(0.78, 0.09, 0.1);
  // The arrow: a shaft and a head.
  bar(0, 1.55, 0, 2.25, 0.12);
  q.push([-0.28, 2.15, 0, 2.6, 0, 2.6, 0.28, 2.15]);
  return q;
}
const SYMBOL = bikeSymbol();

function eastKerbAt(s: number, [start, end]: OceanDriveStreetInput['cycle']): number {
  return s > start && s < end ? OCEAN_DRIVE_SECTION.eastKerb : -OCEAN_DRIVE_SECTION.mappedHalf;
}

function junctions(input: OceanDriveStreetInput, line: OdLine) {
  // Each junction's place along the road and side: west (the cross streets) or east (the park's service road).
  const joins = input.junctions.map((j) => {
    const { s } = line.project(j.x, j.z);
    const [tx, tz] = (() => {
      const a = line.at(Math.max(0, s - 0.5));
      const b = line.at(Math.min(line.length, s + 0.5));
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    })();
    const west = j.dx * -tz + j.dz * tx > 0;
    return { j, s, west, half: j.width / 2 };
  // The road changes direction rules at 14th Place. Both crossings are mapped there, even though the
  // junction itself is the first point. Do not infer crossings on the unmapped bends into 5th.
  }).filter(k => k.s < line.length - 4 && (k.s > 4 || (k.west && k.j.across !== null && k.j.mouth !== null)));

  // Crosswalks across Ocean Drive: one at each west junction, on its mapped side or the north (upstream) side.
  const across = joins.filter((k) => k.west).map((k) => {
    const off = k.j.across ?? -(k.half + 1.5 + 1.0);
    const s = k.s + off;
    return { s, slope: k.j.acrossSlope ?? 0 };
  });
  return { joins, across };
}

/** World-space landings on the Lummus side, including the crossings inferred between mapped ones. */
export function oceanDriveParkLandings(): OdXZ[] {
  const input = OCEAN_DRIVE_STREET_INPUT;
  const line = new OdLine(input.oneWay);
  return junctions(input, line).across.map(({ s, slope }) => {
    const u = eastKerbAt(s, input.cycle);
    const { x, z } = miamiToWorld(...line.at(s + u * slope, u));
    return [x, z];
  });
}

export function oceanDriveStreet(input: OceanDriveStreetInput): OceanDriveStreet {
  const S = OCEAN_DRIVE_SECTION;
  const asphalt: number[] = [];
  const paint: number[] = [];
  const islands: number[] = [];
  const bays: number[] = [];
  const symbols: number[] = [];
  const crossings: number[] = [];
  const stops: number[] = [];
  const quads = (colour: number, layer: number, q: readonly number[]): void => {
    for (let i = 0; i < q.length; i += 8) paint.push(colour, layer, ...q.slice(i, i + 8));
  };
  const line = new OdLine(input.oneWay);
  const [c0, c1] = input.cycle;

  const { joins, across } = junctions(input, line);
  // Reserve the full diagonal so neither the separator nor the parking ticks cut through the walk.
  const acrossCut = across.map(({ s, slope }) => {
    const east = s + slope * eastKerbAt(s, input.cycle);
    const west = s + slope * oceanDriveWestKerbAt(s, c1);
    return [Math.min(east, west) - BAR_LONG / 2 - 0.4, Math.max(east, west) + BAR_LONG / 2 + 0.4] as const;
  });
  const eastCut = joins.filter((k) => !k.west).map((k) => [k.s - k.half - 1, k.s + k.half + 1] as const);

  // The carriageway kerb to kerb along the cycle lane's run: the widening each side of the mapped 5 m road, and the
  // mapped road under it too (so ground paving that pokes through the blockout's road ribbon on the height field can't
  // show in the lane), tapering back to the mapped west edge south of the run.
  const kerbAt = (s: number): number => oceanDriveWestKerbAt(s, c1);
  asphalt.push(...line.band(0, c1, S.eastKerb, S.westKerb));
  const taperEnd = Math.min(line.length, c1 + S.westTaper);
  const steps = Math.max(1, Math.ceil((taperEnd - c1) / 1.5));
  for (let i = 0; i < steps; i++) {
    const [a, b] = [c1 + ((taperEnd - c1) * i) / steps, c1 + ((taperEnd - c1) * (i + 1)) / steps];
    if (kerbAt(a) - S.mappedHalf < 0.01) break;
    asphalt.push(...line.at(a, S.mappedHalf), ...line.at(b, S.mappedHalf), ...line.at(b, Math.max(S.mappedHalf + 0.01, kerbAt(b))), ...line.at(a, kerbAt(a)));
  }

  // Separator island (gaps for the crossings and the park's service road), the cycle lane's green and its lines.
  for (const [a, b] of odSpans(c0 + 1, c1 - 1, [...acrossCut, ...eastCut])) if (b - a > 2) islands.push(...line.band(a, b, S.islandEast, S.laneLeft));
  quads(OD_GREEN, 0, line.band(c0, c1, S.eastKerb + LINE, S.islandEast - LINE));
  for (const [a, b] of odSpans(c0, c1, acrossCut)) {
    quads(OD_WHITE, 1, line.band(a, b, S.islandEast - LINE - LINE / 2, S.islandEast - LINE / 2));
    quads(OD_WHITE, 1, line.band(a, b, S.eastKerb + LINE / 2, S.eastKerb + LINE + LINE / 2));
    const mid = (S.eastKerb + S.islandEast) / 2;
    for (let s = a + 1; s + 1 < b; s += DASH[0] + DASH[1]) quads(OD_YELLOW, 1, line.band(s, Math.min(b - 1, s + DASH[0]), mid - LINE / 2, mid + LINE / 2));
  }
  // Bike symbols: every 50 m in each direction's half (southbound on the west half), offset by half a spacing.
  const southHalf = (S.islandEast + (S.eastKerb + S.islandEast) / 2) / 2;
  const northHalf = (S.eastKerb + (S.eastKerb + S.islandEast) / 2) / 2;
  const clear = (s: number): boolean => acrossCut.every(([a, b]) => s < a - 4 || s > b + 4) && eastCut.every(([a, b]) => s < a - 4 || s > b + 4);
  const symbol = (s: number, u: number, flip: boolean): void => {
    if (!clear(s) || s < c0 + 5 || s > c1 - 5) return;
    const [x, z] = line.at(s, u);
    const yaw = line.yaw(s) + (flip ? Math.PI : 0);
    const [cy, sy] = [Math.cos(yaw), Math.sin(yaw)];
    // The symbol's local z along `yaw` (local x to its left): rotated by yaw about +y.
    for (const q of SYMBOL) {
      const w: number[] = [];
      for (let k = 0; k < 8; k += 2) w.push(x + q[k]! * cy + q[k + 1]! * sy, z - q[k]! * sy + q[k + 1]! * cy);
      quads(OD_WHITE, 2, w);
    }
    symbols.push(x, z, yaw);
  };
  for (let s = c0 + S.symbolEvery / 2; s < c1; s += S.symbolEvery) {
    symbol(s, southHalf, false);
    symbol(s + S.symbolEvery / 2, northHalf, true);
  }

  // The lane's left edge: yellow, against the separator along the cycle lane, at the mapped road's edge beyond it.
  const leftCut = [...acrossCut, ...eastCut];
  for (const [a, b] of odSpans(c0, c1, leftCut)) quads(OD_YELLOW, 1, line.band(a, b, S.laneLeft + 0.1, S.laneLeft + 0.1 + LINE));
  for (const [a, b] of odSpans(2, c0, leftCut)) quads(OD_YELLOW, 1, line.band(a, b, -2.3 - LINE, -2.3));
  for (const [a, b] of odSpans(c1, line.length - 6, leftCut)) quads(OD_YELLOW, 1, line.band(a, b, -2.3 - LINE, -2.3));

  // Kerb parking (along the cycle lane's run, as the city's section) clear of each cross street and crossing, and the
  // its white edge line.
  const westCut = joins.filter((k) => k.west).map((k) => [k.s - k.half - S.parkingClear, k.s + k.half + S.parkingClear] as const);
  const parkCut = [...westCut, ...acrossCut.map(([a, b]) => [a - S.parkingClear, b + S.parkingClear] as const)];
  for (const [a, b] of odSpans(c0 + 4, c1 - 4, parkCut)) {
    const n = Math.floor((b - a) / S.bay);
    if (n < 1) continue;
    const start = (a + b) / 2 - (n * S.bay) / 2;
    for (let i = 0; i <= n; i++) {
      const s = start + i * S.bay;
      // The T: its bar is the parking edge line (below), its stem across the bay's end.
      quads(OD_WHITE, 1, line.band(s - LINE / 2, s + LINE / 2, S.parkingLine + LINE / 2, S.parkingLine + 0.75));
      if (i < n) {
        const [x, z] = line.at(s + S.bay / 2, (S.parkingLine + S.westKerb) / 2);
        bays.push(x, z, line.yaw(s + S.bay / 2));
      }
    }
    const [h0, h1] = [start, start + n * S.bay];
    quads(OD_WHITE, 1, line.band(h0, h1, S.parkingLine - LINE / 2, S.parkingLine + LINE / 2));
  }
  // Where there is no parking (south of the cycle lane's run): a white edge line by the kerb (along its taper), broken
  // at the cross streets.
  for (const [a, b] of odSpans(c1, line.length - 6, westCut)) {
    for (let s = a; s < b - 1e-3; ) {
      const e = s < taperEnd ? Math.min(b, s + 1.5, taperEnd) : b;
      const [ua, ub] = [kerbAt(s) - 0.2, kerbAt(e) - 0.2];
      quads(OD_WHITE, 1, ua === ub ? line.band(s, e, ua, ua + LINE) : [...line.at(s, ua), ...line.at(e, ub), ...line.at(e, ub + LINE), ...line.at(s, ua + LINE)]);
      s = e;
    }
  }

  // Crosswalks across Ocean Drive, kerb to kerb (over the cycle lane too).
  for (const { s, slope } of across) {
    const u1 = kerbAt(s) - 0.1;
    const east = eastKerbAt(s, input.cycle) + 0.1;
    const n = Math.floor((u1 - east + BAR) / (2 * BAR));
    const first = (east + u1) / 2 - ((n - 1) * 2 * BAR) / 2;
    for (let i = 0; i < n; i++) {
      const u = first + i * 2 * BAR;
      const centre = s + u * slope;
      quads(OD_WHITE, 2, line.band(centre - BAR_LONG / 2, centre + BAR_LONG / 2, u - BAR / 2, u + BAR / 2));
    }
    const mid = (east + u1) / 2;
    crossings.push(...line.at(s + mid * slope, mid));
  }

  // Each west cross street: a crosswalk across its mouth (mapped, or on the sidewalk's line) and a stop bar behind it.
  const box = (cx: number, cz: number, ax: number, az: number, along0: number, along1: number, across0: number, across1: number): number[] => {
    // (ax, az) along the cross street; (-az, ax) across it.
    const p = (a: number, c: number): number[] => [cx + ax * a - az * c, cz + az * a + ax * c];
    return [...p(along0, across0), ...p(along1, across0), ...p(along1, across1), ...p(along0, across1)];
  };
  for (const k of joins.filter((q) => q.west)) {
    const { j } = k;
    // Past the real kerb line: OpenStreetMap's mouth crossings were drawn against the 5 m road.
    const d = Math.max(j.mouth ?? 0, kerbAt(k.s) + BAR_LONG / 2 + 0.3);
    const [cx, cz] = [j.x + j.dx * d, j.z + j.dz * d];
    const n = Math.floor((j.width - 0.4 + BAR) / (2 * BAR));
    for (let i = 0; i < n; i++) {
      const c = -((n - 1) * 2 * BAR) / 2 + i * 2 * BAR;
      quads(OD_WHITE, 2, box(cx, cz, j.dx, j.dz, -BAR_LONG / 2, BAR_LONG / 2, c - BAR / 2, c + BAR / 2));
    }
    crossings.push(cx, cz);
    if (j.approach === 'none') continue;
    // Toward Ocean Drive the traffic runs along -d: its right is (dz, -dx), the box's negative across side.
    const st = d + BAR_LONG / 2 + 1.2 + 0.3;
    const [c0s, c1s] = j.approach === 'all' ? [-k.half + 0.2, k.half - 0.2] : [-k.half + 0.2, -0.15];
    quads(OD_WHITE, 2, box(j.x, j.z, j.dx, j.dz, st - 0.3, st + 0.3, c0s, c1s));
    stops.push(...[j.x + j.dx * st - j.dz * (c0s + c1s) / 2, j.z + j.dz * st + j.dx * (c0s + c1s) / 2]);
  }

  // The two-way block: double yellow centre and white edge lines, clear of its ends' junctions.
  const two = new OdLine(input.twoWay);
  const half = input.twoWayWidth / 2;
  // The widened west kerb tapers into the two-way block's edge north of 14th Place (its west is the side nearer the one-way's).
  if (two.length > S.westTaper && S.westKerb > half) {
    const [wx, wz] = line.at(0, 1);
    const [px, pz] = two.at(0, 1);
    const [qx, qz] = two.at(0, -1);
    const w = Math.hypot(px - wx, pz - wz) < Math.hypot(qx - wx, qz - wz) ? 1 : -1;
    const k = 4;
    for (let i = 0; i < k; i++) {
      const [a, b] = [(S.westTaper * i) / k, (S.westTaper * (i + 1)) / k];
      const [ua, ub] = [S.westKerb + ((half - S.westKerb) * i) / k, S.westKerb + ((half - S.westKerb) * (i + 1)) / k];
      if (ua - half < 0.01) break;
      asphalt.push(...two.at(a, w * half), ...two.at(b, w * half), ...two.at(b, w * Math.max(half + 0.01, ub)), ...two.at(a, w * ua));
    }
  }
  if (two.length > 20) {
    const [a, b] = [8, two.length - 8];
    for (const u of [-0.2, 0.1]) quads(OD_YELLOW, 1, two.band(a, b, u, u + LINE));
    for (const u of [-half + 0.2, half - 0.2 - LINE]) quads(OD_WHITE, 1, two.band(a, b, u, u + LINE));
  }

  return { asphalt, paint, islands, bays, symbols, crossings, stops };
}

/** The one-way blocks' street ids (streets.json): their west side's kerb is OCEAN_DRIVE_SECTION's, not the mapped half width. */
const ONE_WAY_IDS: ReadonlySet<string> = new Set(OCEAN_DRIVE_BLOCKS.filter((b) => b.carAccess === 'southbound').map((b) => b.streetId));
/** The one-way blocks' centreline placed in the world, as the placements (street lights, trees, furniture) work. */
let placed: { line: OdLine; west: number; east: number; north: number; south: number } | null = null;
const placedLine = (): NonNullable<typeof placed> => {
  if (placed) return placed;
  const pts = OCEAN_DRIVE_STREET_INPUT.oneWay.map(([x, z]) => {
    const w = miamiToWorld(x, z);
    return [w.x, w.z] as const;
  });
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  // Padded: points outside the box are nowhere near the widened road.
  placed = { line: new OdLine(pts), west: Math.min(...xs) - 20, east: Math.max(...xs) + 20, north: Math.min(...zs) - 20, south: Math.max(...zs) + 20 };
  return placed;
};

/** The full two-way cycle lane in world metres, including both edge lines. Same bends and endpoints as the paint. */
export function oceanDriveCycleBand(): number[] {
  const [start, end] = OCEAN_DRIVE_STREET_INPUT.cycle;
  return placedLine().line.band(start, end, OCEAN_DRIVE_SECTION.eastKerb, OCEAN_DRIVE_SECTION.islandEast);
}

/**
 * How far the world point (x, z) stands west of Ocean Drive's west kerb on the one-way blocks (m): negative on the
 * widened roadway between the mapped road's edge and the kerb, Infinity anywhere else (east of the centreline, past
 * either end of the run, or more than 8 m beyond the kerb). The placements (street lights, trees, furniture) treat it
 * as more carriageway, since the blockout's road ribbons are only the mapped 5 m.
 */
export function oceanDriveWestClearance(x: number, z: number): number {
  const p = placedLine();
  if (x < p.west || x > p.east || z < p.north || z > p.south) return Infinity;
  const { s, u } = p.line.project(x, z);
  if (s <= 0.01 || s >= p.line.length - 0.01 || u <= 0) return Infinity;
  const d = u - oceanDriveWestKerbAt(s, OCEAN_DRIVE_STREET_INPUT.cycle[1]);
  return d > 8 ? Infinity : d;
}

/**
 * The kerb's offset from a street's centreline on the side its normal (nx, nz) points to, at its world point (x, z),
 * where the street is one of Ocean Drive's one-way blocks and that side is the west (the hotels'): else null (use the
 * mapped half width).
 */
export function oceanDriveKerbOffset(streetId: string, x: number, z: number, nx: number, nz: number): number | null {
  if (!ONE_WAY_IDS.has(streetId)) return null;
  const { line } = placedLine();
  const { s } = line.project(x, z);
  const [ax, az] = line.at(Math.max(0, s - 0.5));
  const [bx, bz] = line.at(Math.min(line.length, s + 0.5));
  // Right of travel (west) is (-tz, tx).
  if (nx * -(bz - az) + nz * (bx - ax) <= 0) return null;
  return oceanDriveWestKerbAt(s, OCEAN_DRIVE_STREET_INPUT.cycle[1]);
}

import { miamiToWorld } from '@game/shared';
import {
  PAMM_BAY_STAIR,
  PAMM_CANOPY_BOTTOM,
  PAMM_CANOPY_TOP,
  PAMM_COLUMN,
  PAMM_GALLERY,
  PAMM_GALLERY_TOP,
  PAMM_HANGER,
  PAMM_LENGTH,
  PAMM_LOBBY_INSET,
  PAMM_LOBBY_TOP,
  PAMM_PARK_STAIR,
  PAMM_PLINTH,
  PAMM_WIDTH,
  insetGallery,
  pammColumns,
  pammGardens,
  pammPrisms,
  pammRand,
  pammXZ,
} from '@game/shared/miami-museum-park';
import { Builder, hex, lathe, type MassingSink, type V3, type XZ } from './massing-builder';

/**
 * The Pérez Art Museum Miami (landmark `perez-art-museum`, #1475), drawn into its tile's massing (miami-blockout-view.ts
 * massing) in place of its collider prisms, which are the last `PAMM_PRISM_COUNT` of its building (shared
 * world/miami/museum-park.ts has the design and the sources). No draw of its own; freed and cut with the tile.
 *
 * From the photos: a pale concrete plinth with a broad stone stair to the bay, a lighter one to the park; the gallery
 * block of sandblasted concrete over a glazed ground storey; slender concrete columns; the canopy, white steel beams
 * and joists under thin timber slats with the sky between them; the hanging gardens, planted tubes hung in groups (their
 * leaves: pamm-gardens.ts). Lit at night by pamm-light.ts.
 */
export const PAMM_PRISM_COUNT = pammPrisms().length;

/** The surfaces its night light (pamm-light.ts) picks out by colour: glazing, columns, step risers. */
export const PAMM_SURFACES = {
  glass: hex(0x2a3940),
  column: hex(0xcfccc4),
  columnDark: hex(0x2e2f30),
  riser: hex(0x8c877c),
} as const;

const DECK = hex(0xcac4b7);
const PLINTH_WALL = hex(0xb7b2a6);
const STEP = hex(0xd3ccbd);
const STEP_RISER = PAMM_SURFACES.riser;
const BENCH = hex(0x9a6a42);
const CONCRETE = hex(0xc6c1b6);
const SOFFIT = hex(0xa7a39a);
const ROOF = hex(0x8f8b84);
const GLASS = PAMM_SURFACES.glass;
const MULLION = hex(0x3b3f41);
const COLUMN = PAMM_SURFACES.column;
/** The columns' dark upper lengths (the photos: pale concrete to about head height and over, dark above). */
const COLUMN_DARK = PAMM_SURFACES.columnDark;
const STEEL = hex(0xdcdcd6);
const TIMBER = hex(0x7f6850);
const TIMBER_DARK = hex(0x6a5541);
const TIMBER_BAND = hex(0x786148);
const RAIL = hex(0x2b2c2d);
const POT = hex(0x2f302e);
/** The tubes' cores under their leaf cards (pamm-gardens.ts): deep shade greens, so the gaps between the cards read as depth. */
const GREENS = [hex(0x2c3d24), hex(0x34482a), hex(0x26361f), hex(0x3a4f2c)];
const GREEN_DARK = hex(0x1d2a17);
/** The planter ring at a tube's foot. */
const PLANTER = hex(0x3a3b39);

/** The canopy: primary beams across it every PRIMARY m, joists along it every JOIST m, the timber deck over them in bands SLAT_BAND m wide. */
const PRIMARY = 3.8;
const JOIST = 1.25;
const SLAT_BAND = 4.6;
/** How many bays the primary beams and the joists cut the canopy into (the night light's pendants hang between them). */
export const PAMM_CANOPY_GRID = { beams: Math.round(PAMM_LENGTH / PRIMARY), joists: Math.round(PAMM_WIDTH / JOIST) } as const;

/** Points and boxes in the canopy's frame (u, v, height over the base). */
class Pamm {
  readonly b: Builder;
  constructor(out: MassingSink, private readonly base: number) {
    this.b = new Builder(out);
  }
  at(u: number, v: number, y: number): V3 {
    const [x, z] = pammXZ(u, v);
    const w = miamiToWorld(x, z);
    return [w.x, this.base + y, w.z];
  }
  /** A box u0..u1, v0..v1, y0..y1; `skip`: t(op) u(nder) and the sides by the edge they stand on: w (u0) e (u1) n (v0) s (v1). */
  box(u0: number, u1: number, v0: number, v1: number, y0: number, y1: number, col: V3, skip = '', top?: V3): void {
    const c = this.at((u0 + u1) / 2, (v0 + v1) / 2, (y0 + y1) / 2);
    const q = (p: V3[], k: V3 = col) => this.b.poly(p, k, c);
    if (!skip.includes('t')) q([this.at(u0, v0, y1), this.at(u1, v0, y1), this.at(u1, v1, y1), this.at(u0, v1, y1)], top ?? col);
    if (!skip.includes('u')) q([this.at(u0, v0, y0), this.at(u1, v0, y0), this.at(u1, v1, y0), this.at(u0, v1, y0)]);
    if (!skip.includes('n')) q([this.at(u0, v0, y0), this.at(u1, v0, y0), this.at(u1, v0, y1), this.at(u0, v0, y1)]);
    if (!skip.includes('s')) q([this.at(u0, v1, y0), this.at(u1, v1, y0), this.at(u1, v1, y1), this.at(u0, v1, y1)]);
    if (!skip.includes('w')) q([this.at(u0, v0, y0), this.at(u0, v1, y0), this.at(u0, v1, y1), this.at(u0, v0, y1)]);
    if (!skip.includes('e')) q([this.at(u1, v0, y0), this.at(u1, v1, y0), this.at(u1, v1, y1), this.at(u1, v0, y1)]);
  }
  /** A wall panel on the outline edge p -> q (u, v), from y0 to y1, `d` out from it along `out` (unit u, v). */
  wall(p: XZ, q: XZ, y0: number, y1: number, out: XZ, d: number, col: V3): void {
    const [ou, ov] = [out[0] * d, out[1] * d];
    const pts = [this.at(p[0] + ou, p[1] + ov, y0), this.at(q[0] + ou, q[1] + ov, y0), this.at(q[0] + ou, q[1] + ov, y1), this.at(p[0] + ou, p[1] + ov, y1)];
    const [x, z] = pammXZ(out[0], out[1]);
    const [x0, z0] = pammXZ(0, 0);
    this.b.poly(pts, col, [x - x0, 0, z - z0], true);
  }
}

/** The floor under (u, v): a bay stair step, else the plinth. */
function floorAt(u: number, v: number): number {
  const S = PAMM_BAY_STAIR;
  if (u <= S.u0 || v < S.v0 || v > S.v1) return PAMM_PLINTH;
  const k = Math.min(S.steps - 1, Math.floor((u - S.u0) / ((S.u1 - S.u0) / S.steps)));
  return PAMM_PLINTH - (PAMM_PLINTH / (S.steps + 1)) * (k + 1);
}

/** Outward normals (u, v) of an outline counter-clockwise in the frame's (u, v) plane, by edge. */
function outward(ring: readonly XZ[]): XZ[] {
  let area = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) area += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  const s = area > 0 ? 1 : -1;
  return ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(s * (q[1] - p[1])) / l, (-s * (q[0] - p[0])) / l] as XZ;
  });
}

/** A flat cap over an outline of axis-aligned sides (the gallery's L): split into rectangles along u. */
function lCap(f: Pamm, ring: readonly XZ[], y: number, col: V3, up: boolean): void {
  const us = [...new Set(ring.map((p) => p[0]))].sort((a, b) => a - b);
  for (let i = 0; i + 1 < us.length; i++) {
    const um = (us[i]! + us[i + 1]!) / 2;
    const vs: number[] = [];
    for (let k = 0; k < ring.length; k++) {
      const p = ring[k]!, q = ring[(k + 1) % ring.length]!;
      if (p[1] === q[1] && Math.min(p[0], q[0]) < um && Math.max(p[0], q[0]) > um) vs.push(p[1]);
    }
    vs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < vs.length; k += 2) {
      const [u0, u1, v0, v1] = [us[i]!, us[i + 1]!, vs[k]!, vs[k + 1]!];
      const c = f.at((u0 + u1) / 2, (v0 + v1) / 2, y + (up ? -1 : 1));
      f.b.poly([f.at(u0, v0, y), f.at(u1, v0, y), f.at(u1, v1, y), f.at(u0, v1, y)], col, c);
    }
  }
}

/** Draws the museum (its base at y `base`) into a tile's massing arrays. */
export function pamm(out: MassingSink, base: number): void {
  const f = new Pamm(out, base);
  const S = PAMM_BAY_STAIR, P = PAMM_PARK_STAIR;
  const L = PAMM_LENGTH, W = PAMM_WIDTH;
  const FOOT = -0.6;

  // ---- The plinth: deck, walls, the bay stair between its cheeks, the park stair ----
  f.box(0, S.u0, 0, W, FOOT, PAMM_PLINTH, PLINTH_WALL, 'uw', DECK);
  f.box(S.u0, L, 0, S.v0, FOOT, PAMM_PLINTH, PLINTH_WALL, 'uw', DECK);
  f.box(S.u0, L, S.v1, W, FOOT, PAMM_PLINTH, PLINTH_WALL, 'uw', DECK);
  const run = (S.u1 - S.u0) / S.steps, rise = PAMM_PLINTH / (S.steps + 1);
  for (let k = 0; k < S.steps; k++) {
    const top = PAMM_PLINTH - rise * (k + 1);
    // Every third step is a deep seat with a timber top (the photos' seating steps).
    f.box(S.u0 + run * k, S.u0 + run * (k + 1), S.v0, S.v1, FOOT, top, STEP_RISER, 'unsw', k % 3 === 1 ? BENCH : STEP);
  }
  const prise = (PAMM_PLINTH - P.foot) / P.steps;
  for (let k = 0; k < P.steps; k++) {
    const top = PAMM_PLINTH - prise * (k + 1);
    f.box(P.u0, P.u1, W + P.depth * k, W + P.depth * (k + 1), FOOT, top, STEP_RISER, 'un', STEP);
  }
  // Rails: along the causeway edge and the stair's cheeks, and two handrails down the bay stair.
  const rail = (u0: number, v0: number, u1: number, v1: number, y0: number, y1: number) => {
    const n = Math.max(1, Math.round(Math.hypot(u1 - u0, v1 - v0) / 1.8));
    for (let i = 0; i <= n; i++) {
      const [u, v, y] = [u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * i) / n, y0 + ((y1 - y0) * i) / n];
      f.box(u - 0.03, u + 0.03, v - 0.03, v + 0.03, y, y + 1.05, RAIL, 'u');
    }
    // The top rail: a thin bar from end to end (a sloped one down the stair).
    const a = f.at(u0, v0, y0 + 1.05), b = f.at(u1, v1, y1 + 1.05);
    const [du, dv] = [u1 - u0, v1 - v0];
    const l = Math.hypot(du, dv);
    const [nu, nv] = [(-dv / l) * 0.03, (du / l) * 0.03];
    const side = (s: number): V3[] => {
      const [x0, z0] = pammXZ(nu * s, nv * s), [ox, oz] = pammXZ(0, 0);
      const [ex, ez] = [x0 - ox, z0 - oz];
      return [[a[0] + ex, a[1], a[2] + ez], [b[0] + ex, b[1], b[2] + ez], [b[0] + ex, b[1] + 0.05, b[2] + ez], [a[0] + ex, a[1] + 0.05, a[2] + ez]];
    };
    for (const s of [1, -1]) f.b.poly(side(s), RAIL, [(a[0] + b[0]) / 2, a[1] - 1, (a[2] + b[2]) / 2]);
    const top = side(1), bot = side(-1);
    f.b.poly([top[2]!, top[3]!, bot[3]!, bot[2]!], RAIL, [(a[0] + b[0]) / 2, a[1] - 1, (a[2] + b[2]) / 2]);
  };
  rail(0.3, 0.3, L - 0.3, 0.3, PAMM_PLINTH, PAMM_PLINTH);
  rail(S.u0, S.v0 - 0.3, L - 0.3, S.v0 - 0.3, PAMM_PLINTH, PAMM_PLINTH);
  rail(S.u0, S.v1 + 0.3, L - 0.3, S.v1 + 0.3, PAMM_PLINTH, PAMM_PLINTH);
  for (const v of [S.v0 + (S.v1 - S.v0) / 3, S.v0 + (2 * (S.v1 - S.v0)) / 3]) rail(S.u0 + run / 2, v, S.u1 - run / 2, v, PAMM_PLINTH - rise, rise);

  // ---- The gallery block: a glazed ground storey set back under a concrete box ----
  const lobby = insetGallery(PAMM_LOBBY_INSET);
  const lobbyOut = outward(lobby);
  lobby.forEach((p, i) => {
    const q = lobby[(i + 1) % lobby.length]!;
    const n = lobbyOut[i]!;
    f.wall(p, q, PAMM_PLINTH, PAMM_LOBBY_TOP, n, 0, GLASS);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const m = Math.max(1, Math.round(len / 2.6));
    for (let k = 1; k < m; k++) {
      const t = k / m;
      const [u, v] = [p[0] + (q[0] - p[0]) * t + n[0] * 0.06, p[1] + (q[1] - p[1]) * t + n[1] * 0.06];
      f.box(u - 0.06, u + 0.06, v - 0.06, v + 0.06, PAMM_PLINTH, PAMM_LOBBY_TOP, MULLION, 'tu');
    }
    f.wall(p, q, PAMM_PLINTH + 3.1, PAMM_PLINTH + 3.25, n, 0.08, MULLION);
  });
  const galOut = outward(PAMM_GALLERY);
  PAMM_GALLERY.forEach((p, i) => {
    const q = PAMM_GALLERY[(i + 1) % PAMM_GALLERY.length]!;
    const n = galOut[i]!;
    f.wall(p, q, PAMM_LOBBY_TOP, PAMM_GALLERY_TOP, n, 0, CONCRETE);
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const t = (a: number): XZ => [p[0] + ((q[0] - p[0]) * a) / len, p[1] + ((q[1] - p[1]) * a) / len];
    // A shadow reveal between the storeys, and on the long faces a big gallery window (the photos' glazed corners).
    f.wall(p, q, PAMM_LOBBY_TOP + 4.6, PAMM_LOBBY_TOP + 4.75, n, 0.02, SOFFIT);
    if (len > 30) {
      const w0 = len * (0.55 + pammRand(i, 9) * 0.1);
      f.wall(t(w0), t(len - 1.2), PAMM_LOBBY_TOP + 0.6, PAMM_LOBBY_TOP + 4.1, n, 0.03, GLASS);
      for (let a = w0 + 2.4; a < len - 1.3; a += 2.4) {
        const [u, v] = t(a);
        f.box(u - 0.05, u + 0.05, v - 0.05, v + 0.05, PAMM_LOBBY_TOP + 0.6, PAMM_LOBBY_TOP + 4.1, MULLION, 'tu');
      }
    }
    // The box's lower edge returns under it to the glazed storey (its soffit).
    const pi = lobby[i]!, qi = lobby[(i + 1) % lobby.length]!;
    const c = f.at((p[0] + q[0] + pi[0] + qi[0]) / 4, (p[1] + q[1] + pi[1] + qi[1]) / 4, PAMM_LOBBY_TOP + 1);
    f.b.poly([f.at(p[0], p[1], PAMM_LOBBY_TOP), f.at(q[0], q[1], PAMM_LOBBY_TOP), f.at(qi[0], qi[1], PAMM_LOBBY_TOP), f.at(pi[0], pi[1], PAMM_LOBBY_TOP)], SOFFIT, c);
  });
  lCap(f, PAMM_GALLERY, PAMM_GALLERY_TOP, ROOF, true);

  // ---- Columns ----
  const h = PAMM_COLUMN / 2;
  pammColumns().forEach(([u, v], i) => {
    const floor = floorAt(u, v);
    const split = PAMM_PLINTH + 5 + pammRand(i, 10) * 3;
    f.box(u - h, u + h, v - h, v + h, floor, split, COLUMN, 'tu');
    f.box(u - h, u + h, v - h, v + h, split, PAMM_CANOPY_BOTTOM, COLUMN_DARK, 'tu');
  });

  // ---- The canopy: primary beams across it, joists along it, timber slats on top ----
  const B0 = PAMM_CANOPY_BOTTOM;
  const JOIST_Y = B0 + 1.25;
  const SLAT_Y = PAMM_CANOPY_TOP - 0.14;
  // The edge: a fascia round it, white steel.
  f.box(0, L, 0, 0.35, B0 + 0.3, PAMM_CANOPY_TOP, STEEL);
  f.box(0, L, W - 0.35, W, B0 + 0.3, PAMM_CANOPY_TOP, STEEL);
  f.box(0, 0.35, 0.35, W - 0.35, B0 + 0.3, PAMM_CANOPY_TOP, STEEL);
  f.box(L - 0.35, L, 0.35, W - 0.35, B0 + 0.3, PAMM_CANOPY_TOP, STEEL);
  const np = PAMM_CANOPY_GRID.beams;
  for (let i = 1; i < np; i++) {
    const u = (L * i) / np;
    f.box(u - 0.17, u + 0.17, 0.35, W - 0.35, B0, JOIST_Y, STEEL, 'ns');
  }
  const nj = PAMM_CANOPY_GRID.joists;
  for (let j = 1; j < nj; j++) {
    const v = (W * j) / nj;
    f.box(0.35, L - 0.35, v - 0.06, v + 0.06, JOIST_Y, SLAT_Y, STEEL, 'we');
  }
  // The timber deck over the joists: one slab (slats a few centimetres apart shimmer at any distance), with the
  // slats' rhythm in its colour bands.
  const ns = Math.round(L / SLAT_BAND);
  for (let i = 0; i < ns; i++) {
    const [u0, u1] = [(L * i) / ns, (L * (i + 1)) / ns];
    f.box(u0, u1, 0.35, W - 0.35, SLAT_Y, PAMM_CANOPY_TOP, TIMBER_DARK, 'nswe', pammRand(i, 8) < 0.35 ? TIMBER_BAND : TIMBER);
  }

  // ---- The hanging gardens: planted tubes on hangers from the beams, a planter ring at the foot; their leaves are
  // cards over these cores (pamm-gardens.ts, a draw of their own) ----
  pammGardens().forEach((g, i) => {
    const c = f.at(g.u, g.v, 0);
    const y0 = base + B0;
    lathe(f.b, [c[0], c[2]], y0, [[0.06, 0], [0.06, -PAMM_HANGER + 0.1], [g.radius * 0.8, -PAMM_HANGER]], 4, POT);
    const foot = y0 - g.length;
    garden(f.b, c[0], c[2], y0 - PAMM_HANGER, g.length - PAMM_HANGER - 0.35, g.radius * 0.85, i);
    lathe(f.b, [c[0], c[2]], foot, [[0, 0], [g.radius * 0.75, 0], [g.radius * 0.8, 0.35], [g.radius * 0.6, 0.38]], 6, PLANTER);
  });
}

const SIDES = 6;
const RINGS = 6;

/** One planted tube's core: a ring stack with every vertex's radius and every face's green varied (its leaves are cards). */
function garden(b: Builder, cx: number, cz: number, top: number, length: number, r: number, seed: number): void {
  const ring: V3[][] = [];
  const turn = pammRand(seed, 6) * Math.PI * 2;
  for (let k = 0; k <= RINGS; k++) {
    const t = k / RINGS;
    const swell = t < 0.15 ? 0.85 + t : 1;
    const pts: V3[] = [];
    for (let s = 0; s < SIDES; s++) {
      const a = turn + (s / SIDES) * Math.PI * 2 + (k % 2) * (Math.PI / SIDES);
      const rr = r * swell * (0.7 + pammRand(seed * 97 + k * 13 + s, 11) * 0.75);
      pts.push([cx + Math.cos(a) * rr, top - length * t, cz + Math.sin(a) * rr]);
    }
    ring.push(pts);
  }
  for (let k = 0; k < RINGS; k++) {
    for (let s = 0; s < SIDES; s++) {
      const s1 = (s + 1) % SIDES;
      const [a, bb, c, d] = [ring[k]![s]!, ring[k]![s1]!, ring[k + 1]![s1]!, ring[k + 1]![s]!];
      const col = pammRand(seed * 31 + k * 7 + s, 12) < 0.25 ? GREEN_DARK : GREENS[Math.floor(pammRand(seed * 17 + k * 5 + s, 13) * GREENS.length)]!;
      const mid: V3 = [cx, (a[1] + d[1]) / 2, cz];
      b.poly([a, bb, c], col, mid);
      b.poly([a, c, d], col, mid);
    }
  }
}

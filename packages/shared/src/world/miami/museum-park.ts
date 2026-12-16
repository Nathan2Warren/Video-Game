/**
 * Museum Park's Pérez Art Museum Miami (1103 Biscayne Boulevard, Herzog & de Meuron 2013; landmark `perez-art-museum`,
 * #1475): its design as one source for the collider prisms (tools/miami/src/museum-park.ts writes them into
 * assets/miami/museum-park.json, which blockout.py builds in place of the museum's OSM parts) and the drawing
 * (client miami/pamm.ts).
 *
 * The museum shares one OSM building with the Frost Museum of Science (`MUSEUM_PARK_BUILDING`). Its parts there were a
 * 21 m slab over the whole canopy; the real building is open under it: a plinth over parking, the gallery block, slender
 * columns carrying a thin slatted timber canopy, hanging gardens, a broad stair down to the bay and a shorter one to the
 * park. Read from Commons photos (2014 to 2015; credits in docs/miami/approximations.md), the OSM canopy part (w316749780,
 * a 114.5 x 72.2 m rectangle) and the NOAA 2021 LiDAR (canopy top 23.3 m NAVD88, the deck between the two museums 6.1 m,
 * the bay walk 1.7 m, the park lawn by the museum 4.7 m).
 *
 * Frame: `u` runs along the canopy's long side from its west corner to its north corner (east-north-east), `v` across
 * it toward the park (south-south-east). Heights are metres over the building's base (ground.ts miamiBaseY: the lowest
 * ground under its corners, 2.04 m NAVD88 at the canopy's east corner when this was measured).
 */

export const MUSEUM_PARK_BUILDING = 'dt-w1381279639';

type XZ = readonly [number, number];

/** The canopy's west corner (u = 0, v = 0), packet-local metres, and its two axes (unit, horizontal x/z). */
export const PAMM_ORIGIN: XZ = [-5523.6, -1232.12];
export const PAMM_U: XZ = [0.905358, -0.424649];
export const PAMM_V: XZ = [0.424649, 0.905358];
/** The canopy's sides (m): u along the causeway side, v along the bay side. */
export const PAMM_LENGTH = 114.52;
export const PAMM_WIDTH = 72.17;

/** Heights over the base (m). The plinth is the deck between the museums (6.1 m NAVD88). */
export const PAMM_PLINTH = 4.05;
/** The gallery block: a glazed ground storey set back under a concrete box. */
export const PAMM_LOBBY_TOP = 9.05;
export const PAMM_GALLERY_TOP = 18.25;
/** The canopy: the underside of its beams and its slatted top (LiDAR 23.3 m NAVD88). */
export const PAMM_CANOPY_BOTTOM = 19.45;
export const PAMM_CANOPY_TOP = 21.25;

/** The bay stair: from the plinth's east edge (u) to the canopy's, between v0 and v1, each step this high. */
export const PAMM_BAY_STAIR = { u0: 100, u1: 114.52, v0: 7, v1: 65, steps: 14 } as const;
/** The park stair: down from the canopy's park edge (v = PAMM_WIDTH) to the lawn, between u0 and u1. */
export const PAMM_PARK_STAIR = { u0: 22, u1: 54, depth: 0.9, steps: 7, foot: 2.05 } as const;

/** The gallery block's outline (u, v), counter-clockwise on the map, and its glazed ground storey set back from it. */
export const PAMM_GALLERY: readonly XZ[] = [[15.5, 10.3], [85.2, 10.3], [85.2, 60.6], [32, 60.6], [32, 28.3], [15.5, 28.3]];
export const PAMM_LOBBY_INSET = 1.8;

/** Column side (m): slender square concrete columns from the plinth to the canopy's beams. */
export const PAMM_COLUMN = 0.7;

/** A point of the frame in packet-local metres. */
export const pammXZ = (u: number, v: number): [number, number] => [
  PAMM_ORIGIN[0] + PAMM_U[0] * u + PAMM_V[0] * v,
  PAMM_ORIGIN[1] + PAMM_U[1] * u + PAMM_V[1] * v,
];

/** Each tube hangs this far (m) below the canopy's beams on its hanger, a planted length under it. */
export const PAMM_HANGER = 0.6;

/** A small deterministic hash in [0, 1) (the columns' and gardens' irregularity). */
export const pammRand = (i: number, salt = 0): number => {
  let h = (i * 374761393 + salt * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const inGallery = (u: number, v: number, pad: number): boolean =>
  (u > 15.5 - pad && u < 85.2 + pad && v > 10.3 - pad && v < 28.3 + pad) || (u > 32 - pad && u < 85.2 + pad && v > 10.3 - pad && v < 60.6 + pad);

/**
 * The columns (u, v of their centres): a loose grid about 11.5 m by 12 m, kept clear of the gallery block and inside
 * the canopy's edge, each nudged up to 0.8 m (the real grid is irregular).
 */
export function pammColumns(): XZ[] {
  const out: XZ[] = [];
  let i = 0;
  for (let u = 5; u < PAMM_LENGTH - 2; u += 11.4) {
    for (let v = 4.5; v < PAMM_WIDTH - 2; v += 12.6) {
      i++;
      const cu = u + (pammRand(i, 1) - 0.5) * 1.6;
      const cv = v + (pammRand(i, 2) - 0.5) * 1.6;
      if (inGallery(cu, cv, 2.2)) continue;
      out.push([Math.round(cu * 100) / 100, Math.round(cv * 100) / 100]);
    }
  }
  return out;
}

/**
 * The hanging gardens: seven groups of 8 to 11 tubes (67 in all, published), along the bay and park verandas and the
 * west entrance. Each tube: (u, v) of its axis, its length (m, hanging from the canopy's beams) and its radius with the
 * planting. Tubes over the plinth keep 2.6 m of headroom; those over the bay stair hang lower.
 */
export function pammGardens(): { u: number; v: number; length: number; radius: number }[] {
  const groups: [number, number, number][] = [
    [93, 17, 10], [93, 33, 9], [93, 50, 11], [107, 42, 8], [46, 66.5, 10], [66, 66.5, 10], [8, 44, 9],
  ];
  const out: { u: number; v: number; length: number; radius: number }[] = [];
  let i = 0;
  for (const [gu, gv, n] of groups) {
    for (let k = 0; k < n; k++) {
      i++;
      const a = k * 2.399963 + pammRand(i, 3);
      const r = 0.9 + 2.4 * Math.sqrt((k + 0.5) / n);
      const u = gu + Math.cos(a) * r;
      const v = gv + Math.sin(a) * r * 0.8;
      const floor = u > PAMM_BAY_STAIR.u0 ? 1.2 : PAMM_PLINTH;
      const max = PAMM_CANOPY_BOTTOM - floor - 2.6;
      const length = Math.min(max, 8.53 + pammRand(i, 4) * (15.54 - 8.53));
      out.push({ u, v, length, radius: 0.36 + pammRand(i, 5) * 0.14 });
    }
  }
  return out;
}

/** One collider prism: bottom and top over the base (m) and its outline, packet-local, counter-clockwise on the map. */
export interface MuseumPrism {
  readonly role: string;
  readonly bottom: number;
  readonly top: number;
  readonly ring: readonly XZ[];
}

const quad = (u0: number, u1: number, v0: number, v1: number): XZ[] => [pammXZ(u0, v0), pammXZ(u1, v0), pammXZ(u1, v1), pammXZ(u0, v1)];

/** The museum's collider prisms, in the order blockout.py appends them (the drawing skips them by this count). */
export function pammPrisms(): MuseumPrism[] {
  const out: MuseumPrism[] = [];
  const S = PAMM_BAY_STAIR;
  // The plinth to the bay stair, with the stair's two cheeks.
  out.push({ role: 'plinth', bottom: 0, top: PAMM_PLINTH, ring: quad(0, S.u0, 0, PAMM_WIDTH) });
  out.push({ role: 'plinth', bottom: 0, top: PAMM_PLINTH, ring: quad(S.u0, S.u1, 0, S.v0) });
  out.push({ role: 'plinth', bottom: 0, top: PAMM_PLINTH, ring: quad(S.u0, S.u1, S.v1, PAMM_WIDTH) });
  const run = (S.u1 - S.u0) / S.steps;
  const rise = PAMM_PLINTH / (S.steps + 1);
  for (let k = 0; k < S.steps; k++) {
    out.push({ role: 'bay-step', bottom: 0, top: PAMM_PLINTH - rise * (k + 1), ring: quad(S.u0 + run * k, S.u0 + run * (k + 1), S.v0, S.v1) });
  }
  const P = PAMM_PARK_STAIR;
  const prise = (PAMM_PLINTH - P.foot) / P.steps;
  for (let k = 0; k < P.steps; k++) {
    out.push({ role: 'park-step', bottom: 0, top: PAMM_PLINTH - prise * (k + 1), ring: quad(P.u0, P.u1, PAMM_WIDTH + P.depth * k, PAMM_WIDTH + P.depth * (k + 1)) });
  }
  const ring = (pts: readonly XZ[]) => pts.map(([u, v]) => pammXZ(u, v));
  out.push({ role: 'lobby', bottom: 0, top: PAMM_LOBBY_TOP, ring: ring(insetGallery(PAMM_LOBBY_INSET)) });
  out.push({ role: 'gallery', bottom: PAMM_LOBBY_TOP, top: PAMM_GALLERY_TOP, ring: ring(PAMM_GALLERY) });
  out.push({ role: 'canopy', bottom: PAMM_CANOPY_BOTTOM, top: PAMM_CANOPY_TOP, ring: quad(0, PAMM_LENGTH, 0, PAMM_WIDTH) });
  const h = PAMM_COLUMN / 2;
  for (const [u, v] of pammColumns()) out.push({ role: 'column', bottom: 0, top: PAMM_CANOPY_BOTTOM, ring: quad(u - h, u + h, v - h, v + h) });
  return out;
}

/** The gallery outline set back by `d` (it is an L of axis-aligned sides in the frame: each side moves in by d). */
export function insetGallery(d: number): XZ[] {
  const [[a0, b0], [a1], , [a3, b3], , [, b5]] = PAMM_GALLERY as [XZ, XZ, XZ, XZ, XZ, XZ];
  return [[a0 + d, b0 + d], [a1 - d, b0 + d], [a1 - d, b3 - d], [a3 + d, b3 - d], [a3 + d, b5 - d], [a0 + d, b5 - d]];
}

/** The canopy rectangle (packet-local): blockout.py cuts the building's own prisms out of it. */
export const pammCut = (): XZ[] => quad(0, PAMM_LENGTH, 0, PAMM_WIDTH);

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

/*
 * ---- The Phillip and Patricia Frost Museum of Science (1101 Biscayne Boulevard, Grimshaw 2017; landmark `frost-science`) ----
 *
 * The same OSM building's other half. Its parts there were slabs of 24 to 31 m over the whole campus (the open plaza
 * and courtyard included); the real museum stands on the deck the two museums share (LiDAR 6.1 m NAVD88): a north wing
 * along the causeway ramp and a west wing on Biscayne Boulevard, white and banded, joined round the planetarium by a
 * raised curved arm; the white planetarium sphere on the corner, sunk into the deck; the aquarium, a rounded ship's bow
 * whose upper storeys flare over its lower galleries, open-air viewing decks on its bow and top (the Vista) under a white
 * tensile cover; an open, shaded plaza between them that opens south to the park. Read from the NOAA 2021 LiDAR (the
 * deck +4.03 m over the base, wing roofs +24.3 and +24.75, the Vista +24.15, its cover to +27.1, bridges +16.8, rooftop
 * plant +28.3 and a core to +32), a sphere fit to its returns (13.24 m radius, centre +8.28 m: the shell is wider than
 * the published 67 ft dome inside it), the OSM parts (w484587351 the wings, w551736013 the aquarium, w484587349 the
 * planetarium) and Commons photos (credits in docs/miami/approximations.md).
 *
 * Packet-local x/z throughout (the wings are not square to one frame); heights over the same base as PAMM's.
 */

/** The deck the museum stands on (the plaza; the same deck as PAMM's plinth). */
export const FROST_DECK = PAMM_PLINTH;
export { FROST_STAIRS } from './frost-stairs';
/** Storey pitch of the wings (5 levels over the deck to the roofs). */
export const FROST_LEVEL = 5.06;
export const FROST_NORTH_TOP = 24.35;
export const FROST_WEST_TOP = 24.75;
/** The raised arm round the planetarium: open under it at the plaza (one storey up). */
export const FROST_ARM_BOTTOM = FROST_DECK + FROST_LEVEL;
/** The aquarium: lower viewing deck, bow deck and Vista. */
export const FROST_AQ_LOW = 10.9;
export const FROST_BOW_DECK = 16.8;
export const FROST_VISTA = 24.15;
/** The bridges' decks (LiDAR +16.8) and the thickness under them. */
export const FROST_BRIDGE = 16.8;
export const FROST_BRIDGE_DEPTH = 1.2;

/** The planetarium sphere: centre (packet-local x/z) and height over the base, radius (LiDAR fit). */
export const FROST_SPHERE = { x: -5661.9, z: -1151.05, y: 8.28, r: 13.24 } as const;
/** The Vista's tensile cover over the Gulf Stream tank: centre, rim radius, rim and crown heights. */
export const FROST_COVER = { x: -5620.4, z: -1123.7, r: 13.9, rim: 26.15, crown: 27.1 } as const;
/** The tank's open top seen from the Vista (radius). */
export const FROST_TANK_R = 15.24;
export const FROST_TANK = { x: -5620.4, z: -1123.7, radius: FROST_TANK_R, height: 8.23, top: FROST_VISTA };
export const FROST_LENS = { x: -5617, z: -1129.5, radius: 4.725, tilt: 21 * Math.PI / 180 };

/** Straight generators join the tilted acrylic to the level, eccentric tank rim. */
export function frostConePoint(a: number, v: number): [number, number, number] {
  const l = FROST_LENS, t = FROST_TANK;
  const x = Math.cos(a), z = Math.sin(a);
  return [
    (l.x + x * l.radius) * (1 - v) + (t.x + x * t.radius) * v,
    t.top - (t.height - z * l.radius * Math.sin(l.tilt)) * (1 - v),
    (l.z + z * l.radius * Math.cos(l.tilt)) * (1 - v) + (t.z + z * t.radius) * v,
  ];
}


/** The museum's site on the deck: blockout.py cuts the building's own prisms out of it (the building outline's west half). */
export const FROST_SITE: readonly XZ[] = [
  [-5560.01, -1133.88], [-5566.55, -1192.73], [-5573.87, -1208.06], [-5593.43, -1199.14], [-5645.97, -1174.04],
  [-5648.5, -1172.72], [-5648.45, -1170.4], [-5655.05, -1167.36], [-5656.63, -1163.2], [-5658.77, -1164.04],
  [-5661.03, -1164.5], [-5663.32, -1164.57], [-5665.6, -1164.22], [-5667.79, -1163.49], [-5669.81, -1162.4],
  [-5671.6, -1160.97], [-5673.13, -1159.25], [-5674.33, -1157.29], [-5675.17, -1155.16], [-5675.61, -1152.91],
  [-5675.66, -1150.62], [-5675.32, -1148.36], [-5674.57, -1146.19], [-5673.45, -1144.18], [-5672.01, -1142.4],
  [-5670.28, -1140.89], [-5674.09, -1136.41], [-5673.77, -1129.8], [-5675.25, -1129.41], [-5675.69, -1126.29],
  [-5675.17, -1095.81], [-5648.7, -1091.21], [-5640.3, -1090.16], [-5631.3, -1094.36], [-5631.02, -1097.73],
  [-5585.9, -1116.65], [-5586.85, -1119.24],
];

/** The north wing along the causeway ramp (OSM w484587351's north arm). */
export const FROST_NORTH_WING: readonly XZ[] = [
  [-5646.0, -1174.0], [-5645.4, -1151.5], [-5637.8, -1151.1], [-5582.4, -1176.0], [-5585.6, -1182.6], [-5593.4, -1199.1],
];
/** The west wing on Biscayne Boulevard (OSM w484587351's south arm). */
export const FROST_WEST_WING: readonly XZ[] = [
  [-5674.4, -1096.3], [-5675.4, -1126.6], [-5668.1, -1130.0], [-5650.9, -1130.5], [-5650.7, -1124.8], [-5649.9, -1093.5],
];
/** The aquarium's outline at its widest (OSM w551736013, simplified; convex). */
export const FROST_AQUARIUM: readonly XZ[] = [
  [-5575.93, -1170.89], [-5578.31, -1170.21], [-5633.71, -1143.36], [-5638.07, -1140.63], [-5639.8, -1138.65],
  [-5641.32, -1135.82], [-5642.55, -1131.39], [-5642.08, -1107.94], [-5640.28, -1103.55], [-5637.68, -1100.25],
  [-5632.0, -1097.74], [-5627.06, -1098.08], [-5606.09, -1107.57], [-5601.71, -1111.38], [-5573.01, -1154.35],
  [-5571.8, -1159.29], [-5572.21, -1168.04], [-5572.83, -1169.42], [-5574.3, -1170.54],
];
/** The aquarium's long axis (unit x/z, toward the bow) and how far back from the bow's tip its upper storeys stop. */
export const FROST_BOW_AXIS: XZ = [0.7071, -0.7071];
export const FROST_BOW_DEPTH = 9;

/** The arm round the planetarium: an annular band about the sphere's centre (radii, angles atan2(dz, dx) in degrees). */
export const FROST_ARM = { r0: 16.4, r1: 21.6, a0: -14, a1: 68, steps: 7 } as const;
/** The tall curved core on the arm's outer side (LiDAR +31.4). */
export const FROST_CORE = { r0: 19.2, r1: 22.2, a0: 24, a1: 46, top: 31.4 } as const;
export const FROST_CORE_STEPS = 3;

/** The south stair from the plaza to the park: along the site edge from `at` (unit `along`, out `out`). */
export const FROST_STAIR = { at: [-5649.2, -1091.27] as XZ, along: [0.9923, 0.1239] as XZ, out: [-0.1239, 0.9923] as XZ, u0: 0.3, u1: 8.2, tread: 0.42, steps: 9, foot: 1.45 } as const;

/** Signed area (positive: the winding PAMM's rings use). */
export const ringArea = (r: readonly XZ[]): number => {
  let a = 0;
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!, q = r[(i + 1) % r.length]!;
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};
const ccw = (r: readonly XZ[]): XZ[] => (ringArea(r) >= 0 ? [...r] : [...r].reverse());

/** A convex ring moved in by `d` (each side parallel, the corners mitred). */
export function insetConvex(ring: readonly XZ[], d: number): XZ[] {
  const r = ccw(ring);
  const n = r.length;
  const lines = r.map((p, i) => {
    const q = r[(i + 1) % n]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    // Inward normal for the positive winding.
    const nx = -(q[1] - p[1]) / l, nz = (q[0] - p[0]) / l;
    return { p: [p[0] + nx * d, p[1] + nz * d] as XZ, dir: [(q[0] - p[0]) / l, (q[1] - p[1]) / l] as XZ };
  });
  return lines.map((b, i) => {
    const a = lines[(i + n - 1) % n]!;
    const den = a.dir[0] * b.dir[1] - a.dir[1] * b.dir[0];
    if (Math.abs(den) < 1e-6) return b.p;
    const t = ((b.p[0] - a.p[0]) * b.dir[1] - (b.p[1] - a.p[1]) * b.dir[0]) / den;
    return [a.p[0] + a.dir[0] * t, a.p[1] + a.dir[1] * t] as XZ;
  });
}

/** A convex ring cut to the side of a line where dot(p - o, n) <= 0. */
export function clipConvex(ring: readonly XZ[], o: XZ, n: XZ): XZ[] {
  const s = (p: XZ) => (p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1];
  const out: XZ[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!, q = ring[(i + 1) % ring.length]!;
    const sp = s(p), sq = s(q);
    if (sp <= 0) out.push(p);
    if ((sp < 0 && sq > 0) || (sp > 0 && sq < 0)) {
      const t = sp / (sp - sq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/** The bow's tip (the aquarium's farthest point along its axis) and the line its upper storeys stop at. */
export function frostBowLine(): { tip: XZ; at: XZ } {
  let tip = FROST_AQUARIUM[0]!;
  const along = (p: XZ) => p[0] * FROST_BOW_AXIS[0] + p[1] * FROST_BOW_AXIS[1];
  for (const p of FROST_AQUARIUM) if (along(p) > along(tip)) tip = p;
  return { tip, at: [tip[0] - FROST_BOW_AXIS[0] * FROST_BOW_DEPTH, tip[1] - FROST_BOW_AXIS[1] * FROST_BOW_DEPTH] };
}
/** The aquarium's upper storeys (over the bow deck): the outline less the bow. */
export const frostUpper = (): XZ[] => clipConvex(ccw(FROST_AQUARIUM), frostBowLine().at, FROST_BOW_AXIS);

/** A point at radius r, angle a (degrees) about the sphere's centre. */
export const frostPolar = (r: number, a: number): XZ => {
  const t = (a * Math.PI) / 180;
  return [FROST_SPHERE.x + Math.cos(t) * r, FROST_SPHERE.z + Math.sin(t) * r];
};
/** An annular band's outline (outer arc out, inner arc back). */
export function frostBand(r0: number, r1: number, a0: number, a1: number, steps: number): XZ[] {
  const out: XZ[] = [];
  for (let i = 0; i <= steps; i++) out.push(frostPolar(r1, a0 + ((a1 - a0) * i) / steps));
  for (let i = steps; i >= 0; i--) out.push(frostPolar(r0, a0 + ((a1 - a0) * i) / steps));
  return ccw(out);
}
/** The arm's columns at the plaza (x/z of their centres). */
export function frostArmColumns(): XZ[] {
  const A = FROST_ARM;
  const r = (A.r0 + A.r1) / 2;
  return [6, 24, 42, 58].map((a) => frostPolar(r, a));
}

/** A box (x/z ring) about centre c, `h` along unit axis d and `w` across it. */
export function frostBox(c: XZ, d: XZ, h: number, w: number): XZ[] {
  const [ax, az] = [d[0] * h, d[1] * h], [bx, bz] = [-d[1] * w, d[0] * w];
  return ccw([[c[0] - ax - bx, c[1] - az - bz], [c[0] + ax - bx, c[1] + az - bz], [c[0] + ax + bx, c[1] + az + bz], [c[0] - ax + bx, c[1] - az + bz]]);
}
const NORTH_AXIS: XZ = [0.9025, -0.4307];
/** The bridges: across the slot (west wing to aquarium) and the courtyard (north wing to aquarium), and at the roofs. */
export const FROST_BRIDGES: readonly { ring: XZ[]; top: number }[] = [
  { ring: frostBox([-5646.4, -1113.5], [1, 0], 4.6, 2.0), top: FROST_BRIDGE },
  { ring: frostBox([-5626.0, -1151.6], [0.41, 0.912], 5.8, 1.8), top: FROST_BRIDGE },
  { ring: frostBox([-5596.8, -1164.8], [0.41, 0.912], 5.8, 1.8), top: FROST_BRIDGE },
  { ring: frostBox([-5611.4, -1158.2], [0.41, 0.912], 5.8, 2.2), top: FROST_VISTA },
];
/** The shade over the slot: the west wing's roof run out over the plaza (LiDAR +24.1 a strip 5 m wide). */
export const FROST_SHADE = { ring: ccw([[-5650.8, -1099.5], [-5645.2, -1100.0], [-5645.6, -1127.0], [-5650.8, -1127.0]]), bottom: 23.25, top: FROST_VISTA } as const;
/** Rooftop plant and cores (LiDAR +28.3, +32). */
export const FROST_PLANT: readonly { ring: XZ[]; bottom: number; top: number }[] = [
  { ring: frostBox([-5630.0, -1172.0], NORTH_AXIS, 9.5, 3.6), bottom: FROST_NORTH_TOP, top: 28.3 },
  { ring: frostBox([-5661.0, -1107.5], [0, 1], 4.5, 9.0), bottom: FROST_WEST_TOP, top: 28.3 },
  { ring: frostBox([-5655.0, -1107.5], [0, 1], 4.5, 3.0), bottom: 28.3, top: 32.0 },
];
/** The arm's end, run on to the west wing's north face. */
export const FROST_ARM_LINK: XZ[] = frostBox([-5656.0, -1131.6], [0, 1], 2.6, 4.2);

/** The sphere's collider: polygon slices from the deck up, each as wide as the sphere anywhere in it. */
export function frostSphereSlices(): { bottom: number; top: number; r: number }[] {
  const S = FROST_SPHERE;
  const cuts = [FROST_DECK, S.y, 14.5, 19, S.y + S.r];
  return cuts.slice(0, -1).map((b, i) => {
    const t = cuts[i + 1]!;
    // The widest the sphere is over [b, t].
    const dy = b <= S.y && t >= S.y ? 0 : Math.min(Math.abs(b - S.y), Math.abs(t - S.y));
    return { bottom: b, top: t, r: Math.sqrt(S.r * S.r - dy * dy) };
  });
}
/** A regular n-gon about (x, z) whose sides clear radius r. */
export const frostCircle = (x: number, z: number, r: number, n: number): XZ[] => {
  const R = r / Math.cos(Math.PI / n);
  return ccw(Array.from({ length: n }, (_, i) => [x + Math.cos((i / n) * Math.PI * 2) * R, z + Math.sin((i / n) * Math.PI * 2) * R] as XZ));
};

/** The site ring the plinth is built to: the site, its open east side run 0.3 m on to meet the deck's OSM prism (cut that far back). */
export function frostPlinth(): XZ[] {
  const r = ccw(FROST_SITE);
  // The east side runs from the site's first point to its second: move both 0.3 m east-ish (out of the site).
  const [p, q] = [FROST_SITE[0]!, FROST_SITE[1]!];
  const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [nx, nz] = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
  // Out of the site: away from its centroid.
  const c = FROST_SITE.reduce((s, v) => [s[0] + v[0] / FROST_SITE.length, s[1] + v[1] / FROST_SITE.length], [0, 0]);
  const sgn = (p[0] - c[0]) * nx + (p[1] - c[1]) * nz > 0 ? 0.3 : -0.3;
  return r.map((v) => (v === p || v === q ? ([v[0] + nx * sgn, v[1] + nz * sgn] as XZ) : v));
}

/** The museum's collider prisms, in the order blockout.py appends them (before PAMM's; the drawing skips both by count). */
export function frostPrisms(): MuseumPrism[] {
  const out: MuseumPrism[] = [];
  out.push({ role: 'frost-plinth', bottom: 0, top: FROST_DECK, ring: frostPlinth() });
  const S = FROST_STAIR;
  const rise = (FROST_DECK - S.foot) / S.steps;
  const st = (u: number, v: number): XZ => [S.at[0] + S.along[0] * u + S.out[0] * v, S.at[1] + S.along[1] * u + S.out[1] * v];
  for (let k = 0; k < S.steps; k++) {
    out.push({ role: 'frost-step', bottom: 0, top: FROST_DECK - rise * (k + 1), ring: ccw([st(S.u0, S.tread * k), st(S.u1, S.tread * k), st(S.u1, S.tread * (k + 1)), st(S.u0, S.tread * (k + 1))]) });
  }
  out.push({ role: 'frost-north', bottom: 0, top: FROST_NORTH_TOP, ring: ccw(FROST_NORTH_WING) });
  out.push({ role: 'frost-west', bottom: 0, top: FROST_WEST_TOP, ring: ccw(FROST_WEST_WING) });
  const A = FROST_ARM;
  out.push({ role: 'frost-arm', bottom: FROST_ARM_BOTTOM, top: FROST_NORTH_TOP, ring: frostBand(A.r0, A.r1, A.a0, A.a1, A.steps) });
  out.push({ role: 'frost-arm', bottom: FROST_ARM_BOTTOM, top: FROST_NORTH_TOP, ring: FROST_ARM_LINK });
  const C = FROST_CORE;
  out.push({ role: 'frost-core', bottom: FROST_ARM_BOTTOM, top: C.top, ring: frostBand(C.r0, C.r1, C.a0, C.a1, FROST_CORE_STEPS) });
  // The arm's columns are drawn only: the wings hold it (a collider each would cost the building's chunk budget).
  out.push(...frostGalleries());
  const V = FROST_COVER;
  // Keep players on the rim of the pool. The sail itself is fabric.
  out.push({ role: 'frost-cover', bottom: FROST_VISTA, top: FROST_VISTA + 0.45, ring: frostCircle(V.x, V.z, V.r, 10) });
  for (const b of FROST_BRIDGES) out.push({ role: 'frost-bridge', bottom: b.top - FROST_BRIDGE_DEPTH, top: b.top, ring: b.ring });
  out.push({ role: 'frost-shade', bottom: FROST_SHADE.bottom, top: FROST_SHADE.top, ring: [...FROST_SHADE.ring] });
  for (const p of FROST_PLANT) out.push({ role: 'frost-plant', bottom: p.bottom, top: p.top, ring: p.ring });
  const P = FROST_SPHERE;
  for (const s of frostSphereSlices()) out.push({ role: 'frost-sphere', bottom: s.bottom, top: s.top, ring: frostCircle(P.x, P.z, s.r, 10) });
  return out;
}

/** The site (packet-local): blockout.py cuts the building's own prisms out of it. */
export const frostCut = (): XZ[] => ccw(FROST_SITE);
/** Every bespoke prism of the building, in blockout order: Frost's, then PAMM's (the client skips them all by count). */
export const museumParkPrisms = (): MuseumPrism[] => [...frostPrisms(), ...pammPrisms()];


/** The two balconies either side of the lightwell face the tilted lens.
 * The top storey is a deck, not a solid all the way down to the plaza. */
export function frostGalleries(): MuseumPrism[] {
  const out: MuseumPrism[] = [];
  const add = (role: string, bottom: number, top: number, ring: readonly XZ[]) =>
    out.push({ role, bottom, top, ring: ccw(ring) });
  const a = FROST_AQUARIUM;
  const bow = FROST_BOW_DECK;
  // The two returns leave an opening to the park, with structural support
  // for both the lower gallery and the high roof.
  add('frost-return', 0, FROST_VISTA, [[-5598,-1145],[-5585,-1151],[-5582,-1145],[-5595,-1139]]);
  add('frost-return', 0, FROST_VISTA, [[-5639,-1107],[-5631,-1104],[-5632,-1101],[-5640,-1104]]);
  add('frost-deep', FROST_AQ_LOW - 0.5, FROST_AQ_LOW, [
    [-5642.3,-1124],[-5594,-1147],[-5590,-1131],[-5603,-1111],[-5631,-1101],[-5641,-1106],
  ]);
  add('frost-bow', bow - 0.5, bow, [
    ...a.slice(6, 14), [-5601,-1117], [-5607,-1122], [-5625,-1117], [-5631,-1133],
  ]);
  add('frost-bow', bow - 0.5, bow, [
    [-5631,-1133],[-5626,-1142],[-5607,-1141],[-5607,-1122],[-5601,-1117],
    ...a.slice(14), ...a.slice(0, 7),
  ]);
  add('frost-vista', FROST_VISTA - 0.5, FROST_VISTA, frostUpper());
  // Section envelopes of the tank above head height. No sealed box across the oculus.
  const t = FROST_TANK, l = FROST_LENS;
  for (let i = 0; i < 3; i++) {
    const v = (i + 0.5) / 3;
    const y = t.top - t.height + i * t.height / 3;
    add('frost-vessel', y, y + t.height / 3, frostCircle(
      l.x + v * (t.x - l.x), l.z + v * (t.z - l.z), l.radius + v * (t.radius - l.radius), 10));
  }
  return out;
}

export { FERRE_WALKS, FERRE_RAIL } from './ferre-park';

import { polygonInside } from '../block';
import type { MiamiBlockout } from './blockout';
import type { BlockoutPart } from './blockout-physics';
import type { MiamiGroundField } from './ground';
import { groundPackTileKey } from './ground-pack';
import { MIAMI_TILE, tileAt } from './grid';
import { BAYFRONT_GROUND, BAYFRONT_GROUND_STEP } from './bayfront-ground-data';
import { miamiToWorld, navd88ToGameY } from './frame';
import { BayfrontBuilder, siteParts, type Plan, type Point3 } from './bayfront-shapes';
import { DECK_TOP } from './marina';
import { marketSteps } from './bayside-market';
import { buildStages } from './bayfront-stages';
import { memorial } from './bayfront-memorial';
import { baywalkSeating } from './baywalk-seating';
import { BAYFRONT_BUILDINGS } from './bayfront-ids';

export { BAYFRONT_BUILDINGS, BayfrontBuilder, marketSteps };
export { MARKET_SIGNS } from './bayside-market';
export { TORCH, TORCH_FLAME_HEIGHT } from './bayfront-memorial';
export type { BayfrontBatch, Plan, Point3 } from './bayfront-shapes';

// OSM w587693059. The surveyed centre is slightly north of the POI (n5613530547).
export const PEPPER: Plan = [-5369.86, 62.1];
export const BASIN_RADIUS = 24.37;
export const PEPPER_APRON_RADIUS = 27.4;
const cream = 0xe2d4b9;
const iron = 0x3a5555;
const concrete = 0xcbbda7;

/** The DEM includes the depressed bowl. Use the surrounding plaza for the
 * level basin, and carry the outer wall down to the lowest sample. */
export function pepperLevels(b: BayfrontBuilder) {
  let base = -Infinity, foot = Infinity;
  for (let i = 0; i < 96; i++) {
    const a = i * Math.PI / 48;
    const y = b.ground(PEPPER[0] + BASIN_RADIUS * Math.cos(a), PEPPER[1] + BASIN_RADIUS * Math.sin(a));
    base = Math.max(base, y);
    foot = Math.min(foot, y);
  }
  return { base, foot: foot - 0.1, water: base + 0.33 };
}

function fountain(b: BayfrontBuilder): void {
  const [x, z] = PEPPER;
  const { base, foot } = pepperLevels(b);
  const arc = (i: number, r: number, h: number): Point3 => [
    x + Math.cos((i * Math.PI) / 48) * r,
    base + h,
    z + Math.sin((i * Math.PI) / 48) * r,
  ];
  const band = (r: number, h: number, end: number, top: number, tint: number, solid = true, spill?: [number, number]) => {
    if (!solid && !b.visual) return;
    const wash = spill && [spill[0], spill[0], spill[1], spill[1]] as const;
    for (let i = 0; i < 96; i++) {
      b.quad(arc(i, r, h), arc(i + 1, r, h), arc(i + 1, end, top), arc(i, end, top), tint, solid, wash);
    }
  };
  // Light from the outer jets catches the coping and fades into the plaza.
  // The client tints these strengths with the same cue as the arches.
  band(BASIN_RADIUS, foot - base, BASIN_RADIUS, 0.48, concrete, true, [0, 0.11]);
  band(BASIN_RADIUS, 0.48, 23.43, 0.48, cream, true, [0.15, 0.28]);
  band(23.43, 0.48, 23.43, 0.06, 0x398487, true, [0.3, 0]);
  // The same shallow tiled floor and sloping approach under the rendering
  // and the player controller, including where the DEM dips below sea level.
  const approach = (i: number) => {
    const inner = arc(i, BASIN_RADIUS, 0.08);
    const outer = arc(i, PEPPER_APRON_RADIUS, 0);
    outer[1] = b.ground(outer[0], outer[2]) + 0.09;
    // Follow the crest of the convex bank without introducing a dip on flatter stretches.
    const course = (t: number): Point3 => {
      const [u, , v] = arc(i, BASIN_RADIUS + (PEPPER_APRON_RADIUS - BASIN_RADIUS) * t, 0);
      return [u, Math.max(inner[1] + (outer[1] - inner[1]) * t, b.ground(u, v) + 0.13), v];
    };
    const skirt: Point3 = [outer[0], outer[1] - 0.18, outer[2]];
    return [inner, course(1 / 3), course(2 / 3), outer, skirt] as const;
  };
  let near = approach(0);
  for (let i = 0; i < 96; i++) {
    const next = approach(i + 1);
    b.face([[x, base + 0.06, z], arc(i + 1, 23.43, 0.06), arc(i, 23.43, 0.06)], [0, 1, 2], 0x277779);
    b.quad(near[0], next[0], next[1], near[1], i % 4 ? 0xd7c6ac : 0xcab89f, true, [0.09, 0.09, 0.045, 0.045]);
    b.quad(near[1], next[1], next[2], near[2], i % 4 ? 0xe0d1ba : 0xd3c3a9, true, [0.045, 0.045, 0.013, 0.013]);
    b.quad(near[2], next[2], next[3], near[3], i % 4 ? 0xd7c6ac : 0xcab89f, true, [0.013, 0.013, 0, 0]);
    if (b.visual) b.quad(near[3], next[3], next[4], near[4], 0x998471, false);
    near = next;
  }
  if (!b.visual) return;
  // Travertine coping and a dark inset tile course above the waterline.
  band(24.42, 0.34, 24.42, 0.47, 0xefe2c8, false, [0.09, 0.15]);
  band(23.41, 0.33, 23.41, 0.44, 0x247883, false, [0.34, 0.3]);
  b.glow = 0.12;
  for (let i = 0; i < 96; i++) {
    b.quad(arc(i, 23.41, 0.485), arc(i + 0.022, 23.41, 0.485), arc(i + 0.022, 24.4, 0.485), arc(i, 24.4, 0.485), 0x958872, false);
  }
  b.glow = 0;
  // Water and running jets live on a separate moving surface. Sunken rings show through it.
  for (const r of [5.2, 13.6, 21.2]) {
    b.glow = 3.8;
    band(r, 0.29, r + 0.32, 0.29, 0x47e8ea, false);
    b.glow = 0;
    band(r - 0.09, 0.28, r, 0.3, 0x1b6e77, false);
  }
}

// Control vertices of the NOAA CUSP bank, north to south. The last kink is
// smoothed across the landing. The ramp ties each coping height back to grade.
export const BAYWALK: Plan[] = [
  [-5272.57, -171.02],
  [-5304.37, -103.12],
  [-5306.93, -93.7],
  [-5328.6, -44.91],
  [-5330.04, -40.04],
  [-5330.5, -24.02],
  [-5328.4, 14.08],
  [-5324.33, 56.69],
  [-5323.84, 82.41],
  [-5325.97, 90.4],
  [-5341.25, 125.81],
  [-5343.11, 132.69],
  [-5343.38, 140.22],
  [-5342.84, 150.49],
  [-5339.01, 163.05],
  [-5334.02, 173.4],
  [-5323.86, 190.77],
  [-5321.36, 202.19],
  [-5320.55, 249.04],
];
// Estimated NAVD88 metres, #1341 controls 5c-bayfront-092-008 and -029.
const crest = (z: number) => navd88ToGameY(1.352 - 0.019 * Math.min(1, Math.max(0, (z + 160) / 395)));

function along(a: Plan, b: Plan, t: number): Plan {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function railing(b: BayfrontBuilder, a: Plan, end: Plan, y: number, color = iron): void {
  const length = Math.hypot(a[0] - end[0], a[1] - end[1]);
  const count = Math.ceil(length / 2.1);
  for (let i = 0; i < count; i++) {
    const [x, z] = along(a, end, i / count);
    b.box(x, y + 0.545, z, 0.085, 1.09, 0.085, 0, color, false);
  }
  b.beam(a, end, y + 1.08, 0.073, 0.085, color);
  b.beam(a, end, y + 0.51, 0.049, 0.053, color, false);
  b.beam(a, end, y + 0.25, 0.049, 0.053, color, false);
}

// Miami DDA reports 36 Baywalk lights in the park. Estimated distances along
// the bank start either side of the two shelters, then keep the pier gates clear.
const BAYWALK_LIGHTS = [6, 28, 41, 63, ...Array.from({ length: 32 }, (_, i) => 71.8 + i * 11.8)];
const PIER_GATES = [-161, -150, -129, -118, 218, 229, 240];

/** The north promenade passes behind two 5 m-deep waterfront kiosks. */
export const walkWidth = (z: number) => 5 + 7 * Math.min(1, Math.max(0, (-90 - z) / 13));

// Both edges follow the same bend points and kiosk widening as the paved Baywalk.
const edge = (inland: boolean) => BAYWALK.map(([x, z]) => {
  const p = miamiToWorld(inland ? x - walkWidth(z) : x, z);
  return [p.x, p.z] as const;
});
const baywalkRing = [...edge(false), ...edge(true).reverse()];
const west = Math.min(...baywalkRing.map(([x]) => x));
const east = Math.max(...baywalkRing.map(([x]) => x));
const fountainCentre = miamiToWorld(...PEPPER);

export function bayfrontPavedAt(x: number, z: number): boolean {
  if ((x - fountainCentre.x) ** 2 + (z - fountainCentre.z) ** 2 <= PEPPER_APRON_RADIUS ** 2) return true;
  return x >= west && x <= east && polygonInside(baywalkRing, x, z);
}

// Include the four-metre inland apron that slopes back down to the lawn.
// Decorative exclusions still stop at the promenade border.
export function baywalkAt(x: number, z: number): boolean {
  return x >= west - 4 && x <= east && (polygonInside(baywalkRing, x, z) || polygonInside(baywalkRing, x + 4, z));
}

// Only the coping follows the seawall datum. The plaza behind it rises
// toward Pepper Fountain, then dips again south of the bend. Sample both
// sides of the border and the middle of the approach on each paving joint.
function walkSection(b: BayfrontBuilder, [x, z]: Plan, descent = 0) {
  const y = crest(z);
  const w = walkWidth(z);
  const land = (d: number, floor: number, lift = 0.13): Point3 => {
    const ground = b.ground(x - d, z) + lift;
    const top = Math.max(floor, ground);
    return [x - d, top + (ground - top) * descent, z];
  };
  const coping: Point3 = [x - 0.6, y, z];
  // South of the last pier the river path (w50433794) is lower than the
  // promenade. Ease the paving down to grade, leaving the seawall level.
  const border = land(w, y);
  // The bank dips under the inland half of the landing. Taper the overlay
  // from 13 to 9 cm so there is no high lip at that low point.
  const lift = 0.13 - 0.04 * descent;
  const shoulder = land(w + 0.35, y, lift);
  const edge = land(w + 4, -Infinity, 0.1);
  const mid = land(w + (0.35 + 4) / 2, (shoulder[1] + edge[1]) / 2, lift);
  const foot: Point3 = [edge[0], edge[1] - 0.22, z];
  const ramp = descent > 0 ? land(1.2, y, 0.11) : undefined;
  return { coping, ramp, border, shoulder, mid, edge, foot };
}

// The thin joint follows the same crossfall as the panel.
function joint([x, y, z]: Point3, [u, h, v]: Point3, t: number): Point3 {
  return [x + (u - x) * t, y + (h - y) * t + 0.008, z + (v - z) * t];
}

function baywalk(b: BayfrontBuilder): void {
  // The same shared corners on adjacent strips prevent cracks at every bend.
  const panel = (left: Point3, nextLeft: Point3, nextRight: Point3, right: Point3, color: number) => {
    b.quad(left, nextLeft, nextRight, right, color);
    if (b.visual) b.walkPanels.push([left, nextLeft, nextRight, right]);
  };
  const seaward = ([x, y, z]: Point3): Point3 => [x + 1.22, y, z];
  const inset = ([x, y, z]: Point3, d: number): Point3 => [x - d, y, z];
  let distance = 0, lamp = 0;
  let row = walkSection(b, BAYWALK[0]!);
  for (let i = 1; i < BAYWALK.length; i++) {
    const a = BAYWALK[i - 1]!,
      end = BAYWALK[i]!;
    const point = ([x, z]: Plan, d: number, h = 0): Point3 => [x + d, crest(z) + h, z];
    b.finish = 'concrete';
    b.quad(point(a, 0.62, -4), point(end, 0.62, -4), point(end, 0.62), point(a, 0.62), 0xb6a991);
    b.finish = 'stone';
    for (const [u, v, color] of [
      [0.62, -0.32, cream],
      [-0.32, -0.6, 0x926747],
    ] as const) {
      b.quad(point(a, v), point(end, v), point(end, u), point(a, u), color);
    }
    const len = Math.hypot(a[0] - end[0], a[1] - end[1]);
    const panels = Math.ceil(len / 2);
    for (let j = 1; j <= panels; j++) {
      // Only the last three panels (~5.9 m) descend. A narrow raised strip
      // under the final lamp keeps its base flush with the coping.
      const descent = i === BAYWALK.length - 1 ? Math.max(0, 1 - (panels - j) / 3) : 0;
      const next = walkSection(b, along(a, end, j / panels), descent);
      let path = row.coping;
      const nextPath = next.ramp ?? next.coping;
      if (next.ramp) {
        path = row.ramp ?? inset(row.coping, 0.6);
        const curb = inset(row.coping, 0.45), nextCurb = inset(next.coping, 0.45);
        panel(curb, nextCurb, next.coping, row.coping, 0xd2c3ae);
        panel(path, nextPath, nextCurb, curb, 0x926747);
      }
      panel(row.border, next.border, nextPath, path, 0xd2c3ae);
      panel(row.shoulder, next.shoulder, next.border, row.border, 0x9f7658);
      panel(row.mid, next.mid, next.shoulder, row.shoulder, concrete);
      panel(row.edge, next.edge, next.mid, row.mid, concrete);
      if (b.visual) {
        baywalkSeating(b, row.border, next.border, distance + (j - 1) * len / panels, BAYWALK_LIGHTS);
        // Match the coping from -0.60 to +0.62 without extending light over the sea.
        b.walkPanels.push([row.coping, next.coping, seaward(next.coping), seaward(row.coping)]);
        b.quad(row.foot, next.foot, next.edge, row.edge, 0x998471, false);
        b.quad(
          joint(path, nextPath, 0), joint(path, nextPath, 0.018),
          joint(row.border, next.border, 0.018), joint(row.border, next.border, 0),
          0x92836d, false
        );
      }
      row = next;
    }
    const n = Math.ceil(len / 2.5);
    for (let j = 0; j < n; j++) {
      const p = along(a, end, j / n),
        q = along(a, end, (j + 1) / n);
      const z = (p[1] + q[1]) / 2;
      if (!PIER_GATES.some((gate) => Math.abs(z - gate) < 2.4)) {
        railing(b, p, q, crest(z));
      }
    }
    const yaw = Math.atan2(end[0] - a[0], end[1] - a[1]);
    while (lamp < BAYWALK_LIGHTS.length && BAYWALK_LIGHTS[lamp]! < distance + len) {
      const [x, z] = along(a, end, (BAYWALK_LIGHTS[lamp++]! - distance) / len);
      if (PIER_GATES.some((gate) => Math.abs(z - gate) < 2.5)) continue;
      const p = miamiToWorld(x - 0.86, z);
      b.lamps.push([p.x, crest(z), p.z, yaw]);
      // Only the straight lower shaft is solid. The curved arm clears walkers.
      if (!b.visual) b.box(x - 0.86, crest(z) + 1.5, z, 0.14, 3, 0.14, 0, iron, true);
    }
    distance += len;
  }
  // Close the exposed end below the paving without putting a vertical
  // collider across the route back from the river.
  if (b.visual && row.ramp) {
    const rim = [row.edge, row.mid, row.shoulder, row.border, row.ramp, inset(row.coping, 0.45), row.coping, seaward(row.coping)];
    const foot = ([x, , z]: Point3): Point3 => [x, row.coping[1] - 1, z];
    for (let i = 1; i < rim.length; i++) {
      const left = rim[i - 1]!, right = rim[i]!;
      b.quad(left, foot(left), foot(right), right, 0x998471, false);
    }
  }
}

// OSM centre lines. The seventh, w484563418, is already a Miamarina deck in harbour.ts.
export const PARK_PIERS: Record<string, Plan[]> = {
  w925596949: [
    [-5327.96, 218.34],
    [-5310.28, 218.09],
    [-5309.33, 239.84],
    [-5325.47, 240.14],
  ],
  w925596950: [
    [-5309.82, 228.69],
    [-5326.59, 229.08],
  ],
  w484563419: [
    [-5286.42, -112.63],
    [-5298.15, -118.13],
  ],
  w301237011: [
    [-5277.92, -161.3],
    [-5264.67, -155.38],
    [-5269.71, -144.25],
    [-5283.15, -150.26],
  ],
  w301237031: [
    [-5293.16, -129.09],
    [-5281.26, -123.51],
    [-5292.41, -99.99],
  ],
  w301237033: [
    [-5261.15, -167.36],
    [-5266.25, -156.09],
  ],
};

// Leave open passages through the two pier-head shelters. The original
// solid massing blocked all four approaches between the walk and the slips.
function pierShelters(b: BayfrontBuilder): void {
  for (const id of ['dt-w301237018', 'dt-w301237028']) {
    const { ring, base, height } = b.building(id);
    const roof = base + height;
    b.slab(ring, roof - 0.18, roof, 0x468685);
    b.slab(ring, roof - 0.25, roof - 0.18, cream);
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        q = ring[(i + 1) % ring.length]!;
      if (Math.hypot(q[0] - a[0], q[1] - a[1]) < 10) continue;
      for (const t of [0.23, 0.5, 0.77]) {
        const [x, z] = along(a, q, t);
        b.box(x, base + height / 2 - 0.12, z, 0.14, height - 0.24, 0.14, 0.42, iron);
      }
      b.beam(a, q, roof - 0.32, 0.16, 0.14, iron);
    }
  }
  b.site();
}

// The three mapped southern approaches start partway up the paved slope.
// Keep their bearings, but begin the level timber at the inside edge of the
// coping. Otherwise the beam and its piles form a step across the ramp.
function pierEnd(p: Plan, other: Plan): Plan {
  const [x, z] = BAYWALK.at(-2)!;
  const [u, v] = BAYWALK.at(-1)!;
  if (p[1] < z || p[1] > v) return p;
  const offset = ([px, pz]: Plan) => px - (x + ((pz - z) * (u - x)) / (v - z) - 0.32);
  const a = offset(p), b = offset(other);
  return a < 0 && b > 0 ? along(p, other, -a / (b - a)) : p;
}

// The centre lines meet at the ends of two square-cut beams. Fill the
// outside of the turn up to the intersection of their outer edges.
function pierCorner(b: BayfrontBuilder, p: Plan, next: Plan, yaw: number, half: number, y: number): void {
  const turn = Math.atan2(next[1] - p[1], next[0] - p[0]);
  const side = half * Math.sign(Math.sin(turn - yaw));
  const edge = (angle: number): Plan => [p[0] + side * Math.sin(angle), p[1] - side * Math.cos(angle)];
  const a = edge(yaw), c = edge(turn);
  const run = Math.abs(side * Math.tan((turn - yaw) / 2));
  const corner: Plan = [a[0] + run * Math.cos(yaw), a[1] + run * Math.sin(yaw)];
  b.slab([p, a, corner, c], y - 0.3, y + 0.022, 0xb89572);
}

function piers(b: BayfrontBuilder): void {
  pierShelters(b);
  // Short approach to the existing w484563418 deck, just above its lip.
  const ramp = (d: number, side: number): Point3 => {
    const x = -5392.98 + 0.408 * d + 0.913 * side,
      z = -294.16 - 0.913 * d + 0.408 * side;
    return [x, d < 0 ? b.ground(x, z) + 0.02 : DECK_TOP + 0.025, z];
  };
  b.quad(ramp(-3, -1), ramp(-3, 1), ramp(0.15, 1), ramp(0.15, -1), concrete);
  for (const path of Object.values(PARK_PIERS)) {
    for (let i = 1; i < path.length; i++) {
      const a = pierEnd(path[i - 1]!, path[i]!),
        end = pierEnd(path[i]!, path[i - 1]!);
      const y = crest(a[1]) + 0.025;
      const yaw = Math.atan2(end[1] - a[1], end[0] - a[0]);
      const length = Math.hypot(a[0] - end[0], a[1] - end[1]);
      b.finish = 'timber';
      const width = 2.6;
      b.beam(a, end, y - 0.15, 0.3, width, 0x9c7d62);
      const next = path[i + 1];
      if (next) pierCorner(b, end, next, yaw, width / 2, y);
      for (let j = 0, n = Math.ceil(length / 5); j <= n; j++) {
        const [x, z] = along(a, end, j / n);
        for (const sign of [-1, 1])
          b.box(x - sign * Math.sin(yaw) * 1.07, y - 2.5, z + sign * Math.cos(yaw) * 1.07, 0.24, 5, 0.24, yaw, 0x725744);
      }
      if (!b.visual) continue;
      // Inset planks sit flush on the beam. Keep both faces where the two
      // might belong to different tiles and be culled independently.
      const p = miamiToWorld(...a), q = miamiToWorld(...end);
      const lo = tileAt(Math.min(p.x, q.x) - width / 2, Math.min(p.z, q.z) - width / 2);
      const hi = tileAt(Math.max(p.x, q.x) + width / 2, Math.max(p.z, q.z) + width / 2);
      const bottom = lo.tx === hi.tx && lo.tz === hi.tz ? 'covered' : 'closed';
      for (let j = 0, n = Math.ceil(length / 0.24); j < n; j++) {
        const [x, z] = along(a, end, (j + 0.5) / n);
        const wood = [0xbe9f7d, 0xc6a27e, 0xb79573][j % 3]!;
        b.box(x, y + 0.011, z, length / n - 0.014, 0.022, width - 0.01, yaw, wood, false, bottom);
      }
    }
  }
  b.finish = 'stone';
}

// Gate gaps on the west side of the two recreation compounds, OSM w441835954 and w1161844915.
const playground: Plan[] = [
  [-5404.8, 167.6],
  [-5407.2, 172.8],
  [-5407.4, 176.1],
  [-5406.5, 179.2],
  [-5404.6, 181.8],
  [-5402, 183.7],
  [-5398.8, 184.6],
  [-5395.6, 184.4],
  [-5392.5, 183.2],
  [-5390.1, 181],
  [-5388.5, 178.2],
  [-5388, 175],
  [-5388.5, 171.8],
  [-5390.1, 168.9],
  [-5395.6, 164.8],
  [-5396.5, 163.2],
  [-5395.9, 158.3],
  [-5396.4, 156.5],
  [-5399.2, 154.1],
  [-5401, 153.6],
  [-5402.8, 153.8],
  [-5404.5, 154.6],
  [-5405.9, 155.8],
  [-5406.7, 157.5],
  [-5407, 159.3],
  [-5406.7, 161.1],
  [-5404.5, 165.1],
];
const dogRun: Plan[] = [
  [-5377.2, 214.3],
  [-5368.1, 217.8],
  [-5334.4, 216.2],
  [-5335.9, 203.9],
  [-5342.6, 190.9],
  [-5352.1, 184.8],
  [-5359.4, 182.9],
  [-5360.9, 189.4],
  [-5367.1, 189.4],
];

function play(b: BayfrontBuilder): void {
  for (const ring of [playground, dogRun]) {
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        end = ring[(i + 1) % ring.length]!;
      const y = b.ground(...a);
      if (i !== 0) railing(b, a, end, y);
      else {
        const d = 1.1 / Math.hypot(end[0] - a[0], end[1] - a[1]);
        railing(b, a, along(a, end, 0.5 - d), y);
        railing(b, along(a, end, 0.5 + d), end, y);
      }
    }
  }
  const y = b.ground(-5399, 174);
  b.slab(playground, y - 0.04, y + 0.065, 0xaa7150, false);
  for (const x of [-5401, -5396]) {
    for (const dx of [-1, 1]) for (const dz of [-1, 1]) b.box(x + dx, y + 1.6, 174 + dz, 0.11, 3.2, 0.11, 0, iron);
    b.box(x, y + 1.2, 174, 2.2, 0.16, 2.2, 0, 0xd9b670);
    for (const side of [-1, 1])
      b.quad(
        [x - 1.45, y + 3.12, 174 + 1.45 * side],
        [x + 1.45, y + 3.12, 174 + 1.45 * side],
        [x + 1.45, y + 3.91, 174],
        [x - 1.45, y + 3.91, 174],
        0x16898f
      );
    b.quad([x - 0.54, y + 1.27, 175], [x + 0.54, y + 1.27, 175], [x + 0.54, y + 0.12, 178], [x - 0.54, y + 0.12, 178], 0xf4b646);
  }
  b.box(-5398.5, y + 1.2, 174, 3, 0.15, 1.2, 0, 0x8a6342);
  for (let j = 0; j < 6; j++) b.box(-5352 + j * 1.25, b.ground(-5352, 203) + 0.48, 203, 0.1, 0.96, 0.1, 0, j % 2 ? cream : 0x227879);
}

export function* parkSteps(b: BayfrontBuilder): Generator<void> {
  yield* buildStages(b);
  yield;
  b.site();
  memorial(b);
  yield;
  fountain(b);
  yield;
  baywalk(b);
  yield;
  piers(b);
  yield;
  play(b);
}

export function buildPark(b: BayfrontBuilder): void {
  // Physics needs the completed mesh before indexing it by tile.
  const steps = parkSteps(b);
  while (!steps.next().done) { /* drain */ }
}

// A room and the prediction world can construct the park long before
// approaching Downtown. Site meshes bake absolute heights here, unlike
// prisms which look up their ground when streamed. Fill only missing
// samples for this build, without marking a live tile as resident.
function colliderGround(field: MiamiGroundField | null): MiamiGroundField | null {
  if (!field?.pending || field.step !== BAYFRONT_GROUND_STEP) return field;
  let tiles: Map<number, Float32Array> | undefined;
  for (const region of BAYFRONT_GROUND) {
    const key = groundPackTileKey(region);
    if (field.tiles.has(key) || !field.pending(key)) continue;
    const values = new Float32Array((MIAMI_TILE / field.step + 1) ** 2);
    for (const run of region.runs) {
      for (let i = 1; i < run.length; i++) values[run[0]! + i - 1] = navd88ToGameY(run[i]! * 0.001);
    }
    (tiles ??= new Map(field.tiles)).set(key, values);
  }
  return tiles ? { ...field, tiles } : field;
}

const cache = new WeakMap<MiamiBlockout, readonly BlockoutPart[]>();
export function bayfrontParts(d: MiamiBlockout, field: MiamiGroundField | null): readonly BlockoutPart[] {
  if (field === null && cache.has(d)) return cache.get(d)!;
  if (![...BAYFRONT_BUILDINGS].every((id) => d.ids.includes(id))) return [];
  const ground = colliderGround(field);
  const b = new BayfrontBuilder(d, ground, false);
  buildPark(b);
  const market = new BayfrontBuilder(d, ground, false);
  const steps = marketSteps(market);
  while (!steps.next().done) { /* drain */ }
  const parts = [...siteParts(b, -100000), ...siteParts(market, -110000)];
  if (field === null) cache.set(d, parts);
  return parts;
}

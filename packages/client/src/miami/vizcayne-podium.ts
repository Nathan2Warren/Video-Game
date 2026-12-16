import { prismCap } from '@game/shared/miami-blockout-code';
import { baysOf, edgeFrames, offsetRing, type EdgeFrame, type TowerCanopy } from '@game/shared/miami-towers';
import { GlassStyle, linear, WallStyle } from './podium-kit';

type Point = readonly [number, number, number];
type Plan = readonly [number, number];
type Look = readonly [number, number, number, number];
interface Surface {
  quad(a: Point, b: Point, c: Point, d: Point, n: Point, uv: Look, colour: Point, look: Look): void;
}
interface Slots { wall: Surface & {
  readonly vertices: number;
  pos: number[]; nrm: number[]; uv: number[]; look: number[]; col: number[]; idx: number[];
}; glass: Surface; detail: Surface }
const up: Point = [0, 1, 0];

/** The lower stone courses and double-height lofts wrap NE 2nd and Biscayne.
 * Keep the kit's recessed lobby bays, doors, address atlas and canopy hardware. */
export function vizcayneFront(
  { wall, glass }: Slots, f: EdgeFrame, base: number, foot: number, roof: number, bayM: number,
  canopy: TowerCanopy | undefined, label: (u: number, y: number, h: number, w: number, out: number, name: string) => void,
): void {
  const bays = baysOf(f.len, bayM), bw = f.len / bays;
  const south = canopy?.shape === 'glass';
  const door = canopy ? (canopy.u0 + canopy.u1) / 2 : -100;
  const at = (u: number, y: number, d: number): Point => [f.ax + u * f.dx + d * f.nx, base + y, f.az + u * f.dz + d * f.nz];
  const front: Point = [f.nx, 0, f.nz];
  const stone = linear('#e2cbb2'), cream = linear('#fcfaf4'), clay = linear(south ? '#a86450' : '#af7266');
  const brass = linear('#b7a384'), bronze = linear('#503d35'), steel = linear('#b0c6cb');
  const panel: Look = [WallStyle.Panel, 2, 1, 1], trim: Look = [WallStyle.Metal, 0, 0, 0];
  const bar = (l: number, r: number, a: number, b: number, d: number, colour: Point, look = panel) =>
    wall.quad(at(l, a, d), at(r, a, d), at(r, b, d), at(l, b, d), front, [l, a, r, b], colour, look);
  const pier = (c: number, w: number, lo: number, hi: number, back: number, out: number, colour: Point) => {
    bar(c - w, c + w, lo, hi, out, colour);
    for (const side of [-1, 1]) {
      const u = c + side * w;
      wall.quad(at(u, lo, back), at(u, lo, out), at(u, hi, out), at(u, hi, back),
        [side * f.dx, 0, side * f.dz], [back, lo, out, hi], colour, panel);
    }
  };
  const transfer = foot + (roof - foot) * 0.36;
  // Two lower window courses and eight residential rows behind the double-height loft grid.
  glass.quad(at(0, foot, 0), at(f.len, foot, 0), at(f.len, roof, 0), at(0, roof, 0), front,
    [0, foot, f.len, roof], linear('#1162a3'), [GlassStyle.Office, bw / 4, foot, (roof - foot) / 10]);
  for (let k = 0; k <= bays; k++) {
    const u = k * bw;
    const narrow = f.len < 5;
    pier(u, narrow ? 0.09 : 0.39, foot, roof, 0, 0.31, cream);
    if (!narrow && k > 0 && k < bays) bar(u - 0.39, u + 0.39, foot, transfer, 0.34, stone);
    if (k < bays && !narrow) {
      for (let i = 1; i < 4; i++) {
        const center = u + bw * i / 4;
        bar(center - 0.06, center + 0.06, foot, roof, 0.11, steel, trim);
      }
    }
    if (!canopy || k === bays) continue;
    const c = u + bw / 2;
    if (Math.abs(c - door) < 1.1 * bw) continue;
    const cloth = linear(south ? '#243963' : ['#963431', '#78312c', '#346159'][k % 3]!);
    // Individual pitched awnings leave glimpses of the transoms between neighbours.
    const l = u + 0.42, r = u + bw - 0.42;
    wall.quad(at(l, 3.9, 1.51), at(r, 3.9, 1.51), at(r, 4.6, 0), at(l, 4.6, 0),
      [f.nx * 0.42, 0.907, f.nz * 0.42], [l, 0, r, 1.67], cloth, trim);
    bar(l, r, 3.47, 3.9, 1.51, cloth, trim);
    bar(l, r, 2.85, 3, -0.15, brass, trim);
    bar(l, r, 0, 0.56, 0.08, stone);
    for (const offset of [-1.1, 0, 1.1]) bar(c + offset - 0.05, c + offset + 0.05, 0.56, 3.47, -0.13, steel, trim);
  }
  for (let k = 0; k < 10; k++) {
    const y = foot + (roof - foot) * k / 10;
    bar(0, f.len, y, y + (k < 3 ? 0.74 : k % 2 ? 0.54 : 0.12), 0.18, k < 3 ? stone : cream);
  }
  bar(0, f.len, roof - 1.7, roof, 0.33, cream);
  bar(0, f.len, transfer, transfer + 0.83, 0.24, cream);
  if (!canopy) return;
  const half = bw * 1.06;
  // Rose stone surrounds, bronze transoms, and a row of recessed loggias.
  for (const side of [-1, 1]) {
    pier(door + side * bw * 0.5, 0.59, -0.12, foot, -0.25, 0.51, clay);
    pier(door + side * half, 0.57, -0.12, transfer, -0.2, 0.54, clay);
    bar(door + side * 1.52 - 0.075, door + side * 1.52 + 0.075, 0, 3.5, -0.07, brass, trim);
  }
  bar(door - half, door + half, canopy.y + 0.12, foot + 0.65, 0.49, clay);
  for (let k = -1; k <= 1; k++) pier(door + k * bw * 0.65, 0.34, foot, transfer, 0, 0.53, clay);
  for (const y of [foot, foot + 4.8, transfer - 1.1]) {
    bar(door - half, door + half, y, y + 1.25, 0.56, clay);
    bar(door - half, door + half, y + 1.25, y + 1.36, 0.56, brass, trim);
  }
  bar(door - half, door + half, transfer + 0.28, transfer + 0.56, 0.32, cream);
  bar(door - bw / 2, door + bw / 2, 2.74, 3.58, 0.09, bronze, trim);
  bar(door - bw / 2, door + bw / 2, 2.68, 2.75, 0.1, brass, trim);
  if (canopy.text) label(door, 3.17, 0.54, 4.4, 0.12, canopy.text);
  // A second transom and narrow bronze rails frame the glass doors.
  for (const d of [-1, 1]) {
    const center = door + d * bw;
    for (const offset of [-1.12, 0, 1.12]) bar(center + offset - 0.06, center + offset + 0.06, 0, canopy.y, -0.13, brass, trim);
    bar(center - 2.1, center + 2.1, 2.66, 2.78, -0.13, brass, trim);
    bar(center - 2.1, center + 2.1, 0, 0.23, -0.13, bronze, trim);
  }
  if (!south) {
    // Back the kit's raised number with a bronze fascia.
    bar(canopy.u0, canopy.u1, canopy.y + canopy.thick, canopy.y + canopy.thick + 0.99, canopy.out - 0.18, bronze, trim);
    bar(canopy.u0, canopy.u1, canopy.y + canopy.thick + 0.99, canopy.y + canopy.thick + 1.08, canopy.out - 0.17, brass, trim);
  }
}

/** One amenity terrace. Distances run west-to-east along the South lobby
 * elevation, and inland from NE 2nd. All pools are finishes over the same slab. */
export function vizcayneDeck(
  { wall, glass, detail }: Slots, ring: Plan[], y: number, southEdge: number, coarse: boolean,
  chair: (x: number, z: number, yaw: number) => void,
): void {
  const frames = edgeFrames(ring), f = frames[southEdge]!;
  const at = (u: number, v: number, h: number): Point =>
    [f.ax + f.dx * u - f.nx * v, y + h, f.az + f.dz * u - f.nz * v];
  const stone = linear('#f4e9d4'), plaster = linear('#fffaf5'), green = linear('#68823d');
  const paving: Look = [WallStyle.Deck, 0.6, 0, 0], plain: Look = [WallStyle.Panel, 0, 0, 0];
  const cap = prismCap([ring.map(([x, z]) => [x, z])]);
  const lift = ([x, z]: Plan, h: number): Point => [x, y + h, z];
  const start = wall.vertices;
  for (const [x, z] of cap.ring) {
    wall.pos.push(x, y, z);
    wall.nrm.push(...up);
    wall.uv.push(x, z);
    wall.col.push(...stone);
    wall.look.push(...paving);
  }
  for (const i of cap.tris) wall.idx.push(start + i);
  const inner = offsetRing(ring, -0.32);
  for (const [i, edge] of frames.entries()) {
    const j = (i + 1) % ring.length;
    for (const side of [-1, 1]) {
      const points = side === 1 ? ring : inner;
      const a = points[i]!, b = points[j]!;
      wall.quad(lift(a, 0), lift(b, 0), lift(b, 1.16), lift(a, 1.16), [edge.nx * side, 0, edge.nz * side], [0, 0, edge.len, 1.16], plaster, plain);
    }
    wall.quad(lift(ring[i]!, 1.16), lift(ring[j]!, 1.16), lift(inner[j]!, 1.16), lift(inner[i]!, 1.16), up, [0, 0, edge.len, 0.32], plaster, plain);
  }
  // A scalloped lap pool between the shafts, with the two shorter pools flanking
  // the sun court. Cross-sections give real changes of width without water overlap.
  const pool = (u: number, v: number, angle: number, length: number, radius: number, lap = false) => {
    const du = Math.cos(angle), dv = Math.sin(angle);
    const p = (s: number, t: number, h: number) => at(u + s * du - t * dv, v + s * dv + t * du, h);
    const steps = lap ? 30 : 12;
    const width = (i: number) => radius - (lap ? 0.48 * Math.cos(i * Math.PI / 3) : 0) - Math.max(0, 2 - Math.min(i, steps - i)) ** 2 * 0.46;
    const tile = linear('#11b9c3');
    for (let k = 0; k < steps; k++) {
      const a = k * length / steps, b = (k + 1) * length / steps;
      const r = width(k), s = width(k + 1);
      glass.quad(p(a, -r, 0.21), p(b, -s, 0.21), p(b, s, 0.21), p(a, r, 0.21), up, [a, -r, b, s], tile, [GlassStyle.Water, 0, 0, 0]);
      for (const side of [-1, 1]) {
        const l = side * r, m = side * s, e = side * 0.43;
        wall.quad(p(a, l, 0.29), p(b, m, 0.29), p(b, m + e, 0.29), p(a, l + e, 0.29), up, [a, 0, b, 0.43], plaster, plain);
      }
    }
    for (const t of [0, length]) {
      const d = t ? 0.43 : -0.43, r = width(0) + 0.43;
      wall.quad(p(t, -r, 0.29), p(t, r, 0.29), p(t + d, r, 0.29), p(t + d, -r, 0.29), up, [-r, 0, r, 0.43], plaster, plain);
    }
    for (let i = 0; i < (coarse ? 2 : 4); i++) {
      const side = i % 2 ? 1 : -1;
      const [x, , z] = p(length * (i < 2 ? 0.36 : 0.64), side * (radius + 2.2), 0);
      chair(x, z, angle + Math.atan2(-f.dz, f.dx) + side * Math.PI / 2);
    }
  };
  pool(8, 51, -Math.PI / 4, 27, 4, true);
  pool(9, 17, 0, 24.5, 5.5);
  pool(40, 23, Math.PI / 2, 24, 5.5);

  // A round sun court at the fork and a diagonal path between the two arms.
  const court = (i: number, r: number, h: number) =>
    at(31.4 + r * Math.cos(i * Math.PI / 12), 25 + r * Math.sin(i * Math.PI / 12), h);
  const sand = linear('#e4c99e');
  for (let i = 0; i < 24; i++) {
    wall.quad(court(i, 0.02, 0.36), court(i, 6.5, 0.36), court(i + 1, 6.5, 0.36), court(i + 1, 0.02, 0.36),
      up, [0, 0, 6.5, 1.7], stone, plain);
    wall.quad(court(i, 6.5, 0.36), court(i, 6.88, 0.36), court(i + 1, 6.88, 0.36), court(i + 1, 6.5, 0.36),
      up, [0, 0, 0.38, 1.7], sand, plain);
  }
  wall.quad(at(32, 21, 0.32), at(35, 24, 0.32), at(47, 12, 0.32), at(44, 9, 0.32),
    up, [0, 0, 4.2, 17], stone, paving);

  // A sail over the projecting corner of the deck and planters around
  // the pool court. The fabric rises towards the centre of the canopy.
  const shade = (u: number, v: number) => {
    const point = (i: number, radius: number, height: number) =>
      at(u + Math.cos(i * Math.PI / 4) * radius, v + Math.sin(i * Math.PI / 4) * radius, height);
    for (let i = 0; i < 8; i++) {
      const h = (k: number) => k % 2 ? 3.4 : 4.5;
      wall.quad(point(i, 5.8, h(i)), point(i + 1, 5.8, h(i + 1)), point(i + 1, 0.3, 6.4), point(i, 0.3, 6.4),
        up, [0, 0, 4, 5], i % 2 ? plaster : stone, plain);
      if (i % 2 === 0) {
        const a = i * Math.PI / 4;
        for (const sign of [-1, 1]) wall.quad(point(i, 5.8, 0), point(i + 0.07, 5.8, 0), point(i + 0.07, 5.8, 4.5), point(i, 5.8, 4.5),
          [sign * Math.cos(a), 0, -sign * Math.sin(a)], [0, 0, 0.3, 4.5], plaster, plain);
      }
    }
  };
  shade(61, 8);
  // The palm crowns are folded blades with an arch and a drooping tip.
  const bark = linear('#95795a'), leaf = linear('#497339');
  const palm = (u: number, v: number, i: number) => {
    const h = 6 + (i * 7 % 5) * 0.74;
    const radial = (r: number, a: number, height: number) => at(u + r * Math.cos(a), v + r * Math.sin(a), height);
    wall.quad(at(u - 1.6, v - 1.6, 0.34), at(u + 1.6, v - 1.6, 0.34), at(u + 1.6, v + 1.6, 0.34), at(u - 1.6, v + 1.6, 0.34), up, [0, 0, 3.2, 3.2], green, [WallStyle.Lawn, 0, 0, 0]);
    for (let k = 0; k < 5; k++) {
      const a = k * Math.PI * 0.4, b = a + Math.PI * 0.4;
      wall.quad(radial(0.28, a, 0), radial(0.28, b, 0), radial(0.16, b, h), radial(0.16, a, h),
        [Math.cos(a + 0.63), 0, -Math.sin(a + 0.63)], [0, 0, 0.35, h], bark, plain);
    }
    for (let k = 0; k < 11; k++) {
      const a = i + k * 2.4, r = 3.65 - (k % 3) * 0.51, rise = 0.6 + (k % 3) * 0.56;
      const l = radial(r * 0.51, a - 0.24, h + rise), b = radial(r * 0.51, a + 0.24, h + rise);
      const tip = radial(r, a - 0.05, h + rise - 1.6);
      const points = [radial(0, a, h), l, tip, b] as const;
      wall.quad(...points, up, [0, 0, r, 1.1], k % 2 ? green : leaf, plain);
      detail.quad(...points, [0, -1, 0], [0, 0, r, 1.1], leaf, plain);
    }
  };
  const planting: Plan[] = [[5, 6], [20, 6], [34, 6], [50, 7], [58, 17], [54, 28], [51, 41], [31, 47], [16, 53], [6, 39], [21, 28], [37, 9], [29, 40], [11, 32]];
  planting.forEach(([u, v], i) => palm(u, v, i));

  // Paired low hedges and planters screen the exposed edge of the sundeck.
  for (const [u, v, du, dv] of [[6, 4, 42, 0], [50, 15, 0, 28], [5, 28, 0, 10], [15, 52, 6, -6]] as const) {
    const length = Math.hypot(du, dv);
    const p = (a: number, b: number, h: number) => at(u + du * a - dv * b / length, v + dv * a + du * b / length, h);
    wall.quad(p(0, -0.8, 1), p(1, -0.8, 1), p(1, 0.8, 1), p(0, 0.8, 1), up, [0, 0, length, 1.6], green, plain);
    for (const side of [-1, 1]) {
      const a = p(0, 0, 0), b = p(0, side, 0);
      wall.quad(p(0, side * 0.8, 0), p(1, side * 0.8, 0), p(1, side * 0.8, 1), p(0, side * 0.8, 1),
        [b[0] - a[0], 0, b[2] - a[2]], [0, 0, length, 1], leaf, plain);
    }
  }
}

import type { BayfrontBuilder, Plan, Point3 } from './bayfront-shapes';

// The two wings of OSM r7417722 share an axis. u increases toward the point,
// v toward the park. The halls meet the quay on the negative-v side.
const YAW = Math.atan2(49.73, 124.13);
const C = Math.cos(YAW),
  S = Math.sin(YAW);
const PLASTER = 0xedddc7,
  TILE = 0xb25d49,
  TEAL = 0x527b80;
const ENAMEL = 0x284c51,
  IVORY = 0xffeed1,
  OAK = 0x945940;
const PITCH = 4.5; // Estimated floor interval, civic.json, bayside-marketplace.

function hallAxes(b: BayfrontBuilder, base: number) {
  const at = (u: number, h: number, v: number): Point3 => [-5373 + u * C - v * S, base + h, -256 + u * S + v * C];
  const box = (u: number, h: number, v: number, w: number, height: number, d: number, color: number, solid = false) => {
    const [x, y, z] = at(u, h, v);
    b.box(x, y, z, w, height, d, YAW, color, solid);
  };
  // Single faces for the small mouldings, panes and fabric in the double-sided batch.
  const panel = (u: number, y: number, v: number, w: number, h: number, color: number) => {
    b.quad(at(u - w / 2, y, v), at(u + w / 2, y, v), at(u + w / 2, y + h, v), at(u - w / 2, y + h, v), color, false);
  };
  return { b, at, box, panel };
}
type Hall = ReturnType<typeof hallAxes>;

/** Each sloped panel meets a contrasting fascia. End triangles also close the
 * roof to collision. The higher transverse gables give the portals their silhouette. */
function pitched(a: Hall, u: number, v: number, width: number, depth: number, rise: number, across: boolean) {
  const { b, at, box } = a;
  const span = (across ? width : depth) / 2;
  const run = (across ? depth : width) / 2;
  const eave = rise - (across ? 3.1 : 2.25);
  const p = (s: number, y: number, t: number) => (across ? at(u + s, y, v + t) : at(u + t, y, v + s));
  const beam = (s: number, h: number, thick: number, tall: number, color: number) =>
    box(u + (across ? s : 0), h, v + (across ? 0 : s), across ? thick : 2 * run, tall, across ? 2 * run : thick, color);
  if (eave > 9.07) box(u, (9.07 + eave) / 2, v, width, eave - 9.07, depth, across ? PLASTER : TEAL, true);
  for (const side of [-1, 1]) {
    b.quad(p(side * span, eave, -run), p(0, rise, -run), p(0, rise, run), p(side * span, eave, run), across ? TILE : 0xc27355);
    b.face([p(-span, eave, side * run), p(0, rise, side * run), p(span, eave, side * run)], [0, 1, 2], PLASTER);
    if (!b.visual) continue;
    beam(side * span, eave - 0.05, 0.16, 0.23, IVORY);
    // Standing seams parallel to the fall.
    for (let t = -run + 0.45; t < run; t += 0.89)
      b.quad(p(0, rise, t), p(side * span, eave + 0.04, t), p(side * span, eave + 0.04, t + 0.044), p(0, rise, t + 0.044), 0x934632, false);
    if (across) {
      const end = v + side * (run + 0.025);
      box(u, eave - 0.13, end, width, 0.22, 0.23, TEAL);
      for (let k = 0; k < 7; k++) box(u, eave + 0.25 + k * 0.253, end, span * (1.2 - k * 0.14), 0.16, 0.18, ENAMEL);
    }
  }
  if (b.visual) beam(0, rise - 0.075, 0.24, 0.15, 0x9e4733);
}

function column(a: Hall, u: number, v: number, drop = 0) {
  const { box, b } = a;
  box(u, 4.48 - drop / 2, v, 0.43, 8.84 + drop, 0.43, PLASTER, true);
  if (!b.visual) return;
  for (const y of [0, PITCH]) {
    const foot = y === 0 ? -drop : y;
    box(u, foot + 0.36, v, 0.55, 0.56, 0.55, TEAL);
    box(u, foot + 0.68, v, 0.61, 0.1, 0.61, IVORY);
    box(u, y + 4.01, v, 0.74, 0.33, 0.66, IVORY);
  }
}

function balcony(a: Hall, left: number, right: number, v: number) {
  const { box, panel, b } = a;
  if (!b.visual) return;
  const u = (left + right) / 2,
    w = right - left;
  box(u, 4.23, v, w, 0.39, 0.53, IVORY);
  box(u, 4.1, v, w, 0.13, 0.57, TILE);
  for (const h of [4.7, 5.48, 5.63]) box(u, h, v, w, 0.075, 0.087, h > 5.6 ? OAK : ENAMEL);
  const n = Math.ceil(w / 0.19);
  for (let i = 0; i < n; i++) panel(left + ((i + 0.5) * w) / n, 4.69, v, 0.037, 0.77, ENAMEL);
}

/** Open shop galleries. Vary the glazed bays, clerestory, display cases and
 * fabric awnings separately on each level, keeping the lower arcade in shade. */
function shop(a: Hall, u: number, v: number, side: number, width: number, level: number, i: number) {
  const { at, box, panel, b } = a;
  const y = 0.1 + PITCH * level;
  const tint = [0x54747c, 0xa7865e, 0x738782, 0xae8659][i % 4]!;
  const canvas = [TEAL, 0xac4737, 0xce8150, 0x3a766e, 0x486c84][i % 5]!;
  const face = v + side * 0.038;
  // Deep shop reveals and slab occlusion under the gallery. No extra lights.
  for (const dir of [-1, 1]) {
    box(u + (dir * (width - 0.25)) / 2, y + 1.84, face + side * 0.12, 0.19, 3.68, 0.32, 0x998875);
    box(u + dir * 0.17, y + 1.17, face + side * 0.13, 0.047, 0.45, 0.086, 0xd5a56a);
  }
  b.glow = 0.44 + (i % 4) * 0.13;
  panel(u, y + 0.25, face, width - 0.35, 2.96, tint);
  b.glow = 0;
  // Counter displays behind the mullions and a recessed double door.
  panel(u, y, face + side * 0.025, 1.75, 2.55, 0x253f43);
  for (const dir of [-1, 1]) {
    const cx = u + dir * (width / 4 + 0.4);
    panel(cx, y + 0.27, face + side * 0.018, width / 2 - 1.2, 0.66, OAK);
    b.glow = 0.62;
    panel(cx, y + 0.93, face + side * 0.023, width / 2 - 1.2, 0.085, 0xffd89a);
    b.glow = 0;
    for (let j = 0; j < 4; j++)
      panel(cx + (j - 1.5) * 0.38, y + 1.015, face + side * 0.018, 0.27, 0.28 + ((j + i) % 3) * 0.11, j % 2 ? PLASTER : canvas);
  }
  b.glow = 0.38;
  for (const x of [-1, 1]) {
    const lx = u + x * width * 0.316;
    panel(lx, y + 2.78, face + side * 0.064, width * 0.278, 0.078, 0xffe4b1);
    panel(lx, y + 1.15, face + side * 0.035, width * 0.24, 0.082, 0xf0bf7b);
  }
  b.glow = 0;
  for (const t of [-1, -0.53, -0.235, 0, 0.235, 0.53, 1]) panel(u + (t * (width - 0.3)) / 2, y, face + side * 0.042, 0.083, 3.23, ENAMEL);
  panel(u, y + 2.52, face + side * 0.048, width - 0.3, 0.084, ENAMEL);
  box(u, y + 3.49, face + side * 0.12, width - 0.15, 0.56, 0.25, canvas);
  b.glow = level ? 1.15 : 0.84;
  box(u, y + 3.43, face + side * 0.262, width * 0.56, 0.078, 0.048, 0xffcb80);
  b.glow = 0;
  if (i % 3 === 0) return;
  const reach = side * (1.43 + (i % 4) * 0.15);
  const count = i % 2 ? 9 : 1;
  for (let k = 0; k < count; k++) {
    const l = u + (width - 0.37) * (k / count - 0.5),
      r = l + (width - 0.37) / count;
    const color = k % 2 ? IVORY : canvas;
    b.quad(at(l, y + 3.15, face), at(r, y + 3.15, face), at(r, y + 2.71, face + reach), at(l, y + 2.71, face + reach), color, false);
    panel((l + r) / 2, y + 2.5, face + reach, r - l, 0.21, color);
  }
}

// Southern wing steps inward at the west end. Follow those four OSM setbacks
// rather than extending balcony rails across the court.
function edge(u: number) {
  return u < -64.91 ? 18.06 : u < -55.35 ? 21.03 : u < -45.16 ? 23.24 : 25.61;
}

function shopRow(a: Hall, left: number, right: number, front: number, back: number, seed: number) {
  const { b, box } = a;
  const width = right - left,
    depth = back - front,
    u = (left + right) / 2,
    v = (front + back) / 2;
  box(u, 4.43, v, width, 8.76, depth, PLASTER, true);
  if (!b.visual) return;
  const n = Math.round(width / 7.72);
  for (let i = 0; i < n; i++) {
    const center = left + ((i + 0.5) * width) / n;
    for (const level of [0, 1]) {
      shop(a, center, front, -1, width / n, level, seed + 5 * i + level * 3 + (i % 3));
      shop(a, center, back, 1, width / n, level, seed + 3 * i + level);
    }
  }
  // Return windows facing both the centre passage and the end entrances.
  for (const end of [left - 0.04, right + 0.04]) {
    for (const y of [0, PITCH]) {
      box(end, y + 1.84, v, 0.095, 2.94, depth - 0.75, 0x517781);
      for (let j = 1; j < 6; j++) box(end, y + 1.84, front + (depth * j) / 6, 0.135, 2.98, 0.083, ENAMEL);
      b.glow = 0.84;
      box(end, y + 3.63, v, 0.21, 0.15, depth * 0.66, 0xffd98c);
      b.glow = 0;
    }
  }
}

function galleries(a: Hall, north: boolean) {
  const { b, box } = a;
  const left = north ? -69 : -74,
    right = north ? 63.75 : 73.45;
  const front = north ? -21.5 : 5.98,
    back = north ? 2.56 : 25.61;
  for (let u = -68; u <= right; u += 8) {
    column(a, u, front);
    column(a, u, north ? back : edge(u));
    if (!b.visual) continue;
    for (const y of [4.03, 8.5]) {
      // A transverse beam and amber soffit lights, behind the fascia.
      const far = north ? back : edge(u);
      box(u, y, (front + far) / 2, 0.36, 0.23, far - front, PLASTER);
      b.glow = 1.85;
      for (const v of [front + 2.1, far - 2.1]) box(u, y - 0.15, v, 0.32, 0.085, 1.07, 0xffd298);
      b.glow = 0;
    }
  }
  balcony(a, left, right, front);
  if (north) balcony(a, left, right, back);
  else {
    const turns = [left, -64.91, -55.35, -45.16, right];
    for (let i = 1; i < turns.length; i++) {
      const l = turns[i - 1]!,
        r = turns[i]!;
      balcony(a, l, r, edge((l + r) / 2));
    }
  }
  if (!b.visual) return;
  // Expansion joints and under-balcony borders in the arcade floor.
  for (let i = left + 1; i < right; i += 1.8) {
    const far = north ? back : edge(i);
    box(i, 0.105, (front + far) / 2, 0.023, 0.006, far - front, 0x877662);
  }
  // Running borders direct pedestrians along the galleries and across the two wings.
  for (const side of [-1, 1]) {
    box(side * 3.12, 0.104, (front + back) / 2, 0.18, 0.008, back - front, OAK);
    box((left + right) / 2, 0.104, front + 2.75 + side * 1.56, right - left, 0.008, 0.18, TEAL);
  }
}

function quayPavilion(a: Hall, u: number, drop: number) {
  // The two projecting bays are open below. The western landing of
  // w484563418 remains clear on the east side of the first pavilion.
  for (const dir of [-1, 1]) column(a, u + dir * 5.76, -34.55, drop);
  balcony(a, u - 5.94, u + 5.94, -34.69);
  pitched(a, u, -28.39, 12.35, 13.24, 13.79, true);
}

// The pavilions project over the boardwalk. Only the upper decks extend
// that far. Ease the front of the arcade down into the sloping quay paving.
function quayFloor(b: BayfrontBuilder, ring: Plan[], bottom: number, top: number) {
  const v = ([x, z]: Plan) => (z + 256) * C - (x + 5373) * S;
  const floor = ring.filter((p) => v(p) >= -22.5);
  b.slab(floor, bottom, top, 0xb0967c);
  // Keep the sill straight in plan, sampling the bank at each paving joint
  // so the lower edge stays one small step above the tiles along its length.
  const front = floor.filter((p) => v(p) < -21.5).sort(([x], [u]) => u - x);
  function section(x: number, z: number) {
    const u = x + 4.5 * S, w = z - 4.5 * C;
    const y = b.ground(u, w) + 0.15;
    // Ease into the descent above the bank's convex shoulder.
    const mid: Point3 = [(x + u) / 2, Math.min(top, (top + y) / 2 + 0.15), (z + w) / 2];
    const lip: Point3 = [x, top, z], toe: Point3 = [u, y, w], foot: Point3 = [u, y - 0.25, w];
    return { lip, mid, toe, foot };
  }
  const close = ({ lip, mid, toe, foot }: ReturnType<typeof section>) =>
    b.face([lip, mid, toe, foot, [lip[0], bottom, lip[2]]], [0, 1, 4, 1, 2, 4, 2, 3, 4], 0xb0967c);
  let last = section(...front[0]!);
  close(last);
  for (let i = 1; i < front.length; i++) {
    const [x, z] = front[i - 1]!, [u, w] = front[i]!;
    const n = Math.ceil(Math.hypot(u - x, w - z) / 1.2);
    for (let j = 1; j <= n; j++) {
      const next = section(x + (u - x) * j / n, z + (w - z) * j / n);
      const color = j % 2 ? 0xb0967c : 0xac9278;
      b.quad(last.lip, next.lip, next.mid, last.mid, color);
      b.quad(last.mid, next.mid, next.toe, last.toe, color);
      b.quad(last.toe, next.toe, next.foot, last.foot, 0x927b65);
      last = next;
    }
  }
  close(last);
}

export function* marketHalls(b: BayfrontBuilder): Generator<void, number> {
  b.finish = 'stone';
  const waterfront = b.building('dt-r7417722');
  // The two galleries share a level plaza. The lowest footprint corner is
  // a piling in the marina, usable for foundations but not shop thresholds.
  const base = Math.max(...waterfront.ring.map(([x, z]) => b.ground(x, z)));
  for (const north of [true, false]) {
    const { base: foot, height, ring } = north ? waterfront : b.building('dt-r7417722-1');
    const a = hallAxes(b, base);
    if (north && foot < base) quayFloor(b, ring, foot - 0.12, base + 0.1);
    else b.slab(ring, foot - 0.12, base + 0.1, 0xb0967c);
    b.slab(ring, base + 4.21, base + 4.6, 0xc4b097);
    b.slab(ring, base + 8.78, base + 9.07, IVORY);
    yield;
    galleries(a, north);
    yield;
    if (north) {
      shopRow(a, -66, -4, -16, -3.3, 2);
      yield;
      shopRow(a, 4, 61, -16, -3.3, 5);
      yield;
      quayPavilion(a, -40.51, base - foot);
      quayPavilion(a, 25.26, base - foot);
      pitched(a, -38, -9.5, 60, 21, 12.55, false);
      pitched(a, 35.5, -9.5, 55, 21, 12.55, false);
      pitched(a, 0, -9.5, 16, 24.68, height, true);
    } else {
      shopRow(a, -64, -4, 11, 18, 1);
      yield;
      shopRow(a, 4, 71, 11, 20.5, 4);
      yield;
      pitched(a, -59, 12.08, 28, 12.18, 11.86, false);
      pitched(a, -26.5, 15.74, 37, 18.3, 12.51, false);
      pitched(a, 40, 15.74, 64, 18.3, 12.51, false);
      pitched(a, 0, 15.74, 16, 19.92, height, true);
    }
    yield;
  }
  b.site();
  return base;
}

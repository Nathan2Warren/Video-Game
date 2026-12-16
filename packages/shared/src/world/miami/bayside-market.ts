import type { BayfrontBuilder, Plan, Point3 } from './bayfront-shapes';
import { marketHalls } from './bayside-halls';
import { BOARD_Y, QUAY, QUAY_LADDERS, QUAY_SEGMENTS, QUAY_Y } from './bayside-quay';
import { miamiToWorld } from './frame';

// Sign atlas order, from the Miami parody table in tools/miami/py/landmarks.py.
export const MARKET_SIGNS = ['BAYSIGHT   MARKETPLACE', 'Rock Hard Cafe'] as const;

const plaster = 0xedddc7,
  clay = 0xb25d49,
  enamel = 0x305c65,
  ivory = 0xffecd2,
  bronze = 0x894d35;
const center: Plan = [-5270.1, -280.5];
const inset = (ring: Plan[], t: number): Plan[] => ring.map(([x, z]) => [center[0] + t * (x - center[0]), center[1] + t * (z - center[1])]);

// The octagonal pavilion's two waterfront fascias are in bayside-market-view.
function point(b: BayfrontBuilder): void {
  const { base: y, height, ring } = b.building('dt-w263238667');
  const roof = y + height,
    ridge = inset(ring, 0.52),
    light = inset(ring, 0.31);
  b.slab(ring, y - 0.21, y + 0.11, 0xd5b797);
  b.slab(inset(ring, 0.78), y + 0.1, y + 5.62, 0x354748);
  b.slab(ring, y + 5.6, y + 5.98, 0x9b4940);
  b.slab(ring, y + 5.98, y + 6.15, ivory);
  b.slab(ridge, y + 8.41, roof - 1.72, 0x436870);
  b.slab(inset(ring, 0.55), roof - 1.72, roof - 1.42, clay);
  b.slab(light, roof - 0.37, roof, 0x975342);
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    const a = ring[i]!,
      q = ring[j]!,
      dx = q[0] - a[0],
      dz = q[1] - a[1],
      yaw = Math.atan2(dz, dx);
    const pos = (t: number, k: number): Plan => [center[0] + k * (a[0] + t * dx - center[0]), center[1] + k * (a[1] + t * dz - center[1])];
    const p = (t: number, k: number, h: number): Point3 => {
      const [x, z] = pos(t, k);
      return [x, h, z];
    };
    const line = (k: number, h: number, d: number, w: number, c: number) => b.beam(pos(0, k), pos(1, k), h, d, w, c, false);
    b.quad(p(0, 1, y + 6.15), p(1, 1, y + 6.15), p(1, 0.52, y + 8.47), p(0, 0.52, y + 8.47), i % 2 ? clay : 0xad5142);
    b.quad(p(0, 0.55, roof - 1.42), p(1, 0.55, roof - 1.42), p(1, 0.31, roof - 0.36), p(0, 0.31, roof - 0.36), 0xc76c50);
    for (const t of [0, 0.25, 0.5, 0.75]) {
      const [x, z] = pos(t, 0.961);
      b.box(x, y + 2.88, z, 0.37, 5.52, 0.37, yaw, plaster);
      b.box(x, y + 0.45, z, 0.56, 0.7, 0.56, yaw, bronze);
      b.box(x, y + 5.29, z, 0.68, 0.62, 0.68, yaw, ivory, false);
    }
    if (!b.visual) continue;
    for (let n = 0; n < 16; n++) {
      const t = n / 16;
      b.quad(p(t, 1, y + 6.19), p(t + 0.003, 1, y + 6.19), p(t + 0.003, 0.52, y + 8.51), p(t, 0.52, y + 8.51), 0x8f463c, false);
    }
    for (let n = 0; n < 10; n++) {
      const [x, z] = pos((n + 0.5) / 10, 0.784);
      b.glow = n % 3 === 1 ? 0.69 : 0.32;
      b.box(x, y + 2.21, z, 1.41, 3.48, 0.04, yaw, n % 3 === 1 ? 0xc69256 : 0x5d8786, false);
      b.glow = 0;
      const [u, v] = pos(n / 10, 0.523);
      b.box(u, roof - 2.17, v, 0.095, 0.92, 0.11, yaw, plaster, false);
    }
    line(0.79, y + 3.83, 0.11, 0.12, bronze);
    line(0.81, y + 4.12, 0.26, 1.3, enamel);
    line(0.97, y + 5.27, 0.14, 0.2, plaster);
    b.glow = 1.4;
    line(0.98, y + 5.44, 0.074, 0.095, 0xffc46c);
    line(0.527, roof - 2.29, 0.29, 0.06, 0xffb962);
    b.glow = 0;
  }
}

function annex(b: BayfrontBuilder): void {
  const { ring, base: y, height } = b.building('dt-w484563422');
  const roof = y + height;
  b.slab(ring, roof - 0.38, roof, clay);
  b.slab(ring, roof - 0.54, roof - 0.38, plaster);
  b.slab(ring, y - 0.1, y + 0.09, 0xdcbd96);
  const yaw = Math.atan2(20.37, -7.97);
  const at = (a: number, t: number): Plan => [-5296.54 + a * Math.cos(yaw) - t * Math.sin(yaw), -236.35 + a * Math.sin(yaw) + t * Math.cos(yaw)];
  b.box(...boxCenter(at(0, 0), y + 2.31), 15.8, 4.46, 4.45, yaw, enamel);
  for (const d of [-1, 1]) {
    for (let j = -10; j <= 10; j += 5) b.box(...boxCenter(at(j, d * 4.35), y + 2.36), 0.26, 4.64, 0.26, yaw, plaster);
    if (!b.visual) continue;
    b.beam(at(-8, d * 2.66), at(8, d * 2.66), y + 1.12, 0.18, 0.92, bronze, false);
    for (let j = 0; j < 8; j++) {
      b.glow = 0.56;
      b.box(...boxCenter(at(j * 1.95 - 6.825, d * 2.25), y + 2.2), 1.78, 1.95, 0.04, yaw, 0xffc992, false);
      b.glow = 0;
      b.box(...boxCenter(at(j * 1.95 - 6.825, d * 3.12), y + 3.54), 1.95, 0.28, 1.97, yaw, j % 2 ? ivory : clay, false);
    }
  }
}

function boxCenter([x, z]: Plan, y: number): Point3 {
  return [x, y, z];
}

// Shared mitered corners prevent cracks, even at the inlet by the point.
function* boardwalk(b: BayfrontBuilder): Generator<void> {
  b.site();
  const corner = (i: number, out: number, y: number): Point3 => {
    const [x, z] = QUAY[i]!,
      a = QUAY_SEGMENTS[Math.max(0, i - 1)]!,
      q = QUAY_SEGMENTS[Math.min(i, QUAY_SEGMENTS.length - 1)]!;
    const k = out / Math.max(0.66, 1 + a.nx * q.nx + a.nz * q.nz);
    return [x + (a.nx + q.nx) * k, y, z + (a.nz + q.nz) * k];
  };
  let lamp = 12;
  for (let i = 0; i < QUAY_SEGMENTS.length; i++) {
    const { length, at } = QUAY_SEGMENTS[i]!;
    // CUSP vertices 1 and 2 bracket the existing 3 m ferry cut. The
    // ferry supplies that surface, including its level approach on land.
    if (i === 1) {
      lamp -= length;
      continue;
    }
    const strip = (out: number, inside: number, h: number, l: number, c: number, solid = true) =>
      b.quad(corner(i, out, h), corner(i + 1, out, h), corner(i + 1, inside, l), corner(i, inside, l), c, solid);
    b.finish = 'concrete';
    strip(0.52, 0.52, QUAY_Y - 4.8, QUAY_Y, 0xb9ae97);
    strip(0.52, 0.04, QUAY_Y, BOARD_Y, plaster);
    b.finish = 'timber';
    strip(0.04, -4.48, BOARD_Y, BOARD_Y, 0xb58b66);
    strip(-4.48, -4.8, BOARD_Y, BOARD_Y, bronze);
    if (b.visual && length > 6) {
      const n = Math.ceil(length / 0.29);
      for (let j = 0; j < n; j++) {
        const t = (j + 0.5) / n;
        const pos = (distance: number, d: number): Point3 => {
          const a = corner(i, d, BOARD_Y + 0.006),
            q = corner(i + 1, d, BOARD_Y + 0.006);
          return [a[0] + distance * (q[0] - a[0]), a[1], a[2] + distance * (q[2] - a[2])];
        };
        const half = 0.472 / n;
        b.quad(
          pos(t - half, 0.03),
          pos(t + half, 0.03),
          pos(t + half, -4.47),
          pos(t - half, -4.47),
          [0xd6ad86, 0xd5a376, 0xc9986d, 0xd9b289, 0xc49e78][j % 5]!,
          false
        );
      }
    }
    b.finish = 'stone';
    for (; lamp < length; lamp += 19) {
      const [x, z] = at(lamp, -0.34),
        w = miamiToWorld(x, z);
      if (QUAY_LADDERS.some((l) => Math.hypot(w.x - l.x, w.z - l.z) < 2)) continue;
      b.box(x, BOARD_Y + 0.46, z, 0.24, 0.92, 0.24, 0, enamel);
      b.glow = 2.4;
      b.box(x, BOARD_Y + 0.91, z, 0.23, 0.18, 0.23, 0, 0xffcc80, false);
      b.glow = 0;
      b.box(x, BOARD_Y + 1.02, z, 0.28, 0.05, 0.28, 0, enamel, false);
    }
    lamp -= length;
    if (length > 12) yield;
  }
}

export function* marketSteps(b: BayfrontBuilder): Generator<void, number> {
  const hallBase = yield* marketHalls(b);
  point(b);
  yield;
  annex(b);
  yield;
  yield* boardwalk(b);
  return hallBase;
}

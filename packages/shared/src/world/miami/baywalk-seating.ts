import type { BayfrontBuilder, Point3 } from './bayfront-shapes';

// Estimated packet-local z along the inland border of the walk. The gaps
// leave the fountain approaches, mapped trunks and pier crossings open.
const BAYS = [
  { z: -32, bin: true }, { z: -8 }, { z: 9, bin: true }, { z: 22 },
  { z: 42, bin: true }, { z: 53 }, { z: 100, bin: true }, { z: 144 }, { z: 178, bin: true },
];
const frame = 0x174a3c;
const enamel = 0x23715a;

/** As with Miami's street benches and bins, these are visual detail only. */
export function baywalkSeating(b: BayfrontBuilder, start: Point3, end: Point3, distance: number, lights: readonly number[]): void {
  for (const { z, bin } of BAYS) {
    if (z < start[2] || z >= end[2]) continue;
    // Follow the actual slab edge, including the rise beside the fountain.
    const t = (z - start[2]) / (end[2] - start[2]);
    const x = start[0] + (end[0] - start[0]) * t;
    const y = start[1] + (end[1] - start[1]) * t;
    const yaw = Math.atan2(end[2] - start[2], end[0] - start[0]);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const grade = (end[1] - start[1]) / Math.hypot(end[0] - start[0], end[2] - start[2]);
    // u follows the shore southward. Positive v faces the water.
    const at = (u: number, v: number, h: number): Point3 => [x + c * u + s * v, y + h, z + s * u - c * v];
    const box = (u: number, v: number, h: number, width: number, depth: number, height: number, color = frame) => {
      const [px, py, pz] = at(u, v, h);
      b.box(px, py, pz, width, height, depth, yaw, color, false);
    };
    // The exposed edges catch a little light at night. Estimate the falloff
    // along the walk, without adding real lights or a separate material.
    const along = distance + (z - start[2]) / s;
    const spill = (u: number) => {
      let nearest = 5;
      for (const lamp of lights) nearest = Math.min(nearest, Math.abs(along + u - lamp));
      return 0.11 * (1 - (nearest / 5) ** 2) ** 2;
    };
    const spacing = bin ? 1.64 : 1.25;
    for (const seat of [-spacing, spacing]) {
      // Folded sheet metal, open underneath. Raise the back in four
      // courses along the raked uprights.
      const left = seat - 0.9, right = seat + 0.9;
      const l = spill(left), r = spill(right);
      const slat = (v: number, h: number, dv: number, dh: number, fold: number, drop: number) => {
        const a = at(left, v, h), d = at(right, v, h);
        const p = at(left, v + dv, h + dh), q = at(right, v + dv, h + dh);
        b.quad(a, p, q, d, enamel, false, [l, l, r, r]);
        b.quad(a, d, at(right, v + fold, h + drop), at(left, v + fold, h + drop), frame, false);
        b.quad(p, at(left, v + dv + fold, h + dh + drop), at(right, v + dv + fold, h + dh + drop), q, frame, false);
      };
      for (let i = 0; i < 5; i++) slat(0.26 - i * 0.097, 0.46, -0.079, 0, 0, -0.027);
      for (let i = 0; i < 4; i++) slat(-0.17 - i * 0.024, 0.485 + i * 0.097, -0.019, 0.079, -0.026, -0.006);
      for (const side of [-1, 1]) {
        const post = seat + side * 0.7;
        // Extend the legs independently down the slope. Keep the seat level.
        const foot = post * grade;
        box(post, 0, foot + 0.004, 0.15, 0.35, 0.068, 0x143731);
        box(post, 0, 0.212 + foot / 2, 0.086, 0.105, 0.38 - foot);
        box(post, 0, 0.406, 0.061, 0.53, 0.053);
        const upright = (u: number, v: number, h: number) => at(post + u, -0.172 - 0.244 * (h - 0.42) + v, h);
        for (const edge of [-0.025, 0.025]) {
          b.quad(upright(edge, 0, 0.42), upright(edge, 0, 0.85), upright(edge, -0.05, 0.85), upright(edge, -0.05, 0.42), frame, false);
          const v = edge - 0.025;
          b.quad(upright(-0.025, v, 0.42), upright(0.025, v, 0.42), upright(0.025, v, 0.85), upright(-0.025, v, 0.85), frame, false);
        }
        box(post, 0.19, 0.551, 0.043, 0.044, 0.218);
        box(post, -0.014, 0.66, 0.058, 0.476, 0.036);
      }
    }
    if (!bin) continue;
    // Shared green basket with a rolled rim and recessed dark opening.
    const ring = (i: number, radius: number, h: number) => {
      const a = i * Math.PI / 6;
      return at(radius * Math.cos(a), radius * Math.sin(a), h);
    };
    for (let i = 0; i < 12; i++) {
      const band = (r: number, h: number, r1: number, h1: number, color: number) =>
        b.quad(ring(i, r, h), ring(i + 1, r, h), ring(i + 1, r1, h1), ring(i, r1, h1), color, false);
      band(0.24, -0.025, 0.265, 0.77, i % 2 ? frame : 0x205b49);
      band(0.265, 0.77, 0.285, 0.845, enamel);
      band(0.285, 0.845, 0.205, 0.845, 0x39816a);
      band(0.205, 0.845, 0.185, 0.72, 0x152d29);
      b.face([ring(i, 0.185, 0.72), ring(i + 1, 0.185, 0.72), at(0, 0, 0.72)], [0, 1, 2], 0x101d1c, false);
    }
  }
}

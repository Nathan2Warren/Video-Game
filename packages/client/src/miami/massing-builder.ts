import * as THREE from 'three/webgpu';

/** Shared by landmarks drawn into a tile's massing (freedom-tower.ts, pamm.ts). */

/** The massing's arrays (miami-blockout-view.ts Arrays): world positions, normals, linear colours, indices. */
export interface MassingSink {
  readonly pos: number[];
  readonly nrm: number[];
  readonly col: number[];
  readonly idx: number[];
}

export type V3 = [number, number, number];
export type XZ = readonly [number, number];


export const hex = (h: number): V3 => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
/** Triangles a solid: faces turned out from its centre, so every primitive is written in any winding. */
export class Builder {
  constructor(private readonly out: MassingSink) {}

  /** One flat polygon (convex, in order), turned to face `out` (a point or direction it should face away from). */
  poly(points: V3[], col: V3, away: V3, direction = false): void {
    const [a, b, c] = points;
    const ux = b![0] - a![0], uy = b![1] - a![1], uz = b![2] - a![2];
    const vx = c![0] - a![0], vy = c![1] - a![1], vz = c![2] - a![2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    let cx = 0, cy = 0, cz = 0;
    for (const p of points) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= points.length; cy /= points.length; cz /= points.length;
    const [dx, dy, dz] = direction ? away : [cx - away[0], cy - away[1], cz - away[2]];
    const flip = nx * dx + ny * dy + nz * dz < 0;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const v0 = this.out.pos.length / 3;
    for (const p of points) {
      this.out.pos.push(p[0], p[1], p[2]);
      this.out.nrm.push(nx, ny, nz);
      this.out.col.push(col[0], col[1], col[2]);
    }
    for (let i = 1; i + 1 < points.length; i++) {
      if (flip) this.out.idx.push(v0, v0 + i + 1, v0 + i);
      else this.out.idx.push(v0, v0 + i, v0 + i + 1);
    }
  }
}

/** A solid of revolution or an n-gon prism stack: rings of [radius, y], faces turned out from its axis at mid height. */
export function lathe(b: Builder, c: XZ, y0: number, profile: [number, number][], sides: number, col: V3, rib?: V3, turn = 0): void {
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, h0] = profile[k]!, [r1, h1] = profile[k + 1]!;
    for (let s = 0; s < sides; s++) {
      const a0 = turn + (s / sides) * Math.PI * 2, a1 = turn + ((s + 1) / sides) * Math.PI * 2;
      const p = (r: number, h: number, a: number): V3 => [c[0] + r * Math.cos(a), y0 + h, c[1] + r * Math.sin(a)];
      const pts = r1 < 1e-4 ? [p(r0, h0, a0), p(r0, h0, a1), p(0, h1, 0)] : r0 < 1e-4 ? [p(0, h0, 0), p(r1, h1, a1), p(r1, h1, a0)] : [p(r0, h0, a0), p(r0, h0, a1), p(r1, h1, a1), p(r1, h1, a0)];
      // Out from the axis at the face's own height (a flat ring: up when it closes inwards, down when it opens).
      const away: V3 = Math.abs(h1 - h0) < 1e-6 ? [0, r1 < r0 ? 1 : -1, 0] : [c[0], y0 + (h0 + h1) / 2, c[1]];
      b.poly(pts, rib && s % 2 ? rib : col, away, Math.abs(h1 - h0) < 1e-6);
    }
  }
}

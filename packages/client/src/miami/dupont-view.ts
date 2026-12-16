import * as THREE from 'three/webgpu';
import type { MiamiBlockout, MiamiGroundField } from '@game/shared';
import { MASSING_FOOT, prismCap, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import type { MassingSink } from './freedom-tower';
import { ART, DuPontGlass, type Point } from './dupont-glass';

/**
 * The Alfred I. duPont Building (#1477). The envelope, including three
 * overlapping rooftop parts, follows the same OSM plan as the colliders.
 * Local facade metres run from left to right as seen from each street.
 */
type XZ = readonly [number, number];
const CREAM = 0xd9ccb4, TRIM = 0xe2d8c5, MORTAR = 0xb0a48d, REVEAL = 0x615d52;
const STONE = 0x363637, BRONZE = 0xae8651, BRASS = 0xe2b972, VERDIGRIS = 0x38544c;
const BANK_TOP = 16.7;
const DARK: Point = [0, 0, 0];

function face(out: MassingSink, pts: Point[], color: number, normal: Point) {
  const k = out.pos.length / 3;
  const c = new THREE.Color(color);
  for (const point of pts) {
    out.pos.push(...point);
    out.col.push(c.r, c.g, c.b);
    out.nrm.push(...normal);
  }
  for (let i = 1; i + 1 < pts.length; i++) out.idx.push(k, k + i, k + i + 1);
}

class Wall {
  readonly length: number;
  readonly t: Point;
  readonly n: Point;

  constructor(readonly out: MassingSink, readonly glass: DuPontGlass, readonly base: number, readonly a: XZ, b: XZ) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    this.length = Math.hypot(dx, dz);
    this.t = [dx / this.length, 0, dz / this.length];
    this.n = [-this.t[2], 0, this.t[0]];
  }
  at(u: number, y: number, d: number): Point {
    return [this.a[0] + u * this.t[0] + d * this.n[0], this.base + y, this.a[1] + u * this.t[2] + d * this.n[2]];
  }
  rect(l: number, r: number, lo: number, hi: number, d: number): Point[] {
    return [this.at(l, lo, d), this.at(r, lo, d), this.at(r, hi, d), this.at(l, hi, d)];
  }
  pane(l: number, r: number, lo: number, hi: number, d: number, art: keyof typeof ART, light = DARK) {
    this.glass.panel(this.rect(l, r, lo, hi, d), ART[art], light);
  }
  panel(l: number, r: number, lo: number, hi: number, d: number, color: number) {
    face(this.out, this.rect(l, r, lo, hi, d), color, this.n);
  }
  // Four returns close the edges of each projecting limestone or granite course.
  relief(l: number, r: number, lo: number, hi: number, back: number, front: number, color: number, edge = color) {
    const p = this.rect(l, r, lo, hi, front), q = this.rect(l, r, lo, hi, back);
    face(this.out, p, color, this.n);
    const normals: Point[] = [[0, -1, 0], this.t, [0, 1, 0], [-this.t[0], 0, -this.t[2]]];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(this.out, [p[j]!, p[i]!, q[i]!, q[j]!], edge, normals[i]!);
    }
  }
}

function shaft(w: Wall, top: number, count: number, side: number) {
  const rise = (top - BANK_TOP - 2) / 15;
  const width = w.length / count;
  w.panel(0, w.length, BANK_TOP, top, 0.063, CREAM);
  // Broad piers at both corners have a punched single sash. In between,
  // vertical pairs share a long strip of green corrugated metal spandrels.
  for (let i = 0; i < count; i++) {
    const centre = width * (i + 0.5);
    const single = i === 0 || i === count - 1 || (side === 1 && i % 4 === 1);
    const half = width * (single ? 0.164 : 0.351);
    const l = centre - half, r = centre + half;
    if (!single) {
      w.relief(l - 0.06, r + 0.06, BANK_TOP, top - 2, 0.06, 0.104, VERDIGRIS, REVEAL);
      for (const x of [l, centre, r]) w.relief(x - 0.038, x + 0.038, BANK_TOP, top - 2, 0.1, 0.18, 0x243731);
    }
    for (let floor = 0; floor < 15; floor++) {
      const sill = BANK_TOP + rise * floor + 0.78, lintel = sill + rise * 0.625;
      if (single) w.panel(l - 0.07, r + 0.07, sill - 0.04, lintel + 0.08, 0.082, REVEAL);
      const lit = (floor * 7 + Math.floor(i / 2) * 3 + side * 5) % 17 < 4;
      w.pane(l, r, sill, lintel, 0.126, single ? 'single' : 'double', lit ? [1.36, 0.79, 0.37] : [0.011, 0.013, 0.015]);
      w.panel(l, r, sill - 0.055, sill, 0.153, single ? TRIM : 0x6e7660);
    }
    if (i > 0) {
      const x = i * width, h = width * 0.137;
      w.relief(x - h, x + h, BANK_TOP, top - 0.21, 0.042, 0.291, i % 3 ? CREAM : 0xd5c8b0, MORTAR);
      w.panel(x - h, x - h + 0.06, BANK_TOP, top - 0.21, 0.304, TRIM);
    }
    w.pane(l, r, top - 1.95, top - 0.18, 0.122, 'crest');
  }
  w.relief(0, w.length, top - 0.21, top, 0, 0.34, TRIM, MORTAR);
}

function bank(w: Wall, bays: number) {
  const end = w.length;
  w.panel(0, end, 5.1, BANK_TOP, 0.06, TRIM);
  for (let y = 5.38; y < 15.2; y += 0.87) w.panel(0, end, y, y + 0.018, 0.071, 0xbeb5a3);
  // Tall bronze-clad grilles over the former banking hall. Metal frames
  // stand out from their stone surrounds and the glazing sits behind them.
  const pitch = (end - 5.4) / bays;
  for (let i = 0; i < bays; i++) {
    const u = 2.7 + pitch * (i + 0.5), h = pitch * 0.31;
    const l = u - h, r = u + h;
    w.panel(l - 0.16, r + 0.16, 5.64, 14.54, 0.087, REVEAL);
    w.pane(l, r, 5.84, 14.34, 0.132, 'hall', [3.48, 1.83, 0.74]);
    for (const x of [l - 0.22, r + 0.22]) w.relief(x - 0.115, x + 0.115, 5.61, 14.61, 0.062, 0.248, CREAM, MORTAR);
    w.relief(l - 0.36, r + 0.36, 5.54, 5.77, 0.06, 0.31, TRIM, MORTAR);
    w.relief(l - 0.36, r + 0.36, 14.45, 14.61, 0.06, 0.25, CREAM, MORTAR);
    for (let k = 0; k <= 3; k++) {
      const x = l + ((r - l) * k) / 3;
      w.relief(x - 0.045, x + 0.045, 5.79, 14.4, 0.094, 0.214, 0x978573, STONE);
    }
    for (const y of [8, 10.09, 12.23]) w.panel(l, r, y - 0.046, y + 0.046, 0.174, BRONZE);
    w.pane(u - pitch / 2, u + pitch / 2, 15.07, 15.84, 0.097, 'carved');
  }
  w.relief(0, end, 15.9, 16.17, 0.048, 0.216, MORTAR, REVEAL);
  w.relief(0, end, 16.17, BANK_TOP, 0.06, 0.41, TRIM, MORTAR);
}

function entry(w: Wall, u: number) {
  // Three pairs of doors, each under a separate grille of four courses
  // of palm fans. The bronze work follows the 2010 entrance detail.
  const l = u - 2.91, r = u + 2.91;
  w.panel(l - 0.23, r + 0.23, 0.06, 4.03, 0.117, 0x1a1c1d);
  w.pane(l, r, 0.08, 3.91, 0.139, 'entry', [1.11, 0.78, 0.49]);
  for (const x of [l - 0.28, r + 0.28]) {
    w.relief(x - 0.14, x + 0.14, 0, 4.24, 0.06, 0.352, STONE, REVEAL);
    w.panel(x - 0.038, x + 0.038, 0.18, 4.19, 0.363, BRONZE);
  }
  for (let i = 0; i <= 6; i++) {
    const x = l + (r - l) * i / 6;
    w.relief(x - 0.037, x + 0.037, 0.08, i % 2 ? 2.46 : 3.91, 0.13, 0.209, BRONZE, STONE);
  }
  for (let k = 0; k < 3; k++) {
    const x = l + 1.94 * k;
    for (const y of [1.06, 1.27]) {
      for (const a of [x + 0.1, x + 1]) w.relief(a, a + 0.83, y, y + 0.045, 0.134, 0.273, BRASS, BRONZE);
    }
  }
  for (const y of [2.47, 3.91]) w.relief(l, r, y - 0.035, y + 0.035, 0.134, 0.226, BRONZE, STONE);
  w.pane(l - 0.17, r + 0.17, 4.06, 5.01, 0.153, 'name', [0.86, 0.65, 0.44]);
}

function retail(w: Wall, first: number, last: number) {
  const n = Math.ceil((last - first) / 3.25);
  const pitch = (last - first) / n;
  for (let i = 0; i < n; i++) {
    const x = first + i * pitch;
    w.pane(x + 0.15, x + pitch - 0.15, 0.22, 3.29, 0.113, 'shop', i % 3 ? [0.6, 0.42, 0.28] : [0.1, 0.11, 0.12]);
    w.relief(x + 0.04, x + 0.17, 0.06, 3.31, 0.086, 0.21, STONE, REVEAL);
  }
  // Folded green canvas shades above the retail glass. The lowest hem
  // clears the sidewalk by more than 2.6 m even on the uphill corner.
  const l = first + 0.29, r = last - 0.29;
  const q = [w.at(l, 2.95, 1.36), w.at(r, 2.95, 1.36), w.at(r, 3.88, 0.1), w.at(l, 3.88, 0.1)];
  face(w.out, q, 0x327a65, [w.n[0] * 0.594, 0.805, w.n[2] * 0.594]);
  face(w.out, q.reverse(), 0x1f493f, [w.n[0] * -0.594, -0.805, w.n[2] * -0.594]);
  w.relief(l, r, 2.8, 2.96, 1.31, 1.36, 0x225a4a);
  for (const x of [l, r]) {
    const pts = [w.at(x, 3.88, 0.1), w.at(x, 2.95, 0.1), w.at(x, 2.95, 1.36)];
    face(w.out, x === l ? pts : pts.reverse(), 0x286453, x === l ? [-w.t[0], 0, -w.t[2]] : w.t);
  }
}

function plinth(w: Wall, side: number) {
  const end = w.length, mid = end / 2;
  w.relief(0, end, MASSING_FOOT, 5.1, 0, 0.074, 0x29282b);
  for (let i = 1; i < end; i += 1.53) w.panel(i, i + 0.024, 0, 5.06, 0.082, 0x515051);
  for (const y of [1.4, 2.7, 4.03, 5.06]) w.panel(0, end, y, y + 0.033, 0.091, 0x615951);
  if (side === 2 || side === 3) {
    entry(w, mid);
    retail(w, 0.54, mid - 3.62);
    retail(w, mid + 3.62, end - 0.54);
  }
}

/** Opaque meshes go into their normal massing draw. The bank glass,
 * applied ornament and grilles share one static emissive batch. */
export function dupontView(out: MassingSink, d: MiamiBlockout, b: number, base: number, night: THREE.Node<'float'>, field: MiamiGroundField | null): THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] {
  // A single surveyed plinth matches the collider. The shared caller has
  // already sampled the ground field to set its base.
  void field;
  const glass = new DuPontGlass();
  const start = d.buildingPrism[b]!;
  for (let p = start; p < d.buildingPrism[b + 1]!; p++) {
    const rings = prismRings(d, p);
    const { ring, tris } = prismCap(rings);
    const top = d.prismTop[p]!;
    const k = out.pos.length / 3;
    const color = new THREE.Color(p === start ? 0xb4afa5 : 0xbeb8ad);
    for (const [x, z] of ring) {
      out.pos.push(x, base + top, z);
      out.nrm.push(0, 1, 0);
      out.col.push(color.r, color.g, color.b);
    }
    for (const i of tris) out.idx.push(k + i);
    const raw = rings[0]!;
    const border = ringArea2(raw) < 0 ? raw : [...raw].reverse();
    for (let i = 0; i < border.length; i++) {
      const w = new Wall(out, glass, base, border[i]!, border[(i + 1) % border.length]!);
      const foot = d.prismBottom[p]! || MASSING_FOOT;
      w.panel(0, w.length, foot, top, 0, p === start ? CREAM : MORTAR);
      if (p !== start && w.length > 3) {
        w.relief(0, w.length, top - 0.22, top, 0, 0.146, TRIM);
        if (top - foot > 4) w.pane(0.8, w.length - 0.8, foot + 3.38, top - 0.68, 0.063, 'louvre');
      }
    }
    if (p !== start) continue;
    // The survey splits the coplanar Flagler and Second Avenue frontages
    // into short edges. Run the trim across each whole side between corners.
    const corners = [raw[1]!, raw[3]!, raw[4]!, raw[6]!];
    for (let side = 0; side < 4; side++) {
      const wall = new Wall(out, glass, base, corners[side]!, corners[(side + 1) % 4]!);
      shaft(wall, top, side % 2 ? 13 : 15, side);
      if (side >= 2) bank(wall, side === 3 ? 5 : 8);
      else wall.relief(0, wall.length, 15.93, BANK_TOP, 0, 0.26, TRIM);
      plinth(wall, side);
    }
  }
  return [glass.mesh(night)];
}

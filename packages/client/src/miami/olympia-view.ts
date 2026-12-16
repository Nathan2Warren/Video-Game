import * as THREE from 'three/webgpu';
import { miamiGroundY, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { MASSING_FOOT, prismCap, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import type { MassingSink } from './freedom-tower';
import { BLADE, BOARD, CREST, DOOR, FRIEZE, HOUSE, LAMPS, OlympiaGlass, PANE, poster, SHOP } from './olympia-glass';

type Point = [number, number, number];
type XZ = [number, number];
type Strip = readonly [number, number, number, number];
const limestone = 0xdac9aa, shadow = 0x86715c, brick = 0xb28b71, sandstone = 0xc5a88a;
const mint = 0x81b7a8, green = 0x356950, brass = 0xcfa556, iron = 0x322a29, red = 0xa84434;

/** The office, kiosk and rear auditorium share the tile's stone surface.
 * Polygon winding sets the normal, including the soffits under the marquee. */
function face(out: MassingSink, points: Point[], hex: number): void {
  const a = points[0]!, b = points[1]!, c = points[2]!;
  const normal = new THREE.Triangle(new THREE.Vector3(...a), new THREE.Vector3(...b), new THREE.Vector3(...c)).getNormal(new THREE.Vector3());
  const start = out.pos.length / 3;
  const col = new THREE.Color(hex);
  for (const p of points) {
    out.pos.push(...p);
    out.nrm.push(normal.x, normal.y, normal.z);
    out.col.push(col.r, col.g, col.b);
  }
  for (let i = 2; i < points.length; i++) out.idx.push(start, start + i - 1, start + i);
}

class Wall {
  readonly width: number;
  readonly dx: number;
  readonly dz: number;

  constructor(readonly out: MassingSink, readonly glass: OlympiaGlass, readonly base: number, readonly a: XZ, b: XZ) {
    this.width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.dx = (b[0] - a[0]) / this.width;
    this.dz = (b[1] - a[1]) / this.width;
  }

  at(u: number, h: number, d: number): Point {
    return [this.a[0] + this.dx * u - this.dz * d, this.base + h, this.a[1] + this.dz * u + this.dx * d];
  }

  panel(l: number, r: number, lo: number, hi: number, d: number): Point[] {
    return [this.at(l, lo, d), this.at(r, lo, d), this.at(r, hi, d), this.at(l, hi, d)];
  }

  block(l: number, r: number, lo: number, hi: number, d: number, colour: number, from = 0): void {
    const a = this.panel(l, r, lo, hi, d), b = this.panel(l, r, lo, hi, from);
    face(this.out, a, colour);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      face(this.out, [b[i]!, b[j]!, a[j]!, a[i]!], colour);
    }
  }

  relief(l: number, r: number, lo: number, hi: number, d: number, colour: number): void {
    face(this.out, this.panel(l, r, lo, hi, d), colour);
  }

  band(lo: number, hi: number, d: number, colour: number): void {
    this.block(0, this.width, lo, hi, d, colour);
  }

  art(l: number, r: number, lo: number, hi: number, d: number, level: number, print?: Strip, tint?: number): void {
    this.glass.panel(this.panel(l, r, lo, hi, d), level, print, tint);
  }
}

/** The centre three of nine bays are more closely spaced than those either
 * side. Tall dark sash windows, brick joints, rusticated base and a carved
 * head on each top-floor opening. */
function offices(w: Wall, front: boolean, top: number, count: number) {
  const width = w.width;
  const centres = front ? [1.91, 5.56, 8.84, 12.71, 15, 17.29, 21.16, 24.44, 28.09] : Array.from({ length: count }, (_, i) => (i + 0.5) * width / count);
  const bays = centres.map(u => front ? u * width / 30 : u);
  const depth = front ? 0.12 : 0.035;
  const pitch = (top - 5.6) / 9;
  w.band(4.46, 4.81, depth + 0.15, limestone);
  w.band(8.12, 8.42, depth + 0.19, limestone);
  w.band(8.42, 8.52, depth + 0.26, shadow);
  w.band(top - 4.9, top - 4.55, depth + 0.11, sandstone);
  w.band(top - 4.55, top - 4.29, depth + 0.32, limestone);
  w.band(top - 4.29, top - 4.18, depth + 0.37, shadow);
  w.band(top - 0.91, top - 0.62, depth + 0.21, limestone);
  w.band(top - 0.61, top - 0.39, depth + 0.29, shadow);
  w.band(top - 0.39, top, depth + 0.35, limestone);

  for (let floor = 0; floor < 9; floor++) {
    const foot = 5.29 + floor * pitch;
    const crown = floor === 8;
    const head = foot + (crown ? 1.91 : 2.46);
    for (const [i, u] of bays.entries()) {
      if (front && floor === 0 && i >= 3 && i <= 5) continue;
      const half = front && (i < 3 || i > 5) ? 0.87 : 0.76;
      const l = u - half, r = u + half;
      w.relief(l - 0.095, r + 0.095, foot - 0.07, head + 0.12, depth, iron);
      const lit = (i * 11 + floor * 7 + count) % 13;
      w.art(l, r, foot, head, depth + 0.022, lit < 3 ? 2.15 : 0.065, PANE, lit < 3 ? 0xffdf9b : lit % 2 ? 0xabbebc : 0xd9e1dd);
      if (front || crown) w.block(l - 0.12, r + 0.12, foot - 0.11, foot, depth + 0.1, limestone);
      if (crown) {
        for (const x of [l - 0.12, r + 0.12]) w.block(x - 0.11, x + 0.11, foot - 0.1, head + 1.12, depth + 0.19, limestone);
        w.block(l - 0.2, r + 0.2, head, head + 0.88, depth + 0.21, sandstone);
        w.art(l - 0.14, r + 0.14, head + 0.02, head + 0.86, depth + 0.22, 0.035, CREST);
      }
    }
  }
  for (let i = 0; i < width - 0.28; i += 0.56) w.block(i, i + 0.28, top - 0.68, top - 0.43, depth + 0.34, limestone);
  if (!front) return;
  // Narrow tower bay with curved shoulders, a stepped crest and cast stone cap.
  const u = width / 2;
  w.block(u - 1.4, u + 1.4, top - 1.7, top + 0.35, 0.57, brick);
  for (const side of [-1, 1]) {
    const dx = side * 1.41;
    w.block(u + dx - 0.12, u + dx + 0.12, top - 2.1, top + 0.36, 0.62, limestone);
    for (let i = 0; i < 8; i++) {
      const x = u + side * (1.55 + (i + 0.5) * 0.28);
      const y = top - 1.12 + 1.28 * (1 - Math.sin((i + 0.5) * Math.PI / 16));
      w.block(x - 0.14, x + 0.14, top - 1.53, y, 0.53, brick);
      w.block(x - 0.14, x + 0.14, y, y + 0.13, 0.59, limestone);
    }
  }
  w.art(u - 1.29, u + 1.29, top - 1.38, top + 0.08, 0.594, 0.08, CREST);
  w.block(u - 1.5, u + 1.5, top + 0.32, top + 0.44, 0.67, limestone);
}

function foyer(w: Wall) {
  const u = w.width / 2;
  w.relief(0, w.width, MASSING_FOOT, 4.45, 0.09, 0x594938);
  for (let i = -3; i < 3; i++) {
    const x = u + i * 1.04;
    w.art(x + 0.02, x + 1, 0.02, 2.99, 0.13, 1.07, DOOR);
    w.art(x + 0.04, x + 0.98, 3.08, 3.69, 0.12, 1.32, PANE, 0xe9ba81);
  }
  for (const side of [-1, 1]) {
    const x = u + side * 3.77;
    w.block(x - 0.57, x + 0.57, MASSING_FOOT, 4.37, 0.28, brick);
    w.art(x - 0.37, x + 0.37, 0.96, 2.61, 0.3, 0.44, poster(side < 0 ? 0 : 2));
    for (let i = 0; i < 4; i++) {
      const bay = u + (5.75 + 2.61 * i) * side;
      w.block(bay - 1.24, bay + 1.24, 0.02, 0.57, 0.26, sandstone);
      w.art(bay - 1.19, bay + 1.19, 0.57, 3.57, 0.15, 0.34, SHOP);
      w.block(bay - 1.24, bay + 1.24, 3.56, 4.45, 0.38, iron);
    }
  }
  w.block(u - 3.21, u + 3.21, 3.72, 4.39, 0.25, limestone);
}

/** Mint and gilded kiosk with a cut-back at each corner, alternating
 * playbills, fluted cash window, rail and finials on the painted valance. */
function kiosk(w: Wall, edge: number) {
  const r = w.width;
  w.band(0.05, 0.29, 0.065, sandstone);
  w.band(0.29, 1.07, 0.055, limestone);
  w.band(1.07, 1.14, 0.14, 0xf9e5cc);
  w.band(1.14, 1.22, 0.105, shadow);
  w.band(1.22, 1.27, 0.1, red);
  w.band(2.33, 2.39, 0.095, brass);
  w.band(2.74, 2.82, 0.098, mint);
  w.art(0, r, 2.82, 3.05, 0.068, 0.57, FRIEZE);
  w.band(3.05, 3.13, 0.136, mint);
  w.art(0, r, 3.066, 3.09, 0.143, 1.77, undefined, 0xffdb85);
  for (let x = 0.04; x < r; x += 0.077) w.relief(x, x + 0.022, 2.39, 2.74, 0.064, mint);
  const cols = r > 1.6 ? 3 : 1;
  for (let i = 0; i < cols; i++) {
    const l = i * r / cols, end = (i + 1) * r / cols;
    if (edge === 1 && i === 1) {
      w.art(l + 0.052, end - 0.052, 1.3, 2.33, 0.027, 1.4, PANE);
      w.block(l, end, 1.39, 1.44, 0.17, brass);
    } else if (edge === 5) {
      w.art(l + 0.04, end - 0.04, 1.28, 2.33, 0.024, 0.29, PANE);
    } else {
      w.art(l + 0.073, end - 0.073, 1.3, 2.32, 0.031, 0.61, poster(edge + i));
    }
    w.block(l - 0.047, l + 0.047, 1.2, 2.78, 0.09, green);
    for (const [h, col] of [[1.32, red], [1.68, red], [1.76, brass], [2.52, brass], [2.71, brass]] as const) w.block(l - 0.056, l + 0.056, h, h + 0.05, 0.106, col);
    w.block(l - 0.046, l + 0.046, 3.13, 3.34, 0.084, mint, -0.01);
    w.block(l - 0.07, l + 0.07, 3.24, 3.29, 0.1, brass, -0.045);
    w.block(l - 0.025, l + 0.025, 3.34, 3.47, 0.046, brass, -0.012);
    w.art(l - 0.029, l + 0.029, 3.405, 3.46, 0.05, 2.7, undefined, 0xffdd86);
  }
}

function marquee(w: Wall, lo: number, hi: number, edge: number) {
  const r = w.width;
  if (edge !== 2) {
    w.band(lo, lo + 0.09, 0.156, brass);
    w.art(0, r, lo + 0.09, lo + 0.37, 0.125, 1, HOUSE);
    w.band(lo + 0.37, lo + 0.44, 0.17, brass);
    // An eight-metre readerboard between cast-metal shoulders on the nine-metre hood.
    const margin = Math.max(0, (r - 8) / 2);
    w.art(margin, r - margin, lo + 0.445, hi + 0.37, 0.109, 2.83, BOARD);
    if (margin > 0) {
      for (const u of [margin / 2, r - margin / 2]) {
        w.block(u - 0.19, u + 0.19, lo + 0.49, hi - 0.12, 0.09, mint);
        w.art(u - 0.11, u + 0.11, lo + 0.54, hi - 0.17, 0.1, 0.48, CREST);
      }
    }
    for (const x of [0, r]) {
      w.block(x - 0.046, x + 0.046, lo + 0.4, hi - 0.17, 0.17, brass);
      w.art(x - 0.019, x + 0.019, lo + 0.42, hi - 0.17, 0.18, 2.3, undefined, 0xffcf76);
    }
  }
  if (edge === 0) {
    for (let i = 0; i < 8; i++) for (let j = 0; j < 3; j++) {
      const l = i * r / 8, d = -j * 1.21;
      w.glass.panel([w.at(l, lo - 0.023, d), w.at(l + r / 8 - 0.02, lo - 0.023, d), w.at(l + r / 8 - 0.02, lo - 0.023, d - 1.19), w.at(l, lo - 0.023, d - 1.19)], 2.1, LAMPS);
    }
    for (let i = 0; i <= 8; i++) w.block(i * r / 8 - 0.024, i * r / 8 + 0.024, lo - 0.073, lo, 0.02, green, -3.63);
  }
}

function blade(w: Wall, lo: number, hi: number, edge: number) {
  const r = w.width;
  w.band(lo, lo + 0.09, 0.074, brass);
  w.band(hi - 0.09, hi, 0.075, brass);
  if (edge % 2) {
    const start = edge === 1 ? 0 : r - 1.2;
    w.art(start, start + 1.2, lo + 0.09, hi - 0.09, 0.024, 3.7, BLADE);
    const a = edge === 1 ? 1.2 : 0;
    w.relief(a, a + r - 1.2, lo + 0.09, hi - 0.09, 0.026, iron);
    for (const y of [lo + 0.38, hi - 0.67]) w.block(a, a + r - 1.2, y, y + 0.18, 0.072, brass);
  }
  else for (const x of [0.045, r - 0.045]) w.art(x - 0.02, x + 0.02, lo + 0.09, hi - 0.09, 0.022, 2.4, undefined, 0xffcc64);
}

function auditorium(w: Wall, top: number) {
  w.band(0.23, 1.05, 0.09, shadow);
  w.band(top - 1.25, top - 1.02, 0.16, sandstone);
  w.band(top - 0.4, top, 0.22, limestone);
  if (w.width < 8) return;
  const count = Math.floor(w.width / 4);
  for (let i = 0; i < count; i++) {
    const x = i * w.width / count;
    w.block(x, x + 0.41, 1.05, top - 1.25, 0.14, sandstone);
    if (i % 2 === 0) {
      w.relief(x + 1.4, x + 3, top - 5, top - 3.5, 0.08, iron);
      for (let k = 0; k < 6; k++) w.relief(x + 1.4, x + 3, top - 5 + k * 0.25, top - 4.87 + k * 0.25, 0.11, shadow);
    }
  }
  w.block(0.92, 3.18, MASSING_FOOT, 2.8, 0.13, iron);
  for (const u of [1, 2.07]) w.relief(u, u + 1.03, 0, 2.7, 0.14, 0x536359);
  w.relief(1.2, 2.87, 1.03, 1.13, 0.15, brass);
}

/** The office and lower rear hall keep their entire OSM footprints. The
 * additional booth, marquee and sign prisms are the actual physics rings. */
export function olympiaView(out: MassingSink, d: MiamiBlockout, b: number, base: number, night: THREE.Node<'float'>, field: MiamiGroundField | null): THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] {
  const first = d.buildingPrism[b]!;
  const office = d.ids[b] === 'dt-w467892172';
  const canopy = d.ids[b] === 'dt-w484573208';
  const glass = new OlympiaGlass();
  for (let p = first; p < d.buildingPrism[b + 1]!; p++) {
    const rings = prismRings(d, p);
    const ring = rings[0]!;
    const lo = d.prismBottom[p]! || MASSING_FOOT;
    const hi = d.prismTop[p]!;
    const part = p - first;
    const cap = prismCap(rings);
    for (let t = 0; t < cap.tris.length; t += 3) {
      const tri = cap.tris.slice(t, t + 3).map(n => cap.ring[n]!);
      face(out, tri.map(([x, z]) => [x, base + hi, z]), part ? green : 0x887e73);
      if (lo > 0) face(out, tri.reverse().map(([x, z]) => [x, base + lo, z]), iron);
    }
    const reverse = ringArea2(ring) > 0;
    ring.forEach((point, i) => {
      const next = ring[(i + 1) % ring.length]!;
      const w = new Wall(out, glass, base, reverse ? next : point, reverse ? point : next);
      const colour = canopy ? (part === 1 ? iron : green) : office ? (part ? green : brick) : 0xb6a286;
      w.relief(0, w.width, lo, hi, 0, colour);
      // The OSM canopy starts at its northwest corner. The long street face is edge 3.
      if (canopy && !part) marquee(w, lo, hi, (i + 1) % ring.length);
      else if (canopy && part === 1) {
        const street = miamiGroundY(point[0], point[1], field) - base;
        w.band(street - 0.12, street + 0.055, 0.087, shadow);
        kiosk(w, i);
      } else if (canopy) {
        // Recessed cap between the kiosk's finials and the soffit.
        w.band(lo + 0.1, lo + 0.17, 0.095, mint);
        w.band(hi - 0.23, hi - 0.17, 0.05, brass);
        w.band(hi - 0.17, hi - 0.08, 0.15, mint);
      } else if (!office) auditorium(w, hi);
      else if (part === 1) blade(w, lo, hi, i);
      else if (i === 0 || i === 7 || i === 8 || i === 10) offices(w, false, hi, Math.floor(w.width / 3));
    });
    if (office && part === 0) {
      const front = new Wall(out, glass, base, ring[1]!, ring[7]!);
      offices(front, true, hi, 9);
      foyer(front);
    }
  }
  if (!office && !canopy) return [];
  const mesh = glass.mesh(night);
  if (canopy) mesh.name = 'miami-olympia-readerboard';
  return [mesh];
}

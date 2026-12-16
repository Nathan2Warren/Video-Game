import * as THREE from 'three/webgpu';
import type { MiamiBlockout } from '@game/shared';
import { MASSING_FOOT, prismCap, prismRings } from '@game/shared/miami-blockout-code';
import type { MassingSink } from './freedom-tower';
import { CourtMesh, Wall, type Point, type XZ } from './courthouse-mesh';
import { lampGeometry } from './miami-lamps-view';

const STONE = 0xd3cbbb;
const EDGE = 0xebe2d0;
const SHADE = 0xa49c8e;
const ROOF = 0x63666a;
const DARK = 0x403c36;

function sash(w: Wall, s: number, y: number, width: number, h: number, depth = 0.045, glow = 0) {
  const a = s - width / 2, b = a + width;
  // Broad shadowed upper jamb and narrow sunlit stone sill.
  w.panel(a - 0.085, b + 0.085, y - 0.06, y + h + 0.18, depth - 0.015, DARK);
  w.panel(a, b, y, y + h, depth, 0xffffff, 'sash', glow);
  w.panel(a - 0.1, b + 0.1, y - 0.19, y - 0.04, depth + 0.045, EDGE);
}

function column(w: Wall, s: number, y: number, h: number, d: number) {
  w.box(s - 0.59, s + 0.59, y, y + 0.43, d + 0.065, SHADE);
  w.box(s - 0.51, s + 0.51, y + 0.43, y + 0.63, d + 0.05, EDGE);
  const end = y + h;
  // Flutes in the actual surface on both colonnade orders.
  for (let k = 0; k < 8; k++) {
    const at = (i: number, hi: boolean) => {
      const angle = (i / 8 - 0.5) * Math.PI;
      return w.point(s + (hi ? 0.405 : 0.475) * Math.sin(angle), hi ? end - 0.72 : y + 0.63, 0.1 + (d - 0.1) * Math.cos(angle));
    };
    w.m.face([at(k, false), at(k + 1, false), at(k + 1, true), at(k, true)], k % 2 ? STONE : EDGE);
  }
  w.box(s - 0.59, s + 0.59, end - 0.72, end, d + 0.08, STONE);
  w.panel(s - 0.59, s + 0.59, end - 0.72, end, d + 0.09, 0xffffff, 'capital');
}

function podium(w: Wall, south: boolean, portico: boolean) {
  const pitch = w.w / 13;
  w.panel(0, w.w, MASSING_FOOT, 2, 0.04, SHADE);
  for (const y of [0.68, 1.26, 1.86, 10.65, 11.02, 13.95, 14.48]) {
    w.panel(0, w.w, y, y + 0.045, 0.06, 0x756d60);
  }
  // Thin rustication courses in the cut stone. They end at the recessed
  // arcade, behind the portico's shafts.
  for (let y = 2.48; y < 10.29; y += 0.66) w.panel(0, w.w, y, y + 0.031, 0.012, 0xa39989);
  w.box(0, w.w, 1.85, 2, 0.22, EDGE);
  w.box(0, w.w, 10.3, 10.62, 0.38, EDGE);
  w.box(0, w.w, 11.2, 11.67, 0.48, SHADE);
  w.box(0, w.w, 11.52, 11.73, 0.52, EDGE);
  w.box(0, w.w, 14.34, 14.7, 0.32, EDGE);
  for (let i = 0; i < 13; i++) {
    const s = pitch * (i + 0.5);
    const central = portico && i >= 3 && i < 10;
    sash(w, s, 12.02, 1.92, 1.94);
    if (central) {
      w.panel(i * pitch, (i + 1) * pitch, 2, 10.31, 0.018, 0x675f58);
      if (i === 3) column(w, i * pitch, 2, 8.3, 0.47);
      column(w, (i + 1) * pitch, 2, 8.3, 0.47);
    }
    if (central && i >= 5 && i <= 7) {
      w.panel(s - 1.4, s + 1.4, 2, 6.35, 0.1, DARK);
      w.panel(s - 1.24, s + 1.24, 2, 6.13, 0.11, 0xffffff, 'door', 0.94);
    } else sash(w, s, 2.51, 2.13, 3.62, 0.08, i % 4 === 1 ? 5 : 0);
    sash(w, s, 7.25, 2.04, 2.6, 0.08, i % 5 === 3 ? 4 : 0);
    if (central && i === 6) {
      w.panel(s - 0.95, s + 0.95, 7.55, 9.45, 0.13, 0xffffff, 'seal', 0.18);
      if (south) {
        w.box(s - 7.8, s + 7.8, 10.07, 11.49, 0.54, SHADE);
        w.panel(s - 7.6, s + 7.6, 10.13, 11.45, 0.57, 0xffffff, 'name', 0.35);
      }
    }
    for (let k = 0; k < 5; k++) {
      const u = i * pitch + k * pitch / 5;
      w.panel(u, u + pitch / 7, 10.23, 10.41, 0.4, SHADE);
    }
  }
}

function upperBase(w: Wall) {
  const n = w.w > 20 ? 7 : 1;
  const pitch = w.w / n;
  w.box(0, w.w, 15.45, 15.8, 0.19, EDGE);
  w.box(0, w.w, 27.24, 27.53, 0.22, SHADE);
  w.box(0, w.w, 27.53, 27.96, 0.47, EDGE);
  w.box(0, w.w, 29.06, 29.3, 0.31, EDGE);
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * pitch;
    const central = i > 0 && i < n - 1;
    if (central) {
      w.panel(i * pitch, (i + 1) * pitch, 15.82, 27.24, 0.022, SHADE);
      if (i === 1) column(w, pitch, 15.8, 11.44, 0.43);
      column(w, (i + 1) * pitch, 15.8, 11.44, 0.43);
    }
    const width = central ? pitch - 1.4 : 2.08;
    for (let j = 0; j < 3; j++) sash(w, s, 16.18 + j * 3.8, width, 2.77, 0.07, (i + j) % 7 === 2 ? 5 : 0);
    if (central) w.panel(s - width / 2, s + width / 2, 22.92, 23.57, 0.12, 0xccccbd, 'rail');
    w.panel(s - pitch * 0.41, s + pitch * 0.41, 28, 29, 0.04, 0xf5f4f0, 'rail');
  }
}

function shaft(w: Wall, face: number) {
  const pitch = w.w / 5;
  const h = 3.1;
  for (let i = 0; i < 5; i++) {
    const s = (i + 0.5) * pitch;
    w.panel(s - 1.34, s + 1.34, 29.3, 66.8, 0.018, 0xbab1a4);
    for (let j = 0; j < 12; j++) {
      const occupied = (face * 31 + (j * 7) + (i >> 1) * 13) % 19 < 3;
      sash(w, s, 30 + j * h, 1.92, 2.08, 0.078, occupied ? 5.2 : 0);
    }
    if (i) {
      const u = i * pitch;
      w.box(u - 0.68, u + 0.68, 29.3, 66.74, 0.145, STONE);
      w.panel(u - 0.68, u - 0.6, 29.3, 66.74, 0.16, EDGE);
      w.panel(u + 0.63, u + 0.76, 29.3, 66.74, 0.16, SHADE);
    }
    w.panel(s - 0.62, s + 0.62, 67, 68.25, 0.06, 0xfefafa, 'frieze', 0.05);
  }
  for (const y of [35.53, 66.52, 68.41]) w.box(0, w.w, y, y + 0.27, 0.36, EDGE);
}

function crown(w: Wall, lo: number, hi: number, k: number) {
  const bevel = w.w < 7;
  if (k === 3 || k === 5) {
    const n = bevel ? 1 : k === 3 ? 3 : 5;
    const pitch = w.w / n;
    const width = k === 3 && !bevel ? pitch - 1.27 : 1.72;
    for (let i = 0; i < n; i++) {
      const s = (i + 0.5) * pitch;
      for (let j = 0; j < (k === 3 ? 3 : 2); j++) {
        const y = lo + 0.67 + j * (k === 3 ? 3.47 : 2.64);
        sash(w, s, y, width, k === 3 ? 2.49 : 1.77, 0.05, j ? 1.7 : 4.1);
      }
      if (k === 3 && !bevel) {
        w.box(s - 0.065, s + 0.065, lo + 0.53, hi - 0.21, 0.19, EDGE);
        if (i) w.box(s - pitch / 2 - 0.33, s - pitch / 2 + 0.33, lo, hi, 0.21, EDGE);
      }
    }
  } else if (k === 4 || k === 6) {
    w.panel(0, w.w, hi - 0.16, hi, 0.07, EDGE, 'plain', 0.86);
    for (let u = 0.34; u < w.w; u += 0.73) w.panel(u - 0.12, u + 0.12, lo + 0.1, lo + 0.42, 0.08, SHADE, 'plain', 0.2);
  } else {
    w.panel(0, w.w, hi - 0.113, hi, 0.038, 0x908c80, 'plain', 0.11);
    for (let s = 0.29; s < w.w; s += 1.53) w.panel(s, s + 0.055, lo, hi, 0.05, 0x524d43, 'plain', 0.075);
  }
}

function lamp(m: CourtMesh, x: number, y: number, z: number) {
  const g = lampGeometry('deco-lantern');
  const p = g.getAttribute('position'), col = g.getAttribute('color'), glow = g.getAttribute('glow');
  for (let i = 0; i < p.count; i += 3) {
    const tri = [i, i + 1, i + 2].map((j): Point => [p.getX(j) + x, p.getY(j) + y, p.getZ(j) + z]);
    if (glow.getX(i)) m.face(tri, 0xffe5b6, 'plain', 2.4);
    else m.face(tri, new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHex());
  }
  g.dispose();
}

/** Each visible tier and tread comes from the actual collider shape. */
export function courthouseView(out: MassingSink, d: MiamiBlockout, b: number, base: number, night: THREE.Node<'float'>) {
  const m = new CourtMesh(out, base);
  const start = d.buildingPrism[b]!;
  for (let p = start; p < d.buildingPrism[b + 1]!; p++) {
    const k = p - start;
    const rings = prismRings(d, p);
    const { ring, tris } = prismCap(rings);
    const lo = d.prismBottom[p]! || MASSING_FOOT;
    const hi = d.prismTop[p]!;
    const entrance = k > 2 && lo === MASSING_FOOT;
    const lit = k >= 3 && !entrance;
    const roof = lit && k >= 7;
    const tint = roof ? ROOF : k === 4 || k === 6 ? EDGE : STONE;
    // The static floodlight falloff is a shared vertex gradient on each course.
    const flood = roof ? 0.48 - (hi - 87.5) * 0.02 : k === 3 ? 0.55 : 0.81;
    const point = (i: number): Point => [ring[i]![0], base + hi, ring[i]![1]];
    for (let t = 0; t < tris.length; t += 3) {
      m.face([point(tris[t]!), point(tris[t + 1]!), point(tris[t + 2]!)], entrance ? STONE : ROOF, lit ? 'plain' : undefined, flood * 0.32);
    }
    for (const [i, a] of ring.entries()) {
      const w = new Wall(m, a, ring[(i + 1) % ring.length]!);
      w.panel(0, w.w, lo, hi, 0, tint, lit ? 'plain' : undefined, flood, flood * 0.24);
      if (k === 0) podium(w, i === 2, i === 0 || i === 2);
      else if (k === 1) upperBase(w);
      else if (k === 2) shaft(w, i);
      else if (lit) crown(w, lo, hi, k);
      else if (w.w > 7) {
        w.panel(0, w.w, hi - 0.055, hi, 0.016, EDGE);
        w.panel(0, w.w, hi - 0.19, hi - 0.055, 0.015, SHADE);
      } else if (hi > 2.5) {
        w.panel(0, w.w, 0, hi, 0.015, SHADE);
        w.box(0, w.w, hi - 0.18, hi, 0.07, EDGE);
        w.panel(0, w.w, hi - 0.87, hi - 0.28, 0.04, 0xfefbf4, 'rail');
      }
    }
    if (entrance && hi > 2.5) {
      const [x, z] = ring.reduce<XZ>((v, q) => [v[0] + q[0] / 4, v[1] + q[1] / 4], [0, 0]);
      lamp(m, x, base + hi, z);
    }
  }
  return [m.finish(night)];
}

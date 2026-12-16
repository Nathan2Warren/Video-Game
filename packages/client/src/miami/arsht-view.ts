import type * as THREE from 'three/webgpu';
import { miamiGroundY, miamiToWorld, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { arshtParts, KNIGHT, ZIFF, type ArshtPart } from '@game/shared/miami-arsht';
import { MASSING_FOOT, prismCap, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import { groundPieces } from '@game/shared/miami-ground';
import type { MassingSink } from './freedom-tower';
import { ArshtMesh, Wall, type Point, type Vertex } from './arsht-mesh';

const STONE = 0xded7c5, PALE = 0xeee8db, TRIM = 0xb4b2a6, JOINT = 0xaaa493;
const BRONZE = 0x79593c, FRAME = 0xd6dcdb, GLASS = 0x416674;
const BULB = [3.4, 1.95, 0.66] as const;
const local = (x: number, z: number): Point => {
  const w = miamiToWorld(x, z);
  return [w.x, w.z];
};

/** Silver frames and a gradient on each bay. Upper galleries stay darker than the foyer. */
function curtain(w: Wall, a: number, b: number, bottom: number, top: number, intensity: number, depth = 0.08, lean = 0) {
  const n = Math.max(1, Math.round((b - a) / 2.2));
  const m = Math.max(1, Math.round((top - bottom) / 1.6));
  w.mesh.quad(w.at(a, bottom, depth), w.at(b, bottom, depth), w.at(b, top, depth + lean), w.at(a, top, depth + lean),
    0x355d61, [intensity, 0.53 * intensity, 0.2 * intensity], -1, 0.68, [n, m]);
}

/** The pale chisel-edged folds across the windowless stage volumes. */
function shell(w: Wall, lo: number, hi: number, i: number, ziff: boolean) {
  const s = w.width;
  const stone = [STONE, 0xddd5c0, 0xddd7cc, 0xd3cebf][i % 4]!;
  w.panel(0, s, lo, hi, 0, stone);
  if (s < 3) return;
  for (let y = lo + 1; y < hi - 0.1; y += 1) w.panel(0, s, y, y + 0.024, 0.022, JOINT);
  for (let x = 4; x < s; x += 4) w.panel(x, x + 0.02, lo, hi, 0.015, 0xc6bfae);
  w.panel(0, s, hi - 0.23, hi, 0.14, JOINT);
  // At dusk shielded strips pick out the base of each fold, fading over the stone.
  const height = Math.min(4, (hi - lo) * 0.85);
  w.panel(0, s, lo, lo + height, 0.026, stone, [0.58, 0.41, 0.2], -1, 0);
  if (hi < 15.1) {
    for (const y of [8.4, 12.7]) curtain(w, 0, s, y, y + 1.2, 0.3);
  } else if (s > 9 && hi - lo > 4) {
    const l = i % 2 ? lo + 1 : hi - 0.48, r = i % 2 ? hi - 0.48 : lo + 1;
    const at = (x: number, y: number, d = 0.073) => w.at(x, y, d);
    w.mesh.quad(at(0, l), at(s, r), at(s, hi - 0.25), at(0, hi - 0.25), 0xe6dfd0);
    w.mesh.quad(at(0, l - 0.21), at(s, r - 0.21), at(s, r), at(0, l), 0x998f7f);
    w.mesh.quad(at(0, l, 0.1), at(s, r, 0.1), at(s, r + 0.2, 0.1), at(0, l + 0.2, 0.1), PALE);
  }
  if (ziff && hi < 24 && i < 4) curtain(w, 0, s, lo, hi - 0.4, 1.7, 0.16);
}

function podium(w: Wall, i: number, ziff: boolean) {
  const s = w.width;
  const foyer = ziff ? i < 11 || i >= 29 : i === 6 || (i >= 10 && i <= 18);
  w.panel(0, s, MASSING_FOOT, 6.8, 0, foyer ? 0xb59170 : 0xbeb6a8);
  if (s < 2) return;
  w.panel(0, s, 0.05, 1.04, 0.021, 0x65584e);
  curtain(w, 0.14, s - 0.14, foyer ? 0.7 : 2.85, 5.35, foyer ? 2.25 : 0.28);
  const n = Math.max(1, Math.floor(s / 4.6));
  for (let j = 0; j < n; j++) {
    const u = s * j / n;
    w.panel(u, u + 0.36, MASSING_FOOT, 5.68, 0.17, 0xc7ac90);
  }
  w.box(0, s, 5.42, 5.82, 0, 0.6, 0xb2a58f, [0.45, 0.21, 0.055]);
  w.panel(0, s, 5.85, 6.72, 0.07, STONE);
  w.panel(0, s, 6.62, 6.78, 0.085, BRONZE);
  if (ziff ? [4, 6, 7, 8].includes(i) : [6, 14, 15].includes(i)) {
    const doors = Math.max(1, Math.floor(s / 3.4));
    for (let j = 0; j < doors; j++) {
      const u = (j + 0.5) * s / doors;
      w.panel(u - 1.22, u + 1.22, 0.35, 3.57, 0.2, 0x63554a);
      for (const side of [-1, 1]) {
        const x = u + side * 0.58;
        w.panel(x - 0.51, x + 0.51, 0.64, 3.4, 0.23, 0x395158, [0.79, 0.38, 0.11], -1, 0.4);
        w.panel(x - 0.51, x + 0.51, 1.58, 1.69, 0.28, 0xcbae81);
        w.panel(u + side * 0.17, u + side * 0.17 + 0.04, 1.36, 2.06, 0.3, 0xc6b291);
      }
    }
  }
  if (ziff && i === 11) {
    w.box(0.75, s - 0.75, 6.91, 14.89, -0.63, 1.1, 0x554939);
    w.panel(1, s - 1, 7, 14.72, 1.14, 0xffffff, [1.1, 0.72, 0.54], 6);
  }
  if ((!ziff && i === 6) || (ziff && i === 7)) {
    w.box(0, s, 4.22, 5.38, 0.12, 1.8, BRONZE, [1.8, 0.84, 0.19]);
    w.panel(0, s, 4.29, 5.28, 1.84, 0xffffff, BULB, ziff ? 2 : 5);
  }
}

/** Three shallow bowed balconies, bright underside ribbons and thin metal balusters
 * at Knight's west entrance, after Robin Hill's Knight Concert Hall. */
function knightBalconies(w: Wall) {
  for (const y of [6.82, 13.65, 21.7]) {
    const half = Math.min(w.width * 0.45, y < 7 ? 6 : 2.75);
    const mid = w.width / 2;
    const at = (i: number, height: number, back = false) => {
      const t = (i - 5) / 5;
      return w.at(mid + half * t, y + height, back ? 0.2 : 0.9 + (1 - t * t) * half * 0.26);
    };
    for (let i = 0; i < 10; i++) {
      const band = (bottom: number, top: number, colour: number, bulb = false) =>
        w.mesh.quad(at(i, bottom), at(i + 1, bottom), at(i + 1, top), at(i, top), colour, bulb ? BULB : undefined);
      band(-0.48, 0, 0xbcbab4);
      band(-0.55, -0.48, 0xffdca2, true);
      band(0.96, 1.02, BRONZE);
      w.mesh.quad(at(i, 0), at(i + 1, 0), at(i + 1, 0, true), at(i, 0, true), 0x736b61);
      w.mesh.quad(at(i, -0.55, true), at(i + 1, -0.55, true), at(i + 1, -0.55), at(i, -0.55), 0xbd9f77, [1, 0.46, 0.1]);
      for (const j of [i, i + 0.5]) w.mesh.quad(at(j, 0), at(j + 0.07, 0), at(j + 0.07, 1), at(j, 1), BRONZE);
    }
    if (y < 7) w.panel(mid - half, mid + half, 5.45, 6.25, 1 + 0.26 * half, 0xffffff, BULB, 3);
  }
}

function sears(w: Wall, lo: number, hi: number, i: number) {
  const s = w.width, mid = s / 2;
  w.panel(0, s, lo, hi, 0, 0xe1d4bb);
  if (hi < 21) {
    w.box(0, 0.29, lo, hi, 0, 0.12, PALE);
    w.box(s - 0.29, s, lo, hi, 0, 0.12, PALE);
    for (const y of [8.4, 12.35, 16.3]) {
      if (i % 2) continue;
      w.box(mid - 1, mid + 1, y - 0.16, y + 1.72, 0, 0.073, 0xbfa986);
      w.panel(mid - 0.93, mid + 0.93, y - 0.14, y + 1.67, 0.086, PALE);
      w.panel(mid - 0.78, mid + 0.78, y, y + 1.53, 0.106, GLASS, [0.55, 0.29, 0.1]);
      w.panel(mid - 0.06, mid + 0.06, y, y + 1.53, 0.139, FRAME);
      w.panel(mid - 0.78, mid + 0.78, y + 1.13, y + 1.22, 0.139, FRAME);
      w.box(mid - 0.96, mid + 0.96, y - 0.17, y - 0.09, 0.06, 0.28, STONE);
    }
    if (i % 2) {
      for (const offset of [-0.68, 0, 0.68]) {
        const x = mid + offset;
        w.panel(x - 0.15, x + 0.15, 18.62 - Math.abs(offset), 19.21, 0.02, 0xb69259);
        w.panel(x - 0.09, x + 0.09, 18.74 - Math.abs(offset), 19.23, 0.05, PALE);
      }
    }
    if (i === 5 || i === 7) w.panel(0.17, s - 0.17, 8.24, 8.8, 0.08, 0xffffff, [0.49, 0.38, 0.2], 4);
    w.box(0, s, 10.65, 10.83, 0, 0.36, PALE);
    w.box(0, s, 19.22, 19.43, 0, 0.27, TRIM);
    w.panel(0, s, 19.43, hi, 0.04, STONE, [1.34, 0.89, 0.43], -1, 0.12);
    for (let j = 0; j < 3; j++) {
      const x = (j + 0.5) * s / 3;
      w.panel(x - 0.1, x + 0.1, 19.42, 19.58, 0.16, BRONZE);
    }
  } else {
    for (let j = -3; j <= 3; j++) {
      const x = mid + j * 0.49;
      const height = hi - Math.abs(j) * 0.24;
      w.box(x - 0.19, x + 0.19, lo - 0.15, height, 0, 0.45, PALE);
      w.panel(x - 0.08, x + 0.08, lo, height - 0.15, 0.47, 0xc3ac81);
    }
    w.box(0, s, hi - 0.12, hi, 0, 0.16, BRONZE);
  }
}

function span(w: Wall, role: ArshtPart['role'], lo: number, hi: number, i: number, label: boolean) {
  const s = w.width;
  const stair = role === 'tread' || role === 'cheek';
  w.panel(0, s, lo, hi, 0, stair ? 0xb7a58c : STONE);
  if (role === 'tread' && i === 1) {
    w.panel(0, s, hi - 0.052, hi, 0.022, 0xdac8b1);
    for (const x of [0.27, s - 0.43]) w.panel(x, x + 0.16, hi - 0.11, hi - 0.055, 0.026, 0xfae2a2, BULB);
  }
  if (role === 'cheek' && s > 1) {
    // Continuous bronze handrails on the stepped stringers, one post per three risers.
    const slope = w.b[1] > w.a[1] ? 0.6 : -0.6;
    const a = hi + 0.4 + slope / 2, b = hi + 0.4 - slope / 2;
    w.mesh.quad(w.at(0, a, 0.02), w.at(s, b, 0.02), w.at(s, b + 0.085, 0.02), w.at(0, a + 0.085, 0.02), 0x493e2e);
    w.panel(0.55, 0.64, hi, hi + 0.45, 0.018, BRONZE);
    w.panel(0, s, hi - 0.1, hi, 0.018, PALE);
    w.panel(0, s, hi - 0.56, hi - 0.49, 0.023, 0xb99d75, [0.76, 0.39, 0.1]);
  }
  if (role === 'parapet' && s > 2) {
    w.panel(0, s, hi - 0.068, hi + 0.02, 0.071, BRONZE);
    w.panel(0, s, lo + 0.082, lo + 0.12, 0.025, JOINT);
    for (let x = 0.8; x < s; x += 2) w.panel(x, x + 0.025, lo, hi, 0.021, TRIM);
    if (label) {
      w.panel(0.09, s - 0.09, lo + 0.53, hi - 0.085, 0.05, 0xffffff, [0.6, 0.48, 0.33], 0);
      w.panel(1, s - 1, lo + 0.14, lo + 0.53, 0.05, 0xffffff, [0.6, 0.48, 0.33], 1);
    }
  }
  if (role === 'deck' && i % 2 === 1) {
    w.box(0, s, lo - 0.02, lo + 0.12, 0, 0.15, TRIM, [1.62, 0.86, 0.32]);
    w.mesh.quad(w.at(0, lo - 0.036, -0.04), w.at(s, lo - 0.036, -0.04), w.at(s, lo - 0.036, -1.93), w.at(0, lo - 0.036, -1.93), STONE, [0.68, 0.32, 0.08]);
    for (let x = 1; x < s; x += 2.6) {
      w.box(x - 0.15, x + 0.15, lo + 0.15, lo + 0.49, 0, 0.09, 0x4f4236);
      w.panel(x - 0.11, x + 0.11, lo + 0.18, lo + 0.46, 0.115, 0xe5ae59, BULB);
    }
  }
}

function thomson(mesh: ArshtMesh, field: MiamiGroundField | null) {
  // Plaza paving cut onto the same ground triangles as player movement. Leave
  // the street lamps, palms and benches to their existing models and batches.
  for (let j = 0; j < 11; j++) {
    const z = -1423 + j * 4;
    const left = -5772 - Math.min(28, j * 4);
    for (const [a, b, colour] of [[left, -5761, j % 2 ? 0xc7ac93 : 0xc3a991], [-5761, -5756, 0xb4947c]] as const) {
      const ring = [local(a, z), local(a, z + 4), local(b, z + 4), local(b, z)];
      groundPieces(field, ring, (pts, ys) => {
        const v = pts.map(([x, z], i): Vertex => [x, ys[i]! + 0.048, z]);
        if (ringArea2(pts) > 0) v.reverse();
        for (let k = 1; k < v.length - 1; k += 2) mesh.quad(v[0]!, v[k]!, v[k + 1]!, v[k + 2] ?? v[k + 1]!, colour);
      });
    }
  }
  for (const [x, z] of [[-5780, -1410], [-5788, -1402], [-5793, -1392], [-5787, -1383], [-5776, -1384], [-5765, -1385], [-5766, -1396], [-5768, -1406]] as const) {
    const [u, v] = local(x, z);
    const y = miamiGroundY(u, v, field) - mesh.base;
    const w = new Wall(mesh, [u - 1, v], [u + 1, v]);
    w.box(0, 2, y - 0.16, y + 0.19, -1, 1, 0xb1997c);
    w.box(0.1, 1.9, y + 0.17, y + 0.23, -0.9, 0.9, 0x536a39);
    w.panel(0.57, 1.43, y + 0.07, y + 0.12, 1.025, 0xffda7c, BULB);
  }
}

/** One massing run and one indexed glass/lettering draw per hall. */
export function arshtView(out: MassingSink, d: MiamiBlockout, b: number, base: number, night: THREE.Node<'float'>, field: MiamiGroundField | null): THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] {
  const id = d.ids[b]!;
  if (id !== ZIFF && id !== KNIGHT) return [];
  const ziff = id === ZIFF;
  const mesh = new ArshtMesh(out, base);
  const parts = arshtParts(id);
  const end = d.buildingPrism[b + 1]!;
  let segment = -1;
  for (let p = d.buildingPrism[b]!; p < end; p++) {
    const part = parts[p - (end - parts.length)];
    const role = part?.role ?? (p === d.buildingPrism[b] ? 'podium' : 'fly');
    const rings = prismRings(d, p);
    const cap = prismCap(rings);
    const bottom = d.prismBottom[p]!, top = d.prismTop[p]!;
    const lo = bottom || MASSING_FOOT;
    mesh.cap(cap.ring, cap.tris, top, true, role === 'tread' ? 0xddc8a8 : top > 10 ? 0x87857e : 0xcabda7);
    if (bottom > 0) mesh.cap(cap.ring, cap.tris, bottom, false, TRIM);
    if (role === 'deck') segment++;
    const ring = rings[0]!;
    const reverse = ringArea2(ring) > 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!, c = ring[(i + 1) % ring.length]!;
      const w = reverse ? new Wall(mesh, c, a) : new Wall(mesh, a, c);
      if (role === 'podium') podium(w, i, ziff);
      else if (role === 'shell' || role === 'fly') shell(w, lo, top, i, ziff);
      else if (role === 'lobby') {
        const lean = !ziff && top > 32 && i === 3 ? 1.75 : 0;
        curtain(w, 0, w.width, lo, top, 2.06, 0.21, lean);
        if (lean) {
          // Fold the jambs back to Knight's north lobby structure.
          for (const x of [0, w.width]) {
            mesh.quad(w.at(x, lo, 0), w.at(x, lo, 0.21), w.at(x, top, lean + 0.21), w.at(x, top, 0), FRAME, [0.27, 0.19, 0.1]);
          }
          w.box(0, w.width, top - 0.17, top, 0, lean + 0.27, FRAME);
        } else w.box(0, w.width, top - 0.17, top, 0, 0.38, FRAME);
        if (!ziff && i === 1 && top === 30) knightBalconies(w);
      } else if (role === 'sears') sears(w, lo, top, i);
      else span(w, role, lo, top, i, segment === 2);
    }
  }
  if (ziff) thomson(mesh, field);
  return [mesh.finish(night, ziff ? 'miami-arsht-ziff' : 'miami-arsht-knight')];
}

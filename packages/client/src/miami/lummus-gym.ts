import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiGroundY, type MiamiGroundField } from '@game/shared';
import { groundPieces } from '@game/shared/miami-ground';
import { gymPoint, LUMMUS_GYM as gym } from '@game/shared/miami-lummus-gym';
import { paint } from '../beach-view';

type Point = readonly [number, number];
const porcelain = 0xf1f0e7, steel = 0xafbec0, graphite = 0x303b42, grip = 0x19252a;
const saffron = 0xf2ae33, ash = 0xc99257;
const sides = [-1, 1] as const;

/** A rounded cell through a cast arm. Quadratic corners keep the webs continuous. */
function cell(shape: THREE.Shape, points: Point[]): void {
  const hole = new THREE.Path();
  const last = points.at(-1)!, first = points[0]!;
  hole.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  points.forEach(([x, y], i) => {
    const next = points[(i + 1) % points.length]!;
    hole.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
  });
  shape.holes.push(hole);
}

/** The white branching exercise sculpture at 9th. Two intersecting castings,
 * with open air through the crown and different heights across the four arms. */
function tree(): THREE.Shape {
  const q = new THREE.Shape();
  q.moveTo(-0.39, 0);
  q.lineTo(0.39, 0);
  q.bezierCurveTo(0.15, 1.5, 0.1, 2.02, 1.56, 2.85);
  q.quadraticCurveTo(1.86, 3, 2.26, 2.97);
  q.quadraticCurveTo(2.52, 2.98, 2.32, 3.26);
  q.quadraticCurveTo(1.35, 4.56, 0.92, 3.99);
  q.quadraticCurveTo(0, 2.87, -0.92, 3.99);
  q.quadraticCurveTo(-1.35, 4.56, -2.32, 3.26);
  q.quadraticCurveTo(-2.52, 2.98, -2.26, 2.97);
  q.quadraticCurveTo(-1.86, 3, -1.56, 2.85);
  q.bezierCurveTo(-0.1, 2.02, -0.15, 1.5, -0.39, 0);
  for (const s of sides) {
    cell(q, [[0.13 * s, 1.53], [0.47 * s, 2.29], [0.23 * s, 2.67], [0.11 * s, 2.38]]);
    cell(q, [[0.14 * s, 2.86], [0.65 * s, 2.38], [1.12 * s, 2.81], [0.77 * s, 3.33], [0.15 * s, 3.23]]);
    cell(q, [[1.21 * s, 2.89], [2.31 * s, 3.18], [1.71 * s, 3.67], [0.91 * s, 3.47]]);
    cell(q, [[0.89 * s, 3.6], [1.63 * s, 3.82], [1.25 * s, 4.08]]);
  }
  return q;
}

/** Parallel open-sided arches hold the rungs of the shorter climbing frame. */
function arch(): THREE.Shape {
  const q = new THREE.Shape();
  const w = gym.archSpan;
  q.moveTo(-w - 0.14, 0);
  q.lineTo(-w + 0.14, 0);
  q.bezierCurveTo(-1.66, 1.12, -1.48, 2.25, -0.64, 2.31);
  q.lineTo(0.64, 2.31);
  q.bezierCurveTo(1.48, 2.25, 1.66, 1.12, w - 0.14, 0);
  q.lineTo(w + 0.14, 0);
  q.bezierCurveTo(1.97, 2.12, 1.94, 2.67, 0.96, 2.67);
  q.lineTo(-0.96, 2.67);
  q.bezierCurveTo(-1.94, 2.67, -1.97, 2.12, -w - 0.14, 0);
  for (const s of sides) {
    cell(q, [[1.84 * s, 0.39], [1.88 * s, 1.75], [1.53 * s, 1.65]]);
    cell(q, [[1.45 * s, 1.76], [1.9 * s, 1.91], [1.67 * s, 2.34], [1.28 * s, 2.31]]);
    cell(q, [[1.15 * s, 2.35], [1.55 * s, 2.48], [0.92 * s, 2.64], [0.72 * s, 2.44]]);
  }
  return q;
}

/** One vertex-coloured batch for the whole gym. The cast profiles, timber, metal
 * fittings and rubber are built locally, then turned into the park's frame once. */
export function lummusGym(field: MiamiGroundField | null, low: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const colour = new THREE.Color();
  const centre = gymPoint(0, 0);
  const grade = (u: number, v: number) => {
    const p = gymPoint(u, v);
    return miamiGroundY(p.x, p.z, field) + gym.surface;
  };
  const add = (g: THREE.BufferGeometry, hex: number) => {
    const p = g.index ? g.toNonIndexed() : g;
    if (p !== g) g.dispose();
    p.deleteAttribute('uv');
    parts.push(paint(p, colour.setHex(hex)));
  };
  const box = (u: number, y: number, v: number, w: number, h: number, d: number, hex: number) =>
    add(new THREE.BoxGeometry(w, h, d).translate(u, y, v), hex);
  const pipe = (u: number, y: number, v: number, height: number, r: number, hex: number, axis: 'x' | 'y' | 'z' = 'y') => {
    const g = new THREE.CylinderGeometry(r, r, height, low ? 6 : 10);
    if (axis === 'x') g.rotateZ(Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    add(g.translate(u, y, v), hex);
  };
  const cast = (shape: THREE.Shape, u: number, floor: number, v: number, thick: number, turn: number, height = 1) => {
    const bevel = low ? 0 : 0.017;
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: thick, bevelEnabled: !low, bevelSegments: 1, bevelSize: bevel, bevelThickness: bevel, curveSegments: low ? 3 : 6,
    });
    add(g.translate(0, 0, -thick / 2).scale(1, height, 1).rotateY(turn).translate(u, floor, v), porcelain);
  };

  for (const { part, u, v } of gym.equipment) {
    const y = grade(u, v);
    if (part === 'tree') {
      const shape = tree();
      cast(shape, u, y, v, 0.26, Math.PI / 2);
      cast(shape, u, y, v, 0.23, 0, 0.95);
      pipe(u, y + 0.055, v, 0.122, 0.48, steel);
      pipe(u, y + 0.127, v, 0.025, 0.43, graphite);
      // Two ring pairs on steel yokes. Webbing runs into each ring at the top.
      for (const side of sides) {
        const a = v + side * 2.03;
        const h = side === 1 ? 1.63 : 2.06;
        pipe(u, y + 3.04, a, 0.79, 0.04, steel, 'x');
        for (const k of sides) {
          const x = u + k * 0.285;
          pipe(x, y + 3.04, a, 0.084, 0.059, graphite, 'x');
          box(x, y + (3.04 + h + 0.103) / 2, a, 0.019, 3.04 - h - 0.103, 0.043, grip);
          box(x, y + h + 0.31, a, 0.033, 0.068, 0.055, saffron);
          add(new THREE.TorusGeometry(0.107, 0.016, low ? 5 : 8, low ? 12 : 20).rotateY(Math.PI / 2).translate(x, y + h, a), ash);
        }
      }
    } else if (part === 'arch') {
      const shape = arch();
      for (const side of sides) {
        const x = u + side * gym.archHalfWidth;
        cast(shape, x, y, v, 0.16, Math.PI / 2);
        for (const end of sides) {
          const z = v + end * gym.archSpan;
          box(x, grade(x, z) + 0.04, z, 0.23, 0.095, 0.34, steel);
        }
      }
      for (let i = -3; i <= 3; i++) {
        const z = v + i * 0.34;
        pipe(u, y + gym.archHeight, z, 2 * (gym.archHalfWidth + 0.11), 0.026, steel, 'x');
        for (const side of sides) pipe(u + side * (gym.archHalfWidth + 0.1), y + gym.archHeight, z, 0.045, 0.058, saffron, 'x');
      }
    } else if (part === 'bars') {
      for (const end of [-1, 0, 1]) {
        const h = end < 0 ? gym.barHeights[0] : gym.barHeights[1];
        const z = v + end * gym.barSpan;
        const top = y + h + 0.14, base = grade(u, z);
        pipe(u, (top + base) / 2, z, top - base, 0.061, graphite);
        pipe(u, base + 0.037, z, 0.085, 0.122, steel);
        pipe(u, top - 0.07, z, 0.165, 0.074, saffron);
        pipe(u, top, z, 0.038, 0.075, grip);
      }
      gym.barHeights.forEach((height, i) => {
        const z = v + (i - 0.5) * gym.barSpan;
        pipe(u, y + height, z, gym.barSpan, 0.021, steel, 'z');
        for (const s of sides) {
          pipe(u, y + height, z + s * 0.3, 0.27, 0.024, grip, 'z');
          pipe(u, y + height, z + s * gym.barSpan / 2, 0.098, 0.084, saffron);
        }
      });
    } else if (part === 'dip') {
      for (const side of sides) {
        const z = v + side * 0.305, top = y + gym.dipHeight;
        pipe(u, top, z, 1.68, 0.027, steel, 'x');
        pipe(u, top, z, 0.88, 0.031, grip, 'x');
        for (const end of sides) {
          const x = u + end * 0.8;
          const base = grade(x, z);
          pipe(x, (top + base) / 2, z, top - base, 0.037, steel);
          pipe(x, top - 0.016, z, 0.098, 0.044, saffron);
          pipe(x, base + 0.034, z, 0.082, 0.093, graphite);
        }
      }
    } else {
      const top = y + gym.benchTop;
      for (const end of sides) {
        const z = v + end * 0.67;
        const base = grade(u, z);
        box(u, base + 0.021, z, 0.42, 0.048, 0.19, graphite);
        box(u, (top - 0.077 + base) / 2, z, 0.13, top - 0.077 - base, 0.12, steel);
        box(u, top - 0.073, z, 0.45, 0.058, 0.12, graphite);
      }
      for (let i = 0; i < 4; i++) {
        const x = u + (i - 1.5) * 0.122;
        box(x, top - 0.023, v, 0.11, 0.046, 1.84, [0xb87a47, ash, 0xb77b47, 0xce925c][i]!);
        if (!low) for (const end of sides) pipe(x, top, v + end * 0.67, 0.004, 0.011, steel);
      }
    }
  }
  const equipment = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  if (!equipment) throw new Error('Lummus gym equipment did not merge');
  // grade() already places every part at world height.
  const lift = 0;
  equipment.rotateY(gym.yaw).translate(centre.x, lift, centre.z);
  const mat = rubber(field);
  const all = mergeGeometries([mat, equipment], false);
  mat.dispose();
  equipment.dispose();
  if (!all) throw new Error('Lummus gym pad did not merge');
  all.computeBoundingSphere();
  return all;
}

/** Rounded perimeter with an inlaid stripe. Clip each convex face to the shipped
 * ground triangles so the thin rubber surface stays at walking level on the slope. */
function rubber(field: MiamiGroundField | null): THREE.BufferGeometry {
  const pos: number[] = [], rgb: number[] = [];
  const colour = new THREE.Color();
  const face = (poly: Point[], hex: number, lift = 0) => {
    colour.setHex(hex);
    const ring = poly.map(([u, v]): Point => {
      const p = gymPoint(u, v);
      return [p.x, p.z];
    });
    groundPieces(field, ring, (pts, heights) => {
      for (let i = 2; i < pts.length; i++) {
        // Clipping exactly through a ground vertex may repeat that point.
        const a = pts[0]!, b = pts[i - 1]!, c = pts[i]!;
        if ((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]) < 1e-7) continue;
        for (const j of [0, i, i - 1]) {
          pos.push(pts[j]![0], heights[j]! + gym.surface + lift, pts[j]![1]);
          rgb.push(colour.r, colour.g, colour.b);
        }
      }
    });
  };
  const outline = (u: number, v: number, inset: number): Point[] => {
    const r = 0.8, w = gym.halfWidth - r, d = gym.halfDepth - r;
    const points: Point[] = [];
    for (let corner = 0; corner < 4; corner++) for (let i = 0; i <= 4; i++) {
      const a = (corner + i / 4) * Math.PI / 2;
      points.push([u + (corner === 0 || corner === 3 ? w : -w) + (r - inset) * Math.cos(a),
        v + (corner < 2 ? d : -d) + (r - inset) * Math.sin(a)]);
    }
    return points;
  };
  // Shallow edge down into the sand, sampled along the long sides as well as the curves.
  const lip = (p: Point, q: Point) => {
    const steps = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]));
    const at = (t: number) => {
      const { x, z } = gymPoint(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t);
      const y = miamiGroundY(x, z, field);
      return { x, z, y };
    };
    let a = at(0);
    for (let i = 1; i <= steps; i++) {
      const b = at(i / steps);
      const topA = [a.x, a.y + gym.surface, a.z], bottomA = [a.x, a.y - 0.012, a.z];
      const topB = [b.x, b.y + gym.surface, b.z], bottomB = [b.x, b.y - 0.012, b.z];
      pos.push(...topA, ...topB, ...bottomA, ...topB, ...bottomB, ...bottomA);
      for (let j = 0; j < 6; j++) rgb.push(0.026, 0.046, 0.058);
      a = b;
    }
  };
  for (const { u, v } of gym.pads) {
    const edge = outline(u, v, 0), line = outline(u, v, 0.31), inset = outline(u, v, 0.38);
    edge.forEach((p, i) => {
      const j = (i + 1) % edge.length;
      lip(p, edge[j]!);
      face([p, edge[j]!, line[j]!, line[i]!], 0x316873);
      face([line[i]!, line[j]!, inset[j]!, inset[i]!], saffron);
    });
    face(inset, 0x394850);
  }
  for (const { u, v, part } of gym.equipment) {
    if (part === 'bench') {
      // The darkest part of each footprint under the slats, also visible with shadows off.
      face([[u - 0.24, v - 0.87], [u + 0.24, v - 0.87], [u + 0.24, v + 0.87], [u - 0.24, v + 0.87]], 0x26363f, 0.005);
      continue;
    }
    const radius = part === 'dip' ? 1.65 : 2.42;
    const disc = (r: number) => Array.from({ length: 32 }, (_, i): Point =>
      [u + r * Math.cos(i * Math.PI / 16), v + r * Math.sin(i * Math.PI / 16)]);
    face(disc(radius), 0x709492, 0.006);
    face(disc(radius - 0.07), part === 'dip' || part === 'bars' ? 0x29464d : 0x28636a, 0.012);
    // Short ticks on the outside edge of each bay, with a longer gold one at the entrance.
    for (let i = -2; i <= 2; i++) {
      const a = (v > 0 ? Math.PI : 0) + i * 0.12;
      const h = i === 0 ? 0.21 : 0.13;
      const p = (r: number, s: number): Point =>
        [u + Math.sin(a) * r + Math.cos(a) * s, v + Math.cos(a) * r - Math.sin(a) * s];
      face([p(radius + 0.05, -0.034), p(radius + 0.05, 0.034), p(radius + h, 0.034), p(radius + h, -0.034)],
        i === 0 ? saffron : 0xb6c9c3, 0.006);
    }
  }
  const mat = new THREE.BufferGeometry();
  mat.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  mat.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  mat.computeVertexNormals();
  return mat;
}

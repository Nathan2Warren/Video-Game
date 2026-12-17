import { Float32BufferAttribute } from 'three/webgpu';
import { miamiGroundY, miamiToWorld, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { BayfrontBuilder, railing, type BayfrontBatch, type Plan } from '@game/shared/miami-bayfront';
import { groundPieces } from '@game/shared/miami-ground';
import { FERRE_RAIL, FERRE_WALKS } from '@game/shared/miami-museum-park';
import { bayfrontGeometry } from './site-geometry';

/** Match w319426549 by two consecutive corners on its Biscayne edge.
 * The entire park belongs to the same flat unit as its LiDAR-cut grass. */
const west = miamiToWorld(-5747.48, -991.46);
const south = miamiToWorld(-5721.09, -1002.4);
export function isFerrePark(d: MiamiBlockout, u: number): boolean {
  const v = d.useRingStart[d.useRing[u]!]! * 2;
  return Math.abs(d.useXz[v]! - west.x) < 0.1 && Math.abs(d.useXz[v + 1]! - west.z) < 0.1 &&
    Math.abs(d.useXz[v + 2]! - south.x) < 0.1 && Math.abs(d.useXz[v + 3]! - south.z) < 0.1;
}

// The mapped park boundary ends between the palm rows. Carry the grass
// under the north row up to the museum walk on both sides of the spur.
export const FERRE_PALM_BED: Plan[] = ([
  [-5655.5, -1078.5], [-5630, -1079.5], [-5630, -1066.5], [-5655.5, -1065],
] as const).map(([x, z]) => {
  const w = miamiToWorld(x, z);
  return [w.x, w.z];
});

/** Mitre both verges about the centre line. Identical corner coordinates
 * on adjacent strips avoid gaps on the curves and the harbour recess. */
function verge(points: Plan[], offset: number): Plan[] {
  const normals = points.slice(1).map(([x, z], i): Plan => {
    const [a, b] = points[i]!, length = Math.hypot(x - a, z - b);
    return [(b - z) / length, (x - a) / length];
  });
  return points.map(([x, z], i) => {
    const a = normals[Math.max(0, i - 1)]!, b = normals[Math.min(i, normals.length - 1)]!;
    const m = offset / (1 + a[0] * b[0] + a[1] * b[1]);
    const w = miamiToWorld(x + m * (a[0] + b[0]), z + m * (a[1] + b[1]));
    return [w.x, w.z];
  });
}

/** The park's ordinary turf is already clipped to the shipped height
 * field. Continue those exact planes across the broad walks and aprons.
 * Use the same paving and UV scale as the adjoining city paths. */
export function ferrePark(d: MiamiBlockout, field: MiamiGroundField | null) {
  const empty = (): BayfrontBatch => ({ tile: 0, finish: 'stone', xyz: [], indices: [], colors: [], glow: [] });
  let batch = empty();
  const uv: number[] = [];
  const pave = (points: Plan[], left: number, right: number, lift: number, color: number) => {
    const a = verge(points, left), b = verge(points, right);
    const triangle = (p: Plan, q: Plan, r: Plan) => {
      groundPieces(field, [p, q, r], (vertices, y) => {
        const start = batch.colors.length;
        for (let i = 0; i < vertices.length; i++) {
          const [x, z] = vertices[i]!;
          batch.xyz.push(x, y[i]! + lift, z);
          uv.push(x, -z);
          batch.colors.push(color);
          batch.glow.push(0);
          if (i > 1) batch.indices.push(start, start + i - 1, start + i);
        }
      });
    };
    for (let i = 1; i < a.length; i++) {
      triangle(a[i - 1]!, b[i - 1]!, b[i]!);
      triangle(a[i - 1]!, b[i]!, a[i]!);
    }
  };
  for (const [i, { points, width }] of FERRE_WALKS.entries()) {
    const h = width / 2;
    pave(points, -h, h, 0.055 + 0.002 * i, 0xc4bdae);
  }
  pave(FERRE_RAIL, -5.5, 0.55, 0.078, 0xd6cfc0);
  const paths = bayfrontGeometry(batch);
  paths.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  batch = empty();
  pave(FERRE_RAIL, -0.32, 0.55, 0.092, 0xaca79c);

  // Use the existing Bayfront Park rail. Give every post its actual foot
  // height and incline the horizontal members between supports.
  const trim = new BayfrontBuilder(d, field, true);
  for (let i = 1; i < FERRE_RAIL.length; i++) {
    const [ax, az] = FERRE_RAIL[i - 1]!, [bx, bz] = FERRE_RAIL[i]!;
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 6.3);
    const point = (j: number): Plan => [ax + (bx - ax) * j / n, az + (bz - az) * j / n];
    // A straight beam needs a joint only when its grade changes. Check both
    // outer edges and the centre, keeping the 6.3 m sampling on uneven ground.
    // railing() spaces the posts independently, at most 2.1 m apart.
    const length = Math.hypot(bx - ax, bz - az);
    const section = (j: number) => {
      const [x, z] = point(j);
      return [-0.0425, 0, 0.0425].map(r => trim.ground(x - r * (bz - az) / length, z + r * (bx - ax) / length));
    };
    let start = 0;
    let prev = section(0), here = section(1);
    for (let j = 1; j < n; j++) {
      const next = section(j + 1);
      if (here.some((h, k) => Math.abs(prev[k]! + next[k]! - 2 * h) > 1e-6)) {
        railing(trim, point(start), point(j), 0.092, 0x41565a);
        start = j;
      }
      prev = here;
      here = next;
    }
    railing(trim, point(start), point(n), 0.092, 0x41565a);
  }
  for (const part of trim.batches.values()) {
    const start = batch.colors.length;
    for (let i = 0; i < part.colors.length; i++) {
      const x = part.xyz[i * 3]!, z = part.xyz[i * 3 + 2]!;
      batch.xyz.push(x, part.xyz[i * 3 + 1]! + miamiGroundY(x, z, field), z);
      batch.colors.push(part.colors[i]!);
      batch.glow.push(0);
    }
    for (const k of part.indices) batch.indices.push(start + k);
  }
  return { paths, rail: bayfrontGeometry(batch) };
}

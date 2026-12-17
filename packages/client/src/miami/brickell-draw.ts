import * as THREE from 'three/webgpu';
import { deckAt, gateLines, leafLength, toWorld, VIADUCT_BARRIER_WIDTH, WATER_LEVEL, type Bridge } from '@game/shared';
import { drawSupports, FENDER_KNEE, fenderLine, type MiamiCrossing } from '@game/shared/miami-crossings-code';
import { laneLines, TONE, type Buckets } from './crossings-dress';
import { boxPart, strut, tint, type Part } from './crossings-geometry';

const STEEL = 0x345447;
const IVORY = 0xeae2d1;
const TIMBER = 0x634a39;

// Narrow posts read as a pair of faces, without hidden caps or ends.
export function railPost(x: number, y: number, z: number, yaw: number): Part[] {
  return [-1, 1].map(side => tint(new THREE.PlaneGeometry(0.12, 1).rotateY(yaw + side * Math.PI / 2).translate(x, y, z), IVORY));
}

/** The heel piers, flanking pilasters and two opposite control rooms. Wet parts use the kit's marine growth. */
export function brickellFixed(b: Bridge, bucket: Buckets, fine: boolean): void {
  const f = b.survey!;
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number, wet = false) => {
    const [wx, wz] = toWorld(b, x, z);
    (wet ? bucket.wet : bucket.concrete).push(tint(boxPart({ x: wx, y, z: wz, sx, sy, sz, yaw: -f.yaw }), color));
  };
  const point = (x: number, y: number, z: number) => {
    const [wx, wz] = toWorld(b, x, z);
    return new THREE.Vector3(wx, y, wz);
  };
  // Flat relief on the outward face. Leave out the five hidden sides of each piece of trim.
  const panel = (x: number, y: number, z: number, width: number, height: number, color: number) => {
    const q = point(x, y, z);
    bucket.concrete.push(tint(new THREE.PlaneGeometry(width, height)
      .rotateY(f.yaw + Math.sign(x) * Math.PI / 2).translate(q.x, q.y, q.z), color));
  };
  const bed = WATER_LEVEL - 12;
  for (const r of drawSupports(b)) {
    if (fine || r.pier) {
      const timber = r.width < 0.5;
      box(r.x, (r.top + bed) / 2, r.z, r.width, r.top - bed, r.length, timber ? TIMBER : IVORY, true);
      if (timber) {
        // The rake stays on the landward side of the published navigation line.
        const sign = Math.sign(r.z);
        bucket.wet.push(tint(strut(point(r.x, WATER_LEVEL - 0.6, r.z + sign * 1.55),
          point(r.x, r.top - 0.3, r.z), 0.32, 0.32), TIMBER));
      }
    } else {
      // Slender timbers only need the two faces along the channel.
      const [x, z] = toWorld(b, r.x, r.z);
      for (const turn of [0, Math.PI]) bucket.wet.push(tint(new THREE.PlaneGeometry(r.width, r.top - bed)
        .rotateY(f.yaw + turn).translate(x, (r.top + bed) / 2, z), r.width > 0.5 ? IVORY : TIMBER));
    }
  }
  const half = b.width / 2;
  for (const end of [1, -1]) {
    const heel = end * (b.openSouth + b.pierLength / 2);
    for (const h of fine ? [0.32, 1.08, 1.7] : [0.45, 1.6]) {
      const post = (x: number) => point(x, WATER_LEVEL + h, end * (fenderLine(b, x) + 0.28));
      const joint = post(FENDER_KNEE);
      bucket.wet.push(tint(strut(post(-21.6), joint, 0.21, 0.36), TIMBER), tint(strut(joint, post(21.6), 0.21, 0.36), TIMBER));
    }
    for (const side of [1, -1]) {
      const x = side * (half + 1.65);
      const floor = f.baseY - 1;
      box(x, (bed + floor) / 2, heel, 3.6, floor - bed, 6.6, IVORY, true);
      if (fine) box(x, WATER_LEVEL + 0.22, heel, 4, 0.6, 7, TONE.pier, true);
      if (fine) box(x, floor, heel, 3.9, 0.38, 6.9, IVORY);
      if (fine) {
        panel(x + side * 1.82, floor - 2.28, heel, 1.7, 3.4, 0x95704b);
        for (const h of [-4.1, -0.46]) panel(x + side * 1.84, floor + h, heel, 2.04, 0.18, IVORY);
        for (const dz of [-0.92, 0.92]) panel(x + side * 1.84, floor - 2.28, heel + dz, 0.14, 3.48, IVORY);
        box(x, WATER_LEVEL + 1.1, heel, 3.88, 2.2, 6.9, IVORY, true);
      }
      const tower = heel - end * 2.55;
      box(x, f.baseY + 0.35, tower, 2.15, 4, 1.65, IVORY);
      box(x, f.baseY + 2.4, tower, 2.4, 0.22, 1.9, TONE.deck);
      if (fine) {
        const cap = point(x, f.baseY + 2.7, tower);
        bucket.concrete.push(tint(new THREE.CylinderGeometry(0.78, 0.36, 0.38, 6, 1, true).translate(cap.x, cap.y, cap.z), IVORY));
      }
      if (side === end) {
        box(x, f.baseY, heel + end * 0.7, 3.3, 1.9, 4.6, IVORY);
        box(x, f.baseY + 1.53, heel + end * 0.7, 3.34, 1.18, 4.62, 0x376655);
        if (fine) for (let i = -2; i <= 2; i++) panel(x + side * 1.69, f.baseY + 1.53, heel + end * 0.7 + i * 1.11, 0.1, 1.18, IVORY);
        box(x, f.baseY + 2.23, heel + end * 0.7, 3.76, 0.28, 5.14, IVORY);
      }
      const gate = end * gateLines(b).south;
      box(side * (half - 0.65), deckAt(b, gate)!.h + 0.74, gate, 0.4, 1.48, 0.4, TONE.galvanised);
    }
  }
}

/** One rigid leaf in hinge space, including its sidewalk, median, edge beams and transverse ribs. */
export function brickellLeaf(b: Bridge, pair: readonly MiamiCrossing[], side: number, fine: boolean): Part[] {
  const parts: Part[] = [];
  const depth = b.survey!.depth, length = leafLength(b), mid = -side * length / 2;
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: number) =>
    parts.push(tint(boxPart({ x, y, z, sx, sy, sz, yaw: 0 }), color));
  box(0, -0.14, mid, b.width, 0.28, length, 0x363d3f);
  const paint = (x: number, y: number, z: number, sx: number, sz: number, color: number) =>
    parts.push(tint(new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2).translate(x, y, z), color));
  paint(0, 0.008, -side * (length - 0.06), b.width, 0.12, 0x151b1b);
  for (let i = -2; i <= 2; i += fine ? 1 : 2) {
    // The web runs between the road slab and lower flange. Hide its upper edge in the slab.
    parts.push(tint(new THREE.PlaneGeometry(length, depth - 0.2).rotateY(Math.PI / 2)
      .translate(i * 6.8, -(depth + 0.2) / 2, mid), STEEL));
    if (fine) box(i * 6.8, -depth + 0.06, mid, 0.7, 0.12, length, STEEL);
    else paint(i * 6.8, -depth, mid, 0.55, length, STEEL);
  }
  for (let i = 0; i < 7; i += fine ? 1 : 3) {
    parts.push(tint(new THREE.PlaneGeometry(b.width - 0.4, 0.64).translate(0, -0.55, -side * (i + 0.5) * length / 7), STEEL));
  }
  for (const [i, m] of pair.entries()) {
    const sign = i ? -1 : 1, edge = sign * (b.width / 2 - 0.2);
    const centre = sign * (b.width - m.viaduct.width) / 2;
    box(edge, -0.5, mid, 0.39, 0.9, length, STEEL);
    if (fine) box(edge, -0.87, mid, 0.48, 0.12, length, 0x516e61);
    for (const h of fine ? [0.08, 0.57, 1.05] : [1.05]) box(edge, h, mid, 0.32, 0.11, length, IVORY);
    const n = fine ? 14 : 5;
    for (let k = 0; k <= n; k++) {
      parts.push(tint(new THREE.PlaneGeometry(0.12, 1).rotateY(Math.PI / 2)
        .translate(edge, 0.54, -side * (0.06 + (length - 0.12) * k / n)), IVORY));
    }
    if (fine) for (let k = 0; k < 7; k++) {
      parts.push(tint(new THREE.PlaneGeometry(0.12, 0.8).rotateY(sign * Math.PI / 2)
        .translate(sign * (b.width / 2 + 0.015), -0.5, -side * (k + 0.5) * length / 7), IVORY));
    }
    paint(sign * (b.width / 2 - VIADUCT_BARRIER_WIDTH - 0.9), 0.01, mid, 1.8, length, 0x979a99);
    const lines = laneLines(m, 0);
    for (const [j, u] of lines.edges.entries()) paint(centre + sign * u, 0.012, mid, 0.15, length, j ? 0xeab835 : 0xeaeae1);
    for (const u of lines.dashed) for (const d of [4, 15]) paint(centre + sign * u, 0.012, -side * d, 0.12, 3, 0xeaeae1);
  }
  return parts;
}

export function gateParts(length: number, lines: { north: number; south: number }, fine: boolean): Part[] {
  const parts = [];
  const bands = fine ? 11 : 5;
  const step = (length - 0.1) / bands;
  for (const z of [lines.north, lines.south]) {
    for (let i = 0; i < bands; i++) {
      parts.push(tint(new THREE.PlaneGeometry(0.22, step)
        .translate(0, (i + 0.5) * step, z), i % 2 ? 0xcb2522 : 0xf1f0dd));
    }
  }
  return parts;
}

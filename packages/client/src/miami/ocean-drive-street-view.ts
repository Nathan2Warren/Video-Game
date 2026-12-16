import * as THREE from 'three/webgpu';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { groundPieces } from '@game/shared/miami-ground';
import { OCEAN_DRIVE_PAINT, OCEAN_DRIVE_SECTION, OCEAN_DRIVE_STREET_INPUT, oceanDriveStreet, type OceanDriveStreet } from '@game/shared/miami-ocean-drive-street';
import { ASPHALT_Y, fanFacesUp } from './miami-blockout-view';

/**
 * Ocean Drive's street finish (#1451, shared ocean-drive-street.ts lays it out): the asphalt widened east under the
 * separator and the cycle lane and west under the parking to the real kerb, and one vertex-coloured mesh with all the paint (the green cycle lane, lines, parking
 * ticks, bike symbols, crosswalks, stop bars) and the raised separator island. Everything is cut along the ground's
 * planes (groundPieces), as the near road ribbons are, so it lies exactly on them. Two draws in all.
 */

/** Heights over the ground (m): the widening a touch over the road; paint layers in steps over that. */
const WIDEN_Y = ASPHALT_Y + 0.004;
const PAINT_Y = ASPHALT_Y + 0.01;
const LAYER_STEP = 0.004;
const ISLAND = new THREE.Color(0xbdb8ad);
const ISLAND_SIDE = new THREE.Color(0xa8a398);

// A single bounding sphere covers 1.4 km. Keep the two draws but order each index
// buffer along Ocean Drive once, so looking down the lane can skip the blocks behind us.
function streetRanges(g: THREE.BufferGeometry) {
  const index = g.index!.array;
  const pos = g.getAttribute('position');
  const strips = new Map<number, { bounds: THREE.Box3; indices: number[] }>();
  const point = new THREE.Vector3();
  for (let i = 0; i < index.length; i += 3) {
    const key = Math.floor(pos.getZ(index[i]!) / 32);
    let strip = strips.get(key);
    if (!strip) {
      strip = { bounds: new THREE.Box3(), indices: [] };
      strips.set(key, strip);
    }
    // Keep whole triangles. Even a long marking spanning several strips is
    // visible whenever any part of it enters the view.
    for (let k = i; k < i + 3; k++) {
      const vertex = index[k]!;
      strip.bounds.expandByPoint(point.fromBufferAttribute(pos, vertex));
      strip.indices.push(vertex);
    }
  }
  let start = 0;
  return [...strips.keys()].sort((a, b) => a - b).map((key) => {
    const { bounds, indices } = strips.get(key)!;
    index.set(indices, start);
    const range = { bounds, start, end: start + indices.length };
    start = range.end;
    return range;
  });
}

class Buffers {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  idx: number[] = [];

  get vertices(): number {
    return this.pos.length / 3;
  }

  geometry(uv: boolean): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    else g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.vertices > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

export class OceanDriveStreetView {
  readonly group = new THREE.Group();
  readonly layout: OceanDriveStreet;
  private readonly owned: { dispose(): void }[] = [];

  constructor(field: MiamiGroundField | null, asphalt: THREE.Material, layout: OceanDriveStreet = oceanDriveStreet(OCEAN_DRIVE_STREET_INPUT)) {
    this.group.name = 'miami-ocean-drive-street';
    this.layout = layout;
    const world = (q: readonly number[], at: number): [number, number][] => {
      const out: [number, number][] = [];
      for (let k = 0; k < 8; k += 2) {
        const w = miamiToWorld(q[at + k]!, q[at + k + 1]!);
        out.push([w.x, w.z]);
      }
      return out;
    };
    // Lays a flat quad on the ground's planes `lift` up (uv: world metres, else colour c), facing up.
    const lay = (out: Buffers, quad: [number, number][], lift: number, c: THREE.Color | null): void => {
      groundPieces(field, quad, (pts, ys) => {
        const v0 = out.vertices;
        pts.forEach(([x, z], k) => {
          out.pos.push(x, ys[k]! + lift, z);
          out.nrm.push(0, 1, 0);
          if (c) out.col.push(c.r, c.g, c.b);
          else out.uv.push(x, -z);
        });
        const up = fanFacesUp(pts);
        for (let k = 1; k + 1 < pts.length; k++) out.idx.push(v0, up ? v0 + k : v0 + k + 1, up ? v0 + k + 1 : v0 + k);
      });
    };

    const widen = new Buffers();
    for (let i = 0; i < layout.asphalt.length; i += 8) lay(widen, world(layout.asphalt, i), WIDEN_Y, null);

    const paint = new Buffers();
    const colours = OCEAN_DRIVE_PAINT.map((h) => new THREE.Color(h));
    for (let i = 0; i < layout.paint.length; i += 10) lay(paint, world(layout.paint, i + 2), PAINT_Y + layout.paint[i + 1]! * LAYER_STEP, colours[layout.paint[i]!]!);

    // The separator: its top laid on the ground the island's height up, its long sides and ends as walls in 2 m steps.
    const top = OCEAN_DRIVE_SECTION.islandHeight + ASPHALT_Y;
    const wall = (a: [number, number], b: [number, number]): void => {
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      // Outward normal: the quads wind one way, so the edge's right-hand normal points out for every edge.
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const [nx, nz] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      for (let k = 0; k < n; k++) {
        const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n] as const;
        const q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n] as const;
        const [gp, gq] = [miamiGroundY(p[0], p[1], field), miamiGroundY(q[0], q[1], field)];
        const v0 = paint.vertices;
        paint.pos.push(p[0], gp, p[1], q[0], gq, q[1], q[0], gq + top, q[1], p[0], gp + top, p[1]);
        for (let j = 0; j < 4; j++) {
          paint.nrm.push(nx, 0, nz);
          paint.col.push(ISLAND_SIDE.r, ISLAND_SIDE.g, ISLAND_SIDE.b);
        }
        paint.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3, v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
      }
    };
    const n = layout.islands.length / 8;
    for (let i = 0; i < n; i++) {
      const q = world(layout.islands, i * 8);
      lay(paint, q, top, ISLAND);
      // (a, b along the east edge; c, d back along the west.) Long sides always; ends only where the run ends.
      wall(q[0]!, q[1]!);
      wall(q[2]!, q[3]!);
      const prev = i > 0 ? world(layout.islands, (i - 1) * 8) : null;
      const next = i + 1 < n ? world(layout.islands, (i + 1) * 8) : null;
      const same = (u: [number, number] | undefined, v: [number, number]): boolean => !!u && Math.hypot(u[0] - v[0], u[1] - v[1]) < 0.01;
      if (!prev || !same(prev[1], q[0]!)) wall(q[3]!, q[0]!);
      if (!next || !same(next[0], q[1]!)) wall(q[1]!, q[2]!);
    }

    const widenMat = this.own(asphalt.clone());
    Object.assign(widenMat, { polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -5 });
    const paintMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -8, name: 'miami-od-paint' }));
    this.mesh(widen.geometry(true), widenMat, 'miami-od-widening');
    this.mesh(paint.geometry(false), paintMat, 'miami-od-paint');
  }

  private own<T extends { dispose(): void }>(x: T): T {
    this.owned.push(x);
    return x;
  }

  private mesh(g: THREE.BufferGeometry, m: THREE.Material, name: string): void {
    this.own(g);
    if (!g.index?.count) return;
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    const ranges = streetRanges(g);
    const frustum = new THREE.Frustum();
    const projection = new THREE.Matrix4();
    // Use the camera of this pass, including map and reflection views. Only
    // change the submitted interval, never rebuild geometry as the player moves.
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
      frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
      let first = 0;
      while (first < ranges.length && !frustum.intersectsBox(ranges[first]!.bounds)) first++;
      if (first === ranges.length) {
        g.setDrawRange(0, 0);
        return;
      }
      let last = ranges.length - 1;
      while (last > first && !frustum.intersectsBox(ranges[last]!.bounds)) last--;
      const start = ranges[first]!.start;
      g.setDrawRange(start, ranges[last]!.end - start);
    };
    this.group.add(mesh);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.clear();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}

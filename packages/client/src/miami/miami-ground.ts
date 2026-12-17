import * as THREE from 'three/webgpu';
import { clipToBox, groundPieces } from '@game/shared/miami-ground';
import { beachProfileFrom, BRICKELL, BRICKELL_KEY, DOWNTOWN_MIAMI, FLOOR_DEPTH, WATER_LEVEL, coastGrid, coastWalls, seawallCrest, seawallCuts, groundFieldOf, groundTilePieces, zoneGroundMesh, groundFieldTouches, insideLand, miamiGroundY, SEA_BOUNDS, seawallTops, squareIndex, squareSize, triangulate, type Land, type MiamiGroundField } from '@game/shared';
import { SEAWALL_THICKNESS, SEAWALL_TOP } from '../block-view';
import { coastNormals, faceUp, sandTone, SHORE_PROFILE, sweep, tint, wetness, type Station } from '../beach-shore';

/**
 * Real Miami's ground (docs/MIAMI-ISLAND.md, MI3): each land's own polygon, flat at street level as its collider is
 * (physics.ts buildZone): paving on the town and mainland lands and the islands (bare until their research comes), sand
 * on the Atlantic beach with the slope walkers wade down along its seaward edges, and a seawall along every edge that
 * meets the water (water.ts coastWalls, the same edges the physics walls).
 */

/** The drawn ground's lift over Miami's ground (ground.ts miamiGroundY): a centimetre up, as the city's paving. */
const PAVING_LIFT = 0.01;

/** The ground and its seawalls are cut into squares this many Miami tiles a side (grid.ts), each its own mesh, so the camera's far plane culls them. */
const GROUND_TILES = 2;
/** A seawall's run is split into pieces no longer than this (m), each going to the square of its middle. */
const WALL_PIECE = 48;
/** On Miami's ground, shorter (its crest follows the ground: water.ts seawallTops). */
const WALL_PIECE_ON_FIELD = 16;
/** How far under the flat sand the beach's slope starts on Miami's ground (m in, and m down: onField). */
const SEAM_TUCK = 0.3;
const SEAM_SINK = 0.02;
/** A beach's slope gets a station at least this often along its edge (m) on Miami's ground (sandCoast). */
const SAND_STATION = 4;
/** How far under the ground the seawall's land face goes (m), so no slit shows at its foot. */
const WALL_SINK = 0.3;

export interface MiamiGroundParts {
  /** Paving over every land but the sand, a mesh a GROUND_TILES square (position, normal, uv in metres). */
  paving: THREE.BufferGeometry[];
  /** The beach: flat sand and its sloped shore (for the shore material: color and wet attributes). */
  sand: THREE.BufferGeometry[];
  /** The seawalls, a mesh a square (uv: metres along the wall, height). */
  seawall: THREE.BufferGeometry[];
}

/** Whether a point is in the sea and on none of the lands. */
const wet = (all: readonly Land[], x: number, z: number) => SEA_BOUNDS.some((b) => x > b.west && x < b.east && z > b.north && z < b.south) && !all.some((o) => insideLand(o, x, z));

/** Grows one mesh's arrays. */
class Part {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly uv: number[] = [];
  readonly idx: number[] = [];
  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** A ring's box: west, east, north, south. */
function ringBox(ring: readonly (readonly [number, number])[]): [number, number, number, number] {
  let [w, e, n, s] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [w, e, n, s] = [Math.min(w, x), Math.max(e, x), Math.min(n, z), Math.max(s, z)];
  return [w, e, n, s];
}

/** Parts by GROUND_TILES square. */
class Tiles {
  private readonly parts = new Map<string, Part>();
  at(x: number, z: number): Part {
    const key = `${squareIndex(x, GROUND_TILES)},${squareIndex(z, GROUND_TILES)}`;
    return this.parts.get(key) ?? this.parts.set(key, new Part()).get(key)!;
  }
  /** Each square's mesh, one at a time. */
  *build(): Generator<THREE.BufferGeometry> {
    for (const p of this.parts.values()) if (p.idx.length) yield p.geometry();
  }

}

/** (Shared now: world/miami/ground.ts, which cuts the ground along its height samples too.) */
export { clipToBox };

/** The ground of `lands` (Miami's), with `all` (the layout's lands) to judge which edges meet the water. */
export function miamiGround(lands: readonly Land[], all: readonly Land[], field: MiamiGroundField | null = groundFieldOf(lands)): MiamiGroundParts {
  return drain(miamiGroundBuild(lands, all, field));
}

/** Runs a build to its end at once (tests, and anything that can't wait). */
export function drain<T>(job: Generator<void, T>): T {
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}

/**
 * Steps a build for about `ms` milliseconds of this frame (at least one step): its result once it's done, else
 * undefined. The client's own clock (shared code never reads one): each step is a fraction of a millisecond.
 */
export function stepFor<T>(job: Generator<void, T>, ms: number): { value: T } | undefined {
  const start = performance.now();
  do {
    const r = job.next();
    if (r.done) return { value: r.value };
  } while (performance.now() - start < ms);
  return undefined;
}

/** A land's ground triangles, and the pieces they're cut into, between a build's steps (about a millisecond). */
const TRIANGLES_A_STEP = 200;

/** miamiGround a step at a time (a land's triangles a few dozen a step, its walls, each mesh): MiamiView spreads it over frames. */
/** `field`: the ground heights it lies on (world/miami/ground.ts): the lands' own unless a test gives one. */
export function* miamiGroundBuild(lands: readonly Land[], all: readonly Land[], field: MiamiGroundField | null = groundFieldOf(lands)): Generator<void, MiamiGroundParts> {
  // Each ring's grid and triangles first, a step each (the largest few milliseconds apiece): everything after reuses them.
  for (const l of lands) {
    if (!l.outline || l.kind === 'bridge') continue;
    coastGrid(l.outline);
    yield;
    triangulate(l.outline);
    yield;
  }
  const paving = new Tiles();
  const sand: THREE.BufferGeometry[] = [];
  const wall = new WallBuilder();
  const T = squareSize(GROUND_TILES);
  for (const l of lands) {
    const ring = l.outline;
    if (!ring || l.kind === 'bridge') continue;
    const tris = triangulate(ring);
    yield;
    if (l.kind === 'sand') {
      // An edge faces the sea where the water is a metre out from its middle (not the town behind the beach).
      const g = coastGrid(ring);
      const n = ring.length;
      // coast-grid's edge i runs from vertex i - 1 to vertex i; sandCoast's edge k from vertex k to k + 1 (its edge k + 1).
      const seaward = (k: number) => {
        const e = (k + 1) % n;
        return wet(all, (g.ax[e]! + g.bx[e]!) / 2 + g.nxs[e]!, (g.az[e]! + g.bz[e]!) / 2 + g.nzs[e]!);
      };
      sand.push(...sandCoast(ring, tris, seaward, field));
      yield;
      continue;
    }
    if (field && groundFieldTouches(field, ...ringBox(ring))) {
      // On Miami's ground: the land a tile at a time, laid on the field as its collider is (physics.ts groundTilePieces,
      // zoneGroundMesh): whole leaf squares inside it two triangles each, only those its outline crosses cut finer.
      for (const piece of groundTilePieces(ring, tris)) {
        const t = piece.terrain!;
        const mesh = zoneGroundMesh(t, field);
        const part = paving.at(t.x, t.z);
        const v0 = part.pos.length / 3;
        const v = mesh.vertices;
        for (let i = 0; i < v.length; i += 3) {
          const [x, z] = [v[i]! + t.x, v[i + 2]! + t.z];
          part.pos.push(x, v[i + 1]! + PAVING_LIFT, z);
          part.nrm.push(0, 1, 0);
          part.uv.push(x, -z);
        }
        for (const k of mesh.indices) part.idx.push(v0 + k);
        yield;
      }
    } else {
      // Each triangle cut into the squares it crosses (the coast's ear clipping leaves long slivers).
      let work = 0;
      for (let t = 0; t < tris.length; t += 3) {
        if (++work >= TRIANGLES_A_STEP) {
          work = 0;
          yield;
        }
        const tri = [ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!].map(([x, z]) => [x, z] as [number, number]);
        const xs = tri.map((p) => p[0]);
        const zs = tri.map((p) => p[1]);
        for (let tx = squareIndex(Math.min(...xs), GROUND_TILES); tx <= squareIndex(Math.max(...xs), GROUND_TILES); tx++) {
          for (let tz = squareIndex(Math.min(...zs), GROUND_TILES); tz <= squareIndex(Math.max(...zs), GROUND_TILES); tz++) {
            const piece = clipToBox(tri, tx * T, (tx + 1) * T, tz * T, (tz + 1) * T);
            work++;
            if (piece.length < 3) continue;
            const part = paving.at((tx + 0.5) * T, (tz + 0.5) * T);
            // On Miami's ground: the piece whole at the datum, or cut along the height samples where there are some.
            groundPieces(field, piece, (pts, ys) => {
              const v0 = part.pos.length / 3;
              pts.forEach(([x, z], k) => {
                part.pos.push(x, ys[k]! + PAVING_LIFT, z);
                part.nrm.push(0, 1, 0);
                part.uv.push(x, -z);
              });
              // A fan, wound as the triangle was (up).
              for (let k = 1; k + 1 < pts.length; k++) part.idx.push(v0, v0 + k, v0 + k + 1);
            });
          }
        }
      }
    }
    yield;
    wall.coast(l, coastWalls(all, l), field);
    yield;
  }
  const out: MiamiGroundParts = { paving: [], sand, seawall: [] };
  for (const g of paving.build()) {
    out.paving.push(g);
    yield;
  }
  for (const g of wall.tiles.build()) {
    out.seawall.push(g);
    yield;
  }
  return out;
}

/** Seawall strips along runs of walled coast edges: the face to the land, the top, the face to the water, the ends. */
class WallBuilder {
  readonly tiles = new Tiles();

  coast(l: Land, walls: Uint8Array, field: MiamiGroundField | null = null): void {
    const piece = field?.tiles.size ? WALL_PIECE_ON_FIELD : WALL_PIECE;
    // The survey and the 6 m fallback channel can put the rendered bed below y -6.
    // Carry the mainland and Key quays down to the foot of their collision boxes.
    const foot = [DOWNTOWN_MIAMI, BRICKELL, BRICKELL_KEY].some((land) => land.name === l.name)
      ? WATER_LEVEL - FLOOR_DEPTH - 0.5 : -6;
    const g = coastGrid(l.outline!);
    const n = walls.length;
    // Runs of walled edges (coast-grid numbering: edge i from vertex i - 1 to vertex i).
    const off = walls.findIndex((w) => !w);
    const runs: number[][] = [];
    if (off < 0) runs.push(Array.from({ length: n }, (_, i) => i));
    else {
      let run: number[] = [];
      for (let k = 1; k <= n; k++) {
        const e = (off + k) % n;
        if (walls[e]) run.push(e);
        else if (run.length) {
          runs.push(run);
          run = [];
        }
      }
      if (run.length) runs.push(run);
    }
    const t = SEAWALL_THICKNESS;
    for (const run of runs) {
      const closed = run.length === n;
      // The run's points: the start of its first edge, then each edge's end; the offset out at each (mitred where two
      // walled edges meet, the edge's own normal at a run's end). Long edges get points between, every WALL_PIECE.
      let pts: WallPoint[] = [];
      let startHeight = closed ? undefined : foot;
      const first = run[0]!;
      const at = (e: number, end: 'a' | 'b') => (end === 'a' ? [g.ax[e]!, g.az[e]!] : [g.bx[e]!, g.bz[e]!]) as [number, number];
      const push = (x: number, z: number, e1: number | null, e2: number | null) => {
        const [n1x, n1z] = e1 === null ? [g.nxs[e2!]!, g.nzs[e2!]!] : [g.nxs[e1]!, g.nzs[e1]!];
        const [n2x, n2z] = e2 === null ? [n1x, n1z] : [g.nxs[e2]!, g.nzs[e2]!];
        const dot = n1x * n2x + n1z * n2z;
        let [mx, mz] = [n1x + n2x, n1z + n2z];
        const len = Math.hypot(mx, mz) || 1;
        // A mitre's reach is 1 / cos(half the turn); past a sharp turn it's capped (the corner is bevelled by the cap).
        const reach = Math.min(2.5, 1 / Math.max(0.4, Math.sqrt((1 + dot) / 2)));
        [mx, mz] = [mx / len, mz / len];
        pts.push({ x, z, ox: x + mx * t * reach, oz: z + mz * t * reach, nx: mx, nz: mz });
      };
      const [sx, sz] = at(first, 'b');
      push(sx, sz, closed ? run[n - 1]! : null, first);
      run.forEach((e, k) => {
        const next = k + 1 < run.length ? run[k + 1]! : closed ? first : null;
        const [bx, bz] = at(e, 'b');
        const [x, z] = at(e, 'a');
        const steps = Math.ceil(Math.hypot(x - bx, z - bz) / piece);
        // Finish a strip at each change of crest. One double-sided end
        // face closes the step, without blending either height into its neighbour.
        let q = 1;
        for (const t of [...seawallCuts(bx, bz, x, z), 1]) {
          for (; q / steps < t; q++) push(bx + ((x - bx) * q) / steps, bz + ((z - bz) * q) / steps, e, e);
          if (t === 1) break;
          push(bx + (x - bx) * t, bz + (z - bz) * t, e, e);
          startHeight = this.strip(pts, startHeight, false, foot, field);
          pts = [pts.at(-1)!];
        }
        push(x, z, e, next);
      });
      this.strip(pts, startHeight, !closed, foot, field);
    }
  }

  // At a low crest the DEM can stand above the cap. Close the exposed
  // paving edge on its own triangle boundaries, without raising the wall.
  private pavingEdge(part: Part, p: WallPoint, q: WallPoint, crest: number, field: MiamiGroundField): void {
    const dx = q.x - p.x, dz = q.z - p.z;
    const onEdge = ([x, z]: readonly [number, number]) => Math.abs((x - p.x) * dz - (z - p.z) * dx) < 1e-7;
    groundPieces(field, [[p.x, p.z], [q.x, q.z], [q.ox, q.oz], [p.ox, p.oz]], (pts, ys) => {
      for (let i = 0; i < pts.length; i++) {
        const j = (i + 1) % pts.length;
        const a = pts[i]!, b = pts[j]!;
        if (!onEdge(a) || !onEdge(b)) continue;
        const ha = ys[i]! + PAVING_LIFT, hb = ys[j]! + PAVING_LIFT;
        if (Math.max(ha, hb) <= crest) continue;
        const v = part.pos.length / 3;
        part.pos.push(a[0], ha, a[1], a[0], Math.min(ha, crest), a[1], b[0], hb, b[1], b[0], Math.min(hb, crest), b[1]);
        for (let k = 0; k < 4; k++) part.nrm.push(p.nx, 0, p.nz);
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        part.uv.push(0, ha, 0, Math.min(ha, crest), len, hb, len, Math.min(hb, crest));
        const forward = (b[1] - a[1]) * p.nx > (b[0] - a[0]) * p.nz;
        const left = forward ? v + 2 : v + 1, right = forward ? v + 1 : v + 2;
        if (ha > crest) part.idx.push(v, left, right);
        if (hb > crest) part.idx.push(right, left, v + 3);
      }
    });
  }

  private strip(pts: WallPoint[], startHeight: number | undefined, endCap: boolean, foot: number, field: MiamiGroundField | null): number {
    // A source run stays level until its next break. On fallback runs join
    // the terrain-following pieces at the higher of their two end heights.
    const top = new Float64Array(pts.length).fill(-Infinity);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = seawallTops(field, pts[i]!.x, pts[i]!.z, pts[i + 1]!.x, pts[i + 1]!.z);
      top[i] = Math.max(top[i]!, a);
      top[i + 1] = Math.max(top[i + 1]!, b);
    }
    if (pts.length === 1) top[0] = seawallTops(field, pts[0]!.x, pts[0]!.z, pts[0]!.x, pts[0]!.z)[0];
    const ti = new Map(pts.map((p, i) => [p, i]));
    const TOP = (p: WallPoint) => top[ti.get(p)!]!;
    // The land face from under the ground (the datum's street off the field) up to the crest.
    const FOOT = (p: WallPoint) => Math.min(miamiGroundY(p.x, p.z, field), TOP(p) - SEAWALL_TOP) - WALL_SINK;
    const faces: { a: (p: WallPoint) => [number, number, number]; b: (p: WallPoint) => [number, number, number]; normal: (p: WallPoint) => [number, number, number]; v: (p: WallPoint) => [number, number] }[] = [
      { a: (p) => [p.x, FOOT(p), p.z], b: (p) => [p.x, TOP(p), p.z], normal: (p) => [-p.nx, 0, -p.nz], v: (p) => [FOOT(p), TOP(p)] },
      { a: (p) => [p.x, TOP(p), p.z], b: (p) => [p.ox, TOP(p), p.oz], normal: () => [0, 1, 0], v: () => [0, SEAWALL_THICKNESS] },
      { a: (p) => [p.ox, TOP(p), p.oz], b: (p) => [p.ox, foot, p.oz], normal: (p) => [p.nx, 0, p.nz], v: (p) => [TOP(p), foot] },
    ];
    let s = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const [p, q] = [pts[i]!, pts[i + 1]!];
      const len = Math.hypot(q.x - p.x, q.z - p.z);
      if (len < 1e-6) continue;
      const part = this.tiles.at((p.x + q.x) / 2, (p.z + q.z) / 2);
      if (field && seawallCrest((p.x + q.x) / 2, (p.z + q.z) / 2) !== undefined) {
        this.pavingEdge(part, p, q, TOP(p), field);
      }
      for (const f of faces) {
        const v0 = part.pos.length / 3;
        const [a0, b0, a1, b1] = [f.a(p), f.b(p), f.a(q), f.b(q)];
        part.pos.push(...a0, ...b0, ...a1, ...b1);
        part.nrm.push(...f.normal(p), ...f.normal(p), ...f.normal(q), ...f.normal(q));
        part.uv.push(s, f.v(p)[0], s, f.v(p)[1], s + len, f.v(q)[0], s + len, f.v(q)[1]);
        // Wound to face its normal (the coast may run either way round): (a0, a1, b0) faces (a1 - a0) x (b0 - a0).
        const [ux, uy, uz] = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
        const [wx, wy, wz] = [b0[0] - a0[0], b0[1] - a0[1], b0[2] - a0[2]];
        const nn = f.normal(p);
        const d = (uy * wz - uz * wy) * nn[0] + (uz * wx - ux * wz) * nn[1] + (ux * wy - uy * wx) * nn[2];
        if (d >= 0) part.idx.push(v0, v0 + 2, v0 + 1, v0 + 1, v0 + 2, v0 + 3);
        else part.idx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
      }
      s += len;
    }
    // An open end extends to the bed. At a step close only the height difference.
    for (const [base, p, q] of [[startHeight, pts[0]!, pts[1]!], [endCap ? foot : undefined, pts.at(-1)!, pts.at(-2)!]] as const) {
      if (base === undefined || base === TOP(p)) continue;
      const [dx, dz] = [p.x - q.x, p.z - q.z];
      const len = Math.hypot(dx, dz) || 1;
      const part = this.tiles.at(p.x, p.z);
      const v0 = part.pos.length / 3;
      part.pos.push(p.x, base, p.z, p.ox, base, p.oz, p.ox, TOP(p), p.oz, p.x, TOP(p), p.z);
      for (let k = 0; k < 4; k++) part.nrm.push(dx / len, 0, dz / len);
      part.uv.push(0, base, SEAWALL_THICKNESS, base, SEAWALL_THICKNESS, TOP(p), 0, TOP(p));
      part.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3, v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
    }
    return top.at(-1)!;
  }
}

interface WallPoint {
  x: number;
  z: number;
  ox: number;
  oz: number;
  nx: number;
  nz: number;
}

export function sandCoast(ring: readonly (readonly [number, number])[], tris: ArrayLike<number>, seaward: (edge: number) => boolean, field: MiamiGroundField | null = null): THREE.BufferGeometry[] {
  const n = ring.length;
  const normals = coastNormals(ring);
  const parts: THREE.BufferGeometry[] = [];
  // Each run of seaward edges: its stations are the run's vertices, the last edge's end included.
  const runs: number[][] = [];
  const off = Array.from({ length: n }, (_, i) => i).find((i) => !seaward(i));
  if (off === undefined) runs.push(Array.from({ length: n }, (_, i) => i));
  else {
    let run: number[] = [];
    for (let k = 1; k <= n; k++) {
      const e = (off + k) % n;
      if (seaward(e)) run.push(e);
      else if (run.length) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length) runs.push(run);
  }
  for (const run of runs) {
    const stations: Station[] = [];
    let s = 0;
    for (const v of [...run, (run.at(-1)! + 1) % n]) {
      const [x, z] = ring[v]!;
      const last = stations.at(-1);
      // On Miami's ground, a station every SAND_STATION m along the edge (its own normal between the corners), so the
      // slope's top follows the ground the flat sand lies on instead of cutting straight between far-apart corners.
      if (last && field?.tiles.size) {
        const len = Math.hypot(x - last.x, z - last.z);
        const k = Math.ceil(len / SAND_STATION);
        const [ex, ez] = [(x - last.x) / (len || 1), (z - last.z) / (len || 1)];
        // Outward: the edge's left or right, whichever side the corners' normals lie.
        const side = Math.sign(-ez * (last.nx + normals[v]![0]) + ex * (last.nz + normals[v]![1])) || 1;
        for (let i = 1; i < k; i++) {
          const t = i / k;
          stations.push({ x: last.x + (x - last.x) * t, z: last.z + (z - last.z) * t, nx: -ez * side, nz: ex * side, s: s + len * t });
        }
      }
      if (last) s += Math.hypot(x - last.x, z - last.z);
      stations.push({ x, z, nx: normals[v]![0], nz: normals[v]![1], s });
    }
    parts.push(onField(sweep(stations), field));
  }
  // The flat sand inside (on Miami's ground: cut along its height samples where there are some).
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of ring) [west, east, north, south] = [Math.min(west, x), Math.max(east, x), Math.min(north, z), Math.max(south, z)];
  if (groundFieldTouches(field, west, east, north, south)) {
    parts.push(sandOnField(ring, tris, field!));
    return parts;
  }
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const col = new Float32Array(n * 3);
  ring.forEach(([x, z], i) => {
    pos.set([x, PAVING_LIFT, z], i * 3);
    uv.set([x, -z], i * 2);
    col.set(tint(0, sandTone(x, z)), i * 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.BufferAttribute(new Float32Array(n), 1));
  g.setIndex(Array.from(tris));
  faceUp(g);
  g.computeVertexNormals();
  parts.push(g);
  return parts;
}

/**
 * The beach's slope into the sea (beach-shore.ts sweep, its columns SHORE_PROFILE's) from Miami's ground at each vertex
 * instead of the street (water.ts beachProfileFrom, as the walkers' beachGround): the DEM's sand edge stands anywhere from
 * just over the sea to a metre up, and the slope starts there. As swept off the field.
 */
function onField(g: THREE.BufferGeometry, field: MiamiGroundField | null): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let i = 0; i < p.count; i++) [west, east, north, south] = [Math.min(west, p.getX(i)), Math.max(east, p.getX(i)), Math.min(north, p.getZ(i)), Math.max(south, p.getZ(i))];
  if (!groundFieldTouches(field, west, east, north, south)) return g;
  const wet = g.getAttribute('wet');
  const col = g.getAttribute('color');
  const cols = SHORE_PROFILE.length;
  let h0 = 0;
  // Each row's top tucked SEAM_TUCK m under the flat sand's edge, a little down, so their seam (cut at different points
  // along it) shows no pinholes: set after the loop, which needs the station where it is.
  const tucks: [number, number, number, number][] = [];
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    // Each row's slope from the ground at its station (its first vertex, on the sand's edge), as water.ts landBeach.
    if (i % cols === 0) h0 = miamiGroundY(x, z, field);
    const y = beachProfileFrom(h0, SHORE_PROFILE[i % cols]!.o);
    p.setY(i, y + PAVING_LIFT);
    if (i % cols === 0) {
      const [dx, dz] = [p.getX(i + 1) - x, p.getZ(i + 1) - z];
      const len = Math.hypot(dx, dz) || 1;
      tucks.push([i, x - (dx / len) * SEAM_TUCK, y + PAVING_LIFT - SEAM_SINK, z - (dz / len) * SEAM_TUCK]);
    }
    const w = wetness(y);
    wet.setX(i, w);
    const [r, gg, b] = tint(w, w ? 1 : sandTone(x, z));
    col.setXYZ(i, r, gg, b);
  }
  for (const [i, x, y, z] of tucks) p.setXYZ(i, x, y, z);
  p.needsUpdate = true;
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** The flat sand's triangles cut along the ground's height samples (sandCoast, with a field under it). */
function sandOnField(ring: readonly (readonly [number, number])[], tris: ArrayLike<number>, field: MiamiGroundField): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  // (The whole ring at once: leaf squares inside it two triangles each, ground-mesh.ts cutMesh.)
  field.cut(ring, (pts, ys) => {
    const v0 = pos.length / 3;
    pts.forEach(([x, z], k) => {
      pos.push(x, ys[k]! + PAVING_LIFT, z);
      uv.push(x, -z);
      col.push(...tint(0, sandTone(x, z)));
    });
    for (let k = 1; k + 1 < pts.length; k++) idx.push(v0, v0 + k, v0 + k + 1);
  }, tris);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('wet', new THREE.BufferAttribute(new Float32Array(pos.length / 3), 1));
  g.setIndex(idx);
  faceUp(g);
  g.computeVertexNormals();
  return g;
}

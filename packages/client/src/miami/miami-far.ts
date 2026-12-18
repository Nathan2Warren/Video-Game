import * as THREE from 'three/webgpu';
import { attribute, cameraFar, cameraPosition, cameraViewMatrix, color, float, floor, fract, fwidth, hash, mix, positionGeometry, select, smoothstep, step, uniform, vec3, vec4 } from 'three/tsl';
import { MASSING_FOOT, MUSES_ID, prismCap, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import { SAIL_ID, sailSurfaces } from '@game/shared/miami-towers';
import { groundFieldOf, type MiamiGroundField, miamiBaseY, miamiGroundY, squareIndex, triangulate, type Land, type MiamiBlockout } from '@game/shared';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from '../skyline';
import { clipToBox, drain, stepFor } from './miami-ground';
import { MASSING_AO, massingTone, ROOF_SHADE, wallShade } from './miami-blockout-view';
import { PARAMOON } from './paramoon';
import { musesFrame } from './muses-frame';

/**
 * Real Miami past the camera's far plane (720 m on Low, 1280 m on Medium): its ground and every building as a box, drawn
 * in along their sight lines (squeezeMiami) and hazed like the other far layers. Without it the land stopped at the
 * far plane in a hard straight line with the far sea beyond (from the air over South Beach, about 700 m short of the
 * north end). Each fragment nearer than the far plane is dropped, so the proxy shows only where the real ground and
 * massing are clipped, and never fights them. One mesh per PROXY_TILES square, drawn only when the square is in the
 * view's sides and reaches past the far plane (it can't be frustum-culled: the far plane would always cull it).
 * Belongs to MiamiView: built with the blockout and freed with it.
 */

/** The proxy's squares (grid.ts: Miami tiles a side, 2 km): few enough draws, small enough that the ones behind the camera drop out. */
const PROXY_TILES = 8;
/**
 * The ground is cut into cells this big (m) so a triangle's interpolated true position (for the far-plane test) stays
 * within a metre or so of the truth: the squeeze moves each vertex by its own ratio, which bends a long triangle.
 */
const GROUND_CELL = 128;
/** Prisms lower or smaller than this are left out (a few pixels past the far plane). */
const MIN_HEIGHT = 3;
/** Between the build's steps (step): pieces of the land's triangles cut into cells, buildings boxed, about a millisecond. */
const FAR_PIECES_A_STEP = 600;
const BUILDINGS_A_STEP = 40;
const MIN_AREA = 30;
/** The town's ground from afar: paving, asphalt and lawn together. */
const GROUND = new THREE.Color(0x8f8c84);
const SAND = new THREE.Color(0xd2c4a2);
/** How much sky light reaches the ground (its textures' occlusion near by) and the massing (MASSING_AO, as near). */
const GROUND_AO = 0.5;
/** The far ground's lift over Miami's ground (a centimetre, as the near paving). */
const GROUND_LIFT = 0.01;

// Paramoon's simplified skyline is built before the tower table streams in.
// The far-view test checks its colour and pitch against the detailed kit.
const PARAMOON_PITCH = 3.46;

/** Both kinds of Miami massing need the same depth mapping. The generic far layer's
 * exponential flattens whole blocks to one depth by 2 km on Low, so neighbouring
 * towers fight. Keep the same sight lines and reserve depth for the far shore with
 * a rational curve. The limit stays in front of the squeezed sea (0.97 * far). */
export function squeezeMiami(material: THREE.NodeMaterial): void {
  const ray = positionGeometry.sub(cameraPosition);
  const distance = ray.length().max(1);
  const start = cameraFar.mul(0.8);
  const beyond = distance.sub(start).max(0);
  const depth = start.add(cameraFar.mul(0.13).mul(beyond.div(beyond.add(start))));
  material.positionNode = cameraPosition.add(ray.mul(depth.div(distance).min(1)));
}

class Part {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly ao: number[] = [];
  readonly idx: number[] = [];
  readonly starts = new Map<number, number>();
  get vertices(): number {
    return this.pos.length / 3;
  }
  vertex(x: number, y: number, z: number, n: readonly [number, number, number], c: THREE.Color, ao: number): void {
    this.pos.push(x, y, z);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(c.r, c.g, c.b);
    this.ao.push(ao);
  }
}

/** The smallest-area rectangle round a ring (rotating calipers over its convex hull), its corners in order round it. */
export function minAreaRect(ring: readonly (readonly [number, number])[]): [number, number][] {
  const pts = [...ring].map(([x, z]) => [x, z] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  let best: [number, number][] = [];
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, az] = hull[i]!;
    const [bx, bz] = hull[(i + 1) % hull.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of hull) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < bestArea) {
      bestArea = area;
      const at = (u: number, v: number): [number, number] => [u * ux - v * uz, u * uz + v * ux];
      best = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    }
  }
  return best;
}

export class MiamiFar {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly night = uniform(0);
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  private readonly tiles: { mesh: THREE.Mesh; sphere: THREE.Sphere }[] = [];
  // Original box index ranges, including prisms straddling two proxy squares.
  private readonly boxes = new Map<number, { index: THREE.BufferAttribute; start: number; end: number; saved?: THREE.TypedArray }[]>();
  private readonly replaced = new Set<number>();
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  /** The build, while it runs (step). */
  private job: Generator<void, void> | null;
  /** Triangles in all its meshes, and those drawn this frame (tests and the debug readout). */
  readonly counts = { tiles: 0, triangles: 0, drawn: 0 };

  /** `field`: the ground heights it stands on (world/miami/ground.ts): the lands' own unless a test gives one. */
  constructor(d: MiamiBlockout, lands: readonly Land[], field: MiamiGroundField | null = groundFieldOf(lands)) {
    this.group.name = 'miami-far';
    // Lit as the near view is (a standard surface), its sky light cut by each vertex's `ao` as the near ground's
    // textures cut theirs: flat-coloured and unoccluded, the ground and sand went the sky's pale grey at grazing angles.
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, name: 'miami-far' });
    // Negative ao carries a continuous storey coordinate on Paramoon only.
    // Every vertex of their wall quads uses the same convention. Roofs and ribs keep ordinary AO.
    const ao = attribute<'float'>('ao', 'float');
    const ribbon = ao.lessThan(0);
    m.aoNode = select(ribbon, float(MASSING_AO), ao);
    squeezeMiami(m);
    // The true position (the geometry is in world space): its view depth decides whether the real view draws it.
    const depth = cameraViewMatrix.mul(vec4(positionGeometry, 1)).z.negate();
    const trueDist = positionGeometry.sub(cameraPosition).length();
    // Hazed from nothing at the far plane (the real view past it is unhazed, so the two meet without a step) to the
    // other far layers' most over the same span (AERIAL_NEAR to AERIAL_FAR).
    const amount = smoothstep(cameraFar, cameraFar.add(AERIAL_FAR - AERIAL_NEAR), trueDist).mul(AERIAL_MAX);
    const base = attribute<'vec3'>('color', 'vec3');
    // Fade subpixel spandrels into the average facade colour. Units light up in
    // stable groups with the normal day/night uniform, without a lamp or tower draw.
    const row = ao.negate();
    const width = fwidth(row).clamp(0.03, 1);
    const pane = smoothstep(float(0.18).sub(width), float(0.18).add(width), fract(row));
    const band = mix(base.mul(0.65).add(0.24), base, pane);
    const unit = floor(positionGeometry.x.add(positionGeometry.z).mul(0.17));
    const warm = step(0.64, hash(floor(row).mul(997).add(unit).add(8192)));
    const lamp = color(0xffdaa4).mul(warm).mul(pane).mul(this.night).mul(0.42);
    m.colorNode = mix(select(ribbon, band, base), this.haze, amount);
    m.emissiveNode = this.haze.mul(amount).mul(0.35).add(select(ribbon, lamp, vec3(0)));
    m.opacityNode = select(depth.lessThan(cameraFar), float(0), float(1));
    m.alphaTest = 0.5;
    this.material = m;
    this.job = this.build(d, lands, field);
  }

  /** Builds on for about `ms` this frame (MiamiView.update): the meshes join the group as they're made. True once done. */
  step(ms: number): boolean {
    if (this.job && stepFor(this.job, ms)) this.job = null;
    return !this.job;
  }

  /** Builds it all now (tests). */
  buildAll(): void {
    if (this.job) drain(this.job);
    this.job = null;
  }

  private *build(d: MiamiBlockout, lands: readonly Land[], field: MiamiGroundField | null): Generator<void, void> {
    const m = this.material;
    const parts = new Map<string, Part>();
    let building = -1;
    const at = (x: number, z: number) => {
      const key = `${squareIndex(x, PROXY_TILES)},${squareIndex(z, PROXY_TILES)}`;
      const part = parts.get(key) ?? parts.set(key, new Part()).get(key)!;
      if (building >= 0 && !part.starts.has(building)) part.starts.set(building, part.idx.length);
      return part;
    };
    const up = [0, 1, 0] as const;
    // On Miami's ground heights (world/miami/ground.ts): far off, each piece's corners on them (a few metres off a curve is lost in the haze).
    // The ground: every land's polygon in GROUND_CELL pieces.
    const C = GROUND_CELL;
    for (const l of lands) {
      const ring = l.outline;
      if (!ring || l.kind === 'bridge') continue;
      const tone = l.kind === 'sand' ? SAND : GROUND;
      const tris = triangulate(ring);
      yield;
      let work = 0;
      for (let t = 0; t < tris.length; t += 3) {
        // (Counted in pieces cut, not triangles: ear clipping's slivers cross dozens of cells each.)
        if (work >= FAR_PIECES_A_STEP) {
          work = 0;
          yield;
        }
        const tri = [ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!].map(([x, z]) => [x, z] as [number, number]);
        const xs = tri.map((p) => p[0]);
        const zs = tri.map((p) => p[1]);
        for (let cx = Math.floor(Math.min(...xs) / C); cx <= Math.floor(Math.max(...xs) / C); cx++) {
          for (let cz = Math.floor(Math.min(...zs) / C); cz <= Math.floor(Math.max(...zs) / C); cz++) {
            const piece = clipToBox(tri, cx * C, (cx + 1) * C, cz * C, (cz + 1) * C);
            work++;
            if (piece.length < 3) continue;
            const part = at((cx + 0.5) * C, (cz + 0.5) * C);
            const v0 = part.vertices;
            for (const [x, z] of piece) part.vertex(x, miamiGroundY(x, z, field) + GROUND_LIFT, z, up, tone, GROUND_AO);
            // Up-facing whichever way the land is wound.
            const [a, b, c] = [piece[0]!, piece[1]!, piece[2]!];
            const flip = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0;
            for (let k = 1; k + 1 < piece.length; k++) part.idx.push(v0, flip ? v0 + k + 1 : v0 + k, flip ? v0 + k : v0 + k + 1);
          }
        }
      }
    }
    // Every prism as its smallest rectangle: four walls and a roof, toned as the near massing is.
    const foot = new THREE.Color();
    const head = new THREE.Color();
    const roof = new THREE.Color();
    for (let b = 0; b < d.ids.length; b++) {
      if (b && b % BUILDINGS_A_STEP === 0) yield;
      building = b;
      let tallest = 0;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) tallest = Math.max(tallest, d.prismTop[p]!);
      const muses = d.ids[b] === MUSES_ID;
      const paramoon = d.ids[b] === PARAMOON;
      const tone = paramoon ? new THREE.Color('#a2c2ce') : muses ? new THREE.Color('#2f475a') : massingTone(d.ids[b]!, tallest);
      roof.copy(tone).multiplyScalar(ROOF_SHADE);
      // On its base (ground.ts miamiBaseY), as the near massing stands.
      const base = miamiBaseY(d, b, field);
      if (d.ids[b] === SAIL_ID) {
        const outline = prismRings(d, d.buildingPrism[b]!)[0]!;
        const part = at(...outline[0]!);
        const glass = new THREE.Color('#81a0ae'), rim = new THREE.Color('#323c44');
        const a = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
        for (const { vertices, indices, trim } of sailSurfaces(outline, true)) {
          for (let i = 0; i < indices.length; i += 3) {
            a.fromArray(vertices, indices[i]! * 3);
            u.fromArray(vertices, indices[i + 1]! * 3).sub(a);
            v.fromArray(vertices, indices[i + 2]! * 3).sub(a);
            const normal = u.cross(v).normalize().toArray();
            for (let j = i; j < i + 3; j++) {
              const k = indices[j]! * 3;
              part.idx.push(part.vertices);
              part.vertex(vertices[k]!, base + vertices[k + 1]!, vertices[k + 2]!, normal, trim ? rim : glass, MASSING_AO);
            }
          }
        }
        continue;
      }
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        const above = d.prismBottom[p]! > 0 ? d.prismBottom[p]! : MASSING_FOOT;
        foot.copy(tone).multiplyScalar(wallShade(above));
        head.copy(tone).multiplyScalar(wallShade(d.prismTop[p]!));
        if (d.prismTop[p]! < MIN_HEIGHT) continue;
        const top = base + d.prismTop[p]!;
        const bottom = base + above;
        const ring = prismRings(d, p)[0]!;
        // The inset circular roof is wholly inside the shaft. Its squeezed box can otherwise show through the glass.
        if (muses && above > 0 && ring.length !== 4) continue;
        const framed = muses && above > 0 && ring.length === 4;
        if (paramoon) {
          const part = at(...ring[0]!);
          const sign = ringArea2(ring) > 0 ? 1 : -1;
          // The stepped wings and penthouse each start on the roof below.
          // Keep their windows, excluding the podium and sub-storey roof caps.
          const windows = above > 0 && top - bottom >= PARAMOON_PITCH;
          const low = windows ? -1 - above / PARAMOON_PITCH : MASSING_AO;
          const high = windows ? -1 - d.prismTop[p]! / PARAMOON_PITCH : MASSING_AO;
          for (let i = 0; i < ring.length; i++) {
            const [x, z] = ring[i]!, [u, v] = ring[(i + 1) % ring.length]!;
            const scale = sign / (Math.hypot(u - x, v - z) || 1);
            const n = [(v - z) * scale, 0, (x - u) * scale] as const;
            const j = part.vertices;
            part.vertex(x, bottom, z, n, foot, low);
            part.vertex(u, bottom, v, n, foot, low);
            part.vertex(u, top, v, n, head, high);
            part.vertex(x, top, z, n, head, high);
            if (sign > 0) part.idx.push(j, j + 2, j + 1, j, j + 3, j + 2);
            else part.idx.push(j, j + 1, j + 2, j, j + 2, j + 3);
          }
          const first = part.vertices;
          for (const [x, z] of ring) part.vertex(x, top, z, up, roof, MASSING_AO);
          for (const index of prismCap([ring]).tris) part.idx.push(first + index);
          continue;
        }
        const rect = framed ? ring : minAreaRect(ring);
        if (rect.length < 4) continue;
        const [r0, r1, r2] = [rect[0]!, rect[1]!, rect[2]!];
        if (Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) * Math.hypot(r2[0] - r1[0], r2[1] - r1[1]) < MIN_AREA) continue;
        const cx = rect.reduce((s, q) => s + q[0], 0) / 4;
        const cz = rect.reduce((s, q) => s + q[1], 0) / 4;
        const part = at(cx, cz);
        for (let i = 0; i < 4; i++) {
          const [x0, z0] = rect[i]!;
          const [x1, z1] = rect[(i + 1) % 4]!;
          const len = Math.hypot(x1 - x0, z1 - z0) || 1;
          // Outward: away from the rectangle's middle.
          let [nx, nz] = [(z1 - z0) / len, -(x1 - x0) / len];
          if (nx * ((x0 + x1) / 2 - cx) + nz * ((z0 + z1) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
          const v0 = part.vertices;
          const n = [nx, 0, nz] as const;
          // Wound to face n: (v0, v1, v2) faces (x1 - x0, 0, z1 - z0) x (0, 1, 0) = (-(z1 - z0), 0, x1 - x0).
          const facing = -(z1 - z0) * nx + (x1 - x0) * nz > 0;
          if (framed) {
            // Large quads bow across the ribs when squeezed past the far plane. Keep the glass panels about 10 m wide.
            const cols = 4, rows = 16;
            for (let row = 0; row <= rows; row++) for (let col = 0; col <= cols; col++) {
              const v = part.vertices, u = col / cols;
              part.vertex(x0 + u * (x1 - x0), bottom + (top - bottom) * row / rows, z0 + u * (z1 - z0), n, row ? head : foot, MASSING_AO);
              if (!row || !col) continue;
              const a = v - cols - 2;
              if (facing) part.idx.push(a, a + 1, v, a, v, v - 1);
              else part.idx.push(a, v, a + 1, a, v - 1, v);
            }
            continue;
          }
          part.vertex(x0, bottom, z0, n, foot, MASSING_AO);
          part.vertex(x1, bottom, z1, n, foot, MASSING_AO);
          part.vertex(x1, top, z1, n, head, MASSING_AO);
          part.vertex(x0, top, z0, n, head, MASSING_AO);
          if (facing) part.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          else part.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        }
        const v0 = part.vertices;
        for (const [x, z] of rect) part.vertex(x, top, z, up, roof, MASSING_AO);
        const [a, bq, c] = [rect[0]!, rect[1]!, rect[2]!];
        const flip = (bq[1] - a[1]) * (c[0] - a[0]) - (bq[0] - a[0]) * (c[1] - a[1]) < 0;
        if (flip) part.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        else part.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
        if (framed) {
          // Draw the ribs last so they win depth ties with the glass beyond Low's far plane.
          const white = new THREE.Color('#edebe6');
          musesFrame(rect, above, d.prismTop[p]!, 'far', (a, b, c, d, n) => {
            const v = part.vertices;
            for (const [x, y, z] of [a, b, c, d]) part.vertex(x, base + y, z, n, white, MASSING_AO);
            part.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
          });
        }
      }
    }
    for (const part of parts.values()) {
      if (!part.idx.length) continue;
      // An attribute a step (a square's arrays run to a few hundred thousand numbers).
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      yield;
      g.setAttribute('normal', new THREE.Float32BufferAttribute(part.nrm, 3));
      yield;
      g.setAttribute('color', new THREE.Float32BufferAttribute(part.col, 3));
      yield;
      g.setAttribute('ao', new THREE.Float32BufferAttribute(part.ao, 1));
      yield;
      g.setIndex(part.idx);
      let end = part.idx.length;
      for (const [b, start] of [...part.starts].reverse()) {
        const runs = this.boxes.get(b) ?? this.boxes.set(b, []).get(b)!;
        runs.push({ index: g.index!, start, end });
        if (this.replaced.has(b)) this.replaceTower(b, true);
        end = start;
      }
      yield;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, m);
      mesh.name = 'miami-far';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.tiles.push({ mesh, sphere: g.boundingSphere!.clone() });
      this.counts.tiles++;
      this.counts.triangles += part.idx.length / 3;
      yield;
    }
  }

  /** Once a frame: shows the squares in the view's sides that reach past the far plane. */
  update(camera: THREE.PerspectiveCamera): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem);
    // The four sides and the near plane (three's order: sides, far, near): never the far, which would drop them all.
    const sides = [...this.frustum.planes.slice(0, 4), this.frustum.planes[5]!];
    let drawn = 0;
    for (const { mesh, sphere } of this.tiles) {
      const past = camera.position.distanceTo(sphere.center) + sphere.radius > camera.far;
      mesh.visible = past && sides.every((p) => p.distanceToPoint(sphere.center) >= -sphere.radius);
      if (mesh.visible) drawn += mesh.geometry.index!.count / 3;
    }
    this.counts.drawn = drawn;
  }

  /** Swap the old box for the district's exact prism, even during an incremental far build. */
  replaceTower(b: number, replace: boolean) {
    if (replace) this.replaced.add(b);
    else this.replaced.delete(b);
    for (const run of this.boxes.get(b) ?? []) {
      const live = run.index.array;
      if (replace && !run.saved) {
        run.saved = live.slice(run.start, run.end);
        live.fill(0, run.start, run.end);
      } else if (!replace && run.saved) {
        live.set(run.saved, run.start);
        delete run.saved;
      } else continue;
      run.index.needsUpdate = true;
    }
  }

  setNight(night: number): void {
    this.night.value = night;
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const { mesh } of this.tiles) mesh.geometry.dispose();
    this.tiles.length = 0;
    this.boxes.clear();
    this.replaced.clear();
    this.job = null;
    this.material.dispose();
  }
}

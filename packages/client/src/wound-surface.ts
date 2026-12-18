import * as THREE from 'three/webgpu';
import { LooseStrip } from './loose-strip';
import type { Rig } from './ragdoll/rig';
import type { Site } from './wound-site';

type Skin = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>;

export const RIM_SEGMENTS = 43;
export type Opening = 'abdomen' | 'chest';
export type Rim = Skin & { strip?: LooseStrip; interior?: boolean };

interface Face {
  triangle: THREE.Triangle;
  vertices: number[];
  normal: THREE.Vector3;
}

export interface Patch {
  rig: Rig;
  opening: Opening | undefined;
  mesh: Skin;
  faces: Face[];
  anchor: THREE.Vector3;
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  scale: number;
  tailored: boolean;
  detail: 'ribs' | 'teeth' | 'tear' | undefined;
}

function facing(faces: Face[], point: THREE.Vector3, direction: THREE.Vector3, limit: number) {
  const ray = new THREE.Ray(point.clone().addScaledVector(direction, limit), direction.clone().negate());
  const hit = new THREE.Vector3();
  let result: { face: Face; at: THREE.Vector3 } | undefined;
  for (const f of faces) {
    const { a, b, c } = f.triangle;
    if (!ray.intersectTriangle(a, b, c, true, hit)) continue;
    const d = hit.distanceToSquared(point);
    if (d < limit * limit) {
      limit = Math.sqrt(d);
      result = { face: f, at: hit.clone() };
    }
  }
  return result;
}

function skinned(parent: Skin, geometry: THREE.BufferGeometry, material: THREE.Material): Skin {
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.bind(parent.skeleton, parent.bindMatrix);
  mesh.name = 'injury';
  mesh.userData.gore = true;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  parent.add(mesh);
  return mesh;
}

// Front panels checked in damage-review. The Brute's geometry is in metres, independent of scan LOD.
const chestPanels = new Map<string, readonly [number, number, number]>([
  ['brute_body', [.20, 1.22, 1.46]],
  ['m023_body', [0.155, 0.29, 0.59]], // 37, hoodie
  ['f003_body', [0.1, 0.42, 0.52]], // 1, player
  ['m017_body', [0.13, 0.35, 0.52]], // 2, T-shirt
  ['m172_body', [0.11, 0.34, 0.46]], // 6, uniform
  ['m022_body', [0.13, 0.36, 0.53]], // 38, blue hoodie
]);

// The abdominal panels use a separate band, clear of the waistband and side seams.
const abdomenPanels = new Map<string, readonly [number, number, number]>([
  ['brute_body', [.10, .99, 1.20]],
  ['m023_body', [0.094, 0.145, 0.295]],
  ['f003_body', [0.074, 0.212, 0.342]],
  ['m017_body', [0.092, 0.142, 0.295]],
  ['m172_body', [0.081, 0.125, 0.277]],
  ['m022_body', [0.092, 0.14, 0.294]],
]);

export function openingAt(name: string, part: string, centre: THREE.Vector3, nz: number): Opening | undefined {
  if (part !== 'chest' && part !== 'abdomen') return;
  const panel = (part === 'chest' ? chestPanels : abdomenPanels).get(name);
  if (panel && nz < (part === 'chest' ? -0.48 : -0.68) && Math.abs(centre.x) < panel[0]
      && centre.y > panel[1] && centre.y < panel[2]) return part;
}

/** Map the capsule point back through the joint's inverse bind. Never modify the wearer's mesh.
 * Copy only facing triangles near the hit, retaining exactly their authored skin weights. */
export function projectSkin(rig: Rig, site: Site, bone: THREE.Bone, material: THREE.Material): Patch | null {
  let source: Skin | undefined;
  const suffix = site.part === 'head' ? '_head' : '_body';
  rig.model.traverse((o) => {
    const mesh = o as Skin;
    if (mesh.isSkinnedMesh && !mesh.userData.gore && (mesh.material.name?.endsWith(suffix)
        || (site.part === 'head' && mesh.userData.undead && mesh.userData.decay))
        && mesh.skeleton.bones.includes(bone)) source = mesh;
  });
  if (!source) return null;
  const skin = source;
  const g = skin.geometry;
  const pos = g.getAttribute('position');
  if (!g.index || !g.hasAttribute('normal') || !g.hasAttribute('skinWeight') || !g.hasAttribute('skinIndex')) return null;
  const inverse = skin.skeleton.boneInverses[skin.skeleton.bones.indexOf(bone)]!;
  const bind = skin.bindMatrix.clone().invert().multiply(inverse.clone().invert());
  const point = site.point.clone().applyMatrix4(bind);
  const normal = site.normal.clone().transformDirection(bind);
  const scale = bone.matrixWorld.getMaxScaleOnAxis() / bind.getMaxScaleOnAxis();
  if (!(scale > 0)) return null;
  const up = site.up.clone().transformDirection(bind);
  if (Math.abs(normal.dot(up)) > 0.97) up.set(1, 0, 0);
  if (Math.abs(normal.dot(up)) > 0.97) up.set(0, 0, 1);
  const right = new THREE.Vector3().crossVectors(up, normal).normalize();
  up.crossVectors(normal, right);
  const faces: Face[] = [];
  const v = new THREE.Vector3();
  const triangle = new THREE.Triangle();
  const indices = g.index;
  // The Brute's pecs project past the human rig's chest capsule. Its rest mesh uses metres.
  const projection = skin.material.name === 'brute_body' ? 0.18 : 0.095 / scale;
  const reach = projection + 0.155 / scale;
  for (let i = 0; i < indices.count; i += 3) {
    const a = indices.getX(i), b = indices.getX(i + 1), c = indices.getX(i + 2);
    triangle.a.fromBufferAttribute(pos, a);
    if (triangle.a.distanceToSquared(point) > (reach + 0.18 / scale) ** 2) continue;
    triangle.b.fromBufferAttribute(pos, b);
    triangle.c.fromBufferAttribute(pos, c);
    if (triangle.getNormal(v).dot(normal) < 0.16) continue;
    if (triangle.closestPointToPoint(point, v).distanceToSquared(point) > reach * reach) continue;
    faces.push({ triangle: triangle.clone(), vertices: [a, b, c], normal: triangle.getNormal(new THREE.Vector3()) });
  }
  const hit = facing(faces, point, normal, projection);
  if (!hit) return null;
  const centre = hit.at;
  const geom = new THREE.BufferGeometry();
  const corners: number[] = [];
  const uv: number[] = [];
  const lookup = new Map<number, number>();
  const accepted: Face[] = [];
  for (const f of faces) {
    const near = f.triangle.closestPointToPoint(centre, v).sub(centre);
    if (Math.abs(near.dot(normal)) * scale > 0.066 || near.length() * scale > 0.19) continue;
    if (near.length() * scale < 0.09) accepted.push(f);
    for (const id of f.vertices) {
      let idx = lookup.get(id);
      if (idx === undefined) {
        idx = lookup.size;
        lookup.set(id, idx);
        v.fromBufferAttribute(pos, id).sub(centre);
        uv.push(v.dot(right) * scale, v.dot(up) * scale);
      }
      corners.push(idx);
    }
  }
  geom.setIndex(corners);
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  for (const name of ['position', 'normal', 'skinIndex', 'skinWeight']) {
    const a = g.getAttribute(name);
    const values: number[] = [];
    for (const i of lookup.keys()) {
      for (let j = 0; j < a.itemSize; j++) values.push(a.getComponent(i, j));
    }
    const Attribute = name === 'skinIndex' ? THREE.Uint16BufferAttribute : THREE.Float32BufferAttribute;
    geom.setAttribute(name, new Attribute(values, a.itemSize));
  }
  const opening = openingAt(skin.material.name, site.part, centre, normal.z);
  const chest = opening === 'chest';
  let detail: Patch['detail'];
  if (skin.userData.decay) {
    if (chest) detail = 'ribs';
    else if (site.part === 'head' && skin.userData.undead && normal.z < -0.42 &&
        centre.y > -0.014 && centre.y < 0.068 && Math.abs(centre.x) < 0.065) detail = 'teeth';
    else if (/(arm|thigh|calf)$/.test(site.part)) detail = 'tear';
  }
  if (detail || opening) {
    // Project detail along the garment itself. A capsule normal is often
    // almost tangent to the folds at a shoulder or the side of the chest.
    normal.lerp(hit.face.normal, detail === 'teeth' ? 0.22 : 0.84).normalize();
    right.crossVectors(up, normal).normalize();
    up.crossVectors(normal, right);
  }
  const tailored = !!opening || !!detail;
  const anchor = centre.clone().applyMatrix4(bind.invert());
  return { rig, opening, mesh: skinned(skin, geom, material), faces: tailored ? accepted : [], anchor, centre, normal, right, up, scale, tailored, detail };
}

/** A closed, dark inset with a lifted, broken cloth lip. Each sample borrows weights
 * barycentrically from the actual triangle beneath it. Drop the detail at unsupported seams. */
export function sewRim(patch: Patch, stage: number, seed: number, material: THREE.Material, loose = false, interior = false): Rim | null {
  // A narrow panel may only take a smaller opening. Never bridge an unsupported seam.
  return fitRim(patch, stage, seed, material, loose, 1, interior)
    ?? (patch.detail || interior ? fitRim(patch, stage, seed, material, loose, 0.68, interior) : null);
}

function fitRim(patch: Patch, stage: number, seed: number, material: THREE.Material, loose: boolean, size: number, interior: boolean): Rim | null {
  const { mesh, faces, centre, normal, right, up, scale } = patch;
  const parent = mesh.parent as Skin;
  const joints = parent.geometry.getAttribute('skinIndex');
  const sourceWeights = parent.geometry.getAttribute('skinWeight');
  const pos: number[] = [], colors: number[] = [], idx: number[] = [], bones: number[] = [], influence: number[] = [];
  const segments = RIM_SEGMENTS;
  const bary = new THREE.Vector3();
  const kind = stage === 3 ? patch.detail : undefined;
  const abdomen = interior && patch.opening === 'abdomen';
  const lung = interior && patch.opening === 'chest';
  const radius = size * (abdomen ? 0.061 : lung ? 0.046 : kind === 'ribs' ? 0.045 : kind === 'teeth' ? 0.021 : kind === 'tear' ? 0.024 : stage * 0.0105 - 0.0036);
  const height = abdomen ? 1.29 : lung || kind === 'ribs' ? 1.53 : kind === 'tear' ? 1.23 : 1;
  function sampleAt(x: number, y: number) {
    const p = centre.clone().addScaledVector(right, x * radius / scale).addScaledVector(up, y * radius * height / scale);
    return facing(faces, p, normal, (interior || kind === 'ribs' ? 0.039 : 0.025) / scale);
  }
  function vertex(sample: NonNullable<ReturnType<typeof facing>>, lift: number, color: THREE.Color) {
    const { at, face } = sample;
    face.triangle.getBarycoord(at, bary);
    const skin = new Map<number, number>();
    for (let n = 0; n < 3; n++) {
      const vi = face.vertices[n]!;
      for (let k = 0; k < sourceWeights.itemSize; k++) {
        const id = joints.getComponent(vi, k);
        const w = sourceWeights.getComponent(vi, k) * bary.getComponent(n);
        skin.set(id, (skin.get(id) ?? 0) + w);
      }
    }
    const sorted = [...skin].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = sorted.reduce((sum, [, w]) => sum + w, 0);
    if (!total) return false;
    for (let k = 0; k < 4; k++) {
      bones.push(sorted[k]?.[0] ?? 0);
      influence.push((sorted[k]?.[1] ?? 0) / total);
    }
    const v = at.clone().addScaledVector(normal, lift / scale);
    pos.push(v.x, v.y, v.z);
    colors.push(color.r, color.g, color.b);
    return true;
  }
  function joinGrid(start: number, columns: number, row: number, col: number) {
    if (!row || !col) return;
    const i = start + row * columns + col;
    idx.push(i - columns - 1, i - 1, i, i - columns - 1, i, i - columns);
  }
  const phase = seed;
  const rings = [0, 0.64, 0.86, 1, 1.11];
  for (let j = 0; j < rings.length; j++) {
    for (let i = 0; i < segments; i++) {
      const a = i / segments * Math.PI * 2;
      const fray = Math.sin(3 * a + phase) * 0.16 + Math.cos(8 * a + phase) * 0.096 + Math.sin(18 * a + phase * 5) * 0.064;
      const thread = Math.sin(13 * a + phase * 3) > 0.77;
      const r = rings[j]! * (1 + fray + (j === 4 && thread ? 0.21 : 0));
      const y = (Math.sin(a) * 0.55 + Math.sin(a * 3) * 0.12) * r;
      const x = Math.cos(a) * r / 0.85 - y * Math.sin(seed) * 0.39;
      const sample = sampleAt(x, y);
      if (!sample) return null;
      const lift = [0.0004, 0.001, 0.0016 + fray * 0.003, 0.0035 + fray * 0.006, 0.0004][j]!;
      const tint = [0x0b0204, 0x240203, 0x6c060a, thread ? 0xbe7960 : 0x651313, 0x47080d][j]!;
      const color = new THREE.Color(tint).multiplyScalar(0.86 + fray);
      if (!vertex(sample, interior && j === 3 ? lift + 0.005 : lift, color)) return null;
      if (!j) continue;
      const a0 = (j - 1) * segments + i;
      const a1 = (j - 1) * segments + (i + 1) % segments;
      idx.push(a0, a0 + segments, a1 + segments);
      if (j > 1) idx.push(a0, a1 + segments, a1);
    }
  }
  // Two lobes under the rib ridges. Skin every vertex against its own cloth triangle.
  if (lung) {
    for (const side of [-1, 1]) {
      const start = pos.length / 3;
      for (let i = 0; i <= 8; i++) {
        for (let j = 0; j <= 10; j++) {
          const u = j / 5 - 1, v = i / 4 - 1;
          const ridge = Math.sqrt(Math.max(0, (1 - u * u) * (1 - v * v)));
          const sample = sampleAt(side * (0.39 + u * 0.31) * (1 - v * 0.2), v * 0.329 - 0.03);
          const color = new THREE.Color(parent.userData.decay ? 0x75342f : 0xb24a50);
          if (!sample || !vertex(sample, 0.001 + 0.004 * ridge, color.multiplyScalar(0.29 + 0.65 * ridge + 0.1 * Math.sin(j + i * 3)))) return null;
          joinGrid(start, 11, i, j);
        }
      }
    }
  }
  // Relief and torn edges share a draw and the same surface projection. Taper
  // the ends into the opening and shade the sides of each rounded ridge.
  if (kind || lung) {
    const teeth = kind === 'teeth';
    const count = teeth ? 5 : 3;
    const columns = teeth ? 5 : 13;
    for (let j = 0; j < count; j++) {
      const start = pos.length / 3;
      for (let row = 0; row < 5; row++) {
        const v = row / 2 - 1;
        for (let col = 0; col < columns; col++) {
          const u = 2 * col / (columns - 1) - 1;
          const ridge = 1 - (teeth ? u : v) ** 2;
          const x = teeth ? (j - 2) * 0.29 + u * (0.13 + 0.014 * v) : u * 0.73;
          const y = teeth ? 0.064 + v * (0.21 + 0.035 * Math.cos(j * 4)) + x * x * 0.16
            : (j - 1) * 0.218 + v * 0.068 - 0.11 * u * u + 0.065 * u;
          const sample = sampleAt(x, y);
          const color = new THREE.Color(kind === 'tear' ? 0xb53c2d : teeth ? 0xe1c592 : 0xd1a477);
          const edge = teeth ? Math.max(0, v) : u * u;
          color.multiplyScalar((0.28 + ridge * 0.72) * (1 - edge * 0.82));
          if (!sample || !vertex(sample, (lung ? 0.005 : 0.002) + ridge * 0.003 - edge * 0.001, color)) return null;
          joinGrid(start, columns, row, col);
        }
      }
    }
  }
  let strip: LooseStrip | undefined;
  if (loose && kind) {
    const sample = sampleAt(0.25, -0.41);
    if (!sample) return null;
    const start = pos.length / 3;
    const pivot = sample.at.clone().addScaledVector(normal, 0.003 / scale);
    strip = new LooseStrip(start, pivot, up, normal, scale, radius * 1.86);
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 3; col++) {
        const tint = new THREE.Color(col === 1 ? 0x842427 : col ? 0x491113 : 0xa54c33);
        if (!vertex(sample, 0.003, tint.multiplyScalar(0.88 - row / 14 + 0.15 * Math.sin(row * 3 + seed)))) return null;
        joinGrid(start, 3, row, col);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(influence, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  const rim: Rim = skinned(parent, g, material);
  rim.interior = interior;
  if (strip) {
    rim.strip = strip;
    strip.pose(rim);
  }
  g.computeVertexNormals();
  return rim;
}

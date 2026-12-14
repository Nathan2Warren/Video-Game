import * as THREE from 'three/webgpu';
import type { Rig } from './ragdoll/rig';
import type { Site } from './wound-site';

type Skin = THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>;

interface Face {
  triangle: THREE.Triangle;
  vertices: number[];
  normal: THREE.Vector3;
}

export interface Patch {
  mesh: Skin;
  faces: Face[];
  anchor: THREE.Vector3;
  centre: THREE.Vector3;
  normal: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  scale: number;
  tailored: boolean;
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

// Front cloth panels checked on the matching civilian pairs in damage-review. The base hoodie
// also covers the broadened Brute. Unlisted outfits and seams retain the weighted surface mark.
const chestPanels = new Map<string, readonly [number, number, number]>([
  ['m023_body', [0.155, 0.29, 0.59]], // 37, hoodie
  ['f003_body', [0.1, 0.42, 0.52]], // 1, player
  ['m017_body', [0.13, 0.35, 0.52]], // 2, T-shirt
  ['m172_body', [0.11, 0.34, 0.46]], // 6, uniform
  ['m022_body', [0.13, 0.36, 0.53]], // 38, blue hoodie
]);

/** Map the capsule point back through the joint's inverse bind. Never modify the wearer's mesh.
 * Copy only facing triangles near the hit, retaining exactly their authored skin weights. */
export function projectSkin(rig: Rig, site: Site, bone: THREE.Bone, material: THREE.Material): Patch | null {
  let source: Skin | undefined;
  const suffix = site.part === 'head' ? '_head' : '_body';
  rig.model.traverse((o) => {
    const mesh = o as Skin;
    if (mesh.isSkinnedMesh && !mesh.userData.gore && mesh.material.name?.endsWith(suffix)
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
  const reach = 0.25 / scale;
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
  const hit = facing(faces, point, normal, 0.095 / scale);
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
    if (near.length() * scale < 0.061) accepted.push(f);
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
  const panel = chestPanels.get(skin.material.name);
  const tailored = !!panel && site.part === 'chest' && normal.z < -0.48
    && Math.abs(centre.x) < panel[0] && centre.y > panel[1] && centre.y < panel[2];
  const anchor = centre.clone().applyMatrix4(bind.invert());
  return { mesh: skinned(skin, geom, material), faces: tailored ? accepted : [], anchor, centre, normal, right, up, scale, tailored };
}

/** A closed, dark inset with a lifted, broken cloth lip. Each sample borrows weights
 * barycentrically from the actual triangle beneath it. Drop the detail at unsupported seams. */
export function sewRim(patch: Patch, stage: number, seed: number, material: THREE.Material): Skin | null {
  const { mesh, faces, centre, normal, right, up, scale } = patch;
  const parent = mesh.parent as Skin;
  const joints = parent.geometry.getAttribute('skinIndex');
  const sourceWeights = parent.geometry.getAttribute('skinWeight');
  const pos: number[] = [], colors: number[] = [], idx: number[] = [], bones: number[] = [], influence: number[] = [];
  const segments = 43;
  const bary = new THREE.Vector3();
  const radius = (stage * 0.0105 - 0.0036) / scale;
  const phase = seed;
  const rings = [0, 0.64, 0.86, 1, 1.11];
  for (let j = 0; j < rings.length; j++) {
    for (let i = 0; i < segments; i++) {
      const a = i / segments * Math.PI * 2;
      const fray = Math.sin(3 * a + phase) * 0.16 + Math.cos(8 * a + phase) * 0.096 + Math.sin(18 * a + phase * 5) * 0.064;
      const thread = Math.sin(13 * a + phase * 3) > 0.77;
      const r = rings[j]! * radius * (1 + fray + (j === 4 && thread ? 0.21 : 0));
      const y = (Math.sin(a) * 0.55 + Math.sin(a * 3) * 0.12) * r;
      const x = Math.cos(a) * r / 0.85 - y * Math.sin(seed) * 0.39;
      const p = centre.clone().addScaledVector(right, x).addScaledVector(up, y);
      const sample = facing(faces, p, normal, 0.025 / scale);
      if (!sample) return null;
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
      if (!total) return null;
      for (let k = 0; k < 4; k++) {
        bones.push(sorted[k]?.[0] ?? 0);
        influence.push((sorted[k]?.[1] ?? 0) / total);
      }
      const lift = [0.0004, 0.001, 0.0016 + fray * 0.003, 0.0035 + fray * 0.006, 0.0004][j]!;
      at.addScaledVector(normal, lift / scale);
      pos.push(at.x, at.y, at.z);
      const tint = [0x0b0204, 0x240203, 0x6c060a, thread ? 0xbe7960 : 0x651313, 0x47080d][j]!;
      const color = new THREE.Color(tint).multiplyScalar(0.86 + fray);
      colors.push(color.r, color.g, color.b);
      if (!j) continue;
      const a0 = (j - 1) * segments + i;
      const a1 = (j - 1) * segments + (i + 1) % segments;
      idx.push(a0, a0 + segments, a1 + segments);
      if (j > 1) idx.push(a0, a1 + segments, a1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(idx);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(influence, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  g.computeVertexNormals();
  return skinned(parent, g, material);
}

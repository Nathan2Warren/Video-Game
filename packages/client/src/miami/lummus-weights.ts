import * as THREE from 'three/webgpu';
import { miamiGroundY, type MiamiGroundField } from '@game/shared';
import { groundPending, groundPieces } from '@game/shared/miami-ground';
import { gymPoint, LUMMUS_GYM, WEIGHT_STATIONS } from '@game/shared/miami-lummus-gym';
import type { AssetLibrary } from '../assets';
import type { QualityProfile } from '../quality';
import { lummusLocker } from './lummus-locker';

export const WEIGHT_MODEL = 'props/beach/muscle-beach';
const centre = gymPoint(0, 0);
const sand = 0.025;
const up = new THREE.Vector3(0, 1, 0);

/** The pack has one named mesh per prop, with its colours baked into the vertices.
 * Decode the quantized, interleaved LOD attributes into one indexed batch. Do not
 * apply transforms to the AssetLibrary originals, which are reused between visits. */
export function* weightGeometry(scene: THREE.Object3D, field: MiamiGroundField | null, low: boolean):
Generator<void, THREE.BufferGeometry | undefined> {
  const kit = new Map<string, THREE.Mesh>();
  scene.updateMatrixWorld(true);
  scene.traverse(o => { if (o instanceof THREE.Mesh) kit.set(o.name, o); });
  const locker = lummusLocker(low);
  try {
    const parts = WEIGHT_STATIONS.map(([part, u, v, angle]) => {
      const model = kit.get(part);
      const g = part === 'locker' ? locker : model?.geometry;
      if (!g?.hasAttribute('color') || !g.hasAttribute('normal')) throw new Error('Missing Muscle Beach part ' + part);
      const p = gymPoint(u, v);
      const ground = miamiGroundY(p.x, p.z, field);
      const yaw = LUMMUS_GYM.yaw + angle;
      const rotation = new THREE.Quaternion().setFromAxisAngle(up, yaw);
      if (part !== 'locker') {
        // Match the local grade across both feet, especially the long battle ropes.
        const height = (a: number, b: number) => miamiGroundY(p.x + a, p.z + b, field);
        const slope = new THREE.Vector3(height(-0.5, 0) - height(0.5, 0), 1,
          height(0, -0.5) - height(0, 0.5)).normalize();
        rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(up, slope));
      }
      const matrix = new THREE.Matrix4().makeRotationFromQuaternion(rotation);
      matrix.setPosition(p.x - centre.x, ground + sand - 0.004, p.z - centre.z);
      if (model) matrix.multiply(model.matrixWorld);
      return { g, matrix };
    });
    const n = parts.reduce((a, { g }) => a + g.getAttribute('position').count, 0);
    const size = parts.reduce((a, { g }) => a + (g.index?.count ?? g.getAttribute('position').count), 0);
    const positions = new Float32Array(n * 3), normals = new Float32Array(n * 3), colors = new Float32Array(n * 3);
    const indices = n <= 65535 ? new Uint16Array(size) : new Uint32Array(size);
    const t = new THREE.Vector3(), normal = new THREE.Matrix3();
    let vertexOffset = 0, next = 0, step = 0;
    for (const { g, matrix } of parts) {
      const p = g.getAttribute('position'), c = g.getAttribute('color'), a = g.getAttribute('normal');
      normal.getNormalMatrix(matrix);
      for (let i = 0; i < p.count; i++) {
        const k = 3 * (vertexOffset + i);
        t.fromBufferAttribute(p, i).applyMatrix4(matrix).toArray(positions, k);
        t.fromBufferAttribute(a, i).applyNormalMatrix(normal).toArray(normals, k);
        t.fromBufferAttribute(c, i).toArray(colors, k);
        if (++step === 7000) {
          step = 0;
          yield;
        }
      }
      for (let i = 0; i < (g.index?.count ?? p.count); i++) indices[next++] = vertexOffset + (g.index?.getX(i) ?? i);
      vertexOffset += p.count;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.computeBoundingSphere();
    return geometry;
  } finally {
    locker.dispose();
  }
}

/** Small, soft patches in the sand under the metal feet and heavy rubber.
 * The Low profile has no prop shadows. The patches sit below the rubber pads. */
function contactShade(field: MiamiGroundField | null, low: boolean) {
  const side = 48;
  const rgba = new Uint8Array(side * side * 4);
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) {
    const u = (2 * i + 1) / side - 1, v = (2 * j + 1) / side - 1;
    const fade = Math.max(0, 1 - u ** 4 - v ** 4);
    rgba.set([255, 255, 255, Math.round(255 * fade * fade)], (i + j * side) * 4);
  }
  const map = new THREE.DataTexture(rgba, side, side);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const positions: number[] = [], uv: number[] = [];
  const sizes = {
    locker: [3.65, 1.66], press: [1, 0.9], rack: [1, 0.9], bench: [0.34, 0.8],
    incline: [0.35, 0.68], balls: [0.76, 0.59], dumbbells: [1.21, 0.8], tree: [0.62, 0.61],
    kettles: [0.65, 0.5], barbell: [1.1, 0.26], plates: [0.33, 0.33], kettle: [0.18, 0.18],
    dumbbell: [0.32, 0.14],
  } as const;
  for (const [part, u, v, angle] of WEIGHT_STATIONS) {
    if (part === 'ropes') continue;
    const [a, b] = sizes[part];
    const p = gymPoint(u, v);
    const c = Math.cos(LUMMUS_GYM.yaw + angle), s = Math.sin(LUMMUS_GYM.yaw + angle);
    const corner = (i: number, j: number): [number, number] =>
      [p.x + c * i + s * j, p.z - s * i + c * j];
    groundPieces(field, [corner(-a, -b), corner(-a, b), corner(a, b), corner(a, -b)], (points, ys) => {
      for (let k = 2; k < points.length; k++) for (const i of [0, k - 1, k]) {
        const [x, z] = points[i]!;
        positions.push(x - centre.x, ys[i]! + sand + 0.006, z - centre.z);
        uv.push(0.5 + ((x - p.x) * c - (z - p.z) * s) / (2 * a),
          0.5 + ((x - p.x) * s + (z - p.z) * c) / (2 * b));
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicNodeMaterial({
    color: 0x573e28, map, depthWrite: false, transparent: true, opacity: low ? 0.42 : 0.29,
  }));
  mesh.name = 'lummus-weights-contact';
  return mesh;
}

/** Fetch one equipment kit on approach, even when arriving through a place link.
 * Mesh creation waits for the exact ground samples used by the zone's colliders. */
export class LummusWeights {
  readonly group = new THREE.Group();
  private job: undefined | Generator<void, THREE.BufferGeometry | undefined>;
  private mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
  private shade?: ReturnType<typeof contactShade>;
  private requested = false;
  private disposed = false;
  private readonly range: number;

  constructor(private readonly assets: Pick<AssetLibrary, 'gltf' | 'has'>,
    private readonly field: MiamiGroundField | null, private readonly profile: QualityProfile) {
    this.group.name = 'muscle-beach-weights';
    this.group.position.x = centre.x;
    this.group.position.z = centre.z;
    this.range = profile.tier === 'low' ? 95 : 156;
  }

  update(x: number, z: number): void {
    if (this.disposed) return;
    const distance = Math.hypot(x - centre.x, z - centre.z);
    this.group.visible = distance <= this.range;
    if (this.mesh || distance > this.range + 48) return;
    if (!this.requested && this.assets.has(WEIGHT_MODEL)) {
      this.requested = true;
      const low = this.profile.tier === 'low';
      // The distant LOD folds circular plates into shards up close.
      void this.assets.gltf(WEIGHT_MODEL, low ? 1 : 0).then(({ scene }) => {
        if (!this.disposed) this.job = weightGeometry(scene, this.field, low);
      }).catch((err: unknown) => console.warn('Muscle Beach weights failed to load', err));
    }
    if (!this.job || groundPending(this.field, centre.x - 24, centre.x + 24, centre.z - 24, centre.z + 24)) return;
    let next: IteratorResult<void, THREE.BufferGeometry | undefined>;
    try {
      next = this.job.next();
    } catch (err) {
      // An incomplete asset must not interrupt the rest of the district's update.
      this.job = undefined;
      console.warn('Muscle Beach weights failed to assemble', err);
      return;
    }
    if (!next.done || !next.value) return;
    const material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.68, metalness: 0.19 });
    this.mesh = new THREE.Mesh(next.value, material);
    this.mesh.name = 'lummus-weights';
    this.mesh.castShadow = this.profile.propShadows;
    this.mesh.receiveShadow = true;
    this.shade = contactShade(this.field, this.profile.tier === 'low');
    this.group.add(this.mesh, this.shade);
    this.job = undefined;
  }

  dispose(): void {
    this.disposed = true;
    this.job?.return(undefined);
    this.job = undefined;
    this.shade?.geometry.dispose();
    this.shade?.material.map?.dispose();
    this.shade?.material.dispose();
    this.mesh?.geometry.dispose();
    this.mesh?.material.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}

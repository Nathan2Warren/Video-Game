import * as THREE from 'three/webgpu';
import { attribute, ivec2, normalLocal, positionLocal, texture, textureLoad, vertexIndex, mix, vec2, vec3 } from 'three/tsl';
import { buildForms, type Mount, type Section } from './infected-forms';
import { HORDE_CAP, type InfectedStrain } from '@game/shared';
import { tonesOf } from './outfit-dye';

export const ACCENTS: Record<InfectedStrain, number> = {
  ordinary: 0xaccb8e, reeler: 0x45deff, vault: 0xffed67, bloom: 0xff4972, seep: 0xb1fa36,
  hitch: 0x49c1a5, ram: 0xff9447, sleeper: 0xc0a2eb, drifter: 0xff8270, brute: 0xe35a30,
  cinder: 0xffad28, rattle: 0xe68345, mire: 0xaab344, muffler: 0x55f0c5, guard: 0x7ac1ff,
  courier: 0x39efe1, collector: 0xffcf4e, boomer: 0xff832e,
};

export interface InfectedFit {
  head: THREE.Object3D;
  chest: THREE.Object3D;
  belly?: THREE.Object3D;
  leftArm?: THREE.Object3D;
  rightArm?: THREE.Object3D;
  leftForearm?: THREE.Object3D;
  rightForearm?: THREE.Object3D;
}

/** Bind before animation. Upper arms and forearms have their own frames so mutations bend at the elbows. */
export function fitInfected(model: THREE.Object3D, modelId: string, boomer = false): InfectedFit | null {
  const head = model.getObjectByName('Bip01_Head');
  const chest = model.getObjectByName('Bip01_Spine2');
  const fit = tonesOf(modelId)?.fit;
  if (!head || !chest || !fit) return null;
  model.updateMatrixWorld(true);
  const inverse = model.matrixWorld.clone().invert();
  function frame(bone: THREE.Object3D, origin: THREE.Vector3, end?: THREE.Vector3): THREE.Object3D {
    const anchor = new THREE.Object3D();
    anchor.position.copy(origin);
    if (end) {
      const y = end.clone().sub(origin);
      anchor.scale.y = y.length() / 0.28;
      anchor.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), y.normalize());
    }
    anchor.applyMatrix4(bone.matrixWorld.clone().invert().multiply(model.matrixWorld));
    bone.add(anchor);
    return anchor;
  }
  const sternum = new THREE.Vector3(0, fit.eyeY - 0.32, fit.cz + 0.02);
  const result: InfectedFit = {
    head: frame(head, new THREE.Vector3(fit.cx, fit.eyeY, fit.cz)),
    chest: frame(chest, sternum),
  };
  // The upper spine pitches forward during a bite while the hanging belly stays by the hips.
  if (boomer) result.belly = frame(model.getObjectByName('Bip01_Spine') ?? chest, sternum);
  const origin = (bone: THREE.Object3D) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).applyMatrix4(inverse);
  for (const side of ['L', 'R']) {
    const arm = model.getObjectByName(`Bip01_${side}_UpperArm`);
    const elbow = model.getObjectByName(`Bip01_${side}_Forearm`);
    const hand = model.getObjectByName(`Bip01_${side}_Hand`);
    if (!arm || !elbow || !hand) continue;
    result[side === 'L' ? 'leftArm' : 'rightArm'] = frame(arm, origin(arm), origin(elbow));
    result[side === 'L' ? 'leftForearm' : 'rightForearm'] = frame(elbow, origin(elbow), origin(hand));
  }
  return result;
}

// Each row of this immutable vertex texture holds a different sculpt. All share the same index grid, so
// updating a mixed horde only streams an anchor transform and row number per section, in one draw.
const SIDES = 10;
const RINGS = 8;
const VERTICES = SIDES * RINGS;
const TEXELS = VERTICES * 3; // position, normal and linear colour with emission in alpha

function grid(): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  const indices: number[] = [];
  for (let i = 0; i < RINGS - 1; i++) {
    for (let j = 0; j < SIDES; j++) {
      const a = i * SIDES + j;
      const b = i * SIDES + (j + 1) % SIDES;
      if (i) indices.push(a, a + SIDES, b);
      if (i < RINGS - 2) indices.push(b, a + SIDES, b + SIDES);
    }
  }
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(VERTICES * 3), 3));
  return geometry;
}

/** Sweep changing cross-sections along a bent centreline. A transported frame keeps straps from twisting. */
function bake(geometry: THREE.BufferGeometry, { strain, path, color, rigid, accent }: Section, row: number, data: Uint16Array): void {
  const centers = path.map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const tint = new THREE.Color(color);
  // Match the warning colors while preserving some of the original tissue or equipment hue.
  if (accent) tint.lerp(new THREE.Color(ACCENTS[strain]), .58);
  const position = geometry.getAttribute('position');
  const axis = new THREE.Vector3();
  const v = new THREE.Vector3(0, 0, 1);
  const p = new THREE.Vector3();
  // The small sacs have smoother edges than the other mutations.
  const wrinkleScale = strain === 'boomer' ? .03 : .15;
  const offset = row * TEXELS * 4;
  for (let i = 0; i < RINGS; i++) {
    const cap = i === 0 || i === RINGS - 1;
    const t = THREE.MathUtils.clamp((i - 1) / (RINGS - 3), 0, 1) * (path.length - 1);
    const k = Math.min(Math.floor(t), path.length - 2);
    const f = t - k;
    const a = path[k]!, b = path[k + 1]!;
    const center = centers[k]!.clone().lerp(centers[k + 1]!, f);
    const x = cap ? 0 : THREE.MathUtils.lerp(a[3], b[3], f);
    const z = cap ? 0 : THREE.MathUtils.lerp(a[4] ?? a[3], b[4] ?? b[3], f);
    axis.subVectors(centers[k + 1]!, centers[Math.max(0, k - 1)]!);
    axis.lerp(centers[Math.min(k + 2, centers.length - 1)]!.clone().sub(centers[k]!), f).normalize();
    if (Math.abs(v.dot(axis)) > .99) v.set(0, 1, 0);
    if (Math.abs(v.dot(axis)) > .99) v.set(1, 0, 0);
    const u = axis.clone().cross(v).normalize();
    v.crossVectors(u, axis);
    for (let j = 0; j < SIDES; j++) {
      const vertex = i * SIDES + j;
      const angle = 2 * Math.PI * j / SIDES;
      const profile = (n: number) => rigid ? Math.sign(n) * Math.pow(Math.abs(n), .38) : n;
      const grain = Math.sin(86 * (vertex + row * 13)) * Math.cos(vertex * 9 + row);
      const wrinkle = rigid ? 1 : 1 + wrinkleScale * grain;
      p.copy(center).addScaledVector(u, x * profile(Math.cos(angle)) * wrinkle)
        .addScaledVector(v, z * profile(Math.sin(angle)) * wrinkle).multiplyScalar(.01);
      position.setXYZ(vertex, p.x, p.y, p.z);
      // Shade the roots of the amber sacs, leaving the outward-facing crown bright.
      const crown = strain === 'boomer' && accent ? .43 + .57 * Math.max(0, Math.sin(angle) * Math.sign(center.z)) : 1;
      const light = ((cap ? .63 : .95) + (rigid ? .26 : .49) * grain) * crown;
      const at = offset + vertex * 12;
      data[at] = THREE.DataUtils.toHalfFloat(p.x);
      data[at + 1] = THREE.DataUtils.toHalfFloat(p.y);
      data[at + 2] = THREE.DataUtils.toHalfFloat(p.z);
      data[at + 8] = THREE.DataUtils.toHalfFloat(tint.r * light);
      data[at + 9] = THREE.DataUtils.toHalfFloat(tint.g * light);
      data[at + 10] = THREE.DataUtils.toHalfFloat(tint.b * light);
      data[at + 11] = THREE.DataUtils.toHalfFloat(accent ? .14 : 0);
    }
  }
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  for (let i = 0; i < VERTICES; i++) {
    for (let j = 0; j < 3; j++) data[offset + i * 12 + 4 + j] = THREE.DataUtils.toHalfFloat(normals.getComponent(i, j));
  }
}

// Tileable, mipmapped stain and abrasion pattern. Sample in the attachment frame so the grime
// follows the surface through a sprint without a texture lookup for every noise octave.
function tissue(): THREE.DataTexture {
  const size = 128;
  const bytes = new Uint8Array(size * size);
  const random = Float32Array.from(bytes, (_, i) => THREE.MathUtils.euclideanModulo(Math.sin(i * 14.79) * 17821.1, 1));
  for (let i = 0; i < bytes.length; i++) {
    let value = 0;
    for (let step = 1; step <= 16; step *= 2) {
      const x = (i % size) / step, y = Math.floor(i / size) / step;
      const fx = x % 1, fy = y % 1;
      const at = (a: number, b: number) => random[(Math.floor(x) + a) % (size / step) + ((Math.floor(y) + b) % (size / step)) * size]!;
      value += THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(0, 0), at(1, 0), fx), THREE.MathUtils.lerp(at(0, 1), at(1, 1), fx), fy);
    }
    bytes[i] = THREE.MathUtils.clamp((value - 1.3) * 108, 0, 255);
  }
  const map = new THREE.DataTexture(bytes, size, size, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipMapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

class FormMaterial extends THREE.MeshStandardNodeMaterial {
  constructor(private readonly atlas: THREE.DataTexture) {
    super({ roughness: .72 });
    const p = this.read(0).xyz.toVarying();
    const tint = this.read(2).toVarying();
    const uv = vec2(p.x.sub(p.z.mul(.73)), p.y.add(p.z.mul(.44))).mul(vec2(3.1, 2.3));
    const grain = texture(this.grime, uv).r;
    const stain = grain.smoothstep(.17, .48);
    this.colorNode = mix(vec3(.036, .005, .002), tint.rgb.mul(grain.mul(1.85).add(.06)), stain);
    // A low emission floor keeps the same cues visible in shadow and at night.
    this.emissiveNode = tint.rgb.mul(tint.a);
    this.roughnessNode = stain.mul(.46).add(.30);
  }

  private readonly grime = tissue();

  override dispose(): void {
    this.grime.dispose();
    super.dispose();
  }

  private read(column: number) {
    return textureLoad(this.atlas, ivec2(vertexIndex.mul(3).add(column).toInt(), attribute('form', 'float').toInt()));
  }

  override setupPosition(builder: THREE.NodeBuilder) {
    // Apply this before Three's built-in instance transforms, including its normal correction.
    positionLocal.assign(this.read(0).xyz);
    normalLocal.assign(this.read(1).xyz);
    return super.setupPosition(builder);
  }
}

export class InfectedOutfits {
  private readonly atlas: THREE.DataTexture;
  private readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, FormMaterial>;
  private readonly rows: THREE.InstancedBufferAttribute;
  private readonly mounts = new Map<InfectedStrain, Map<Mount, number[]>>();

  constructor(parent: THREE.Object3D, wounds = true) {
    const forms = buildForms(wounds);
    const geometry = grid();
    const data = new Uint16Array(forms.length * TEXELS * 4);
    const sizes = new Map<InfectedStrain, number>();
    forms.forEach((part, row) => {
      bake(geometry, part, row, data);
      const { strain, mount } = part;
      if (!this.mounts.has(strain)) this.mounts.set(strain, new Map());
      const mounts = this.mounts.get(strain)!;
      if (!mounts.has(mount)) mounts.set(mount, []);
      mounts.get(mount)!.push(row);
      sizes.set(strain, (sizes.get(strain) ?? 0) + 1);
    });
    this.atlas = new THREE.DataTexture(data, TEXELS, forms.length, THREE.RGBAFormat, THREE.HalfFloatType);
    this.atlas.needsUpdate = true;
    const capacity = HORDE_CAP * Math.max(...sizes.values());
    this.rows = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('form', this.rows);
    const mesh = this.mesh = new THREE.InstancedMesh(geometry, new FormMaterial(this.atlas), capacity);
    mesh.count = 0;
    mesh.visible = mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(mesh);
  }

  begin(): void {
    this.mesh.count = 0;
  }

  dress(strain: InfectedStrain, fit: InfectedFit): void {
    const mounts = this.mounts.get(strain);
    if (!mounts) return;
    for (const [key, parts] of mounts) {
      const anchor = fit[key];
      if (!anchor) continue;
      anchor.updateWorldMatrix(true, false);
      for (const row of parts) {
        this.rows.setX(this.mesh.count, row);
        this.mesh.setMatrixAt(this.mesh.count++, anchor.matrixWorld);
      }
    }
  }

  end(): void {
    const mesh = this.mesh;
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) return;
    for (const buffer of [mesh.instanceMatrix, this.rows]) {
      buffer.clearUpdateRanges();
      buffer.addUpdateRange(0, mesh.count * buffer.itemSize);
      buffer.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
    this.atlas.dispose();
  }
}

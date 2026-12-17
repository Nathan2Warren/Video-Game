import * as THREE from 'three/webgpu';
import { Fn, attribute, clamp, dot, exp, float, ivec2, max, mix, normalLocal, positionLocal, pow, smoothstep, step, texture, textureLoad, vec2, vec3, vec4, vertexIndex } from 'three/tsl';
import { tonesOf, type Dye } from '../outfit-dye';
import type { CrowdBatch } from './crowd-format';

function lookup(name: string, data: Uint16Array | Uint8Array | Float32Array, width: number, height: number, linear = false, single = false) {
  const type = data instanceof Uint16Array ? THREE.HalfFloatType : data instanceof Float32Array ? THREE.FloatType : THREE.UnsignedByteType;
  const tex = new THREE.DataTexture(data, width, height, single ? THREE.RedFormat : THREE.RGBAFormat, type);
  tex.name = 'crowd/' + name;
  if (linear) tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Each slot has its own topology. A corner fetch selects the slot's vertex record.
 * Unused corners all index vertex zero and produce degenerate triangles. */
class CrowdMaterial extends THREE.MeshStandardNodeMaterial {
  private readonly state = attribute('crowd', 'vec4');
  private readonly index;
  private readonly read;
  constructor(private matrices: THREE.DataTexture, indices: THREE.DataTexture, records: THREE.DataTexture,
    atlas: THREE.DataTexture, palette: THREE.DataTexture) {
    super({ roughness: 0.85, alphaTest: 0.4 });
    const slot = this.state.y.toInt();
    this.index = textureLoad(indices, ivec2(vertexIndex.toInt(), slot)).x.toInt().mul(4);
    this.read = (column: number) => textureLoad(records, ivec2(this.index.add(column), slot));
    const uv = vec2(this.read(0).w, this.read(1).w).toVarying();
    const texel = texture(atlas, uv.abs());
    // Same sRGB garment dyes, YCbCr skin exclusion and measured colour clusters as outfit-dye.ts.
    const row = this.state.w.toVarying().floor().toInt();
    const swatch = (i: number) => textureLoad(palette, ivec2(i, row));
    const y = dot(texel.rgb, vec3(.299, .587, .114));
    const ycc = vec3(y, texel.b.sub(y).mul(.564), texel.r.sub(y).mul(.713));
    const skin = swatch(3);
    const chroma = ycc.yz.sub(skin.yz).length();
    const ratio = y.div(max(skin.x, .001));
    const bare = clamp(float(1).sub(chroma.sub(.03).div(.04)), 0, 1)
      .mul(clamp(ratio.sub(.25).div(.15), 0, 1)).mul(clamp(float(1.6).sub(ratio).div(.2), 0, 1));
    const cloth = step(uv.x, 0).mul(float(1).sub(bare)).mul(smoothstep(-.035, -.012, this.read(0).y.toVarying().sub(skin.w)));
    const tones = [4, 5, 6, 7].map(swatch);
    const weights = tones.map((tone) => {
      const d = ycc.sub(tone.xyz);
      return exp(dot(d.mul(d), vec3(.35, 1.6, 1.6)).div(-.004)).mul(tone.w);
    });
    const total = weights.reduce<THREE.Node<'float'>>((sum, w) => sum.add(w), float(1e-6));
    let colour: THREE.Node<'vec3'> = texel.rgb;
    for (let i = 0; i < 2; i++) {
      const dye = swatch(i);
      const shade = clamp(y.div(max(tones[i]!.x, .03)), 0, 2.2).mul(.92);
      colour = mix(colour, dye.rgb.mul(shade), cloth.mul(dye.w).mul(weights[i]!).div(total));
    }
    const hair = swatch(2);
    colour = mix(colour, hair.rgb.mul(y.add(.62)), hair.w.mul(step(uv.y, 0)));
    this.colorNode = vec4(pow(max(colour, vec3(0)), vec3(2.2)), texel.a.mul(this.state.w.toVarying().fract().mul(2)));
    this.positionNode = Fn(() => this.animated())();
  }

  private animated() {
    const point = vec4(this.read(0).xyz, 1);
    const normal = this.read(1).xyz;
    const joints = this.read(2).mul(3);
    const weights = this.read(3);
    const y = this.state.x.add(.5).div(this.matrices.image.height);
    const row = (r: number) => {
      const read = (component: 'x' | 'y' | 'z' | 'w') => {
        const x = joints[component].add(r + .5).div(this.matrices.image.width);
        return texture(this.matrices, vec2(x, y)).level(float(0)).mul(weights[component]);
      };
      return read('x').add(read('y')).add(read('z')).add(read('w'));
    };
    const xRow = row(0), yRow = row(1), zRow = row(2);
    // Three has already transformed the zero position by the translation-only
    // instance matrix. positionNode is reused by the shadow pass too.
    const c = this.state.z.cos(), s = this.state.z.sin();
    const turn = (p: THREE.Node<'vec3'>) => vec3(c.mul(p.x).add(s.mul(p.z)), p.y, c.mul(p.z).sub(s.mul(p.x)));
    normalLocal.assign(turn(vec3(dot(xRow.xyz, normal), dot(yRow.xyz, normal), dot(zRow.xyz, normal))).normalize());
    return positionLocal.add(turn(vec3(dot(xRow, point), dot(yRow, point), dot(zRow, point))));
  }
}

export class CrowdMesh {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
  readonly batch: CrowdBatch;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly palette: THREE.DataTexture;
  private readonly colours: Float32Array;
  private readonly joints: Uint16Array;
  private readonly textures: THREE.DataTexture[];
  private readonly transform = new THREE.Matrix4();
  private readonly styles: (Dye | undefined)[] = [];

  constructor(buffer: ArrayBuffer, capacity: number) {
    const length = new DataView(buffer).getUint32(0, true);
    const b = this.batch = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, length))) as CrowdBatch;
    let offset = 4 + length;
    const halves = (count: number) => {
      const view = new Uint16Array(buffer, offset, count);
      offset += count * 2;
      return view;
    };
    const slots = b.looks.length;
    this.joints = halves(b.joints * b.frames * 12);
    const matrices = lookup('joints', this.joints, b.joints * 3, b.frames, true);
    const indices = lookup('corners', halves(slots * b.triangles * 3), b.triangles * 3, slots, false, true);
    const records = lookup('vertices', halves(slots * b.vertices * 16), b.vertices * 4, slots);
    const atlas = lookup('atlas', new Uint8Array(buffer, offset), b.tile * b.columns, b.tile * 1.5 * Math.ceil(slots / b.columns), true);
    this.colours = new Float32Array(capacity * 32);
    this.palette = lookup('dyes', this.colours, 8, capacity);
    this.textures = [matrices, indices, records, atlas, this.palette];
    const g = new THREE.BufferGeometry();
    const vertices = b.triangles * 3;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vertices * 3), 3));
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('crowd', this.state);
    this.mesh = new THREE.InstancedMesh(g, new CrowdMaterial(matrices, indices, records, atlas, this.palette), capacity);
    this.mesh.name = 'Miami pedestrians';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.boundingSphere = new THREE.Sphere();
  }

  /** Transfer the exact last instance pose once, when a person leaves the batch.
   * The atlas holds three rows of jointWorld * inverseBind in Rocketbox bone order.
   * Interpolate just as the shader does, undo the bind and recover local rotations.
   * Keep authored bone lengths and scales, including on scans with extra end bones. */
  pose(model: THREE.Object3D, frame: number): void {
    const skin = model.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh | undefined;
    if (!skin) return;
    const { bones, boneInverses } = skin.skeleton;
    const stride = this.batch.joints * 12;
    const f = Math.floor(frame), t = frame - f;
    const row = new THREE.Matrix4(), local = new THREE.Matrix4();
    const xyz = new THREE.Vector3(), scale = new THREE.Vector3();
    const half = THREE.DataUtils.fromHalfFloat;
    model.updateWorldMatrix(true, true);
    // Parents precede children. Never read a half-updated parent matrix.
    for (let i = 0; i < Math.min(bones.length, this.batch.joints); i++) {
      const bone = bones[i]!, start = f * stride + i * 12;
      for (let j = 0; j < 12; j++) {
        const at = start + j;
        row.elements[(j % 4) * 4 + Math.floor(j / 4)] = THREE.MathUtils.lerp(half(this.joints[at]!), half(this.joints[at + stride]!), t);
      }
      local.copy(boneInverses[i]!).invert();
      // Optimized scans have mesh-local quantization offsets baked into their inverse
      // binds. The atlas was baked from the source skeleton, rooted at Bip01.
      if (i === 0) local.setPosition(0, bone.parent!.position.y, 0);
      local.premultiply(row).premultiply(model.matrixWorld);
      local.premultiply(row.copy(bone.parent!.matrixWorld).invert());
      local.decompose(xyz, bone.quaternion, scale);
      bone.quaternion.normalize();
      if (i === 0) bone.position.copy(xyz);
      bone.updateWorldMatrix(false, false);
    }
  }

  add(slot: number, frame: number, x: number, y: number, z: number, yaw: number, dye: Dye | undefined): void {
    const i = this.mesh.count++;
    this.mesh.setMatrixAt(i, this.transform.makeTranslation(x, y, z));
    // Frame encodes clip + phase. Pack palette row and full opacity in w.
    this.state.setXYZW(i, frame, slot, yaw, i + .5);
    if (this.styles[i] === dye) return;
    this.styles[i] = dye;
    const base = i * 32;
    this.colours.fill(0, base, base + 32);
    const t = tonesOf(this.batch.looks[slot]!.model);
    if (t && dye) {
      [dye.first, dye.second, dye.hair].forEach((hex, j) => {
        if (!hex) return;
        const n = parseInt(hex.slice(1), 16);
        this.colours.set([(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255, 1], base + j * 4);
      });
      this.colours.set([...t.skinYcc, t.ankle], base + 12);
      t.outfit.slice(0, 4).forEach((tone, j) => this.colours.set([...tone, 1], base + 16 + j * 4));
    }
    this.palette.needsUpdate = true;
  }

  finish(camera: THREE.Vector3, range: number): void {
    this.mesh.visible = this.mesh.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.boundingSphere!.set(camera, range + 3);
    this.state.needsUpdate = this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    for (const tex of this.textures) tex.dispose();
  }
}

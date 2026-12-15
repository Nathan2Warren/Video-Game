import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, int, texture, uv, vec3 } from 'three/tsl';
import type { DamageReceiver } from './damage-receiver';
import type { FixedLookup } from './contact-receivers';
import type { CastRay } from './gore';
import type { WetPools } from './wet-pools';
import type { BloodTransfer } from './blood-transfer';
import { PoolPatch, type PoolSite } from './pool-aging';

const tile = 128;
const at = new THREE.Vector3();
const offset = new THREE.Vector3();
const scale = new THREE.Vector3();
const frame = new THREE.Matrix4();

function grain(x: number, y: number) {
  const h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
  return (Math.imul(h ^ (h >>> 13), 1274126177) >>> 0) / 4294967296;
}

/** One RGBA tile per connected set. R/G carry albedo, B the wet specular response and A
 * the union of coverage, so coplanar deposits never accumulate two layers of shine. */
function paint(data: Uint8Array, row: number, p: PoolPatch, x: number, y: number, width: number) {
  const feather = p.sand ? 0.31 : p.asphalt ? 0.087 : 0.215;
  const { wet, residue, opacity } = p.phase;
  // The support scan often covers just the centre in a crowd. No pixel outside
  // the largest verified radius times the largest lobe can be inside this patch.
  const radius = p.phase.spread * Math.max(...p.limits) * p.maxLobe;
  const bound = Math.min(p.extent, radius);
  const minX = Math.max(1, Math.floor((x - bound) / width * tile));
  const minY = Math.max(1, Math.floor((y - bound) / width * tile));
  const maxX = Math.min(tile - 2, Math.ceil((x + bound) / width * tile));
  const maxY = Math.min(tile - 2, Math.ceil((y + bound) / width * tile));
  const dark = (1 - wet) * 0.49 + residue * 0.21;
  const tint = (p.sand ? 0.72 : p.asphalt ? 0.96 : 0.84) * (p.infected ? 0.61 : 1);
  const green = 3 + (p.infected ? 11 : 2) + residue * 6 + (p.damp ? 17 : 0);
  const wetRadius = Math.sqrt(wet) * 0.84;
  for (let j = minY; j <= maxY; j++) {
    const dy = (j + 0.5) / tile * width - y;
    for (let i = minX; i <= maxX; i++) {
      const dx = (i + 0.5) / tile * width - x;
      if (dx * dx + dy * dy > radius * radius) continue;
      const d = p.distance(dx, dy);
      if (d >= 1) continue;
      const grit = grain(i, j);
      const density = Math.min(1, (1 - d) / feather);
      const edge = d ** 3;
      const red = (99 + edge * 70 - (p.asphalt ? 12 : 5) + 18 * grit) * (1 - dark) * tint;
      const wetEdge = Math.max(0, 1 - 6 * Math.abs(d - wetRadius));
      const glint = p.sand ? 0 : wet * (0.49 + 0.48 * wetEdge) * (p.asphalt ? 0.35 + grit * 0.65 : p.damp ? 1 : 0.67);
      const body = p.sand ? 0.57 + grit * 0.21 : p.asphalt ? 0.79 + grit * 0.14 : 0.83 + residue * 0.1;
      const a = Math.round(255 * density * (body - edge * 0.18) * opacity);
      const k = row + (j * tile + i) * 4;
      const prior = data[k + 3]!;
      // A fading or feathered donor transitions smoothly to the colour underneath.
      const weight = prior ? a / (a + prior) : 1;
      data[k] = Math.round(data[k]! * (1 - weight) + red * weight);
      data[k + 1] = Math.round(data[k + 1]! * (1 - weight) + green * weight);
      data[k + 2] = Math.max(data[k + 2]!, Math.round(255 * glint * density));
      data[k + 3] = Math.max(prior, a);
    }
  }
}

function components(patches: PoolPatch[]) {
  const groups: PoolPatch[][] = [];
  for (const patch of patches) {
    const group = [patch];
    for (let i = groups.length - 1; i >= 0; i--) {
      const other = groups[i]!;
      if (other.some(p => p.overlaps(patch))) {
        group.push(...other);
        groups.splice(i, 1);
      }
    }
    groups.push(group);
  }
  return groups;
}

/** Quantize texture refreshes, never expiry, source ownership or pickup. */
function revision(p: PoolPatch) {
  const t = p.phase.t;
  return p.phase.stage + '/' + (p.sand ? Math.floor(Math.min(5, p.age) * 12) + '/' : '') + p.id + '/' + p.revision + '/' + Math.floor(t * (t < 5 ? 24 : t < 30 ? 5 : t < 360 ? 1 : 3));
}

export class PoolAtlas {
  readonly texture: THREE.DataArrayTexture;
  private data: Uint8Array;
  private slots: THREE.InstancedBufferAttribute;
  private previous: string[] = [];
  private active = new Map<number, PoolPatch>();
  private patches: PoolPatch[] = [];
  private cursor = 0;
  private joined = 0;

  constructor(capacity: number, private lookup: FixedLookup, readonly lifetime: number) {
    this.data = new Uint8Array(tile * tile * 4 * capacity);
    // Both renderers upload individual array layers. WebGPU otherwise copies the
    // entire 2D atlas whenever one deposit changes, even with texture update ranges.
    this.texture = new THREE.DataArrayTexture(this.data, tile, tile, capacity);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.slots = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1);
    for (let i = 0; i < capacity; i++) this.slots.setX(i, i);
  }

  bind(material: THREE.MeshStandardNodeMaterial) {
    const index = instancedDynamicBufferAttribute(this.slots, 'float' as const);
    const pixel = texture(this.texture, uv()).depth(int(index));
    material.colorNode = vec3(pixel.r.pow(2.2), pixel.g.mul(0.105), pixel.g.mul(0.081));
    material.roughnessNode = pixel.b.mul(-0.85).add(0.97);
    material.opacityNode = pixel.a;
  }

  begin() { this.patches.length = 0; }

  include(site: PoolSite, id: number, receiver: DamageReceiver, lift: number, age: number, wet: WetPools) {
    let p = this.active.get(id);
    if (!p || p.size !== site.size) {
      this.active.set(id, p = new PoolPatch(id, receiver, site, lift, this.lifetime));
    }
    p.advance(age);
    this.patches.push(p);
    wet.add(p.matrix, 0, age, id, p);
  }

  draw(mesh: THREE.InstancedMesh, lift: number) {
    for (const [id, p] of this.active) if (!this.patches.includes(p)) this.active.delete(id);
    const groups = components(this.patches);
    this.joined = this.patches.length - groups.length;
    mesh.count = groups.length;
    // Three clears the set on upload. Keep pending layers across skipped draws.
    let dirty = false;
    for (const [i, group] of groups.entries()) {
      const key = group.map(revision).join(',');
      if (this.previous[i] === key) continue;
      this.previous[i] = key;
      dirty = true;
      const base = group[0]!;
      const { center, right, along, normal } = base;
      let loX = Infinity, loY = Infinity, hiX = -Infinity, hiY = -Infinity;
      for (const p of group) {
        offset.subVectors(p.center, center);
        const x = offset.dot(right), y = offset.dot(along);
        loX = Math.min(loX, x - p.extent);
        hiX = Math.max(hiX, x + p.extent);
        loY = Math.min(loY, y - p.extent);
        hiY = Math.max(hiY, y + p.extent);
      }
      const width = Math.max(hiX - loX, hiY - loY) * 1.02;
      const x = (loX + hiX) / 2, y = (loY + hiY) / 2;
      at.copy(center).addScaledVector(right, x).addScaledVector(along, y);
      at.y += lift;
      mesh.setMatrixAt(i, frame.makeBasis(right, along, normal).scale(scale.set(width, width, 1)).setPosition(at));
      const row = tile * tile * 4 * i;
      this.data.fill(0, row, row + tile * tile * 4);
      for (const p of group) {
        offset.subVectors(p.center, center);
        paint(this.data, row, p, offset.dot(right) - x + width / 2, offset.dot(along) - y + width / 2, width);
      }
      this.texture.addLayerUpdate(i);
    }
    this.previous.length = groups.length;
    if (dirty) this.texture.needsUpdate = mesh.instanceMatrix.needsUpdate = true;
  }

  /** Lower priority than actual contact. Keep sampling fair with several simultaneous spills. */
  scan(transfer: BloodTransfer, cast: CastRay) {
    let done = 0;
    while (done < this.patches.length) {
      const p = this.patches[this.cursor++ % this.patches.length]!;
      if (p.scanned) { done++; continue; }
      if (!transfer.reserveQuery()) break;
      p.scan(cast, this.lookup);
      done = 0;
    }
  }

  get report() {
    return { joined: this.joined, deposits: this.patches.map(p => ({
      id: p.id, age: p.age, material: p.receiver.material, scanned: p.scanned, infected: p.infected, ...p.phase,
    })) };
  }

  clear() {
    this.patches.length = this.previous.length = this.cursor = this.joined = 0;
    this.active.clear();
    this.texture.clearLayerUpdates();
  }
  dispose() { this.clear(); this.texture.dispose(); }
}

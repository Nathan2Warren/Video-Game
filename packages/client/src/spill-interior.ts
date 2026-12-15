import * as THREE from 'three/webgpu';
import type { Socket, SpillMotion, Volume } from './spill-motion';
import { RIM_SEGMENTS, type Rim } from './wound-surface';

const v = () => new THREE.Vector3();
const tangent = v(), width = v(), depth = v(), p = v(), a = v(), b = v();
const ringCount = 57;
const tau = Math.PI * 2;
const circle = (sides: number) => Array.from({ length: sides }, (_, j) => {
  const u = j / sides * tau;
  return { cos: Math.cos(u), sin: Math.sin(u), u };
});

const closeRing = circle(10);
const distantRing = circle(6);

function upload(attribute: THREE.BufferAttribute, count: number) {
  // Only the live prefix can be drawn. A hidden mesh may miss an upload before its next pose.
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, count);
  attribute.needsUpdate = true;
}

/** Read the deformed centre and two chords of the sewn lip. The bone alone misses fabric motion. */
export function readSocket(rim: Rim, frame: Socket): void {
  rim.updateWorldMatrix(true, false);
  const read = (i: number, target: THREE.Vector3) => rim.getVertexPosition(i, target).applyMatrix4(rim.matrixWorld);
  const { at, right, up, out } = frame;
  read(0, at);
  const ring = (t: number) => RIM_SEGMENTS + Math.round(t * RIM_SEGMENTS);
  read(ring(0), right).sub(read(ring(0.5), a)).normalize();
  read(ring(0.25), up).sub(read(ring(0.75), a)).normalize();
  out.crossVectors(right, up).normalize();
  up.crossVectors(out, right);
  at.addScaledVector(out, 0.008);
}

/** A single reusable world-space surface. Its folds are skinned to the constrained points
 * on the CPU, so a released lobe can share both the draw and the original socket. */
export class Interior {
  // Three's common renderer uploads DynamicDrawUsage on every draw, even for a
  // sleeping assembly. These attributes change only when draw() publishes a pose.
  private positions = new THREE.BufferAttribute(new Float32Array(3900 * 3), 3).setUsage(THREE.StreamDrawUsage);
  private colors = new THREE.BufferAttribute(new Float32Array(3900 * 3), 3);
  private triangles = new THREE.Uint16BufferAttribute(22002, 1);
  private normals = new THREE.BufferAttribute(new Float32Array(this.positions.array.length), 3).setUsage(THREE.StreamDrawUsage);
  private rebuild = true;
  private layout = -1;
  private ring = closeRing;
  private cursor = 0;
  private index = 0;
  private path = Array.from({ length: 2 * ringCount + 1 }, v);
  private curve = new THREE.CatmullRomCurve3([], false, 'catmullrom', 0.48);
  private cross = v();
  private tint = new THREE.Color();
  private frame!: Socket;
  private floor: THREE.Plane | null = null;
  private infected = false;
  private phase = 0;
  readonly mesh: THREE.Mesh;

  constructor(material: THREE.Material) {
    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(this.triangles);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('color', this.colors);
    geometry.setAttribute('normal', this.normals);
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'abdominal folds';
    this.mesh.userData.gore = true;
    this.mesh.frustumCulled = false;
  }

  private vertex(x: number, y: number, z: number, shade: number, row: number, j: number, cols = this.ring.length) {
    const id = this.cursor++;
    p.set(x, y, z);
    if (this.floor) {
      const d = this.floor.distanceToPoint(p);
      if (d < 0.002) p.addScaledVector(this.floor.normal, 0.002 - d);
    }
    this.positions.setXYZ(id, p.x, p.y, p.z);
    if (!this.rebuild) return;
    const pigment = this.infected ? 0.71 + 0.2 * Math.sin(0.34 * id + this.phase) + 0.1 * Math.sin(id * 9) : 1;
    const c = this.tint;
    this.colors.setXYZ(id, c.r * shade * pigment, c.g * shade * pigment, c.b * shade * pigment);
    if (!row || (cols === 2 && !j)) return;
    const last = j ? id - 1 : id + cols - 1;
    const t = this.triangles.array;
    t[this.index++] = last - cols;
    t[this.index++] = id - cols;
    t[this.index++] = id;
    t[this.index++] = last - cols;
    t[this.index++] = id;
    t[this.index++] = last;
  }

  private local(x: number, y: number, z: number, into: THREE.Vector3) {
    const f = this.frame;
    return into.copy(f.at).addScaledVector(f.right, x).addScaledVector(f.up, y).addScaledVector(f.out, z);
  }

  private lobe(x: number, y: number, z: number, rx: number, ry: number, rz: number, color: number, loose?: THREE.Vector3) {
    this.tint.setHex(color);
    const rows = this.ring === closeRing ? 9 : 5;
    for (let i = 0; i <= rows; i++) {
      const t = i / rows * Math.PI;
      const h = Math.cos(t), sinT = Math.sin(t);
      for (let j = 0; j < this.ring.length; j++) {
        const { cos, sin, u } = this.ring[j]!;
        const wrinkle = Math.sin(3 * u + t);
        const w = sinT * (1 + 0.12 * h + 0.07 * wrinkle);
        const dx = rx * cos * w;
        const dy = ry * h + dx * 0.23;
        const dz = rz * sin * w;
        if (loose) a.set(dx, dz, dy).add(loose);
        else this.local(x + dx, y + dy, z + dz, a);
        this.vertex(a.x, a.y, a.z, 0.64 + 0.29 * sinT + 0.08 * wrinkle, i, j);
      }
    }
  }

  private tube(count: number, radius: number, seed: number) {
    this.tint.setHex(this.infected ? 0x894136 : 0xad4644);
    width.copy(this.frame.right);
    for (let i = 0; i < count; i++) {
      const c = this.path[i]!;
      tangent.subVectors(this.path[Math.min(count - 1, i + 1)]!, this.path[Math.max(0, i - 1)]!).normalize();
      if (Math.abs(tangent.dot(width)) > 0.98) width.copy(this.frame.up);
      depth.crossVectors(tangent, width).normalize();
      width.crossVectors(depth, tangent).normalize();
      const r = radius * (0.95 + 0.15 * Math.sin(i * 0.32 + seed) + 0.049 * Math.sin(i * 1.7));
      const base = this.rebuild ? 0.72 + 0.16 * Math.cos(i * 1.52) : 0;
      for (let j = 0; j < this.ring.length; j++) {
        const { cos, sin, u } = this.ring[j]!;
        a.copy(c).addScaledVector(width, cos * r).addScaledVector(depth, sin * r);
        const shade = this.rebuild ? base + 0.13 * Math.sin(u * 3 + i * 0.14) : 0;
        this.vertex(a.x, a.y, a.z, shade, i, j);
      }
    }
  }

  private loop(chain: THREE.Vector3[], side: number, body: Volume[]) {
    // Further out the tube is only a few pixels across. Keep the same chain,
    // endpoints, turn and body constraints, sampling fewer intermediate rings.
    const N = this.ring === closeRing ? ringCount : 24;
    const { right, up, out } = this.frame;
    // While upright, some of the tissue is still folded against the opening. As
    // the torso rolls the remaining length pays out along the simulated chain.
    const upright = 1 - THREE.MathUtils.smoothstep(Math.abs(out.y), 0.08, 0.72);
    const reach = 1 - upright * (side > 0 ? 0.46 : 0.29);
    const phase = this.phase + side * 2.4 + (this.infected ? 1.75 : 0);
    const curve = this.curve;
    curve.points = chain;
    const cross = this.cross;
    cross.copy(right);
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      // Turn the tube smoothly around the bottom rather than pinching its end shut.
      const angle = Math.max(0, (t - 0.9) * 5 * Math.PI);
      const u = Math.min(1, t / 0.9) * reach;
      curve.getPoint(u, b);
      curve.getPoint(Math.min(1, u + 0.01), tangent);
      curve.getPoint(Math.max(0, u - 0.01), a);
      tangent.sub(a).normalize();
      cross.projectOnPlane(tangent);
      if (cross.lengthSq() < 0.01) cross.copy(up).projectOnPlane(tangent);
      cross.normalize();
      depth.crossVectors(tangent, cross);
      const roll = Math.sin(u * 10 + phase) * 0.85;
      width.copy(cross).multiplyScalar(Math.cos(roll)).addScaledVector(depth, Math.sin(roll));
      const wave = Math.sin(Math.PI * u) * (0.023 + 0.018 * upright);
      b.addScaledVector(depth, wave * Math.sin(u * 23 + phase))
        .addScaledVector(cross, wave * Math.cos(u * 21 + phase))
        .addScaledVector(tangent, 0.021 * Math.sin(angle));
      const r = (0.019 + 0.007 * Math.sin(u * 12 + phase)) * Math.cos(angle);
      this.path[i]!.copy(b).addScaledVector(width, r);
      this.path[2 * N - i]!.copy(b).addScaledVector(width, -r);
    }
    // The spline and its lateral folds can cut across a hip even when the six
    // control points clear it. Project both return paths before sweeping the tube.
    for (let i = 1; i < 2 * N; i++) {
      const pt = this.path[i]!;
      const blend = Math.min(1, Math.min(i, 2 * N - i) / (N === ringCount ? 7 : 3));
      for (const shape of body) {
        shape.axis.closestPointToPoint(pt, true, a);
        const d = b.subVectors(pt, a).length();
        const limit = shape.radius + 0.024;
        if (d < limit && d > 0.0001) pt.addScaledVector(b, blend * (limit - d) / d);
      }
    }
    this.tube(2 * N + 1, side < 0 ? 0.014 : 0.012, this.phase + side);
    this.tint.setHex(this.infected ? 0x56322d : 0x963e3e);
    for (let i = 0; i < N * (this.infected ? 0.76 : 0.52); i++) {
      for (let j = 0; j < 2; j++) {
        const pt = this.path[j ? i : 2 * N - i]!;
        this.vertex(pt.x, pt.y, pt.z, 0.56 + 0.25 * Math.sin(i * 2.7), i, j, 2);
      }
    }
  }

  /** Same area-weighted normals as Three, using the packed live prefix. Unused
   * triangles from a previous, longer pose must never affect a smaller one. */
  private updateNormals() {
    const vertices = this.positions.array;
    const faces = this.triangles.array;
    const n = this.normals.array;
    const end = this.cursor * 3;
    n.fill(0, 0, end);
    for (let i = 0; i < this.index; i += 3) {
      const a = faces[i]! * 3, b = faces[i + 1]! * 3, c = faces[i + 2]! * 3;
      const ux = vertices[c]! - vertices[b]!, uy = vertices[c + 1]! - vertices[b + 1]!, uz = vertices[c + 2]! - vertices[b + 2]!;
      const vx = vertices[a]! - vertices[b]!, vy = vertices[a + 1]! - vertices[b + 1]!, vz = vertices[a + 2]! - vertices[b + 2]!;
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      // Reuse the offsets above, in triangle order, to preserve Float32 rounding.
      n[a] = n[a]! + x;
      n[a + 1] = n[a + 1]! + y;
      n[a + 2] = n[a + 2]! + z;
      n[b] = n[b]! + x;
      n[b + 1] = n[b + 1]! + y;
      n[b + 2] = n[b + 2]! + z;
      n[c] = n[c]! + x;
      n[c + 1] = n[c + 1]! + y;
      n[c + 2] = n[c + 2]! + z;
    }
    for (let j = 0; j < end; j += 3) {
      const x = n[j]!, y = n[j + 1]!, z = n[j + 2]!;
      const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
      n[j] = x * scale;
      n[j + 1] = y * scale;
      n[j + 2] = z * scale;
    }
    upload(this.normals, end);
  }

  draw(frame: Socket, infected: boolean, seed: number, floor: THREE.Plane | null, motion: SpillMotion | undefined,
    body: Volume[], released: boolean, loose?: THREE.Vector3, distant = false): void {
    this.frame = frame;
    this.floor = floor;
    // A pool slot can be reused for a different subdivision level, palette or pose.
    const ring = distant ? distantRing : closeRing;
    const chains = motion && !motion.compact ? motion.chains.length : 0;
    const layout = chains * 2 + Number(!released || !!loose);
    this.rebuild = this.ring !== ring || this.layout !== layout || this.infected !== infected || this.phase !== seed % 31;
    this.ring = ring;
    this.layout = layout;
    this.infected = infected;
    this.phase = seed % 31;
    this.cursor = 0;
    if (this.rebuild) this.index = 0;
    // Curved stomach, two uneven hepatic lobes and a short folded bundle at the mouth.
    this.lobe(0.021, 0.006, 0.002, 0.026, 0.022, 0.017, infected ? 0x895443 : 0xc77368);
    this.lobe(-0.025, 0.013, 0.002, 0.034, 0.016, 0.016, infected ? 0x502923 : 0x73232b);
    if (!released || loose) this.lobe(-0.012, -0.003, 0.02, 0.026, 0.017, 0.014, infected ? 0x572923 : 0x812632, loose);
    const folds = distant ? 20 : 40;
    for (let i = 0; i <= folds; i++) {
      const t = i / folds;
      this.local(Math.sin(t * 15) * 0.034, -0.024 + t * 0.033, 0.012 + 0.007 * Math.cos(t * 15 + this.phase), this.path[i]!);
    }
    this.tube(folds + 1, 0.009, this.phase);
    if (motion && !motion.compact) {
      for (let i = 0; i <= folds + 1; i++) {
        const t = i / (folds + 1);
        this.local(0.05 * Math.sin(t * 14), 0.013 * Math.cos(t * 14) - t * 0.071,
          0.025 + 0.021 * Math.sin(t * 15 + this.phase), this.path[i]!);
      }
      this.tube(folds + 2, 0.013, this.phase);
      for (const [i, chain] of motion.chains.entries()) this.loop(chain, i ? 1 : -1, body);
    }
    if (this.rebuild) {
      upload(this.triangles, this.index);
      upload(this.colors, this.cursor * 3);
      this.mesh.geometry.setDrawRange(0, this.index);
    }
    upload(this.positions, this.cursor * 3);
    this.updateNormals();
  }
}

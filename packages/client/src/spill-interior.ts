import * as THREE from 'three/webgpu';
import type { Socket, SpillMotion, Volume } from './spill-motion';
import { RIM_SEGMENTS, type Rim } from './wound-surface';

const v = () => new THREE.Vector3();
const tangent = v(), width = v(), depth = v(), p = v(), a = v(), b = v();
const sides = 10;
const ringCount = 57;
const tau = Math.PI * 2;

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
  private positions = new THREE.BufferAttribute(new Float32Array(3900 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private colors = new THREE.BufferAttribute(new Float32Array(3900 * 3), 3);
  private triangles = new THREE.Uint16BufferAttribute(new Uint16Array(22002), 1).setUsage(THREE.DynamicDrawUsage);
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
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'abdominal folds';
    this.mesh.userData.gore = true;
    this.mesh.frustumCulled = false;
  }

  private vertex(x: number, y: number, z: number, shade: number, row: number, j: number, cols = sides) {
    const id = this.cursor++;
    const pigment = this.infected ? 0.71 + 0.2 * Math.sin(0.34 * id + this.phase) + 0.1 * Math.sin(id * 9) : 1;
    const c = this.tint;
    this.colors.setXYZ(id, c.r * shade * pigment, c.g * shade * pigment, c.b * shade * pigment);
    p.set(x, y, z);
    if (this.floor) {
      const d = this.floor.distanceToPoint(p);
      if (d < 0.002) p.addScaledVector(this.floor.normal, 0.002 - d);
    }
    this.positions.setXYZ(id, p.x, p.y, p.z);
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
    for (let i = 0; i <= 9; i++) {
      const t = i / 9 * Math.PI;
      for (let j = 0; j < sides; j++) {
        const u = j / sides * tau;
        const h = Math.cos(t);
        const w = Math.sin(t) * (1 + 0.12 * h + 0.07 * Math.sin(3 * u + t));
        const dx = rx * Math.cos(u) * w;
        const dy = ry * h + dx * 0.23;
        const dz = rz * Math.sin(u) * w;
        if (loose) a.set(dx, dz, dy).add(loose);
        else this.local(x + dx, y + dy, z + dz, a);
        this.vertex(a.x, a.y, a.z, 0.64 + 0.29 * Math.sin(t) + 0.08 * Math.sin(3 * u + t), i, j);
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
      for (let j = 0; j < sides; j++) {
        const u = j / sides * tau;
        a.copy(c).addScaledVector(width, Math.cos(u) * r).addScaledVector(depth, Math.sin(u) * r);
        this.vertex(a.x, a.y, a.z, 0.72 + 0.16 * Math.cos(i * 1.52) + 0.13 * Math.sin(u * 3 + i * 0.14), i, j);
      }
    }
  }

  private loop(chain: THREE.Vector3[], side: number, body: Volume[]) {
    const N = ringCount;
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
      const blend = Math.min(1, Math.min(i, 2 * N - i) / 7);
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

  draw(frame: Socket, infected: boolean, seed: number, floor: THREE.Plane | null, motion: SpillMotion | undefined,
    body: Volume[], released: boolean, loose?: THREE.Vector3): void {
    this.frame = frame;
    this.floor = floor;
    this.infected = infected;
    this.phase = seed % 31;
    this.cursor = this.index = 0;
    // Curved stomach, two uneven hepatic lobes and a short folded bundle at the mouth.
    this.lobe(0.021, 0.006, 0.002, 0.026, 0.022, 0.017, infected ? 0x895443 : 0xc77368);
    this.lobe(-0.025, 0.013, 0.002, 0.034, 0.016, 0.016, infected ? 0x502923 : 0x73232b);
    if (!released || loose) this.lobe(-0.012, -0.003, 0.02, 0.026, 0.017, 0.014, infected ? 0x572923 : 0x812632, loose);
    for (let i = 0; i <= 40; i++) {
      const t = i / 40;
      this.local(Math.sin(t * 15) * 0.034, -0.024 + t * 0.033, 0.012 + 0.007 * Math.cos(t * 15 + this.phase), this.path[i]!);
    }
    this.tube(41, 0.009, this.phase);
    if (motion && !motion.compact) {
      for (let i = 0; i <= 41; i++) {
        const t = i / 41;
        this.local(0.05 * Math.sin(t * 14), 0.013 * Math.cos(t * 14) - t * 0.071,
          0.025 + 0.021 * Math.sin(t * 15 + this.phase), this.path[i]!);
      }
      this.tube(42, 0.013, this.phase);
      for (const [i, chain] of motion.chains.entries()) this.loop(chain, i ? 1 : -1, body);
    }
    const g = this.mesh.geometry;
    const index = this.triangles;
    // computeVertexNormals scans the index buffer, including any previous, longer pose.
    index.array.fill(0, this.index);
    index.needsUpdate = this.colors.needsUpdate = this.positions.needsUpdate = true;
    g.setDrawRange(0, this.index);
    g.computeVertexNormals();
  }
}

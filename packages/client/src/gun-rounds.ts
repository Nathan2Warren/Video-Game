import * as THREE from 'three/webgpu';

const MAX = 64;
/** Speed a drawn round flies at (m/s): slower than a real 30 mm so the eye can follow it down the range. */
const SPEED = 650;
/** Length of the luminous trail in metres. */
const LENGTH = 20;
/** A little more persistence for the jet, which chases its own streaks at up to 125 m/s. */
const JET_LENGTH = 32;

/**
 * Where a round's streak is along its path `age` seconds after it left: the head flies at SPEED and stops where the
 * round lands, the tail follows one streak length behind it and keeps going until it reaches the landing point too, so the streak
 * shrinks into the impact and is gone. `done` once the tail is there. Pure, for tests.
 */
export function roundSpan(age: number, dist: number, jet = false): { head: number; tail: number; done: boolean } {
  const length = jet ? JET_LENGTH : LENGTH;
  const flown = Math.max(0, age) * SPEED;
  const head = Math.min(dist, flown);
  const tail = Math.min(dist, Math.max(0, flown - length));
  return { head, tail, done: age >= 0 && flown - length >= dist };
}

const sight = new THREE.Vector3();
const side = new THREE.Vector3();
const along = new THREE.Vector3();
const center = new THREE.Vector3();

/** Place a streak with its hot tip at the round's head. Looking down the barrel, the trail foreshortens
 * to a small glow instead of becoming an edge-on plane. Never stretch the tail back through the eye. */
export function roundMatrix(out: THREE.Matrix4, eye: THREE.Vector3, from: THREE.Vector3, dir: THREE.Vector3, head: number, tail: number): THREE.Matrix4 {
  center.copy(from).addScaledVector(dir, head);
  sight.subVectors(eye, center);
  const distance = sight.length();
  if (distance < 0.01) return out.makeScale(0, 0, 0);
  sight.divideScalar(distance);
  const toward = sight.dot(dir);
  side.crossVectors(dir, sight);
  const sin = side.length();
  // A close cockpit can be just ahead of the muzzle. Leave a quarter of the eye-to-tip depth clear.
  const length = Math.min(head - tail, distance * 0.76 / Math.max(0.01, -toward));
  if (sin < 1e-5) {
    side.set(0, 1, 0);
    if (Math.abs(sight.y) > 0.9) side.set(1, 0, 0);
    side.cross(sight);
  }
  side.normalize();
  // Keep the core fine even as it leaves the muzzle. The cap lets distant rounds dwindle into the target.
  const width = Math.min(2.2, distance * 0.024, 0.14 + distance * 0.012) * Math.min(1, (head - tail) / 3);
  // If the trail projects shorter than its glow, extend only the tail in the view plane.
  const extra = Math.max(0, 1.6 * width - sin * length);
  along.crossVectors(sight, side).multiplyScalar(extra).addScaledVector(dir, length);
  center.addScaledVector(along, -0.5);
  return out.makeBasis(side.multiplyScalar(width), along, sight).setPosition(center);
}

interface Round {
  from: THREE.Vector3;
  dir: THREE.Vector3;
  dist: number;
  /** Seconds since it left (negative while it waits its turn in the burst). */
  age: number;
  live: boolean;
  impact: boolean;
  jet: boolean;
}

/** Aircraft gun tracers: glowing streaks that fly from the muzzle to where the round lands, in one instanced draw. */
export class GunRounds {
  readonly mesh: THREE.InstancedMesh;
  /** Called once when a round reaches a surface. A full-range miss retires silently. */
  onLand?: (x: number, y: number, z: number, dx: number, dy: number, dz: number) => void;
  private rounds: Round[] = [];
  private next = 0;
  private texture: THREE.CanvasTexture;
  private material: THREE.MeshBasicNodeMaterial;
  private m = new THREE.Matrix4();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 48;
    canvas.height = 128;
    const g = canvas.getContext('2d')!;
    // A hot filament in a softer amber envelope. Give the rim its own colour so it reads against a bright sky.
    const pixels = g.createImageData(canvas.width, canvas.height);
    for (let y = 0; y < canvas.height; y++) {
      const t = y / canvas.height;
      const fade = Math.min(1, t * 20) * (1 - t);
      for (let x = 0; x < canvas.width; x++) {
        const u = (2 * (x + 0.5) / canvas.width - 1) / (1 - 0.7 * t);
        const core = Math.exp(-10 * u * u);
        const glow = Math.exp(-4 * u * u);
        const hot = Math.exp(-32 * u * u) * (1 - t);
        const i = 4 * (y * canvas.width + x);
        pixels.data[i] = 255;
        pixels.data[i + 1] = 83 + hot * 270;
        pixels.data[i + 2] = 12 + hot * hot * 330;
        pixels.data[i + 3] = 255 * fade * (0.82 * glow + 1.28 * core);
      }
    }
    g.putImageData(pixels, 0, 0);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.MeshBasicNodeMaterial({ map: this.texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false });
    this.material.color.setRGB(2.4, 1.35, 1);
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.material, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'gun-rounds';
    this.mesh.renderOrder = 6;
    for (let i = 0; i < MAX; i++) {
      this.mesh.setMatrixAt(i, this.zero);
      this.rounds.push({ from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, age: 0, live: false, impact: false, jet: false });
    }
  }

  /** A round from `from` to `to`, leaving `delay` seconds from now. Full-range misses skip the impact. */
  add(from: readonly number[], to: readonly number[], delay = 0, { jet = false, impact = true } = {}): void {
    const i = this.next;
    const r = this.rounds[i]!;
    this.next = (this.next + 1) % MAX;
    r.from.set(from[0]!, from[1]!, from[2]!);
    r.dir.set(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!);
    r.dist = r.dir.length();
    // Too short to draw (or not a number): nothing flies. The slot's old round, if any, is over too.
    if (!(r.dist >= 0.5) || !Number.isFinite(r.dist)) {
      r.live = false;
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.instanceMatrix.needsUpdate = true;
      return;
    }
    r.dir.divideScalar(r.dist);
    r.age = -delay;
    r.live = true;
    r.impact = impact;
    r.jet = jet;
  }

  get active(): number {
    let n = 0;
    for (const r of this.rounds) if (r.live) n++;
    return n;
  }

  update(dt: number, camera: THREE.Camera): void {
    for (let i = 0; i < MAX; i++) {
      const r = this.rounds[i]!;
      if (!r.live) continue;
      r.age += dt;
      const { head, tail, done } = roundSpan(r.age, r.dist, r.jet);
      if (r.impact && r.age >= 0 && head >= r.dist) {
        r.impact = false;
        this.onLand?.(r.from.x + r.dir.x * r.dist, r.from.y + r.dir.y * r.dist, r.from.z + r.dir.z * r.dist, r.dir.x, r.dir.y, r.dir.z);
      }
      // Still waiting its turn in the burst, or all of it has reached where it landed: nothing to draw.
      if (r.age < 0 || done) {
        if (done) r.live = false;
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      roundMatrix(this.m, camera.position, r.from, r.dir, head, tail);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.mesh.dispose();
  }
}

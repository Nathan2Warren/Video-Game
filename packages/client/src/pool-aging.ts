import * as THREE from 'three/webgpu';
import type { DamageReceiver } from './damage-receiver';
import type { GorePolicy, CastRay } from './gore';
import type { FixedLookup } from './contact-receivers';

export function poolLifetime({ tier, setting }: Pick<GorePolicy, 'tier' | 'setting'>) {
  if (tier === 'low') return 20;
  const extreme = setting === 'extreme';
  return tier === 'medium' ? (extreme ? 180 : 60) : (extreme ? 420 : 120);
}

const clamp = (t: number) => Math.min(1, Math.max(0, t));

/** Seconds in the reference timeline. Sand's absorption is deliberately in real seconds. */
export function poolPhase(age: number, lifetime: number, receiver: DamageReceiver) {
  // Stabilize fractional boundaries (e.g. 120 / 420 of a 20 s clock) across seeks.
  const t = Math.max(0, Math.round(age * 420 / lifetime * 1e9) / 1e9);
  const sand = receiver.material === 'sand';
  const absorption = sand ? clamp(age / 5) : 0;
  const spread = t < 5 ? 0.13 + 0.62 * (1 - (1 - t / 5) ** 2) : 0.75 + 0.25 * clamp((t - 5) / 25);
  const wet = (1 - clamp((t - 30) / 90)) * (1 - absorption);
  const residue = clamp((t - 120) / 180);
  const opacity = 1 - clamp((t - 360) / 60);
  const stage = t < 5 ? 'Fresh' : t < 30 ? 'Spreading' : t < 120 ? 'Darkening' :
    t < 300 ? 'Matte' : t < 360 ? 'Dry' : t < 420 ? 'Fading' : 'Gone';
  return { t, spread, wet, residue, opacity, stage, pickup: wet > 0 && age < lifetime * 120 / 420 && (!sand || age < 5) };
}

export interface PoolSite {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
  size: number;
  reach?: number;
  spin: number;
  infected?: boolean;
}

const sectors = 16;
const tau = Math.PI * 2;
const point = new THREE.Vector3();
const stepCount = 4;
const ray = new THREE.Vector3();

/** A deposit owns one fixed support plane. Its perimeter is tested from inside out. Partial
 * scans can only expose an already verified radius, never the unchecked far edge. */
export class PoolPatch {
  readonly normal = new THREE.Vector3();
  readonly center = new THREE.Vector3();
  readonly right = new THREE.Vector3();
  readonly along = new THREE.Vector3();
  readonly matrix = new THREE.Matrix4();
  readonly limits = new Float32Array(sectors);
  readonly shape = new Float32Array(256);
  readonly maxLobe: number;
  readonly size: number;
  readonly infected: boolean;
  readonly extent: number;
  readonly radius: number;
  readonly sand: boolean;
  readonly asphalt: boolean;
  readonly damp: boolean;
  private next = 0;
  private staged = 0;
  private readonly safe: number;
  private readonly target = new Float32Array(sectors);
  private readonly pending = new Float32Array(sectors);
  private readonly slope = new THREE.Vector3();
  phase: ReturnType<typeof poolPhase>;
  revision = 0;
  age = 0;

  constructor(readonly id: number, readonly receiver: DamageReceiver, site: PoolSite, lift: number, readonly lifetime: number) {
    this.size = site.size;
    this.infected = !!site.infected;
    this.center.set(site.x, site.y - lift, site.z);
    this.normal.set(site.nx, site.ny, site.nz).normalize();
    this.right.set(1, 0, 0).projectOnPlane(this.normal).normalize();
    this.along.crossVectors(this.normal, this.right);
    this.sand = receiver.material === 'sand';
    this.asphalt = receiver.material === 'asphalt';
    this.damp = !!receiver.wet && !this.sand;
    this.radius = site.size * (this.sand ? 0.52 : this.asphalt ? 0.545 : 0.6);
    this.extent = Math.min((site.reach ?? 2 * site.size) * 0.42, this.radius * 1.25);
    this.safe = Math.min(this.extent, 0.055);
    this.limits.fill(this.safe);
    this.pending.fill(this.safe);
    this.slope.set(0, -1, 0).projectOnPlane(this.normal);
    const grade = Math.min(1, this.slope.length() * (this.damp ? 12 : 5));
    this.slope.normalize();
    for (let i = 0; i < sectors; i++) {
      const downhill = Math.max(0, this.direction(i).dot(this.slope));
      const flow = grade * downhill * (this.damp ? 0.25 : 0.14);
      this.target[i] = Math.min(this.extent, this.radius * (1 + flow));
    }
    // Polar harmonics stay fixed as a deposit grows. Replaying a seeded deposit preserves its outline.
    const seed = site.spin;
    for (let i = 0; i < this.shape.length; i++) {
      const a = i * tau / this.shape.length;
      const ripple = 0.051 * Math.cos(5 * a + seed) + 0.045 * Math.sin(9 * a - seed) + 0.028 * Math.cos(17 * a + seed);
      this.shape[i] = 0.86 + ripple * (this.infected ? 1.1 : 0.85) + (this.asphalt ? 0.032 : 0.011) * Math.sin(41 * a + seed);
    }
    this.maxLobe = Math.max(...this.shape);
    this.phase = poolPhase(0, lifetime, receiver);
    this.matrix.makeBasis(this.right, this.along, this.normal).scale(point.set(this.extent * 2, this.extent * 2, 1)).setPosition(this.center);
  }

  private direction(i: number) {
    const a = i * tau / sectors;
    return ray.copy(this.right).multiplyScalar(Math.cos(a)).addScaledVector(this.along, Math.sin(a));
  }

  get scanned() { return this.next === sectors * stepCount; }

  scan(cast: CastRay, lookup: FixedLookup) {
    if (this.scanned) return;
    const i = this.next % sectors;
    const step = 1 + Math.floor(this.next++ / sectors);
    if (this.target[i]! <= this.pending[i]!) return;
    const distance = this.target[i]! * step / stepCount;
    point.copy(this.center).addScaledVector(this.direction(i), distance);
    const hit = cast(point.x, point.y + 0.12, point.z, 0, -1, 0, 0.24);
    if (!hit || Math.abs(hit.t - 0.12) > 0.04 || hit.ny < 0.65 || lookup(point) !== this.receiver) {
      this.target[i] = this.pending[i]!;
    } else {
      this.pending[i] = Math.max(distance, this.safe);
    }
    this.staged++;
  }

  advance(age: number) {
    this.age = age;
    this.phase = poolPhase(age, this.lifetime, this.receiver);
    // Publish support changes at the next draw so post-draw probes see the same edge.
    if (this.staged) this.limits.set(this.pending);
    this.revision += this.staged;
    this.staged = 0;
  }

  /** Signed distance in fractions of local radius. Both the atlas and the wet index use this outline. */
  distance(x: number, y: number) {
    const angle = Math.atan2(y, x) / tau + 1;
    const u = angle * sectors;
    const a = Math.floor(u);
    const s = u - a;
    const left = this.limits[a % sectors]!;
    const right = this.limits[(a + 1) % sectors]!;
    const limit = left + (right - left) * s;
    const lobe = this.shape[Math.floor(angle * 256) % 256]!;
    return Math.sqrt(x * x + y * y) / (this.phase.spread * limit * lobe);
  }

  pickup(u: number, v: number) {
    if (!this.phase.pickup) return 0;
    const d = this.distance(u * 2 * this.extent, v * 2 * this.extent);
    return clamp((0.99 - d) * 18) * clamp((1 - d / Math.sqrt(this.phase.wet)) * 9);
  }

  overlaps(other: PoolPatch) {
    if (this.receiver !== other.receiver || this.normal.dot(other.normal) < 0.995) return false;
    const offset = point.subVectors(other.center, this.center);
    if (Math.abs(offset.dot(this.normal)) >= 0.04 * this.normal.y ||
        Math.abs(offset.dot(other.normal)) >= 0.04 * other.normal.y) return false;
    const dist = offset.length();
    if (dist < 1e-6) return true;
    if (dist > this.extent + other.extent) return false;
    const a = this.distance(offset.dot(this.right), offset.dot(this.along));
    const b = other.distance(-offset.dot(other.right), -offset.dot(other.along));
    return 1 / a + 1 / b >= 1;
  }
}

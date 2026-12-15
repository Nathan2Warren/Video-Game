import { landShape, type VehicleState } from '@game/shared';
import * as THREE from 'three/webgpu';
import { float, positionView, smoothstep, uv } from 'three/tsl';
import { hash, type Strike, type StormClock } from './storm-clock';

type RoofHeight = (x: number, z: number, top: number) => number;
const SIDE = 24;
const TILE = 1.25;
const SPAN = 18;

/** Sliding direct-mapped cache. Unknown cells stay dry until sampled.
 * A rebuild or demolition drops the cache immediately. Limit physics work
 * even during a teleport, and share probes between neighbouring drops. */
export class RainCover {
  private keys = new Float64Array(SIDE * SIDE).fill(NaN);
  private heights = new Float32Array(SIDE * SIDE);
  private budget = 0;
  private damage = -1;
  private top = 0;
  private cursor = 0;

  constructor(private height: RoofHeight) {}

  begin(cameraY: number, damage: number): void {
    const top = Math.floor(cameraY / 8) * 8 + 80;
    if (this.top !== top || this.damage !== damage) this.invalidate();
    this.top = top;
    this.damage = damage;
    this.budget = 6;
    // Revisit stale geometry incrementally, including moving cover.
    this.keys[this.cursor++ % this.keys.length] = NaN;
  }

  invalidate(): void {
    this.keys.fill(NaN);
  }

  at(x: number, z: number): number {
    const a = Math.floor(x / TILE), b = Math.floor(z / TILE);
    const slot = ((a % SIDE + SIDE) % SIDE) + SIDE * ((b % SIDE + SIDE) % SIDE);
    const key = a * 1048576 + b;
    if (this.keys[slot] !== key) {
      if (!this.budget) return Infinity;
      this.budget--;
      this.heights[slot] = this.height((a + 0.5) * TILE, (b + 0.5) * TILE, this.top);
      this.keys[slot] = key;
    }
    return this.heights[slot]!;
  }
}

const wrap = (n: number, size: number) => n - Math.floor(n / size) * size;

/** Camera-local volume with world-anchored drops. No depth copy, shadows or per-drop objects. */
export class HarborRain {
  readonly cover: RainCover;
  readonly drops: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicNodeMaterial>;
  private matrix = new THREE.Matrix4();
  private seeds: Float32Array;
  private cap = 1;
  private smoothed = 0.02;
  private texture: THREE.CanvasTexture;
  private bolt: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private seed: number | undefined;
  private draft = 0;

  constructor(scene: THREE.Scene, private limit: number, roof: RoofHeight) {
    this.cover = new RainCover(roof);
    this.seeds = Float32Array.from({ length: limit * 4 }, (_, i) => hash(i + 73));
    const m = new THREE.MeshBasicNodeMaterial({ color: 0xbcd6ed, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    m.name = 'harbor-rain';
    m.forceSinglePass = true;
    this.drops = new THREE.InstancedMesh(new THREE.PlaneGeometry(), m, limit);
    const depth = positionView.z.negate();
    const edge = positionView.xy.length().div(depth.max(0.1));
    const opacity = smoothstep(0.8, 2.1, depth).mul(float(1).sub(smoothstep(5, 10, depth)));
    m.opacityNode = opacity.mul(smoothstep(0.02, 0.18, edge).mul(0.22).add(0.11)).mul(uv().y.mul(0.75).add(0.25));
    this.drops.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.drops.frustumCulled = this.drops.visible = false;
    this.drops.count = 0;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 384;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.generateMipmaps = false;
    this.texture.minFilter = THREE.LinearFilter;
    this.bolt = new THREE.Mesh(new THREE.PlaneGeometry(100, 90),
      new THREE.MeshBasicMaterial({ map: this.texture, transparent: true, blending: THREE.AdditiveBlending,
        depthWrite: false, fog: false, toneMapped: false }));
    this.bolt.name = 'harbor-fork';
    this.bolt.visible = false;
    scene.add(this.drops, this.bolt);
  }

  update(clock: StormClock, camera: THREE.Camera, seconds: number, dt: number, damage: number, submerged: boolean, reduced: boolean, cabin?: VehicleState): void {
    const p = camera.position;
    this.bolt.visible = !submerged && !reduced && clock.flash > 0 && !!clock.bolt;
    if (this.bolt.visible && clock.bolt) this.strike(clock.bolt, p, clock.flash);
    this.drops.visible = !submerged && clock.rain > 0.002;
    this.drops.count = 0;
    if (!this.drops.visible) return;
    this.cover.begin(p.y, damage);
    this.smoothed += (Math.min(dt, 0.1) - this.smoothed) * 0.05;
    if (this.smoothed > 0.035) this.cap = Math.max(0.35, this.cap - dt * 0.35);
    else if (this.smoothed < 0.027) this.cap = Math.min(1, this.cap + dt * 0.12);
    this.draft += clock.wind * dt * 5.5;
    const count = Math.floor(this.limit * this.cap * clock.rain);
    const right = camera.matrixWorld.elements;
    // The player's cabin moves between cache refreshes. Keep it dry even in first person.
    const shape = cabin && landShape(cabin);
    const cos = Math.cos(cabin?.yaw ?? 0), sin = Math.sin(cabin?.yaw ?? 0);
    let n = 0;
    for (let i = 0; i < count; i++) {
      const j = i * 4;
      const variation = this.seeds[j + 3]!;
      const x = p.x + wrap(this.seeds[j]! * SPAN - p.x + this.draft, SPAN) - SPAN / 2;
      const z = p.z + wrap(this.seeds[j + 1]! * SPAN - p.z + this.draft * 0.23, SPAN) - SPAN / 2;
      const y = p.y + wrap(this.seeds[j + 2]! * 10 - p.y - seconds * (10 + 4 * variation), 10) - 5;
      const len = 0.21 + variation * 0.19 + clock.wind * 0.16;
      if (y - len * 0.5 <= this.cover.at(x, z)) continue;
      if (cabin && shape && y - len * 0.5 < cabin.y + 2 * shape.halfHeight) {
        const dx = x - cabin.x, dz = z - cabin.z;
        if (Math.abs(dx * cos - dz * sin) <= shape.halfWidth && Math.abs(dx * sin + dz * cos) <= shape.halfLength) continue;
      }
      const width = 0.008 + variation * 0.006;
      const slant = -len * clock.wind * 0.44;
      this.matrix.set(right[0]! * width, slant, 0, x, 0, len, 0, y, right[2]! * width, slant * 0.23, 1, z, 0, 0, 0, 1);
      this.drops.setMatrixAt(n++, this.matrix);
    }
    this.drops.count = n;
    this.drops.visible = n > 0;
    if (n) this.drops.instanceMatrix.needsUpdate = true;
  }

  /** The fork and its diffuse cloud illumination occupy one depth-tested sky card. */
  private strike(strike: Strike, p: THREE.Vector3, strength: number): void {
    if (this.seed !== strike.seed) {
      this.seed = strike.seed;
      const ctx = (this.texture.image as HTMLCanvasElement).getContext('2d')!;
      ctx.clearRect(0, 0, 384, 384);
      const glow = ctx.createRadialGradient(192, 138, 8, 192, 138, 136);
      glow.addColorStop(0, 'rgba(169,192,244,.48)');
      glow.addColorStop(1, 'rgba(92,119,209,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, 384, 384);
      let i = 0;
      const random = () => hash(strike.seed + i++);
      ctx.lineCap = 'round';
      ctx.shadowColor = '#b0cdff';
      ctx.shadowBlur = 6;
      const path = (x: number, y: number, steps: number, drift: number) => {
        for (let n = 0; n < steps; n++) {
          if (steps > 12 && (n === 6 || n === 12)) path(x, y, 9, n === 6 ? 5 : -5);
          ctx.strokeStyle = steps > 12 ? '#e5f4ff' : 'rgba(198,215,255,.72)';
          ctx.lineWidth = (steps > 12 ? 2.7 : 1.4) * (1 - 0.77 * n / steps);
          ctx.beginPath();
          ctx.moveTo(x, y);
          x += (random() - 0.5) * 22 + drift;
          y += 6 + random() * 5;
          ctx.lineTo(x, y);
          ctx.stroke();
        }
      };
      path(192, 121, 29, 0);
      this.texture.needsUpdate = true;
    }
    this.bolt.position.set(p.x + 115 * Math.sin(strike.bearing), p.y + 42, p.z - 115 * Math.cos(strike.bearing));
    this.bolt.rotation.y = -strike.bearing;
    this.bolt.material.opacity = strength * 0.87;
  }

  dispose(): void {
    this.drops.removeFromParent();
    this.drops.geometry.dispose();
    this.drops.material.dispose();
    this.drops.dispose();
    this.bolt.removeFromParent();
    this.bolt.geometry.dispose();
    this.bolt.material.dispose();
    this.texture.dispose();
  }
}

import * as THREE from 'three/webgpu';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { LUMMUS_WALL_HEIGHT as H, LUMMUS_WALL_HALF as W, LUMMUS_WALLS } from '@game/shared/miami-lummus-wall';
import { groundPending } from '@game/shared/miami-ground';
import type { QualityProfile } from '../quality';

const STRIP_HEIGHT = 64;

/** One repeating strip of oolitic rubble, with a band of dressed coping stone above.
 * Irregular courses and darker recessed joints from the two nearest stone centres.
 * The first and last columns share their neighbours across the wrap. */
function* limestone(): Generator<void, THREE.DataTexture> {
  const width = 256, height = STRIP_HEIGHT;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 7531;
  const noise = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const cells = Array.from({ length: 3 * 12 }, (_, i) => ({
    x: (i % 12 + 0.14 + noise() * 0.72) * width / 12,
    y: (Math.floor(i / 12) + 0.14 + noise() * 0.72) * 18,
    tone: 147 + 66 * noise(),
  }));
  for (let y = 0, p = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (x === 0 && y > 0 && y % 8 === 0) yield;
    const grain = noise() - 0.5;
    let value = 222 + 18 * grain;
    if (y < 54) {
      const u = x + grain * 2.5, v = y + (noise() - 0.5) * 2.5;
      const col = Math.floor(x * 12 / width), row = Math.floor(y / 18);
      let d1 = Infinity, d2 = Infinity, stone = 0;
      for (let j = Math.max(0, row - 1); j <= Math.min(2, row + 1); j++) {
        for (let i = col - 1; i <= col + 1; i++) {
          const c = cells[12 * j + ((i + 12) % 12)]!;
          const dx = u - c.x + (i < 0 ? width : i >= 12 ? -width : 0);
          const d = dx * dx + (v - c.y) ** 2;
          if (d < d1) {
            d2 = d1;
            d1 = d;
            stone = c.tone;
          } else if (d < d2) d2 = d;
        }
      }
      const relief = Math.min(1, (Math.sqrt(d2) - Math.sqrt(d1)) * 0.48);
      const pore = noise() < 0.12 ? 0.48 : 1;
      value = (72 + (stone - 72) * relief) * pore + grain * 86;
    } else if (x === 0) value -= 40;
    data[p++] = value;
    data[p++] = value * 0.963;
    data[p++] = value * 0.888;
    data[p++] = 255;
  }
  const map = new THREE.DataTexture(new Uint8Array(data.buffer), width, height);
  map.name = 'lummus-coral';
  map.wrapS = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Half-width, rise, atlas row and ambient occlusion. Flare the lip and soften both upper arrises.
const section = [
  [W - 0.025, -0.05, 1, 0.46],
  [W - 0.025, 0.46, 49, 0.91],
  [W, 0.49, 52, 0.64],
  [W, 0.55, 58, 0.92],
  [W - 0.03, H, 62, 1],
] as const;
type Vertex = [x: number, y: number, z: number, u: number, v: number, shade: number];

const runs = LUMMUS_WALLS.map(run => run.map(p => miamiToWorld(p.x, p.z)));
const xs = runs.flat().map(p => p.x), zs = runs.flat().map(p => p.z);
const west = Math.min(...xs) - W, east = Math.max(...xs) + W;
const north = Math.min(...zs) - W, south = Math.max(...zs) + W;

/** All runs share one material and one draw. Their triangles run south to north for distance culling. */
export class LummusWall {
  readonly group = new THREE.Group();
  private readonly job = this.build();
  private mesh?: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
  private readonly range: number;
  private readonly ranges: { x: number; z: number; start: number; end: number }[] = [];

  constructor(private readonly field: MiamiGroundField | null, profile: QualityProfile) {
    this.range = profile.tier === 'low' ? 135 : 220;
  }

  /** Spread texture generation and tessellation over the approach to the courts. */
  private *build(): Generator<void> {
    const positions: number[] = [], uv: number[] = [], colours: number[] = [];
    const quad = (a: Vertex, b: Vertex, c: Vertex, d: Vertex) => {
      for (const [x, y, z, u, v, shade] of [a, b, c, a, c, d]) {
        positions.push(x, y, z);
        uv.push(u, v / STRIP_HEIGHT);
        colours.push(shade, shade, shade);
      }
    };
    for (const knots of runs) {
      const start = positions.length / 3;
      let length = this.ranges.length * 1.31;
      const rows = knots.map((p, i) => {
        const a = knots[i - 1] ?? p, b = knots[i + 1] ?? p;
        const dx = b.x - a.x, dz = b.z - a.z, span = Math.hypot(dx, dz);
        const ground = miamiGroundY(p.x, p.z, this.field);
        length += Math.hypot(p.x - a.x, p.z - a.z);
        const edge = (side: number) => section.map(([w, rise, v, shade]): Vertex =>
          [p.x - side * w * dz / span, ground + rise, p.z + side * w * dx / span, length / 2.8, v, shade]);
        return [...edge(-1), ...edge(1).reverse()];
      });
      for (let i = 1; i < rows.length; i++) {
        const a = rows[i - 1]!, b = rows[i]!;
        for (let k = 1; k < a.length; k++) quad(a[k - 1]!, a[k]!, b[k]!, b[k - 1]!);
      }
      // Return the masonry across the exposed ends at each passage.
      for (const row of [rows[0]!, rows.at(-1)!]) {
        const end = row.map(([x, y, z, u, v, shade], j): Vertex =>
          [x, y, z, u + (j < section.length ? 0 : 2 * W / 2.8), v, shade]);
        if (row === rows[0]) end.reverse();
        for (let k = 1; k < section.length; k++) quad(end[k - 1]!, end[k]!, end.at(-k - 1)!, end.at(-k)!);
      }
      this.ranges.push({ ...knots[Math.floor(knots.length / 2)]!, start, end: positions.length / 3 });
      if (this.ranges.length % 4 === 0) yield;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    yield;
    const map = yield* limestone();
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshStandardNodeMaterial({ map, vertexColors: true, roughness: 0.95 }));
    this.mesh.name = 'lummus-coral-wall';
    this.mesh.visible = false;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
  }

  update(x: number, z: number): void {
    if (!this.mesh) {
      const reach = this.range + 45;
      if (x < west - reach || x > east + reach || z < north - reach || z > south + reach) return;
      if (groundPending(this.field, west, east, north, south)) return;
      this.job.next();
    }
    const mesh = this.mesh;
    if (!mesh) return;
    let start = Infinity, end = 0;
    for (const run of this.ranges) {
      if (Math.hypot(run.x - x, run.z - z) > this.range) continue;
      start = Math.min(start, run.start);
      end = run.end;
    }
    mesh.visible = end > 0;
    if (end) mesh.geometry.setDrawRange(start, end - start);
  }

  dispose(): void {
    this.job.return(undefined);
    this.mesh?.geometry.dispose();
    this.mesh?.material.map?.dispose();
    this.mesh?.material.dispose();
    this.mesh?.removeFromParent();
    this.group.removeFromParent();
  }
}

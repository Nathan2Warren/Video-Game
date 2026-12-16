import { civicCanvas } from './civic-canvas';
import * as THREE from 'three/webgpu';
import { abs, attribute, color, float, floor, fract, fwidth, max, mix, smoothstep, step, texture } from 'three/tsl';
import type { MassingSink } from './freedom-tower';

export type Point = readonly [number, number];
export type Vertex = [number, number, number];
type Light = readonly [number, number, number];

// One small atlas per resident hall. The unpainted bottom row is a solid swatch for
// glass and soffits. The letters are architectural lettering, not a sponsor graphic.
function lettering(): THREE.CanvasTexture | null {
  const surface = civicCanvas(1024, 512);
  if (!surface) return null;
  const { canvas: c, context: ctx } = surface;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 1024, 512);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [i, line] of ['Adrienne Arsht Center', 'C A R N I V A L   A R T S   B R I D G E', 'Z I F F   B A L L E T   O P E R A   H O U S E',
    'K N I G H T   C O N C E R T   H A L L', 'C A R N I V A L   T O W E R', 'JOHN S. AND JAMES L. KNIGHT CONCERT HALL', 'Adrienne Arsht Center'].entries()) {
    const light = i < 2 || i === 4;
    ctx.fillStyle = light ? '#e5e4db' : i === 6 ? '#973831' : '#393837';
    ctx.fillRect(0, i * 64, c.width, 64);
    ctx.fillStyle = light ? '#161316' : '#fff7df';
    ctx.font = i < 2 || i === 6 ? 'bold 56px Arial, sans-serif' : '48px Georgia, serif';
    ctx.save();
    ctx.translate(512, i * 64 + 34);
    ctx.scale(i === 0 || i === 6 ? 1.22 : 1, i === 6 ? 0.48 : 1);
    ctx.fillText(line, 0, 0, 966);
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}

/** Writes stone straight into the owning tile. Only emissive surfaces have a
 * second geometry. Both take their vertices from the same blockout faces. */
export class ArshtMesh {
  private readonly skin: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
  private readonly glow: number[] = [];
  private readonly grid: number[] = [];
  private readonly uv: number[] = [];
  private readonly tint = new THREE.Color();
  constructor(private readonly stone: MassingSink, readonly base: number) {}

  quad(a: Vertex, b: Vertex, c: Vertex, d: Vertex, colour: number, lit?: Light, line = -1, fade = 1, grid?: Point): void {
    const sink = lit ? this.skin : this.stone;
    const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2];
    const u = d[0] - a[0], v = d[1] - a[1], w = d[2] - a[2];
    const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
    const length = Math.hypot(nx, ny, nz);
    if (length < 0.000001) return;
    const start = sink.pos.length / 3;
    const { r, g, b: blue } = this.tint.setHex(colour);
    for (const p of [a, b, c, d]) {
      sink.pos.push(...p);
      sink.nrm.push(nx / length, ny / length, nz / length);
      sink.col.push(r, g, blue);
    }
    sink.idx.push(start, start + 1, start + 2, start, start + 2, start + 3);
    if (lit) {
      const [cols, rows] = grid ?? [0, 0];
      const glass = grid ? 1 : 0;
      this.grid.push(0, 0, glass, cols, 0, glass, cols, rows, 2 * glass, 0, rows, 2 * glass);
      const t = line < 0 ? 0.06 : 1 - line / 8;
      const s = line < 0 ? t : t - 1 / 8;
      if (line < 0) this.uv.push(0.5, 0.06, 0.5, 0.06, 0.5, 0.06, 0.5, 0.06);
      else this.uv.push(0.005, s + 0.004, 0.995, s + 0.004, 0.995, t - 0.004, 0.005, t - 0.004);
      const head = lit.map((m) => m * fade);
      this.glow.push(...lit, ...lit, ...head, ...head);
    }
  }

  cap(ring: readonly Point[], tris: readonly number[], y: number, up: boolean, colour: number): void {
    const sink = this.stone, first = sink.pos.length / 3;
    const { r, g, b } = this.tint.setHex(colour);
    for (const [x, z] of ring) {
      sink.pos.push(x, y + this.base, z);
      sink.nrm.push(0, up ? 1 : -1, 0);
      sink.col.push(r, g, b);
    }
    for (let i = 0; i < tris.length; i += 3) {
      sink.idx.push(first + tris[i]!, first + tris[i + (up ? 1 : 2)]!, first + tris[i + (up ? 2 : 1)]!);
    }
  }

  finish(night: THREE.Node<'float'>, name: string): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    const g = new THREE.BufferGeometry();
    const { pos, nrm, col, idx } = this.skin;
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('paint', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('glow', new THREE.Float32BufferAttribute(this.glow, 3));
    g.setAttribute('grid', new THREE.Float32BufferAttribute(this.grid, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(idx);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.38, side: THREE.DoubleSide });
    const map = lettering();
    const rgb = attribute('paint', 'vec3'), glow = attribute('glow', 'vec3').mul(night);
    // A single quad per curtain wall. Filter aluminium bars as the grid falls
    // below a pixel; vary transmittance by pane and glimpse four gallery levels.
    const grid = attribute('grid', 'vec3');
    const mask = step(0.5, grid.z);
    const up = grid.z.sub(1).max(0);
    const bar = (t: THREE.Node<'float'>) => {
      const px = max(fwidth(t), 0.001);
      const edge = abs(fract(t).sub(0.5)).oneMinus().sub(0.5);
      return smoothstep(float(0.024).sub(px), float(0.024).add(px), edge).oneMinus().mul(smoothstep(0.17, 0.49, px).oneMinus());
    };
    const frame = max(bar(grid.x), bar(grid.y)).mul(mask);
    const pane = fract(floor(grid.x).mul(0.317).add(floor(grid.y).mul(0.737)));
    const reflection = pane.mul(0.48).add(0.32).add(up.mul(0.74));
    const gallery = fract(grid.y.mul(0.25));
    const interior = gallery.mul(0.45).add(0.37).mul(pane.mul(0.44).add(0.74));
    const daylight = mix(rgb, rgb.mul(reflection), mask);
    const lit = glow.mul(mix(float(1), interior, mask)).mul(frame.oneMinus());
    const surface = mix(daylight, color(0xd1dadb), frame);
    m.colorNode = map ? surface.mul(texture(map).rgb) : surface;
    m.emissiveNode = map ? lit.mul(texture(map).rgb) : lit;
    m.roughnessNode = mix(float(0.38), float(0.16), mask.mul(frame.oneMinus()));
    if (map) m.addEventListener('dispose', () => map.dispose());
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Along an exterior edge from the observer's left to right. */
export class Wall {
  readonly width: number;
  private readonly dx: number;
  private readonly dz: number;
  constructor(readonly mesh: ArshtMesh, readonly a: Point, readonly b: Point) {
    this.width = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.dx = (b[0] - a[0]) / this.width;
    this.dz = (b[1] - a[1]) / this.width;
  }
  at(u: number, y: number, depth: number): Vertex {
    return [this.a[0] + this.dx * u - this.dz * depth, y + this.mesh.base, this.a[1] + this.dz * u + this.dx * depth];
  }
  panel(a: number, b: number, lo: number, hi: number, d: number, colour: number, lit?: Light, line?: number, fade?: number) {
    this.mesh.quad(this.at(a, lo, d), this.at(b, lo, d), this.at(b, hi, d), this.at(a, hi, d), colour, lit, line, fade);
  }
  box(a: number, b: number, lo: number, hi: number, back: number, front: number, colour: number, lamp?: Light) {
    const at = (u: number, y: number, d: number) => this.at(u, y, d);
    this.panel(a, b, lo, hi, front, colour);
    this.mesh.quad(at(a, hi, front), at(b, hi, front), at(b, hi, back), at(a, hi, back), colour);
    this.mesh.quad(at(a, lo, back), at(b, lo, back), at(b, lo, front), at(a, lo, front), colour, lamp);
    this.mesh.quad(at(a, lo, back), at(a, lo, front), at(a, hi, front), at(a, hi, back), colour);
    this.mesh.quad(at(b, lo, front), at(b, lo, back), at(b, hi, back), at(b, hi, front), colour);
  }
}

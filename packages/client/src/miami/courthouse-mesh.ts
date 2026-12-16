import { civicCanvas, whiteTexel } from './civic-canvas';
import * as THREE from 'three/webgpu';
import { attribute, texture } from 'three/tsl';
import type { MassingSink } from './freedom-tower';

const ATLAS_WIDTH = 1024;
const ATLAS_HEIGHT = 640;

export type Point = [number, number, number];
export type XZ = [number, number];
export type Art = 'plain' | 'sash' | 'door' | 'seal' | 'rail' | 'capital' | 'frieze' | 'name';
const tiles: Record<Art, number> = { plain: 0, sash: 1, door: 2, seal: 3, rail: 4, capital: 5, frieze: 6, name: 7 };

/** Hand-drawn motifs from the southwest view. Each tile has a four-pixel gutter. */
function ornament(): THREE.Texture {
  const surface = civicCanvas(ATLAS_WIDTH, ATLAS_HEIGHT);
  if (!surface) return whiteTexel();
  const { canvas: c, context: ctx } = surface;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, c.width, c.height);
  const rect = (x: number, y: number, w: number, h: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, y, w, h);
  };
  const light = '#eee7d8', gold = '#d4b573', mid = '#b8afa0', shade = '#625e59';
  function circle(x: number, y: number, r: number, colour: string) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  for (const [art, index] of Object.entries(tiles)) {
    ctx.save();
    ctx.translate((index % 4) * 256, Math.floor(index / 4) * 256);
    if (art === 'sash' || art === 'door') {
      const door = art === 'door';
      rect(0, 0, 256, 256, door ? '#2f2b25' : '#191b1e');
      const cols = door ? 2 : 4;
      for (let j = 0; j < 3; j++) for (let i = 0; i < cols; i++) {
        const x = 9 + (i * 240) / cols, y = 11 + j * 80;
        const w = 240 / cols - 6;
        const g = ctx.createLinearGradient(x, y, x, y + 78);
        g.addColorStop(0, door ? '#201910' : '#25292e');
        g.addColorStop(0.29, door ? '#56402b' : '#42474c');
        g.addColorStop(1, door ? '#392c21' : '#272b30');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, w, 75);
        rect(x, y + 73, w, 2, door ? gold : '#777a7c');
      }
      rect(122, 5, 10, 246, door ? '#2c2418' : '#202326');
      if (door) for (const x of [103, 141]) rect(x, 115, 9, 39, gold);
    } else if (art === 'rail') {
      rect(0, 0, 256, 256, shade);
      for (let i = 0; i < 8; i++) {
        const u = 17 + 32 * i;
        rect(u - 5, 20, 10, 218, mid);
        rect(u - 10, 28, 20, 24, light);
        rect(u - 12, 200, 24, 24, mid);
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.ellipse(u, 160, 12, 41, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      rect(0, 0, 256, 22, light);
      rect(0, 228, 256, 28, mid);
    } else if (art === 'name') {
      ctx.setTransform(1, 0, 0, 1, 0, 512);
      rect(0, 0, 1024, 128, '#c9baa4');
      rect(0, 6, 1024, 5, light);
      rect(0, 116, 1024, 4, shade);
      ctx.translate(512, 64);
      ctx.font = 'bold 76px Georgia, serif';
      ctx.fillStyle = '#42392b';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('DADE COUNTY COURTHOUSE', 0, 0, 959);
    } else if (art !== 'plain') {
      rect(0, 0, 256, 256, mid);
      for (const [x, w, colour] of [[0, 256, light], [10, 236, shade], [15, 226, mid]] as const) rect(x, x, w, w, colour);
      if (art === 'capital') {
        for (let i = 0; i < 7; i++) {
          const u = 31 + i * 32;
          rect(u - 7, 67, 14, 161, light);
          circle(u, 93, 16, shade);
          circle(u, 89, 12, light);
        }
        rect(0, 0, 256, 34, light);
        rect(0, 38, 256, 9, shade);
      } else {
        const seal = art === 'seal';
        circle(128, 128, 96, shade);
        circle(128, 128, 89, seal ? gold : light);
        circle(128, 128, 81, seal ? '#394946' : mid);
        ctx.translate(128, 128);
        for (let i = 0; i < 16; i++) {
          ctx.rotate(Math.PI / 8);
          rect(0, 22, 8, 47, seal ? gold : light);
        }
        circle(0, 0, 22, shade);
        circle(0, 0, 14, light);
      }
    }
    ctx.restore();
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.name = 'miami-owned/brickell-downtown/courthouse';
  map.anisotropy = 4;
  return map;
}

/** Plain stone merges into the tile. The only other draw shares the atlas
 * across sash glass, the portico detailing and the softly lit upper stone. */
export class CourtMesh {
  private readonly points: number[] = [];
  private readonly ink: number[] = [];
  private readonly paint: number[] = [];
  private readonly uv: number[] = [];
  private readonly indices: number[] = [];
  constructor(readonly sink: MassingSink, readonly base: number) {}

  face(points: Point[], tint: number, art?: Art, strength = 0, upper = strength): void {
    const col = new THREE.Color(tint);
    const lit = art !== undefined;
    const pos = lit ? this.points : this.sink.pos;
    const idx = lit ? this.indices : this.sink.idx;
    const paint = lit ? this.paint : this.sink.col;
    const first = pos.length / 3;
    const a = points[0]!, b = points[1]!, c = points[2]!;
    if (!lit) {
      const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
      const bx = c[0] - a[0], by = c[1] - a[1], bz = c[2] - a[2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-8) return;
      for (let i = 0; i < points.length; i++) this.sink.nrm.push(nx / len, ny / len, nz / len);
    }
    for (const [j, point] of points.entries()) {
      pos.push(...point);
      paint.push(col.r, col.g, col.b);
      if (art) {
        const tile = tiles[art];
        const w = j === 1 || j === 2 ? 251 : 5;
        const h = j < 2 ? 251 : 5;
        if (art === 'name') this.uv.push(w > 128 ? 0.996 : 0.004, (h > 128 ? 4 : 124) / ATLAS_HEIGHT);
        else this.uv.push(((tile % 4) * 256 + w) / ATLAS_WIDTH, 1 - (Math.floor(tile / 4) * 256 + h) / ATLAS_HEIGHT);
        const v = j < 2 ? strength : upper;
        this.ink.push(v, v * 0.73, v * 0.42);
      }
    }
    for (let i = 2; i < points.length; i++) idx.push(first, first + i - 1, first + i);
  }

  finish(night: THREE.Node<'float'>): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.points, 3));
    g.setAttribute('paint', new THREE.Float32BufferAttribute(this.paint, 3));
    g.setAttribute('emission', new THREE.Float32BufferAttribute(this.ink, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    const map = ornament();
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.66, side: THREE.DoubleSide });
    const detail = texture(map).rgb;
    m.colorNode = detail.mul(attribute('paint', 'vec3'));
    m.emissiveNode = detail.mul(attribute('emission', 'vec3')).mul(night);
    m.addEventListener('dispose', () => map.dispose());
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'miami-courthouse-crown-and-sash';
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** The outer rings are CCW on the north-up map. Walk in edge order, looking out. */
export class Wall {
  readonly w: number;
  private readonly dx: number;
  private readonly dz: number;
  constructor(readonly m: CourtMesh, private readonly a: XZ, b: XZ) {
    this.w = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.dx = (b[0] - a[0]) / this.w;
    this.dz = (b[1] - a[1]) / this.w;
  }

  point(s: number, y: number, d: number): Point {
    return [this.a[0] + s * this.dx - d * this.dz, this.m.base + y, this.a[1] + s * this.dz + d * this.dx];
  }

  panel(a: number, b: number, lo: number, hi: number, depth: number, tint: number, art?: Art, glow = 0, topGlow = glow) {
    this.m.face([this.point(a, lo, depth), this.point(b, lo, depth), this.point(b, hi, depth), this.point(a, hi, depth)], tint, art, glow, topGlow);
  }

  /** A shallow projecting stone, with real side returns and soffit. */
  box(a: number, b: number, lo: number, hi: number, d: number, tint: number) {
    const p = this.point.bind(this);
    this.panel(a, b, lo, hi, d, tint);
    this.m.face([p(a, lo, 0), p(a, lo, d), p(a, hi, d), p(a, hi, 0)], tint);
    this.m.face([p(b, lo, d), p(b, lo, 0), p(b, hi, 0), p(b, hi, d)], tint);
    this.m.face([p(a, hi, d), p(b, hi, d), p(b, hi, 0), p(a, hi, 0)], tint);
    this.m.face([p(a, lo, 0), p(b, lo, 0), p(b, lo, d), p(a, lo, d)], 0x998e7d);
  }
}

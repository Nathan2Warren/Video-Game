import * as THREE from 'three/webgpu';
import { attribute, texture } from 'three/tsl';

const ATLAS_WIDTH = 512;
const ATLAS_HEIGHT = 1024;

export type Pt3 = [number, number, number];
export type Rect = [number, number, number, number];

export const WINDOW: Rect = [1, 1, 255, 191];
export const DOOR: Rect = [257, 1, 511, 191];
export const BOARD: Rect = [1, 193, 511, 527];
export const NAME: Rect = [1, 529, 511, 587];
export const GATE: Rect = [1, 591, 255, 650];
export const HEDGE: Rect = [4, 920, 507, 1019];
export const PV: Rect = [2, 658, 254, 910];
const WHITE: Rect = [420, 710, 422, 712];

/** Per-resident-tile paint. No ads or team branding. The transparent-looking panes
 * are opaque to avoid a sorting pass. White mullions stay dark in the night mask. */
function paint(): THREE.Texture {
  if (typeof document === 'undefined') return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_WIDTH;
  canvas.height = ATLAS_HEIGHT;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (const x of [0, 256]) {
    const tint = ctx.createLinearGradient(0, 0, 0, 192);
    tint.addColorStop(0, '#294856');
    tint.addColorStop(0.46, '#527787');
    tint.addColorStop(0.54, '#314853');
    tint.addColorStop(1, '#152330');
    ctx.fillStyle = tint;
    ctx.fillRect(x, 0, 256, 192);
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i % 3 ? '#20211927' : '#b3d2d020';
      ctx.fillRect(x + i * 64, 5, 64, 180);
    }
    ctx.fillStyle = '#223135';
    ctx.fillRect(x, 124, 256, 10);
    ctx.fillRect(x, 20, 256, 6);
    ctx.fillRect(x, 149, 256, 4);
    // Bright reflected sky behind the dark glazing bars. Preserve a strong
    // mullion silhouette against the warm emission after sunset.
    ctx.fillStyle = '#a8babe';
    for (let i = 0; i < 4; i++) ctx.fillRect(x + 14 + i * 64, 13, 32, 2);
    ctx.fillStyle = '#151c20';
    for (let i = 0; i <= 4; i++) ctx.fillRect(x + i * 64 - 1, 0, 3, 192);
    for (const y of x ? [1, 50, 191] : [1, 64, 128, 191]) ctx.fillRect(x, y - 1, 256, 2);
    if (x) {
      ctx.fillStyle = '#b3b4b1';
      for (const a of [57, 70, 185, 198]) ctx.fillRect(x + a, 102, 3, 46);
    }
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 192, 512, 336);
  ctx.clip();
  const red = ctx.createLinearGradient(0, 190, 400, 440);
  red.addColorStop(0, '#40151f');
  red.addColorStop(0.75, '#a02930');
  red.addColorStop(1, '#cf5331');
  ctx.fillStyle = red;
  ctx.fillRect(0, 192, 512, 336);
  ctx.strokeStyle = '#f4ac78';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(393, 309, 113, 0, 2 * Math.PI);
  ctx.moveTo(280, 309);
  ctx.lineTo(506, 309);
  ctx.moveTo(393, 196);
  ctx.lineTo(393, 422);
  for (const dir of [-1, 1]) {
    ctx.moveTo(393 + dir * 78, 226);
    ctx.quadraticCurveTo(393 - dir * 20, 309, 393 + dir * 78, 392);
  }
  ctx.stroke();
  ctx.fillStyle = '#171920';
  ctx.fillRect(0, 390, 512, 138);
  ctx.fillStyle = '#fff1d6';
  ctx.font = 'italic 900 92px sans-serif';
  ctx.fillText('GAME', 20, 292, 240);
  ctx.fillText('NIGHT', 12, 370, 260);
  ctx.font = 'bold 58px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('D O W N T O W N', 256, 470, 442);
  ctx.restore();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#282c32';
  ctx.fillRect(0, 528, 512, 126);
  ctx.font = 'bold 49px sans-serif';
  ctx.fillStyle = '#fff2d5';
  ctx.fillText('Kasaya Center', 256, 559, 472);
  ctx.font = 'bold 43px sans-serif';
  ctx.fillText('GATE  7', 128, 620, 234);
  ctx.fillStyle = '#d6efef';
  ctx.fillRect(0, 654, 256, 260);
  for (let i = 0; i < 256; i += 16) {
    for (let j = 0; j < 256; j += 16) {
      ctx.fillStyle = (i + j) % 32 ? '#22395a' : '#253e63';
      ctx.fillRect(i, 656 + j, 13, 13);
    }
  }
  // A repeatable tile for the three hedges. The top edge undulates around each
  // stem, and the leaves lighten towards the trimmed upper surface.
  ctx.fillStyle = '#353931';
  ctx.fillRect(0, 914, 512, 110);
  let seed = 1474;
  const sample = () => {
    seed = Math.imul(seed, 1664525) + 1013904223;
    return (seed >>> 0) / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const u = sample() * 512, v = sample() * 110;
    const l = Math.floor(73 + 99 * sample() + (110 - v) * 0.61);
    ctx.fillStyle = 'rgb(' + l + ',' + l + ',' + l + ')';
    ctx.fillRect(u, 914 + v, 2 + sample() * 8, 3 + sample() * 4);
  }
  return new THREE.CanvasTexture(canvas);
}

/** A single material for the glazed concourses, PV and illuminated paint. */
export class KasayaGlass {
  private readonly pos: number[] = [];
  private readonly uv: number[] = [];
  private readonly glow: number[] = [];
  private readonly colour: number[] = [];
  private readonly idx: number[] = [];

  face(points: Pt3[], tint: number, ink: Pt3, box = WHITE, circle = false): void {
    const c = new THREE.Color(tint);
    const start = this.pos.length / 3;
    const [l, t, r, b] = box;
    points.forEach((v, i) => {
      this.pos.push(...v);
      this.colour.push(c.r, c.g, c.b);
      this.glow.push(...ink);
      const a = (i * 2 * Math.PI) / points.length;
      const u = circle ? 0.5 + 0.5 * Math.cos(a) : i === 1 || i === 2 ? 1 : 0;
      const w = circle ? 0.5 + 0.5 * Math.sin(a) : i < 2 ? 1 : 0;
      this.uv.push((l + (r - l) * u) / ATLAS_WIDTH, 1 - (t + (b - t) * w) / ATLAS_HEIGHT);
    });
    for (let i = 2; i < points.length; i++) this.idx.push(start, start + i - 1, start + i);
  }

  mesh(night: THREE.Node<'float'>, id: string): THREE.Mesh<THREE.BufferGeometry, THREE.Material> {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.colour, 3));
    g.setAttribute('nightInk', new THREE.Float32BufferAttribute(this.glow, 3));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const map = paint();
    map.name = 'miami-owned/brickell-downtown/kasaya-' + id;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    const material = new THREE.MeshStandardNodeMaterial({ map, vertexColors: true, roughness: 0.35, side: THREE.DoubleSide });
    const light = texture(map).rgb;
    material.emissiveNode = light.mul(attribute('nightInk', 'vec3')).mul(night);
    material.addEventListener('dispose', () => map.dispose());
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'miami-kasaya-' + id;
    mesh.receiveShadow = true;
    return mesh;
  }
}

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiBaseY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { prismRings } from '@game/shared/miami-blockout-code';
import { groundPieces } from '@game/shared/miami-ground';
import { paint } from '../beach-view';
import { lummusMassing } from './lummus-massing';
import { curvedRows } from './smooth-outline';

const WHITE = 0xfff8ec;
const JADE = 0x469e99;
const HUTS = [
  ['sb-w255394301', '6th STREET'],
  ['sb-w255402181', '10th STREET'],
  ['sb-w255402110', '14th STREET'],
] as const;

/** Vertex colours except for one rectangle per street name. A single atlas for all three buildings. */
function names(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = '#125082';
  ctx.font = '900 82px "Arial Black", "DejaVu Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  HUTS.forEach(([, title], i) => ctx.fillText(title, 256, 68 + i * 128, 475));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** One small non-indexed batch. Keep the plain geometry's uvs inside the blank band below the names. */
class Parts {
  private pieces: THREE.BufferGeometry[] = [];
  private frame = new THREE.Matrix4();

  face(x: number, z: number, yaw: number): void {
    // Work in the building's local frame. The whole mesh is seated once at miamiBaseY.
    const wallOriginY = 0;
    this.frame.makeRotationY(yaw).setPosition(x, wallOriginY, z);
  }

  add(source: THREE.BufferGeometry, colour: number, label?: number): void {
    const g = source.index ? source.toNonIndexed() : source;
    if (source !== g) source.dispose();
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      if (label === undefined) uv.setXY(i, 0.5, 0.1);
      else uv.setY(i, 1 - (1 - uv.getY(i) + label) / 4);
    }
    this.pieces.push(paint(g.applyMatrix4(this.frame), new THREE.Color(colour)));
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, colour: number): void {
    this.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour);
  }

  finish(): THREE.BufferGeometry {
    const geometry = mergeGeometries(this.pieces);
    for (const part of this.pieces) part.dispose();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Small open information shade. Only the slender uprights touch the lawn, like the existing path lamps.
 * The slatted roof and turquoise posts follow the park's timber shelter in Visitor7's Lummus Park-4. */
export function parkKiosk(): THREE.BufferGeometry {
  const p = new Parts();
  // Local heights relative to the kiosk instance on the sampled lawn.
  const postHeight = 2.64;
  const shoeHeight = 0.28;
  const postCenter = postHeight / 2 - 0.14;
  const shoeCenter = shoeHeight / 2 - 0.01;
  for (const x of [-1.04, 1.04]) for (const z of [-0.68, 0.68]) {
    p.box(x, postCenter, z, 0.11, postHeight, 0.11, JADE);
    p.box(x, shoeCenter, z, 0.16, shoeHeight, 0.16, 0x48696a);
  }
  for (const z of [-0.68, 0.68]) p.box(0, 2.44, z, 2.74, 0.21, 0.16, WHITE);
  for (let k = -6; k <= 6; k++) p.box(k * 0.21, 2.61, 0, 0.15, 0.14, 2.04, 0xe4d3b5);
  // Keep the centre fully open. A slim information panel hangs from the right rear post.
  p.box(0.78, 1.47, -0.68, 0.56, 1.15, 0.08, 0x1b585c);
  p.box(0.78, 1.47, -0.68, 0.49, 1.01, 0.09, WHITE);
  p.box(0.78, 1.64, -0.68, 0.42, 0.57, 0.1, 0x95cec9);
  p.box(0.69, 1.64, -0.68, 0.17, 0.57, 0.11, 0xe4cb81);
  for (let i = 0; i < 3; i++) p.box(0.78, 1.28 - i * 0.1, -0.68, 0.38, 0.03, 0.1, JADE);
  return p.finish();
}

/** The massing is already solid and renders the stucco walls and roof. Only mount facade pieces on it.
 * Each edge is taken from the decoded prism, so the skewed walls at 6th are followed exactly too. */
function fixtures(ring: readonly (readonly [number, number])[], roof: number, label: number): THREE.BufferGeometry {
  const p = new Parts();
  const cx = ring.reduce((sum, q) => sum + q[0], 0) / ring.length;
  const cz = ring.reduce((sum, q) => sum + q[1], 0) / ring.length;
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i]!;
    const [x2, z2] = ring[(i + 1) % ring.length]!;
    const x = (x1 + x2) / 2;
    const z = (z1 + z2) / 2;
    const dx = x2 - x1;
    const dz = z2 - z1;
    const width = Math.hypot(dx, dz);
    const sign = (cx - x) * dz - (cz - z) * dx > 0 ? 1 : -1;
    p.face(x, z, Math.atan2(-dz * sign, dx * sign));
    const front = Math.abs(dz) > Math.abs(dx);
    const vent = roof - 0.81;
    const top = vent - 0.36;
    const bottom = 0.46;
    const h = top - bottom;
    const y = bottom + h / 2;
    p.box(0, roof - 0.08, 0.018, width + 0.09, 0.16, 0.14, WHITE);
    p.box(0, 0.125, 0, width, 0.25, 0.08, 0xe2d6c3);
    const n = front ? (width < 7 ? 4 : 6) : 9;
    const pitch = (width - 0.7) / n;
    for (let k = 0; k < n; k++) {
      const u = (k - (n - 1) / 2) * pitch;
      const wide = pitch * 0.84;
      const door = front && (k === 0 || k === n - 1);
      p.box(u, vent, 0.015, wide, 0.35, 0.05, 0x304445);
      for (const dy of [-0.105, 0, 0.105]) p.box(u, vent + dy, 0.06, wide, 0.048, 0.065, 0xbfc4b9);
      if (door) {
        p.box(u, top / 2, 0.017, wide, top, 0.055, 0x344549);
        p.box(u, top / 2, 0.045, 0.04, top, 0.04, 0x253638);
        p.box(u, 1.44, 0.05, 0.24, 0.24, 0.03, 0x166481);
        p.box(u, 1.44, 0.073, 0.067, 0.14, 0.025, WHITE);
        for (const side of [-1, 1]) p.box(u + side * wide / 2, top / 2, 0.06, 0.105, top, 0.16, WHITE);
      } else {
        // Six panes of pale privacy glass below an independent bank of ventilation slats.
        p.box(u, y, 0.018, wide, h, 0.06, k % 2 ? 0x76a7a2 : 0x7dafa9);
        for (const side of [-1, 0, 1]) p.box(u + side * wide * 0.49, y, 0.066, 0.058, h, 0.078, WHITE);
        for (const dy of [-h / 2, -h / 6, h / 6, h / 2]) p.box(u, y + dy, 0.065, wide, 0.063, 0.087, WHITE);
      }
    }
    // A continuous eyebrow on the sides, interrupted at the separate front entries.
    const brow = front ? (n - 2) * pitch : width;
    p.box(0, top + 0.045, 0.2, brow, 0.1, 0.45, WHITE);
    if (!front) continue;
    for (const dir of [-1, 1]) p.box(dir * (n - 1) * pitch / 2, top + 0.045, 0.2, pitch - 0.13, 0.1, 0.45, WHITE);
    const r = Math.min(width * 0.31, 3);
    const cap = new THREE.Shape();
    cap.moveTo(-r, -0.1);
    cap.lineTo(-r, 0.07);
    cap.quadraticCurveTo(0, 0.68, r, 0.07);
    cap.lineTo(r, -0.1);
    cap.closePath();
    p.add(new THREE.ExtrudeGeometry(cap, { depth: 0.2, bevelEnabled: false, curveSegments: 12 }).translate(0, roof, -0.12), WHITE);
    const plaque = Math.min(3.9, r * 1.74);
    p.box(0, roof - 0.15, 0.04, plaque + 0.1, 0.56, 0.14, WHITE);
    p.add(new THREE.PlaneGeometry(plaque, 0.54).translate(0, roof - 0.15, 0.124), WHITE, label);
  }
  return p.finish();
}

/** Mounted details are visible only while their own building is present, whole, and within range. */
export class LummusRestrooms {
  readonly group = new THREE.Group();
  private readonly entries: { b: number; label: number; mesh?: THREE.Mesh; x: number; z: number }[] = [];
  private material: THREE.MeshStandardNodeMaterial | null = null;

  constructor(private readonly root: THREE.Group, private readonly field: MiamiGroundField | null, private readonly range: number) {}

  update(camera: THREE.Vector3): void {
    const mass = lummusMassing.get(this.root);
    if (!mass) return;
    const { data, view } = mass;
    if (!this.entries.length) {
      for (const [label, [id]] of HUTS.entries()) {
        const b = data.ids.indexOf(id);
        if (b < 0) continue;
        const ring = prismRings(data, data.buildingPrism[b]!)[0]!;
        // Only the culling centre. The original tile still owns and places the building.
        const x = ring.reduce((sum, q) => sum + q[0], 0) / ring.length;
        const z = ring.reduce((sum, q) => sum + q[1], 0) / ring.length;
        this.entries.push({ b, label, x, z });
      }
    }
    for (const entry of this.entries) {
      const { b, label, x, z } = entry;
      const show = Math.hypot(camera.x - x, camera.z - z) <= this.range && !!view.massingRun(b) && !view.isCut(b);
      if (show && !entry.mesh) {
        // Build the trim only on first approach. The original building's walls and roof stay in their tile.
        this.material ??= new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, map: names() });
        const p = data.buildingPrism[b]!;
        const mesh = new THREE.Mesh(fixtures(prismRings(data, p)[0]!, data.prismTop[p]!, label), this.material);
        mesh.name = 'lummus-' + data.ids[b];
        mesh.position.y = miamiBaseY(data, b, this.field);
        mesh.receiveShadow = true;
        this.group.add(mesh);
        entry.mesh = mesh;
      }
      if (entry.mesh) entry.mesh.visible = show;
    }
  }

  dispose(): void {
    for (const { mesh } of this.entries) mesh?.geometry.dispose();
    this.entries.length = 0;
    this.material?.map?.dispose();
    this.material?.dispose();
    this.group.clear();
    this.group.removeFromParent();
  }
}

/** Two warm paver courses beside the narrow park paths, cut to the same ground planes as the existing walk. */
export function parkEdging(walks: readonly number[][], field: MiamiGroundField | null): THREE.BufferGeometry {
  const pos: number[] = [];
  const indices: number[] = [];
  const colours: number[] = [];
  const shade = new THREE.Color();
  type XZ = readonly [number, number];
  for (const [width, ...points] of walks) {
    const xz = new Float64Array(points.length);
    for (let i = 0; i < points.length; i += 2) {
      const p = miamiToWorld(points[i]!, points[i + 1]!);
      xz.set([p.x, p.z], i);
    }
    const last = xz.length / 2 - 1;
    for (let k = 0; k < last; k++) {
      const rows = curvedRows(xz, k, 0, last, width! / 2);
      for (let i = 1; i < rows.length; i++) for (const side of [0, 1]) {
        const edge = (row: (typeof rows)[number], widthOut: number): XZ => {
          const [x, z] = row[side]!;
          const [ox, oz] = row[1 - side]!;
          return [x + ((x - ox) * widthOut) / width!, z + ((z - oz) * widthOut) / width!];
        };
        const a = edge(rows[i - 1]!, -0.015);
        const b = edge(rows[i]!, -0.015);
        const c = edge(rows[i - 1]!, 0.25);
        const d = edge(rows[i]!, 0.25);
        const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.68);
        const mix = (v: XZ, w: XZ, t: number): XZ => [v[0] + (w[0] - v[0]) * t, v[1] + (w[1] - v[1]) * t];
        for (let n = 0; n < count; n++) {
          const t0 = n / count;
          const t1 = (n + 0.985) / count;
          shade.setHex((i + n) % 2 ? 0xe1d3bd : 0xd9c9b2);
          groundPieces(field, [mix(a, b, t0), mix(a, b, t1), mix(c, d, t1), mix(c, d, t0)], (verts, heights) => {
            const start = pos.length / 3;
            for (const [j, [x, z]] of verts.entries()) {
              pos.push(x, heights[j]! + 0.041, z);
              colours.push(shade.r, shade.g, shade.b);
            }
            for (let j = 2; j < verts.length; j++) {
              const [x, z] = verts[0]!;
              const [x1, z1] = verts[j - 1]!;
              const [x2, z2] = verts[j]!;
              const area = (z1 - z) * (x2 - x) - (x1 - x) * (z2 - z);
              if (Math.abs(area) > 1e-7) indices.push(start, start + (area > 0 ? j - 1 : j), start + (area > 0 ? j : j - 1));
            }
          });
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

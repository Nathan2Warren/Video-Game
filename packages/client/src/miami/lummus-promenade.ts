import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiCellOf, miamiGroundY, miamiToLocal, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { groundPending, groundPieces } from '@game/shared/miami-ground';
import { MIAMI_TREE_SPECIES, type MiamiTreeRecords } from '@game/shared/miami-tables';
import { lowClumpOmissions } from './miami-trees-view';
import { inLummusRing, type LummusDressing, LUMMUS_BENCHES, LUMMUS_ENTRIES, NINTH_SHADE as shade } from '@game/shared/miami-lummus';
import { LUMMUS_GYM } from '@game/shared/miami-lummus-gym';
import { paint } from '../beach-view';
import type { QualityProfile } from '../quality';
import { lummusGym } from './lummus-gym';
import { palmShade, shadedLawn } from './lummus-shade';

const CREAM = 0xfff3d4, JADE = 0x257e78, OXIDE = 0x1a4744, BRASS = 0xcd9950;
const STREET = ['South Beach', 'Beach access', 'Volleyball', 'Volleyball', 'Muscle Beach',
  'Ocean Rescue', 'Beach access', 'Volleyball', 'Playground', 'Beach access', 'Beachwalk'];

/** Enamel signs on both sides of a marker. The last cell stays white for unprinted surfaces. */
function wayfinding(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 1536;
  const g = canvas.getContext('2d');
  if (!g?.fillText) return null;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  LUMMUS_ENTRIES.forEach(([street], i) => {
    const x = 128 + i % 3 * 256, y = 384 * Math.floor(i / 3);
    const rect = (dy: number, w: number, h: number, colour: string) => {
      g.fillStyle = colour;
      g.fillRect(x - w / 2, y + dy, w, h);
    };
    const text = (value: string, dy: number, height: number) => {
      g.font = 'bold ' + height + 'px "Trebuchet MS", sans-serif';
      g.fillStyle = '#fff6dc';
      g.fillText(value, x, y + dy, 219);
    };
    rect(0, 256, 384, '#145864');
    rect(12, 234, 360, '#f4dda7');
    rect(16, 226, 352, '#136578');
    text('L U M M U S', 49, 32);
    text('P  A  R  K', 85, 23);
    rect(108, 196, 4, '#f9c98c');
    text(street.split(' ')[0]!, 191, 152);
    text(street.includes('PL') ? 'P L A C E' : 'S T R E E T', 277, 27);
    rect(305, 226, 63, i % 3 === 0 ? '#ab4c39' : '#0d4549');
    text(STREET[i]!.toUpperCase(), 339, 24);
  });
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Two grid rows per section of the promenade, in the same frame as the park outline.
const sectionAt = (z: number): number => miamiCellOf(0, z).cz >> 1;

type Bench = typeof LUMMUS_BENCHES[number];
// Visible sand approaches at 8th and 12th on NOAA 585000e2853000n.
// Follow the centre of w150750839 and the first leg of w1312343855.
const MATS = [
  [104.76, -351.36, 166.25, -341.95],
  [207.27, -882.13, 263.94, -886.33],
] as const;
type Mat = typeof MATS[number];
type Stop = { bench: Bench } | { entry: number } | { mat: Mat } | { shade: true };

type Ribbon = (start: number, end: number, left: number, right: number, colour: number) => void;

/** Cut the inlays into the shipped terrain. All strips share their edges. */
function surface(field: MiamiGroundField | null, at: (u: number, v: number) => [number, number],
  draw: (ribbon: Ribbon) => void): THREE.BufferGeometry {
  const pos: number[] = [], colours: number[] = [];
  const colour = new THREE.Color();
  const ribbon = (start: number, end: number, l: number, r: number, hex: number) => {
    colour.setHex(hex);
    groundPieces(field, [at(start, l), at(start, r), at(end, r), at(end, l)], (points, ys) => {
      for (let i = 2; i < points.length; i++) for (const k of [0, i - 1, i]) {
        pos.push(points[k]![0], ys[k]! + 0.046, points[k]![1]);
        colours.push(colour.r, colour.g, colour.b);
      }
    });
  };
  draw(ribbon);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  const uv = new THREE.BufferAttribute(new Float32Array(pos.length / 3 * 2), 2);
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.84, 0.11);
  g.setAttribute('uv', uv);
  g.computeVertexNormals();
  return g;
}

/** Four-centimetre contrasting selvedges and narrow joins between sections. */
function beachMat([ax, az, bx, bz]: Mat, field: MiamiGroundField | null): THREE.BufferGeometry {
  const a = miamiToWorld(ax, az), dx = bx - ax, dz = bz - az, length = Math.hypot(dx, dz);
  const at = (s: number, t: number): [number, number] =>
    [a.x + (s * dx - t * dz) / length, a.z + (s * dz + t * dx) / length];
  return surface(field, at, ribbon => {
    const end = length - 1.5;
    for (let s = 3, j = 0; s < end; s += 3, j++) {
      const seam = Math.min(s + 0.052, end);
      ribbon(s, seam, -0.92, 0.92, 0x305574);
      if (seam < end) ribbon(seam, Math.min(s + 3, end), -0.92, 0.92, j % 3 ? 0x5188a6 : 0x568ead);
    }
    for (const side of [-1, 1]) ribbon(3, end, side * 0.94 - 0.02, side * 0.94 + 0.02, 0xdfe3d7);
  });
}

/** Banded terrazzo apron. The darker square insets line up with the pavilion's piers. */
function terrace(field: MiamiGroundField | null): THREE.BufferGeometry {
  const { x, z } = miamiToWorld(shade.x, shade.z);
  const c = Math.cos(shade.yaw), s = Math.sin(shade.yaw);
  return surface(field, (u, v) => [x + u * c + v * s, z - u * s + v * c], ribbon => {
    const tiles = [0xe1cfb5, 0xe8d9c0, 0xe3d4bd, 0xead9bf];
    for (let i = 0; i < 14; i++) {
      const a = (i - 7) * 1.125;
      for (let j = 0; j < 6; j++) {
        const b = (j - 3) * 1.125;
        const inset = (j === 0 || j === 5) && (i % 4 === 0 || i % 4 === 1);
        ribbon(a, a + 1.125, b, b + 1.125, inset ? 0xbd7a56 : tiles[(i + 3 * j) % 4]!);
      }
    }
    for (const sign of [-1, 1]) {
      const x = sign * 7.95, z = sign * 3.45;
      ribbon(-8.025, 8.025, z - 0.075, z + 0.075, JADE);
      ribbon(x - 0.075, x + 0.075, -3.375, 3.375, JADE);
      ribbon(-8.25, 8.25, sign * 3.625 - 0.1, sign * 3.625 + 0.1, CREAM);
      ribbon(sign * 8.1375 - 0.1125, sign * 8.1375 + 0.1125, -3.525, 3.525, CREAM);
    }
  });
}

/** A small batch per stretch of the promenade. All metalwork, slats, foliage and both
 * faces of the numbered markers use the same vertex-colour material and label atlas. */
function fixtures(stops: Stop[], field: MiamiGroundField | null): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];
  const transform = new THREE.Matrix4();
  function add(shape: THREE.BufferGeometry, tint: number, label?: number): void {
    const g = shape.index ? shape.toNonIndexed() : shape;
    if (g !== shape) shape.dispose();
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      if (label === undefined) uv.setXY(i, 0.84, 0.11);
      else uv.setXY(i, (label % 3 + 0.01 + uv.getX(i) * 0.98) / 3, 1 - (Math.floor(label / 3) + 0.01 + (1 - uv.getY(i)) * 0.98) / 4);
    }
    pieces.push(paint(g.applyMatrix4(transform), new THREE.Color(tint)));
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, c: number, pitch = 0) =>
    add(new THREE.BoxGeometry(w, h, d).rotateX(pitch).translate(x, y, z), c);
  // Fan-shaped leaves with a folded rib. Tuck a smaller rosette in front of the tall ones.
  function rosette(u: number, v: number, size: number, phase: number, colour: number, bloom = false): void {
    const verts: number[] = [];
    for (let j = 0; j < 14; j++) {
      const angle = j * 2.399 + phase, h = size * (0.26 + (j % 5) * 0.074);
      const dx = Math.sin(angle), dz = Math.cos(angle), r = size * 0.57 - h * 0.54;
      const base = [u, -0.09, v], tip = [u + dx * r, h, v + dz * r];
      const crease = [u + dx * r * 0.48, h * 0.76, v + dz * r * 0.48];
      for (const side of [-1, 1]) {
        const d = side * size * 0.072;
        const edge = [crease[0]! + d * dz, crease[1]! - size * 0.06, crease[2]! - d * dx];
        verts.push(...base, ...crease, ...edge, ...crease, ...tip, ...edge);
      }
    }
    const leaves = new THREE.BufferGeometry();
    leaves.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    leaves.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(verts.length / 3 * 2), 2));
    leaves.computeVertexNormals();
    add(leaves, colour);
    if (bloom) {
      for (let n = 0; n < 3; n++) {
        const a = (n - 1) * 0.42;
        add(new THREE.OctahedronGeometry(1).scale(0.055, 0.205, 0.057).rotateZ(a)
          .translate(-0.13 * Math.sin(a), n === 1 ? 0.6 : 0.51, 0)
          .rotateY(phase).scale(size, size, size).translate(u, 0, v), n === 1 ? 0xffad46 : 0xd94e32);
      }
    }
  }
  for (const stop of stops) {
    if ('mat' in stop) {
      pieces.push(beachMat(stop.mat, field));
    } else if ('shade' in stop) {
      pieces.push(terrace(field));
      const { x, z } = miamiToWorld(shade.x, shade.z);
      transform.makeRotationY(shade.yaw).setPosition(x, miamiGroundY(x, z, field), z);
      // Cream piers with recessed bands, paired teal lintels and thirteen exposed fins.
      const beam = shade.beam;
      for (const v of shade.rails) {
        for (const u of shade.posts) {
          box(u, 0.055, v, 0.54, 0.59, 0.54, 0xd4c2a0);
          box(u, 1.63, v, 0.38, 2.58, 0.38, CREAM);
          box(u, 0.39, v, 0.49, 0.09, 0.49, JADE);
          box(u, beam - 0.18, v, 0.46, 0.1, 0.46, JADE);
          box(u, beam - 0.065, v, 0.63, 0.13, 0.56, CREAM);
        }
        box(0, beam + 0.16, v, 15.74, 0.32, 0.4, CREAM);
        for (const side of [-1, 1]) box(0, beam + 0.13, v + side * 0.206, 15.74, 0.074, 0.018, JADE);
      }
      for (let i = -6; i <= 6; i++) {
        box(i * 1.23, beam + 0.435, 0, 0.25, 0.23, 7.04, CREAM);
        for (const end of [-1, 1]) box(i * 1.23, beam + 0.32, end * 3.05, 0.25, 0.2, 0.64, CREAM, end * -0.17);
      }
      for (const u of shade.seats) {
        for (const side of [-1, 1]) box(u + side * 1.17, 0.095, shade.seatZ, 0.24, 0.67, 0.54, CREAM);
        for (let i = -2; i <= 2; i++) box(u, 0.455, shade.seatZ + i * 0.118, 3.04, 0.07, 0.104, i % 2 ? 0xc08753 : 0xa96d41);
      }
    } else if ('bench' in stop) {
      const [bx, bz, yaw] = stop.bench;
      const { x, z } = miamiToWorld(bx, bz);
      transform.makeRotationY(yaw).setPosition(x, miamiGroundY(x, z, field), z);
      // Seaward-facing teak slats on dark cast-metal shoes, reclining backs and rounded arm rails.
      const teak = [0x9d5937, 0xc48249, 0xb97242, 0xd19658];
      const first = Math.abs(Math.round(bz)) % 4;
      for (let j = 0; j < 5; j++) box(0, 0.435, j * 0.115 - 0.23, 2.08, 0.064, 0.101, teak[(j + first) % 4]!);
      for (let j = 0; j < 3; j++) box(0, 0.595 + j * 0.139, -0.19 - j * 0.028,
        2.08, 0.122, 0.055, teak[(j + first) % 4]!, -0.2);
      for (const side of [-1, 1]) {
        const u = side * 0.82;
        box(u, 0.11, 0, 0.085, 0.52, 0.32, OXIDE);
        box(u, 0.365, 0, 0.11, 0.08, 0.57, JADE);
        box(u, 0.65, -0.27, 0.07, 0.6, 0.07, JADE, -0.2);
        box(u, 0.56, 0.2, 0.05, 0.23, 0.05, JADE);
        add(new THREE.CylinderGeometry(0.036, 0.036, 0.49, 8).rotateX(Math.PI / 2).translate(u, 0.68, 0.01), JADE);
      }
      for (const side of (first % 2 ? [1, -1] : [-1])) {
        rosette(1.23 * side, -0.16, 1, first, first > 1 ? 0x64843c : 0x40805a);
        rosette(1.24 * side, 0.19, 0.58, first + side, 0x86a444, first === 2);
      }
    } else {
      const i = stop.entry;
      const [, sx, sz] = LUMMUS_ENTRIES[i]!;
      const { x, z } = miamiToWorld(sx, sz);
      transform.makeRotationY(-Math.PI / 2).setPosition(x, miamiGroundY(x, z, field), z);
      box(0, 0.09, 0, 1.18, 0.5, 0.38, CREAM);
      box(0, 0.36, 0, 1.16, 0.06, 0.36, BRASS);
      box(0, 1.18, 0, 1.08, 1.59, 0.23, JADE);
      for (const side of [-1, 1]) {
        rosette(side * 0.803, -0.04, 0.88, i + side, 0x396942);
        rosette(side * 0.702, 0.23, 0.57, i - side, 0x86a347, true);
        rosette(side * 0.689, -0.28, 0.55, i + 1.1, 0xa5b345, i % 2 === 0);
        box(side * 0.516, 1.2, 0, 0.085, 1.65, 0.31, CREAM);
        add(new THREE.PlaneGeometry(0.94, 1.48).rotateY(side === 1 ? 0 : Math.PI).translate(0, 1.18, side * 0.12), 0xffffff, i);
      }
      for (let step = 0; step < 3; step++) box(0, 2 + step * 0.072, 0, 1.16 - step * 0.24, 0.072, 0.34, step === 1 ? JADE : CREAM);
    }
  }
  const geometry = mergeGeometries(pieces);
  for (const g of pieces) g.dispose();
  geometry.computeBoundingSphere();
  return geometry;
}

interface Stretch {
  x: number;
  z: number;
  r: number;
  name: string;
  build: () => THREE.BufferGeometry;
  material: THREE.Material;
  mesh?: THREE.Mesh;
}

/** Wait for the adjoining height tiles before building each stretch. Camera movement
 * only changes visibility. The entire set is reclaimed when Lummus leaves the scene. */
export class LummusPromenade {
  readonly group = new THREE.Group();
  private readonly stretches: Stretch[] = [];
  private readonly reach: number;
  private readonly shade = new THREE.MeshBasicNodeMaterial({
    map: palmShade(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1,
  });
  private readonly painted = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, map: wayfinding(), roughness: 0.74, side: THREE.DoubleSide,
  });
  private readonly gym = new THREE.MeshStandardNodeMaterial({
    vertexColors: true, roughness: 0.69, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
  });
  private readonly opacity: number;
  private readonly propShadows: boolean;
  private readonly low: boolean;
  private planted = false;

  constructor(private readonly field: MiamiGroundField | null, profile: QualityProfile, private readonly park: LummusDressing['park']) {
    const low = profile.tier === 'low';
    this.low = low;
    this.group.name = 'lummus-promenade';
    this.reach = low ? 118 : 184;
    this.propShadows = profile.propShadows;
    this.opacity = low ? 0.95 : 0.65;
    this.setNight(0);
    const areas = new Map<number, { stops: Stop[]; bounds: THREE.Box2 }>();
    const area = (x: number, z: number) => {
      const key = sectionAt(z);
      let entry = areas.get(key);
      if (!entry) {
        entry = { stops: [], bounds: new THREE.Box2() };
        areas.set(key, entry);
      }
      entry.bounds.expandByPoint(new THREE.Vector2(x, z));
      return entry;
    };
    const pavilion = area(shade.x, shade.z);
    pavilion.stops.push({ shade: true });
    pavilion.bounds.expandByPoint(new THREE.Vector2(shade.x - 8, shade.z - 5));
    pavilion.bounds.expandByPoint(new THREE.Vector2(shade.x + 8, shade.z + 5));
    for (const bench of LUMMUS_BENCHES) area(bench[0], bench[1]).stops.push({ bench });
    LUMMUS_ENTRIES.forEach(([, x, z], entry) => area(x, z).stops.push({ entry }));
    for (const mat of MATS) {
      const [x, z, endX, endZ] = mat;
      const section = area(x, z);
      section.bounds.expandByPoint(new THREE.Vector2(endX, endZ));
      section.stops.push({ mat });
    }
    for (const { stops, bounds } of areas.values()) {
      const p = bounds.getCenter(new THREE.Vector2());
      const site = { ...miamiToWorld(p.x, p.y), r: p.distanceTo(bounds.max) + 5 };
      this.stretches.push({ ...site, name: 'lummus-rests', material: this.painted, build: () => fixtures(stops, field) });
    }
    this.stretches.push({
      ...miamiToWorld(LUMMUS_GYM.x, LUMMUS_GYM.z), r: 16, name: 'muscle-beach', material: this.gym, build: () => lummusGym(field, low),
    });
  }

  setNight(value: number): void {
    this.shade.opacity = this.opacity * (1 - 0.54 * value);
  }

  // Wait for the district table. Its tile order also determines which clump palms appear on Low.
  private addShade(trees: MiamiTreeRecords): void {
    this.planted = true;
    const strips = new Map<number, { palms: number[]; bounds: THREE.Box2 }>();
    const coconut = MIAMI_TREE_SPECIES.indexOf('coconut');
    const omitted = this.low ? lowClumpOmissions(trees) : null;
    const ground = new THREE.Box2().setFromPoints(this.park.map(([x, z]) => new THREE.Vector2(x, z)));
    const point = new THREE.Vector2();
    for (let i = 0; i < trees.count; i++) {
      if (trees.species[i] !== coconut || omitted?.[i]) continue;
      const { x, z } = miamiToLocal(trees.x[i]!, trees.z[i]!);
      if (!ground.containsPoint(point.set(x, z)) || !inLummusRing(this.park, x, z)) continue;
      const key = sectionAt(z);
      let strip = strips.get(key);
      if (!strip) {
        strip = { palms: [], bounds: new THREE.Box2() };
        strips.set(key, strip);
      }
      strip.bounds.expandByPoint(point);
      strip.palms.push(x, z, trees.height[i]!);
    }
    for (const { palms, bounds } of strips.values()) {
      const p = bounds.getCenter(new THREE.Vector2());
      this.stretches.push({
        ...miamiToWorld(p.x, p.y), r: p.distanceTo(bounds.max) + 5, name: 'lummus-palm-shade',
        material: this.shade, build: () => shadedLawn(palms, this.field),
      });
    }
  }

  update(x: number, z: number, trees?: MiamiTreeRecords): void {
    if (trees && !this.planted) this.addShade(trees);
    let next: Stretch | undefined;
    let nearest = Infinity;
    for (const s of this.stretches) {
      const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
      const visible = d2 < (this.reach + s.r) ** 2;
      if (s.mesh) {
        s.mesh.visible = visible;
      } else if (visible && d2 < nearest && !groundPending(this.field, s.x - s.r, s.x + s.r, s.z - s.r, s.z + s.r)) {
        next = s;
        nearest = d2;
      }
    }
    // Build at most one stretch per frame, even when standing still at a new arrival.
    if (!next) return;
    const mesh = new THREE.Mesh(next.build(), next.material);
    mesh.name = next.name;
    mesh.receiveShadow = next.material !== this.shade;
    mesh.castShadow = this.propShadows && mesh.receiveShadow;
    this.group.add(mesh);
    next.mesh = mesh;
  }

  dispose(): void {
    for (const s of this.stretches) s.mesh?.geometry.dispose();
    this.stretches.length = 0;
    this.group.clear();
    for (const material of [this.shade, this.painted, this.gym]) {
      material.map?.dispose();
      material.dispose();
    }
  }
}

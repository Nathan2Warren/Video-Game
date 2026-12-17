import { BEACH_PROP } from '@game/shared/miami-furniture-physics';
import type { StreetPoses } from '../props-view';
import { StreetInstances } from './street-instances';
import * as THREE from 'three/webgpu';
import { attribute, float, texture, uniform, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { OCEAN_DRIVE_CAFES, OD_CAFE, odCafeStrings, type OceanDriveCafes } from '@game/shared/miami-ocean-drive-cafes';
import type { AssetLibrary } from '../assets';
import { CAFE_CHAIR, CAFE_CHAIR_FRAME, cafePartColour, cafePartGeometry, cafeTableParts, type CafePart } from '../cafe-furniture';
import { drawSignLabel, signCanvas } from '../signs';
import type { QualityProfile } from '../quality';

/**
 * Ocean Drive's sidewalk café terraces (#1449; shared ocean-drive-cafes.ts places them): Caffè Lanterna's marble bistro
 * tables and chairs (cafe-furniture.ts) in two- and four-chair groups under fabric umbrellas in the hotels' colours
 * (on tight sidewalks a row of small two-tops along the kerb under small oval parasols, the same meshes scaled), a
 * hostess stand and a chalk menu board at each terrace, string lights between the umbrella poles and a warm cove strip
 * under each terrace hotel's porch lip. Four draws: one instanced mesh each for the tables (with the umbrella poles),
 * the chairs (seats tinted per hotel) and the umbrellas (tinted per hotel), picked again round the camera as it moves
 * (the Lummus pattern), and one merged mesh with the stands, boards, string lights and coves, whose bulbs and strips
 * glow at night (emissive only: no lights).
 */

export const OCEAN_DRIVE_CAFE_MODEL = 'props/street/ocean-drive-cafe';
const REACH = { low: 120, medium: 200, high: 260 } as const;
const REPICK = 6;
/** Numbers per instanced item: world x, z, ground y, yaw, scale x, scale z. */
const ITEM = 6;
/** The menu boards' atlas: cells across and down a 1024 px square (the last cell stays white for the plain parts). */
const ATLAS = 1024;
const COLS = 12;
const ROWS = 8;
const CELL_W = Math.floor(ATLAS / COLS);
const CELL_H = ATLAS / ROWS;
const WOOD = new THREE.Color(0x6b4a2e);
const WOOD_DARK = new THREE.Color(0x3a2a1c);
const BRASS = new THREE.Color(0xb08a4a);
const WIRE = new THREE.Color(0x3a3833);
const BULB = new THREE.Color(0xffd9a0);
const COVE = new THREE.Color(0xffc27a);
const POLE = new THREE.Color(0xd9d4c7);
/** Our own menu lines (no brand), picked per terrace. */
const MENU = ['Café cubano 4', 'Cortadito 5', 'Mojito 14', 'Piña colada 15', 'Ceviche 19', 'Stone crab MP', 'Cuban sandwich 16', 'Conch fritters 13', 'Key lime pie 9', 'Mahi tacos 18', 'Croquetas 11', 'Frosé 15', 'Churrasco 34', 'Lobster roll 29', 'Guava pastelito 5', 'Sangria 13'];

interface Kind {
  base: number;
  mesh: THREE.InstancedMesh;
  /** World x, z, ground y, yaw, scale across (local x) and along (local z) per item (ITEM numbers each). */
  items: Float32Array;
  colours: Float32Array | null;
}

/** Geometry with a vertex colour and a glow (0: unlit, 1: lit at night) on every vertex, no uv. */
function coloured(g: THREE.BufferGeometry, c: THREE.Color, glow = 0, uvAt: [number, number] | 'keep' | null = null): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  const count = n.getAttribute('position').count;
  const col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) col.set([c.r, c.g, c.b], i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(col, 3));
  n.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(glow), 1));
  if (uvAt === 'keep') return n;
  if (uvAt) {
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) uv.set(uvAt, i * 2);
    n.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  } else n.deleteAttribute('uv');
  return n;
}

type CafeAssets = Pick<AssetLibrary, 'has' | 'gltf'>;
const WHITE_UV: [number, number] = [1 - 0.5 / ATLAS, 0.5 / ATLAS];

/**
 * The CC0 kit has four named meshes in metres. Bake the library's quantisation transforms into private, non-indexed
 * geometry. The canopy takes its instance tint. Host and frame sample the white texel. Both menu faces read upright.
 */
function cafeKit(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const meshes = ['Canopy', 'Host', 'Frame', 'Menu'].map((name) => scene.getObjectByName(name) as THREE.Mesh | undefined);
  if (meshes.some((m) => !m?.isMesh || !m.geometry.attributes.color || !m.geometry.attributes.normal)) return null;
  const part = (mesh: THREE.Mesh, menu = false): THREE.BufferGeometry => {
    const source = mesh.geometry;
    const count = source.index?.count ?? source.getAttribute('position').count;
    const g = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'color']) {
      const src = source.getAttribute(name);
      const dst = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
      for (let i = 0; i < count; i++) {
        const j = source.index?.getX(i) ?? i;
        dst.setXYZ(i, src.getX(j), src.getY(j), src.getZ(j));
      }
      g.setAttribute(name, dst);
    }
    g.applyMatrix4(mesh.matrixWorld);
    if (mesh.name === 'Canopy') return g;
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count), 1));
    const uv = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
    if (menu) {
      g.computeBoundingBox();
      const { min, max } = g.boundingBox!;
      const p = g.getAttribute('position');
      for (let i = 0; i < count; i++) {
        const u = (p.getX(i) - min.x) / (max.x - min.x);
        uv.setXY(i, p.getZ(i) < 0 ? 1 - u : u, (p.getY(i) - min.y) / (max.y - min.y));
      }
    } else {
      for (let i = 0; i < count; i++) uv.setXY(i, ...WHITE_UV);
    }
    g.setAttribute('uv', uv);
    return g;
  };
  return { canopy: part(meshes[0]!), host: part(meshes[1]!), frame: part(meshes[2]!), menu: part(meshes[3]!, true) };
}

export class OceanDriveCafesView {
  readonly group = new THREE.Group();
  private readonly falls = new StreetInstances();
  private readonly kinds: Kind[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly night = uniform(0);
  private readonly at = new THREE.Vector2(Infinity, Infinity);
  private readonly reach: number;
  private readonly strings: { id: number; start: number; end: number; saved?: Float32Array }[] = [];
  private fixtures?: THREE.BufferGeometry;

  readonly ready: Promise<void>;
  private disposed = false;

  constructor(field: MiamiGroundField | null, profile: QualityProfile, assets: CafeAssets | null = null, data: OceanDriveCafes = OCEAN_DRIVE_CAFES) {
    this.group.name = 'miami-ocean-drive-cafes';
    this.reach = REACH[profile.tier as keyof typeof REACH] ?? REACH.low;
    if (assets?.has(OCEAN_DRIVE_CAFE_MODEL)) {
      this.ready = assets.gltf(OCEAN_DRIVE_CAFE_MODEL).then(
        ({ scene }) => { if (!this.disposed) this.build(field, profile, data, cafeKit(scene)); },
        () => { if (!this.disposed) this.build(field, profile, data, null); },
      );
    } else {
      this.build(field, profile, data, null);
      this.ready = Promise.resolve();
    }
  }

  private build(field: MiamiGroundField | null, profile: QualityProfile, data: OceanDriveCafes, kit: ReturnType<typeof cafeKit>): void {
    const low = profile.tier === 'low';
    const shadows = !low && profile.propShadows;
    const ground = (x: number, z: number): number => miamiGroundY(x, z, field);
    const world = (x: number, z: number): [number, number, number] => {
      const w = miamiToWorld(x, z);
      return [w.x, ground(w.x, w.z), w.z];
    };

    // ---- Tables (with the umbrella pole), chairs and umbrellas: instanced.
    const n = data.tables.length / 5;
    const tables = new Float32Array(n * ITEM);
    // (The kerbside rows' parasols are small ovals, longer along the kerb than across it.)
    const shades = new Float32Array(n * ITEM);
    const row = new Set(data.kerbside);
    const chairs: number[] = [];
    const chairTint: number[] = [];
    const shadeTint = new Float32Array(n * 3);
    const tint = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const [x, z, yaw, seats, t] = data.tables.slice(i * 5, i * 5 + 5) as [number, number, number, number, number];
      const [wx, wy, wz] = world(x, z);
      const kerbside = row.has(i);
      const spec = kerbside ? OD_CAFE.kerbside : seats === 4 ? OD_CAFE.table4 : OD_CAFE.table2;
      const k = spec.r / OD_CAFE.table4.r;
      tables.set([wx, wz, wy, yaw, k, k], i * ITEM);
      const R = OD_CAFE.umbrellaR;
      shades.set([wx, wz, wy, yaw, ...(kerbside ? [OD_CAFE.kerbside.shadeAcross / R, OD_CAFE.kerbside.shadeAlong / R] : [k, k])], i * ITEM);
      const terrace = data.terraces[t]!;
      tint.setHex(terrace.umbrella).toArray(shadeTint, i * 3);
      const [tx, tz] = [Math.sin(yaw), Math.cos(yaw)];
      const offs: [number, number][] = seats === 4 ? [[1, 0], [-1, 0], [0, 1], [0, -1]] : [[1, 0], [-1, 0]];
      for (const [al, ac] of offs) {
        const cx = x + (tx * al - tz * ac) * spec.seat;
        const cz = z + (tz * al + tx * ac) * spec.seat;
        const [cwx, cwy, cwz] = world(cx, cz);
        chairs.push(cwx, cwz, cwy, Math.atan2(x - cx, z - cz), 1, 1);
        tint.setHex(terrace.seat);
        chairTint.push(tint.r, tint.g, tint.b);
      }
    }
    const solidMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, name: 'od-cafe-furniture' }));
    const shade = attribute<'vec3'>('shade', 'vec3');
    solidMat.roughnessNode = shade.x;
    solidMat.metalnessNode = shade.y;
    const furniture = (parts: readonly CafePart[], seat: number, extra: THREE.BufferGeometry[] = []): THREE.BufferGeometry => {
      const geos = parts.map((p) => {
        const g = coloured(cafePartGeometry(p, low && p.shape === 'cyl' ? Math.min(p.seg, 10) : undefined), new THREE.Color(cafePartColour(p, seat, CAFE_CHAIR_FRAME)));
        g.deleteAttribute('glow');
        const count = g.getAttribute('position').count;
        const sh = new Float32Array(count * 3);
        for (let k = 0; k < count; k++) sh.set([p.rough, 'metal' in p ? (p.metal ?? 0) : 0, 0], k * 3);
        g.setAttribute('shade', new THREE.BufferAttribute(sh, 3));
        return g;
      });
      return this.merge([...geos, ...extra]);
    };
    // The umbrella's pole, from the table top to the finial (with the table: one instance a group).
    const rod = (r: number, y0: number, y1: number, c: THREE.Color): THREE.BufferGeometry => {
      const g = coloured(new THREE.CylinderGeometry(r, r, y1 - y0, 6, 1, true).translate(0, (y0 + y1) / 2, 0), c);
      g.deleteAttribute('glow');
      g.setAttribute('shade', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(0.4), 3));
      return g;
    };
    // The pole, and the thin dark light mast it carries on above the canopy.
    const pole = this.merge([rod(0.022, 0.76, OD_CAFE.poleTop, POLE), rod(0.016, OD_CAFE.poleTop, OD_CAFE.mastTop, POLE)]);
    const tableParts = cafeTableParts(OD_CAFE.table4.r).filter((p) => !(low && p.shape === 'ball'));
    this.kind(BEACH_PROP.table, 'od-cafe-tables', furniture(tableParts, 0xffffff, [pole.clone()]), solidMat, tables, null, shadows);
    // Chairs: the seat white, tinted per hotel by the instance colour (the dark frame stays near black).
    this.kind(BEACH_PROP.chair, 'od-cafe-chairs', furniture(CAFE_CHAIR, 0xffffff), solidMat, Float32Array.from(chairs), Float32Array.from(chairTint), shadows);
    // One market canopy with its ribs and valance, tinted per hotel. Keep the old shape for a missing model.
    this.kind(BEACH_PROP.table, 'od-cafe-umbrellas', kit ? this.own(kit.canopy) : this.umbrella(), this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92, side: THREE.DoubleSide, name: 'od-cafe-fabric' })), shades, shadeTint, shadows);

    // ---- The merged mesh: stands, boards, string lights and coves.
    const parts: THREE.BufferGeometry[] = [];
    // (No canvas in unit tests: the boards are then plain.)
    const atlas = typeof document === 'undefined' ? null : signCanvas(ATLAS, ATLAS, 26);
    const ctx = atlas?.ctx;
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, ATLAS, ATLAS);
    }
    const white = WHITE_UV;
    const put = (g: THREE.BufferGeometry, x: number, z: number, yaw: number): void => {
      const [wx, wy, wz] = world(x, z);
      parts.push(g.rotateY(yaw).translate(wx, wy, wz));
    };
    for (let i = 0; i < data.stands.length; i += 4) {
      const [x, z, yaw] = data.stands.slice(i, i + 3) as [number, number, number];
      const { w, d, h } = OD_CAFE.stand;
      // A wooden podium, its sloping top toward the host (local -z), a brass reading lamp that glows at night.
      put(this.merge([
        ...(kit ? [kit.host.clone()] : [
          coloured(new THREE.BoxGeometry(w, h - 0.08, d).translate(0, (h - 0.08) / 2, 0), WOOD, 0, white),
          coloured(new THREE.BoxGeometry(w + 0.06, 0.04, d + 0.04).translate(0, 0.02, 0), WOOD_DARK, 0, white),
          coloured(new THREE.BoxGeometry(w + 0.08, 0.04, d + 0.1).rotateX(-0.25).translate(0, h - 0.04, -0.02), WOOD_DARK, 0, white),
          coloured(new THREE.BoxGeometry(w - 0.08, 0.5, 0.012).translate(0, 0.55, d / 2 + 0.006), BRASS, 0, white),
        ]),
        coloured(new THREE.CylinderGeometry(0.012, 0.012, 0.32, 5).translate(w / 2 - 0.08, h + 0.05, -0.05), BRASS, 0, white),
        coloured(new THREE.ConeGeometry(0.06, 0.06, 8, 1, true).translate(w / 2 - 0.08, h + 0.24, -0.05), BRASS, 0, white),
        coloured(new THREE.SphereGeometry(0.025, 6, 4).translate(w / 2 - 0.08, h + 0.2, -0.05), BULB, 1, white),
      ]), x, z, yaw);
    }
    for (let i = 0; i < data.boards.length; i += 4) {
      const [x, z, yaw, t] = data.boards.slice(i, i + 4) as [number, number, number, number];
      const terrace = data.terraces[t]!;
      const cell = i / 4;
      if (cell >= COLS * ROWS - 1) break;
      const [cx, cy] = [(cell % COLS) * CELL_W, Math.floor(cell / COLS) * CELL_H];
      if (ctx) this.chalk(ctx, terrace, cx, cy);
      const [u0, u1, v0, v1] = [cx / ATLAS, (cx + CELL_W) / ATLAS, 1 - (cy + CELL_H) / ATLAS, 1 - cy / ATLAS];
      if (kit) {
        const menu = kit.menu.clone();
        const uv = menu.getAttribute('uv');
        for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
        put(this.merge([kit.frame.clone(), menu]), x, z, yaw);
        continue;
      }
      // Plain A-frame fallback.
      const { w, d, h: bh } = OD_CAFE.board;
      const lean = Math.atan2(d / 2, bh);
      const face = (side: 1 | -1): THREE.BufferGeometry => {
        const g = new THREE.PlaneGeometry(w, bh / Math.cos(lean));
        const uv = g.getAttribute('uv');
        for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
        g.rotateX(-lean).translate(0, bh / 2, d / 4);
        if (side < 0) g.rotateY(Math.PI);
        return coloured(g, new THREE.Color(1, 1, 1), 0, 'keep');
      };
      const front = face(1);
      const back = face(-1);
      put(this.merge([front, back, coloured(new THREE.BoxGeometry(w + 0.04, 0.03, 0.05).translate(0, bh, 0), WOOD_DARK, 0, white)]), x, z, yaw);
    }
    kit?.host.dispose();
    kit?.frame.dispose();
    kit?.menu.dispose();
    // String lights: a sagging wire from pole top to pole top, warm bulbs along it.
    const starts: number[] = [];
    const spans = odCafeStrings(data, OD_CAFE.stringSpan, starts);
    let vertex = parts.reduce((n, g) => n + g.getAttribute('position').count, 0);
    // (Festoon globes drawn a little large, and glowing twice as hard as the coves, so they read as points of light from the walk.)
    const bulb = (): THREE.BufferGeometry => new THREE.IcosahedronGeometry(0.065, 0);
    for (let i = 0; i < spans.length; i += 4) {
      const first = parts.length;
      const [a, b] = [world(spans[i]!, spans[i + 1]!), world(spans[i + 2]!, spans[i + 3]!)];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const at = (t: number): THREE.Vector3 => new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + OD_CAFE.mastTop - 0.03 - Math.min(0.4, (OD_CAFE.sag * len) / 4) * 4 * t * (1 - t), a[2] + (b[2] - a[2]) * t);
      const steps = 8;
      for (let k = 0; k < steps; k++) {
        const [p, q] = [at(k / steps), at((k + 1) / steps)];
        const dir = new THREE.Vector3().subVectors(q, p);
        const wire = new THREE.CylinderGeometry(0.012, 0.012, dir.length(), 4, 1, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
        parts.push(coloured(wire.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2), WIRE, 0, white));
      }
      const bulbs = Math.max(2, Math.round(len / OD_CAFE.bulbEvery));
      for (let k = 1; k < bulbs; k++) {
        const p = at(k / bulbs);
        parts.push(coloured(bulb().translate(p.x, p.y - 0.07, p.z), BULB, 4, white));
      }
      const start = vertex;
      for (let j = first; j < parts.length; j++) vertex += parts[j]!.getAttribute('position').count;
      this.strings.push({ id: BEACH_PROP.table + starts[i / 4]!, start: start * 3, end: vertex * 3 });
    }
    // Cove strips: a warm line under each terrace porch's lip, facing the street.
    for (let i = 0; i < data.coves.length; i += 5) {
      const [a, b] = [world(data.coves[i]!, data.coves[i + 1]!), world(data.coves[i + 2]!, data.coves[i + 3]!)];
      const top = Math.max(0.12, data.coves[i + 4]!);
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const yaw = Math.atan2(b[0] - a[0], b[2] - a[2]);
      const strip = new THREE.BoxGeometry(0.05, 0.045, Math.max(0.1, len - 0.3));
      const y = Math.min(a[1], b[1]) + top - 0.09;
      parts.push(coloured(strip.rotateY(yaw).translate((a[0] + b[0]) / 2, y, (a[2] + b[2]) / 2), COVE, 1, white));
    }
    const staticMat = this.own(new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0, name: 'od-cafe-static' }));
    const glow = attribute<'float'>('glow', 'float');
    if (atlas) {
      const map = this.own(new THREE.CanvasTexture(atlas.canvas));
      map.colorSpace = THREE.SRGBColorSpace;
      map.anisotropy = 4;
      staticMat.colorNode = texture(map).rgb.mul(vertexColor().rgb);
    } else staticMat.colorNode = vertexColor().rgb;
    staticMat.emissiveNode = vertexColor().rgb.mul(glow).mul(this.night.mul(float(2.4)).add(float(0.05)));
    if (parts.length) {
      const merged = this.fixtures = this.merge(parts);
      const mesh = new THREE.Mesh(merged, staticMat);
      mesh.name = 'od-cafe-static';
      mesh.castShadow = false;
      mesh.receiveShadow = !low;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      this.group.add(mesh);
    }
  }

  /** A menu board's face on the atlas. */
  private chalk(ctx: CanvasRenderingContext2D, terrace: OceanDriveCafes['terraces'][number], cx: number, cy: number): void {
    const hx = (v: number): string => `#${v.toString(16).padStart(6, '0')}`;
    // The board's face: a chalkboard in a wooden frame, the hotel's name in its colour, four lines of our own menu.
    ctx.fillStyle = '#5a3d26';
    ctx.fillRect(cx, cy, CELL_W, CELL_H);
    ctx.fillStyle = '#1f2a25';
    ctx.fillRect(cx + 5, cy + 5, CELL_W - 10, CELL_H - 10);
    drawSignLabel(ctx, terrace.name.toUpperCase(), hx(terrace.umbrella === 0xffffff || terrace.umbrella > 0xe0e0e0 ? 0xf2d28c : terrace.umbrella), cx + CELL_W / 2, cy + 20, CELL_W - 8, 15);
    let h = 0;
    for (const ch of terrace.hotel) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    for (let k = 0; k < 4; k++) drawSignLabel(ctx, MENU[(h + k * 5) % MENU.length]!, '#ece8dc', cx + CELL_W / 2, cy + 46 + k * 19, CELL_W - 12, 12);
  }

  /** The umbrella's canopy (eight panels from the apex to the rim), its valance and its finial; white, uv-less. */
  private umbrella(): THREE.BufferGeometry {
    const R = OD_CAFE.umbrellaR;
    const rim = OD_CAFE.umbrellaRim;
    const apex = rim + 0.42;
    const pos: number[] = [];
    const nrm: number[] = [];
    const panels = 8;
    for (let i = 0; i < panels; i++) {
      const [a0, a1] = [((i + 0.5) / panels) * Math.PI * 2, ((i + 1.5) / panels) * Math.PI * 2];
      const [x0, z0, x1, z1] = [Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R];
      const am = (a0 + a1) / 2;
      // Panel normal: out and up.
      const [nx, ny, nz] = [Math.cos(am) * 0.42, R, Math.sin(am) * 0.42];
      const l = Math.hypot(nx, ny, nz);
      pos.push(0, apex, 0, x1, rim, z1, x0, rim, z0);
      for (let k = 0; k < 3; k++) nrm.push(nx / l, ny / l, nz / l);
      // The valance: a 0.16 m flap under the rim.
      pos.push(x0, rim, z0, x1, rim, z1, x1, rim - 0.16, z1, x0, rim, z0, x1, rim - 0.16, z1, x0, rim - 0.16, z0);
      for (let k = 0; k < 6; k++) nrm.push(Math.cos(am), 0, Math.sin(am));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    const finial = new THREE.SphereGeometry(0.04, 6, 4).translate(0, apex + 0.02, 0).toNonIndexed();
    finial.deleteAttribute('uv');
    const merged = mergeGeometries([g, finial], false)!;
    g.dispose();
    finial.dispose();
    const col = new Float32Array(merged.getAttribute('position').count * 3).fill(1);
    merged.setAttribute('color', new THREE.BufferAttribute(col, 3));
    merged.computeBoundingSphere();
    return this.own(merged);
  }

  private own<T extends { dispose(): void }>(x: T): T {
    this.owned.push(x);
    return x;
  }

  private merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const g = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!g) throw new Error('ocean drive cafes: parts would not merge');
    g.computeBoundingSphere();
    return this.own(g);
  }

  private kind(base: number, name: string, geometry: THREE.BufferGeometry, material: THREE.Material, items: Float32Array, colours: Float32Array | null, shadows: boolean): Kind {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length / ITEM));
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    // Instances span the street: the picks keep them near the camera, so the mesh itself isn't culled.
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const k = { base, mesh, items, colours };
    this.kinds.push(k);
    return k;
  }

  /** Draw counts for tests: the instanced kinds and the merged mesh. */
  get draws(): number {
    return this.group.children.filter((c) => c.visible).length;
  }

  setNight(value: number): void {
    this.night.value = value;
  }

  /** Drop only spans whose supports fell. Degenerate their triangles in the
   * merged draw until both tables stand again, keeping the original positions. */
  private updateStrings(street?: StreetPoses): void {
    if (!this.fixtures) return;
    const position = this.fixtures.getAttribute('position') as THREE.BufferAttribute;
    const points = position.array as Float32Array;
    for (const span of this.strings) {
      const down = street?.poses.has(span.id) || street?.poses.has(span.id + 1);
      if (down && !span.saved) {
        span.saved = points.slice(span.start, span.end);
        points.fill(0, span.start, span.end);
      } else if (!down && span.saved) {
        points.set(span.saved, span.start);
        delete span.saved;
      } else continue;
      position.needsUpdate = true;
    }
  }

  /** Picks each kind's instances within reach of the camera, once it has moved REPICK metres. */
  update(camera: THREE.Vector3, street?: StreetPoses): void {
    if (!this.kinds.length || !this.falls.repick(street, Math.hypot(camera.x - this.at.x, camera.z - this.at.y) >= REPICK)) return;
    this.updateStrings(street);
    this.at.set(camera.x, camera.z);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    for (const { base, items, mesh, colours } of this.kinds) {
      let n = 0;
      for (let i = 0; i < items.length / ITEM; i++) {
        const o = i * ITEM;
        const x = items[o]!;
        const z = items[o + 1]!;
        if (Math.hypot(x - camera.x, z - camera.z) > this.reach) continue;
        const pose = street?.poses.get(base + i);
        if (pose) this.falls.bind(mesh, n, pose, new THREE.Matrix4().makeScale(items[o + 4]!, 1, items[o + 5]!));
        else mesh.setMatrixAt(n, m.compose(p.set(x, items[o + 2]!, z), q.setFromAxisAngle(up, items[o + 3]!), s.set(items[o + 4]!, 1, items[o + 5]!)));
        if (colours) mesh.setColorAt(n, c.fromArray(colours, i * 3));
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (colours && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const k of this.kinds) {
      k.mesh.removeFromParent();
      k.mesh.dispose();
    }
    this.kinds.length = 0;
    this.group.removeFromParent();
    this.group.clear();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}

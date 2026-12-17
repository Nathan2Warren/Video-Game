import { BEACH_PROP } from '@game/shared/miami-furniture-physics';
import type { StreetPoses } from '../props-view';
import { StreetInstances } from './street-instances';
import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, instancedBufferAttribute, instanceIndex, ivec2, mix, positionLocal, textureLoad, uniform, vec3, vertexIndex } from 'three/tsl';
import { miamiGroundY, type MiamiGroundField } from '@game/shared';
import { MIAMI_LAMP_SPECS, MIAMI_LAMP_TINT_COLOURS, MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, type MiamiLampRecords, type MiamiLampType } from '@game/shared/miami-tables';
import { litPoolMaterial } from '../lit-pool';

/**
 * Real Miami's street lights (#1440): the `miami/lamps` table's ~14k posts drawn round the camera. Every type is built in
 * code (no model files: a tapered pole, a swept tube arm, a shaped luminaire housing, a round globe on its fitter), one
 * instanced mesh a type with its post and its head in one geometry, and every part of a lamp touching the next: the
 * head's glass carries a `glow` attribute, lit by the night uniform in each lamp's own colour (3000 K in South Beach,
 * 4000 K in Brickell and Downtown, amber on Española Way). No real light joins the scene (DECO-N1; the fixed light pool
 * stays the city's): the light on the ground is a painted pool (lit-pool.ts, one instanced draw), and past the post range
 * only the heads draw at night, as one instanced glowing cross each, so the street grid reads from the causeway and the
 * bay. Instances are picked again whenever the camera has moved a few metres, from the lamps of the 256 m tiles in reach.
 *
 * Draws: the types in reach (two to four in most views), the pools at night, the far heads at night.
 */

/** The heads' glow at full night (times the tint), tuned by eye with the city's lamps (StreetLights' 6). */
const GLOW = 2.4;
/** The painted pools' strength at full night (times lit-pool's gain), as StreetLights' POOL_GLOW. */
const POOL_STRENGTH = 0.22;
/**
 * Each type's share of it: the tall roadway heads throw a wide, even, dimmer pool (their pools overlap along a street
 * lit from both kerbs, and stacked at full strength they washed Brickell Avenue's asphalt out to pale grey).
 */
const POOL_SHARE: Partial<Record<MiamiLampType, number>> = { 'mast-twin': 0.5, cobra: 0.7 };
/** The pools draw within this of the camera (m). */
const POOL_RANGE = 120;
/** Above the paint and paving but below the raised traffic islands (m). */
const POOL_LIFT = 0.13;
/** The far heads draw out to this (m) at night. */
const FAR_RANGE = 2200;
/** A far head's size grows with distance so it stays a couple of pixels wide (m per m). */
const FAR_SIZE = 0.0022;
/** The instances are picked again once the camera has moved this far (m). */
const REPICK = 6;
const REPICK_FAR = 40;

export interface MiamiLampsOptions {
  /** Posts and heads draw within this (m): Low 150, Medium 300 (min of the tier's drawDistance). */
  near: number;
}

/**
 * The pedestrian-scale types (4.5 m and under: lanterns, globes, the wall lanterns and strings of Española Way) draw
 * their posts only this near (m; at most `near`): at 200 m a 4 m lantern is a few pixels, and leaving them out of the far
 * part of the range keeps the draws within budget where five or six types meet (Washington Avenue at Española Way). At
 * night their heads still draw past it, as the far quads.
 */
export const SMALL_LAMP_RANGE = 120;
const SMALL = new Set<MiamiLampType>(['deco-lantern', 'park-lantern', 'ped-pole', 'wall-lantern', 'string-lights']);
/** How far a type's posts draw (m). */
const rangeOf = (type: MiamiLampType, near: number): number => (SMALL.has(type) ? Math.min(near, near < 200 ? 90 : SMALL_LAMP_RANGE) : near);

interface Part {
  g: THREE.BufferGeometry;
  glow: number;
  /** sRGB colour of this part by day. */
  colour: number;
}

/** Opal glass and lens panels by day (sRGB): milky white, not the posts' metal. */
const GLASS = 0xece8dc;
const DARK = 0x1b1b1b;
/** A roadway luminaire's cast housing on a galvanised pole (sRGB). */
const HOUSING = 0xa9adb0;

function part(g: THREE.BufferGeometry, colour: number, glow = 0): Part {
  return { g, glow, colour };
}

/** How an arm-mounted type (cobra, highway, mast) is put together, in its local frame (-z at the street, m). */
interface ArmedLayout {
  /** The pole's radius at the ground. */
  radius: number;
  /** Where the arm leaves the pole, and the pole's top just above it. */
  joint: number;
  top: number;
  /** The luminaire: its length along the arm, its width, its depth, and where its rear (the arm's end) is. */
  length: number;
  width: number;
  depth: number;
  rear: number;
}

export function armedLayout(type: 'cobra' | 'highway' | 'mast-twin'): ArmedLayout {
  const s = MIAMI_LAMP_SPECS[type];
  const big = type !== 'cobra';
  const length = big ? 0.86 : 0.72;
  return {
    radius: big ? 0.14 : 0.1,
    joint: s.height - (big ? 1.15 : 0.9),
    top: s.height - (big ? 0.8 : 0.62),
    length,
    width: big ? 0.38 : 0.32,
    depth: big ? 0.13 : 0.11,
    // The light's centre hangs `arm` out from the pole, plus a little: the housing starts where the arm ends.
    rear: -(s.arm - length * 0.3),
  };
}

/**
 * A roadway luminaire's housing (an LED "cobra head"): `length` long toward -z from its rear at z = 0, flat underneath at
 * y = 0, narrow at the rear where it takes the arm, widening to its full width, with a crowned top and a blunt nose.
 */
function housingGeometry(width: number, depth: number, length: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(1, 1, 1, 2, 1, 4);
  const pos = g.attributes.position!;
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i);
    const v = pos.getY(i);
    // 0 at the rear (the arm), 1 at the nose.
    const t = 0.5 - pos.getZ(i);
    const swell = smooth(Math.min(1, t / 0.45));
    const nose = t > 0.99 ? 0.8 : 1;
    const w = width * (0.36 + 0.64 * swell) * nose;
    const crown = depth * (0.8 + 0.2 * swell) * (t > 0.99 ? 0.55 : 1) * (Math.abs(u) < 0.01 ? 1.18 : 1);
    pos.setXYZ(i, u * w, v > 0 ? crown : 0, -t * length);
  }
  g.computeVertexNormals();
  return g;
}

/** One type's geometry: post, arm and head merged, with a per-vertex colour and glow. Local -z points at the street. */
export function lampGeometry(type: MiamiLampType): THREE.BufferGeometry {
  const s = MIAMI_LAMP_SPECS[type];
  const post = s.colour;
  const parts: Part[] = [];
  const cyl = (r0: number, r1: number, h: number, y: number, seg: number, colour: number, glow = 0, open = true) => parts.push(part(new THREE.CylinderGeometry(r1, r0, h, seg, 1, open).translate(0, y + h / 2, 0), colour, glow));
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, colour: number, glow = 0) => parts.push(part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, glow));
  const cone = (r: number, h: number, y: number, seg: number, colour: number) => parts.push(part(new THREE.ConeGeometry(r, h, seg, 1, true).translate(0, y + h / 2, 0), colour));
  /** A flat cap looking up (a pole's top). */
  const cap = (r: number, y: number, seg: number, colour: number) => parts.push(part(new THREE.CircleGeometry(r, seg).rotateX(-Math.PI / 2).translate(0, y, 0), colour));
  switch (type) {
    case 'deco-lantern': {
      // A fluted cast post on a plinth, a six-sided lantern with a dark cap (Ocean Drive's west sidewalk).
      cyl(0.2, 0.16, 0.7, 0, 8, post);
      cyl(0.085, 0.065, 3.15, 0.7, 8, post);
      cyl(0.11, 0.11, 0.12, 3.85, 8, post, 0, false);
      cyl(0.16, 0.22, 0.5, 3.97, 6, GLASS, 1, false);
      cone(0.3, 0.22, 4.47, 6, post);
      cyl(0.02, 0.02, 0.18, 4.69, 4, post);
      break;
    }
    case 'park-lantern': {
      cyl(0.08, 0.06, 3.05, 0, 6, post);
      cyl(0.13, 0.18, 0.4, 3.05, 6, GLASS, 1, false);
      cone(0.24, 0.18, 3.45, 6, post);
      break;
    }
    case 'ped-pole': {
      // A post-top globe: a flared cast base, a slim tapered shaft, a spun fitter cupping a round opal globe.
      const centre = s.height - 0.1;
      const globe = 0.23;
      const seat = centre - globe * 0.82;
      cyl(0.15, 0.1, 0.5, 0, 8, post);
      cyl(0.115, 0.1, 0.06, 0.5, 8, post);
      cyl(0.07, 0.05, seat - 0.7, 0.56, 8, post);
      cyl(0.05, 0.125, 0.14, seat - 0.14, 12, post);
      cyl(0.135, 0.135, 0.03, seat - 0.005, 12, post, 0, false);
      parts.push(part(new THREE.SphereGeometry(globe, 12, 8).translate(0, centre, 0), GLASS, 1));
      break;
    }
    case 'cobra':
    case 'highway':
    case 'mast-twin': {
      // A tapered pole on a flanged base, an arm sweeping up and out over the street to end level, and at its end a flat
      // luminaire (an LED cobra head) taking the arm in its narrow rear, its lens underneath.
      const a = armedLayout(type);
      const mast = type === 'mast-twin';
      const r = a.radius;
      const tip = r * 0.6;
      cyl(r, tip, a.top, 0, 8, post);
      cap(tip, a.top, 8, post);
      if (mast) {
        // A cast decorative base: a tall flared skirt under a collar.
        cyl(r * 2, r * 1.3, 0.9, 0, 8, post);
        cyl(r * 1.45, r * 1.45, 0.07, 0.9, 8, post, 0, false);
      } else {
        // A square flange plate and the bolt cover over it.
        box(r * 3.4, 0.04, r * 3.4, 0, 0.02, 0, post);
        cyl(r * 1.55, r * 1.2, 0.3, 0.04, 8, post);
      }
      // The arm: out of the pole below its top, up in an arc, level where it enters the luminaire.
      const armR = mast ? 0.05 : 0.04;
      const y = s.height + a.depth * 0.4;
      const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, a.joint, 0), new THREE.Vector3(0, y, a.rear * 0.3), new THREE.Vector3(0, y, a.rear - 0.1));
      parts.push(part(new THREE.TubeGeometry(curve, 6, armR, 6, false), post));
      if (mast) {
        // A straight brace under the arm, from lower on the pole.
        const from = new THREE.Vector3(0, a.joint - 0.85, 0);
        const to = curve.getPoint(0.42);
        const brace = new THREE.CylinderGeometry(0.025, 0.025, from.distanceTo(to), 5, 1, true);
        brace.translate(0, from.distanceTo(to) / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize())).translate(from.x, from.y, from.z);
        parts.push(part(brace, post));
      }
      // A clamp where the arm leaves the pole.
      cyl(tip * 1.35, tip * 1.35, 0.22, a.joint - 0.11, 8, post);
      parts.push(part(housingGeometry(a.width, a.depth, a.length).translate(0, s.height, a.rear), mast ? post : HOUSING));
      // The lens: a panel just under the housing's flat underside, over its wide front part.
      const lens = a.length * 0.6;
      parts.push(part(new THREE.PlaneGeometry(a.width * 0.74, lens).rotateX(Math.PI / 2).translate(0, s.height - 0.015, a.rear - a.length * 0.36 - lens / 2), GLASS, 1));
      break;
    }
    case 'wall-lantern': {
      // On the facade: a bracket out to a small lantern (no post).
      box(0.05, 0.05, 0.35, 0, s.height + 0.25, -0.175, DARK);
      cyl(0.09, 0.12, 0.32, s.height - 0.1, 6, GLASS, 1, false);
      parts[parts.length - 1]!.g.translate(0, 0, -0.35);
      cone(0.15, 0.12, s.height + 0.22, 6, DARK);
      parts[parts.length - 1]!.g.translate(0, 0, -0.35);
      break;
    }
    case 'string-lights': {
      // One metre of string across the street (scaled to the span), sagging 0.35 m in the middle, as a lit strip.
      const n = 8;
      for (let i = 0; i < n; i++) {
        const a = -0.5 + i / n;
        const b = a + 1 / n;
        const sag = (t: number) => -0.35 * (1 - 4 * t * t);
        const y0 = s.height + sag(a);
        const y1 = s.height + sag(b);
        const g = new THREE.BoxGeometry(0.05, 0.05, 1 / n);
        g.rotateX(Math.atan2(y1 - y0, 1 / n) * -1).translate(0, (y0 + y1) / 2, (a + b) / 2);
        parts.push(part(g, GLASS, 1));
      }
      break;
    }
  }
  const out: THREE.BufferGeometry[] = [];
  for (const p of parts) {
    const g = p.g.index ? p.g.toNonIndexed() : p.g;
    if (g !== p.g) p.g.dispose();
    g.deleteAttribute('uv');
    const n = g.attributes.position!.count;
    const c = new THREE.Color().setHex(p.colour, THREE.SRGBColorSpace);
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) colours.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(p.glow), 1));
    out.push(g);
  }
  const merged = mergeGeometries(out)!;
  for (const g of out) g.dispose();
  merged.computeBoundingSphere();
  return merged;
}

/** Triangles of a type's geometry (tests: the budget). */
export function lampTriangles(type: MiamiLampType): number {
  const g = lampGeometry(type);
  const t = g.attributes.position!.count / 3;
  g.dispose();
  return t;
}

/** Where a type's light hangs, in its local frame (the pool goes under it). */
function bulbOffset(type: MiamiLampType): { y: number; z: number } {
  const s = MIAMI_LAMP_SPECS[type];
  if (type === 'wall-lantern') return { y: s.height, z: -0.35 };
  if (type === 'cobra' || type === 'highway' || type === 'mast-twin') {
    const a = armedLayout(type);
    return { y: s.height, z: a.rear - a.length * 0.62 };
  }
  return { y: s.height, z: -0.32 };
}

class TypeMesh {
  readonly mesh: THREE.InstancedMesh;
  readonly tint: THREE.InstancedBufferAttribute;
  readonly material: THREE.MeshStandardNodeMaterial;
  constructor(
    readonly type: MiamiLampType,
    capacity: number,
    night: THREE.Node<'float'>,
  ) {
    const g = lampGeometry(type);
    this.tint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    // Posts and heads: the vertex colour by day, the head's glass glowing in the lamp's own tint at night.
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5 });
    const tint = instancedBufferAttribute(this.tint, 'vec3') as unknown as ReturnType<typeof vec3>;
    const glass = attribute('glow', 'float');
    m.emissiveNode = tint.mul(glass).mul(night).mul(GLOW);
    // Glass and lens panels are smooth opal, not the posts' painted metal.
    m.metalnessNode = mix(float(0.5), float(0), glass);
    m.roughnessNode = mix(float(0.55), float(0.3), glass);
    m.name = `miami-lamps-${type}`;
    this.material = m;
    this.mesh = new THREE.InstancedMesh(g, m, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.name = `miami-lamps-${type}`;
  }
}

export class MiamiLampsView {
  readonly group = new THREE.Group();
  private readonly falls = new StreetInstances();
  private readonly night = uniform(0);
  private readonly types: TypeMesh[] = [];
  private readonly byType: (TypeMesh | undefined)[] = [];
  private readonly pools: THREE.InstancedMesh;
  private readonly poolMaterial: THREE.MeshBasicNodeMaterial;
  private readonly poolTint: THREE.InstancedBufferAttribute;
  private readonly poolHeights: THREE.DataTexture;
  private readonly far: THREE.InstancedMesh;
  private readonly farMaterial: THREE.MeshBasicNodeMaterial;
  private readonly farTint: THREE.InstancedBufferAttribute;
  private readonly tints: THREE.Color[];
  /** Each lamp's foot height (the ground under it), worked out once. */
  private readonly footY: Float32Array;
  private at = { x: Number.NaN, z: Number.NaN };
  private farAt = { x: Number.NaN, z: Number.NaN };
  private nightValue = 0;
  /** What is drawn now (tests and the debug readout). */
  readonly counts = { lamps: 0, near: 0, pools: 0, far: 0, draws: 0 };
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(
    private readonly r: MiamiLampRecords,
    private readonly field: MiamiGroundField | null,
    private readonly options: MiamiLampsOptions,
  ) {
    this.group.name = 'miami-lamps';
    this.counts.lamps = r.count;
    this.tints = MIAMI_LAMP_TINTS.map((t) => new THREE.Color().setHex(MIAMI_LAMP_TINT_COLOURS[t], THREE.SRGBColorSpace));
    this.footY = new Float32Array(r.count);
    for (let i = 0; i < r.count; i++) this.footY[i] = miamiGroundY(r.x[i]!, r.z[i]!, field);

    const perType = new Uint32Array(MIAMI_LAMP_TYPES.length);
    for (let i = 0; i < r.count; i++) perType[r.type[i]!]!++;
    MIAMI_LAMP_TYPES.forEach((type, k) => {
      if (!perType[k]) return;
      // Room for every lamp of the type within reach at once: a dense stretch of Downtown holds a few hundred.
      const t = new TypeMesh(type, Math.min(perType[k]!, 4096), this.night);
      this.types.push(t);
      this.byType[k] = t;
      this.group.add(t.mesh);
    });

    // The painted pools: a disc stretched along the street under each light, tinted.
    // The 240 m diameter touches at most four 256 m tiles. Only the nearby
    // pools need a row of heights, even where the whole district is loaded.
    let fullest = 1;
    for (const [a, b] of r.tiles.values()) fullest = Math.max(fullest, b - a);
    const capacity = Math.min(4096, 4 * fullest);
    this.poolTint = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const poolTint = instancedBufferAttribute(this.poolTint, 'vec3') as unknown as ReturnType<typeof vec3>;
    this.poolMaterial = litPoolMaterial({ name: 'miami-lamp-pools', warmth: new THREE.Color(1, 1, 1), stretch: 0.8, strength: this.night.mul(POOL_STRENGTH) });
    this.poolMaterial.colorNode = (this.poolMaterial.colorNode as ReturnType<typeof vec3>).mul(poolTint);
    // A flat quad intersects the sloping cycle lane at 10th, cutting a hard
    // diagonal through the light. Drape a 4 × 4 grid per pool in the same draw.
    const grid = new THREE.PlaneGeometry(2, 2, 4, 4).rotateX(-Math.PI / 2);
    const width = grid.getAttribute('position').count;
    this.poolHeights = new THREE.DataTexture(new Float32Array(width * capacity), width, capacity, THREE.RedFormat, THREE.FloatType);
    const dy = textureLoad(this.poolHeights, ivec2(vertexIndex.toInt(), instanceIndex.toInt())).r;
    this.poolMaterial.positionNode = positionLocal.add(vec3(0, dy, 0));
    this.pools = new THREE.InstancedMesh(grid, this.poolMaterial, capacity);
    this.pools.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pools.name = 'miami-lamp-pools';
    this.pools.renderOrder = 1;
    this.pools.frustumCulled = false;
    this.pools.count = 0;
    this.pools.visible = false;
    this.group.add(this.pools);

    // Far heads: two crossed unit quads, scaled with distance, in the lamp's tint.
    const a = new THREE.PlaneGeometry(1, 1);
    const b = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI / 2);
    const farG = mergeGeometries([a, b])!;
    a.dispose();
    b.dispose();
    this.farTint = new THREE.InstancedBufferAttribute(new Float32Array(r.count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const farTint = instancedBufferAttribute(this.farTint, 'vec3') as unknown as ReturnType<typeof vec3>;
    this.farMaterial = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: true });
    this.farMaterial.colorNode = farTint.mul(this.night).mul(GLOW * 0.6);
    this.farMaterial.name = 'miami-lamp-far';
    this.far = new THREE.InstancedMesh(farG, this.farMaterial, Math.max(1, r.count));
    this.far.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.far.name = 'miami-lamp-far';
    this.far.frustumCulled = false;
    this.far.count = 0;
    this.far.visible = false;
    this.group.add(this.far);
  }

  /** night: 0 by day, 1 at full dark. */
  setNight(night: number): void {
    const was = this.nightValue > 0.01;
    this.nightValue = night;
    this.night.value = night;
    const on = night > 0.01;
    if (on !== was) this.farAt.x = Number.NaN;
    if (on && !was) this.fitPools();
    this.pools.visible = on && this.pools.count > 0;
    this.far.visible = on && this.far.count > 0;
    this.countDraws();
  }

  private farRevision = 0;

  /** Each frame: picks the lamps round the camera again once it has moved a few metres. */
  update(x: number, z: number, street?: StreetPoses): void {
    if (this.falls.repick(street, !(Math.hypot(x - this.at.x, z - this.at.z) < REPICK))) {
      this.at = { x, z };
      this.pickNear(x, z, street);
    }
    if (this.farRevision !== (street?.revision ?? 0)) {
      this.farRevision = street?.revision ?? 0;
      this.farAt.x = NaN;
    }
    if (this.nightValue > 0.01 && !(Math.hypot(x - this.farAt.x, z - this.farAt.z) < REPICK_FAR)) {
      this.farAt = { x, z };
      this.pickFar(x, z, street);
    }
  }

  /** Lamp indices in the tiles within `range` of (x, z) (each tile's records are contiguous). */
  private *within(x: number, z: number, range: number): Generator<number> {
    const r2 = range * range;
    const { x: lx, z: lz } = this.r;
    for (const [, [a, b]] of this.r.tiles) {
      // A tile's records lie in one 256 m square: skip the whole range if its first lamp is far beyond reach.
      const dx = lx[a]! - x;
      const dz = lz[a]! - z;
      if (dx * dx + dz * dz > (range + 400) * (range + 400)) continue;
      for (let i = a; i < b; i++) {
        const ex = lx[i]! - x;
        const ez = lz[i]! - z;
        if (ex * ex + ez * ez <= r2) yield i;
      }
    }
  }

  private pickNear(x: number, z: number, street?: StreetPoses): void {
    const r = this.r;
    for (const t of this.types) t.mesh.count = 0;
    let pools = 0;
    let near = 0;
    for (const i of this.within(x, z, this.options.near)) {
      const t = this.byType[r.type[i]!]!;
      const k = t.mesh.count;
      if (k >= t.tint.count) continue;
      const type = t.type;
      const range = rangeOf(type, this.options.near);
      if (range < this.options.near && (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2 > range * range) continue;
      const pose = street?.poses.get(BEACH_PROP.lamp + i);
      if (pose) {
        this.falls.bind(t.mesh, k, pose);
        t.tint.setXYZ(k, 0, 0, 0);
        t.mesh.count++;
        near++;
        continue;
      }
      this.q.setFromAxisAngle(this.up, r.yaw[i]!);
      const span = type === 'string-lights' ? r.span[i]! : 1;
      this.m.compose(this.p.set(r.x[i]!, this.footY[i]!, r.z[i]!), this.q, this.s.set(1, 1, span));
      t.mesh.setMatrixAt(k, this.m);
      const c = this.tints[r.tint[i]!]!;
      t.tint.setXYZ(k, c.r, c.g, c.b);
      t.mesh.count = k + 1;
      near++;
      const radius = MIAMI_LAMP_SPECS[type].pool;
      const d2 = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
      if (radius > 0 && d2 < POOL_RANGE * POOL_RANGE && pools < this.poolTint.count) {
        const b = bulbOffset(type);
        this.p.set(0, 0, b.z).applyQuaternion(this.q);
        this.m.compose(this.p.set(r.x[i]! + this.p.x, this.footY[i]! + POOL_LIFT, r.z[i]! + this.p.z), this.q, this.s.set(radius, 1, radius));
        this.pools.setMatrixAt(pools, this.m);
        const share = POOL_SHARE[type] ?? 1;
        this.poolTint.setXYZ(pools, c.r * share, c.g * share, c.b * share);
        pools++;
      }
    }
    for (const t of this.types) {
      t.mesh.visible = t.mesh.count > 0;
      t.mesh.instanceMatrix.needsUpdate = true;
      t.tint.needsUpdate = true;
    }
    this.pools.count = pools;
    this.pools.instanceMatrix.needsUpdate = true;
    this.poolTint.needsUpdate = true;
    if (this.nightValue > 0.01) this.fitPools();
    this.pools.visible = this.nightValue > 0.01 && pools > 0;
    this.counts.near = near;
    this.counts.pools = pools;
    this.countDraws();
  }

  /** Match the pavement under each rotated pool. Height is a world-space
   * offset applied after instancing. Refresh on a new set of nearby lamps. */
  private fitPools(): void {
    if (!this.pools.count) return;
    const pos = this.pools.geometry.getAttribute('position');
    const heights = this.poolHeights.image.data!;
    let k = 0;
    for (let i = 0; i < this.pools.count; i++) {
      this.pools.getMatrixAt(i, this.m);
      for (let j = 0; j < pos.count; j++) {
        const p = this.p.fromBufferAttribute(pos, j).applyMatrix4(this.m);
        heights[k++] = miamiGroundY(p.x, p.z, this.field) + POOL_LIFT - p.y;
      }
    }
    this.poolHeights.needsUpdate = true;
  }

  private pickFar(x: number, z: number, street?: StreetPoses): void {
    const r = this.r;
    let n = 0;
    for (const i of this.within(x, z, FAR_RANGE)) {
      if (street?.poses.has(BEACH_PROP.lamp + i)) continue;
      const type = MIAMI_LAMP_TYPES[r.type[i]!]!;
      if (type === 'string-lights' || type === 'wall-lantern') continue;
      const d2 = (r.x[i]! - x) ** 2 + (r.z[i]! - z) ** 2;
      const range = rangeOf(type, this.options.near);
      if (d2 < range * range) continue;
      const size = Math.max(0.8, Math.sqrt(d2) * FAR_SIZE);
      const b = bulbOffset(type);
      this.q.setFromAxisAngle(this.up, r.yaw[i]!);
      this.p.set(0, 0, b.z).applyQuaternion(this.q);
      this.m.compose(this.p.set(r.x[i]! + this.p.x, this.footY[i]! + b.y - 0.15, r.z[i]! + this.p.z), this.q, this.s.set(size, size, size));
      this.far.setMatrixAt(n, this.m);
      const c = this.tints[r.tint[i]!]!;
      this.farTint.setXYZ(n, c.r, c.g, c.b);
      n++;
    }
    this.far.count = n;
    this.far.instanceMatrix.needsUpdate = true;
    this.farTint.needsUpdate = true;
    this.far.visible = this.nightValue > 0.01 && n > 0;
    this.counts.far = n;
    this.countDraws();
  }

  private countDraws(): void {
    let d = 0;
    for (const t of this.types) if (t.mesh.visible) d++;
    if (this.pools.visible) d++;
    if (this.far.visible) d++;
    this.counts.draws = d;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const t of this.types) {
      t.mesh.geometry.dispose();
      t.mesh.dispose();
      t.material.dispose();
    }
    this.pools.geometry.dispose();
    this.pools.dispose();
    this.poolHeights.dispose();
    this.poolMaterial.dispose();
    this.far.geometry.dispose();
    this.far.dispose();
    this.farMaterial.dispose();
  }
}

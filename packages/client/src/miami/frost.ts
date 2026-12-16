import * as THREE from 'three/webgpu';
import { attribute, texture } from 'three/tsl';
import { frostAtlas } from './frost-atlas';
import { miamiToWorld } from '@game/shared';
import {
  FROST_LENS,
  FROST_TANK,
  FROST_AQ_LOW,
  FROST_AQUARIUM,
  FROST_ARM,
  FROST_ARM_BOTTOM,
  FROST_ARM_LINK,
  FROST_BOW_DECK,
  FROST_BRIDGE_DEPTH,
  FROST_BRIDGES,
  FROST_CORE,
  FROST_CORE_STEPS,
  FROST_COVER,
  FROST_DECK,
  FROST_LEVEL,
  FROST_NORTH_TOP,
  FROST_NORTH_WING,
  FROST_PLANT,
  FROST_SHADE,
  FROST_SITE,
  FROST_SPHERE,
  FROST_STAIR,
  FROST_STAIRS,
  FROST_TANK_R,
  FROST_VISTA,
  FROST_WEST_TOP,
  FROST_WEST_WING,
  frostArmColumns,
  frostBand,
  frostPlinth,
  frostPrisms,
  frostUpper,
  frostConePoint,
  frostGalleries,
  insetConvex,
  ringArea,
} from '@game/shared/miami-museum-park';
import { Builder, hex, lathe, type MassingSink, type V3, type XZ } from './massing-builder';

/**
 * The Frost Museum of Science (landmark `frost-science`, #1475), drawn into its tile's massing like PAMM (pamm.ts) in
 * place of its collider prisms, which come just before PAMM's at the end of the building's (shared
 * world/miami/museum-park.ts has the design and the sources). One additional emissive draw, freed and cut with the tile.
 *
 * From the photos: white wings, opaque white screens to the street and glazed bands of white floor slabs and sunshade fins
 * to the plaza; the white planetarium sphere sunk into the deck on the corner; the aquarium's white storeys flaring over
 * its dark-glazed lower galleries, its open decks with white balustrades and the white tensile cover over the tank.
 */
export const FROST_PRISM_COUNT = frostPrisms().length;

const DECK = hex(0xcac4b7);
const PAVING = hex(0xbdb7aa);
const PLINTH_WALL = hex(0xb7b2a6);
const STEP = hex(0xd3ccbd);
const STEP_RISER = hex(0x8c877c);
/** The published whites and blues (civic.json frost-science: #E7E7E1, #68A9BC, #26496B), the glass darkened to read as glass. */
const WHITE = hex(0xe7e7e1);
/** The screens' panels: near whites a little apart (the perforations' shade varies panel to panel). */
const SCREENS = [hex(0xdfe0da), hex(0xd8d9d3), hex(0xe4e4df), hex(0xdbdcd6)];
const FIN = hex(0xf1f1ec);
const SOFFIT = hex(0xb9bab5);
const GLASS = hex(0x37596a);
const GLASS_PALE = hex(0x4f8796);
const MULLION = hex(0x3a3f42);
const BANNER = hex(0x26496b);
const ROOF = hex(0x9d9c96);
const PLANT = hex(0xb4b3ad);
const SPHERE = hex(0xeeeeea);
const down: V3 = [0, -1, 0];
const MEMBRANE = hex(0xf4f4f0);
const MEMBRANE_UNDER = hex(0xc8c8c3);
const GREEN = hex(0x4f6b3c);
const FOOT = -0.6;

const full = Math.PI * 2;
const TANK_SEGMENTS = 64;
function world([x, z]: XZ): [number, number] {
  const p = miamiToWorld(x, z);
  return [p.x, p.z];
}

/** One additional indexed batch. Self-lit surfaces have a constant radiance
 * in linear colour. Sunlight dominates it by day. No light or timer. */
class Illumination implements MassingSink {
  pos: number[] = [];
  nrm: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  glow: number[] = [];
  uv: number[] = [];
  b = new Builder(this);

  finish(rgb: V3, uv?: (i: number) => XZ): void {
    const first = this.glow.length;
    for (let i = first; i < this.pos.length; i += 3) {
      this.glow.push(...rgb);
      this.uv.push(...(uv?.((i - first) / 3) ?? [0.5, 0.02]));
    }
  }

  mesh() {
    const g = new THREE.BufferGeometry();
    for (const [name, values, size] of [
      ['position', this.pos, 3], ['normal', this.nrm, 3], ['color', this.col, 3], ['emission', this.glow, 3], ['uv', this.uv, 2],
    ] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(values, size));
    g.setIndex(this.idx);
    const map = frostAtlas();
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.47, map, side: THREE.DoubleSide });
    const emit = attribute('emission', 'vec3');
    m.emissiveNode = map ? emit.mul(texture(map).rgb) : emit;
    g.addEventListener('dispose', () => { m.dispose(); map?.dispose(); });
    return { g, m };
  }
}

/** A face in horizontal metres, with positive depth out toward the visitor. */
type Ring = readonly XZ[];

/** Draws in world space: packet-local x/z, heights over the base. */
class Frost {
  readonly b: Builder;
  readonly light = new Illumination();
  constructor(out: MassingSink, readonly base: number) {
    this.b = new Builder(out);
  }
  at(p: XZ, y: number): V3 {
    const w = miamiToWorld(p[0], p[1]);
    return [w.x, this.base + y, w.z];
  }
  /** World x/z of a packet-local point (lathe centres). */
  xz(p: XZ): XZ {
    const w = miamiToWorld(p[0], p[1]);
    return [w.x, w.z];
  }
  /** A vertical quad on p -> q, `d` out along the unit normal n, facing along n. */
  face(p: XZ, q: XZ, y0: number, y1: number, n: XZ, col: V3, d = 0): void {
    const a: XZ = [p[0] + n[0] * d, p[1] + n[1] * d], c: XZ = [q[0] + n[0] * d, q[1] + n[1] * d];
    const lit = col === GLASS || col === GLASS_PALE;
    const screen = SCREENS.includes(col);
    const builder = lit || screen ? this.light.b : this.b;
    builder.poly([this.at(a, y0), this.at(c, y0), this.at(c, y1), this.at(a, y1)], col, [n[0], 0, n[1]], true);
    if (lit || screen) {
      const glow: V3 = screen ? [0, 0, 0] : col === GLASS ? [0.28, 0.19, 0.09] : [0.11, 0.175, 0.225];
      const u = screen ? [0.256, 0.375] : [0.005, 0.233];
      this.light.finish(glow, i => [u[i === 0 || i === 3 ? 0 : 1]!, i < 2 ? 0.004 : 0.057]);
    }
  }
  sign(p: XZ, q: XZ, o: XZ, y: number, height: number): void {
    const at = (x: XZ, h: number) => this.at([x[0] + 0.1 * o[0], x[1] + 0.1 * o[1]], h);
    this.light.b.poly([at(p, y), at(q, y), at(q, y + height), at(p, y + height)], WHITE, [o[0], 0, o[1]], true);
    this.light.finish([0.14, 0.15, 0.17], k => [k === 0 || k === 3 ? 1 : 0, k < 2 ? 0.07 : 0.225]);
  }
  /** A flat polygon (any outline, holes allowed) at y, facing up or down. */
  cap(ring: Ring, y: number, col: V3, up: boolean, holes: Ring[] = []): void {
    const v = (r: Ring) => r.map((p) => new THREE.Vector2(p[0], p[1]));
    const all = [...ring, ...holes.flat()];
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(v(ring), holes.map(v))) {
      this.b.poly([this.at(all[i!]!, y), this.at(all[j!]!, y), this.at(all[k!]!, y)], col, [0, up ? 1 : -1, 0], true);
    }
  }
  /** A box standing out of edge p -> q by `depth` along n, from y0 to y1 (its back against the wall is left off). */
  slab(p: XZ, q: XZ, y0: number, y1: number, n: XZ, depth: number, col: V3, under = col): void {
    const a: XZ = [p[0] + n[0] * depth, p[1] + n[1] * depth], c: XZ = [q[0] + n[0] * depth, q[1] + n[1] * depth];
    this.face(p, q, y0, y1, n, col, depth);
    this.b.poly([this.at(p, y1), this.at(q, y1), this.at(c, y1), this.at(a, y1)], col, [0, 1, 0], true);
    this.b.poly([this.at(p, y0), this.at(q, y0), this.at(c, y0), this.at(a, y0)], under, [0, -1, 0], true);
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const t: XZ = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    this.b.poly([this.at(p, y0), this.at(a, y0), this.at(a, y1), this.at(p, y1)], col, [-t[0], 0, -t[1]], true);
    this.b.poly([this.at(q, y0), this.at(c, y0), this.at(c, y1), this.at(q, y1)], col, [t[0], 0, t[1]], true);
  }
  /** A thin solid balustrade on p -> q, both faces and its top. */
  parapet(p: XZ, q: XZ, y: number, h: number, n: XZ, col: V3, t = 0.12): void {
    const m: XZ = [-n[0], -n[1]];
    this.face(p, q, y, y + h, n, col, 0);
    const a: XZ = [p[0] + m[0] * t, p[1] + m[1] * t], c: XZ = [q[0] + m[0] * t, q[1] + m[1] * t];
    this.face(a, c, y, y + h, m, col, 0);
    this.b.poly([this.at(p, y + h), this.at(q, y + h), this.at(c, y + h), this.at(a, y + h)], FIN, [0, 1, 0], true);
  }
  /** A prism: walls (outward) and caps. */
  prism(ring: Ring, y0: number, y1: number, wall: V3, top: V3 | null, under: V3 | null): void {
    const n = outward(ring);
    ring.forEach((p, i) => this.face(p, ring[(i + 1) % ring.length]!, y0, y1, n[i]!, wall));
    if (top) this.cap(ring, y1, top, true);
    if (under) this.cap(ring, y0, under, false);
  }
}

/** Unit outward normals by edge of a ring (either winding). */
function outward(ring: Ring): XZ[] {
  const s = ringArea(ring) >= 0 ? 1 : -1;
  return ring.map((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(s * (q[1] - p[1])) / l, (-s * (q[0] - p[0])) / l] as XZ;
  });
}
const lerp = (p: XZ, q: XZ, t: number): XZ => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
const len = (p: XZ, q: XZ) => Math.hypot(q[0] - p[0], q[1] - p[1]);
const ccw = (r: Ring): XZ[] => (ringArea(r) >= 0 ? [...r] : [...r].reverse());

/** Floor lines of the wings over the deck, up to (not at) the roof. */
const floors = (top: number): number[] => {
  const out: number[] = [];
  for (let y = FROST_DECK + FROST_LEVEL; y < top - 2; y += FROST_LEVEL) out.push(y);
  return out;
};

type Style = 'screen' | 'band';

/**
 * A wing's facades from the deck to `top`, edge by edge: `screen`, the white panels the street sees with a white fin at
 * each floor; `band`, glass with deep white floor slabs and a sunshade fin between them. A glazed ground storey under a
 * canopy fin on both, a white coping, the roof.
 */
function wing(f: Frost, ring: Ring, styles: readonly Style[], top: number, ground = true): void {
  const n = outward(ring);
  const fl = floors(top);
  const lobby = FROST_DECK + 4.2;
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]!;
    const o = n[i]!;
    const l = len(p, q);
    // The stepped slot needs clear headroom beside the west wing.
    const besideStairs = top === FROST_WEST_TOP && o[0] > 0.9;
    const start = ground ? FROST_DECK : FROST_ARM_BOTTOM;
    if (ground) {
      f.face(p, q, FROST_DECK, lobby, o, GLASS);
      mullions(f, p, q, FROST_DECK, lobby, o, 3.0);
      f.slab(p, q, lobby, lobby + 0.45, o, besideStairs ? 0.2 : 1.6, FIN, SOFFIT);
    }
    const from = ground ? lobby : start;
    if (styles[i] === 'screen') {
      // The perforated white screen: storey-high panels about 3 m wide, each a near white of its own, and a thin fin at each floor.
      const ys = [from, ...fl.filter((y) => y > from + 0.5), top - 0.7];
      const m = Math.max(1, Math.round(l / 3.1));
      for (let r = 0; r + 1 < ys.length; r++) {
        for (let k = 0; k < m; k++) f.face(lerp(p, q, k / m), lerp(p, q, (k + 1) / m), ys[r]!, ys[r + 1]!, o, SCREENS[(k * 7 + r * 3 + i) % SCREENS.length]!);
      }
      // Groups of square openings in the pale perforated metal screen.
      for (let k = 1; k < m - 1; k++) {
        const y = from + 1 + ((k * 7 + i) % 4) * 2.15;
        if (y > top - 5 || k % 5 === 1) continue;
        for (let j = 0; j < 2; j++) {
          const x = (k + 0.03 + j * 0.44) / m;
          f.face(lerp(p, q, x), lerp(p, q, x + 0.39 / m), y, y + 1.15, o, GLASS, 0.06);
        }
      }
      if (l > 22 && (o[0] < -0.85 || o[1] > 0.8)) {
        const a = lerp(p, q, 0.12), b = lerp(p, q, 0.12 + 15 / l);
        f.sign(a, b, o, top - 3.4, 2.4);
      }
      for (const y of fl) if (y > from + 0.5) f.slab(p, q, y - 0.18, y, o, 0.25, FIN, SOFFIT);
    } else {
      f.face(p, q, from, top - 0.7, o, GLASS_PALE);
      mullions(f, p, q, from, top - 0.7, o, 3.2);
      for (const y of [from, ...fl]) {
        if (y > from + 0.5 || !ground) f.slab(p, q, y - 0.55, y, o, besideStairs ? 0.2 : 1.5, FIN, SOFFIT);
        // The sunshade fin half a storey up.
        if (y + 2.6 < top - 1) f.slab(p, q, y + 2.4, y + 2.55, o, besideStairs ? 0.12 : 0.8, FIN, SOFFIT);
      }
    }
    f.slab(p, q, top - 0.7, top, o, 0.25, FIN);
  });
  f.cap(ring, top, ROOF, true);
}

/** Thin dark mullions on a glazed face every ~`step` m. */
function mullions(f: Frost, p: XZ, q: XZ, y0: number, y1: number, n: XZ, step: number): void {
  const l = len(p, q);
  const m = Math.max(1, Math.round(l / step));
  for (let k = 1; k < m; k++) {
    const t = k / m;
    const a = lerp(p, q, t - 0.05 / l), c = lerp(p, q, t + 0.05 / l);
    f.face(a, c, y0, y1, n, MULLION, 0.06);
  }
}

/** Draws the museum (its base at y `base`) into a tile's massing arrays. */
export function frost(out: MassingSink, base: number) {
  const f = new Frost(out, base);

  // ---- The deck: its walls to the street and the park, the paving, the stair down to the park ----
  const plinth = frostPlinth();
  const pn = outward(plinth);
  const nearSphere = (p: XZ) => Math.hypot(p[0] - FROST_SPHERE.x, p[1] - FROST_SPHERE.z) < 14;
  plinth.forEach((p, i) => {
    const q = plinth[(i + 1) % plinth.length]!;
    // Round the sphere the deck's edge is the planetarium's glazed foyer: the sphere seems to float over it.
    if (nearSphere(p) && nearSphere(q)) {
      f.face(p, q, FOOT, FROST_DECK - 0.5, pn[i]!, GLASS);
      f.face(p, lerp(p, q, 0.07), FOOT, FROST_DECK - 0.5, pn[i]!, MULLION, 0.055);
      f.face(p, q, FROST_DECK - 0.5, FROST_DECK, pn[i]!, FIN);
    } else {
      f.face(p, q, FOOT, FROST_DECK, pn[i]!, PLINTH_WALL);
      if (nearSphere(p)) return;
      if (p[1] > -1118 && q[1] > -1118 && len(p, q) > 40) {
        // The name is also legible at the park entrance, below the terrace.
        f.slab(p, q, FROST_DECK - 0.24, FROST_DECK, pn[i]!, 0.3, FIN, SOFFIT);
        f.sign(lerp(p, q, 0.64), lerp(p, q, 0.84), pn[i]!, 2, 1.46);
      }
    }
  });
  f.cap(plinth, FROST_DECK, DECK, true);
  // The plaza's paving: a darker field between the wings and the aquarium.
  f.cap(ccw([[-5650.0, -1094.5], [-5643.0, -1096.5], [-5643.5, -1140.0], [-5650.0, -1136.0]]), FROST_DECK + 0.02, PAVING, true);
  const S = FROST_STAIR;
  const st = (u: number, v: number): XZ => [S.at[0] + S.along[0] * u + S.out[0] * v, S.at[1] + S.along[1] * u + S.out[1] * v];
  const rise = (FROST_DECK - S.foot) / S.steps;
  for (let k = 0; k < S.steps; k++) {
    const top = FROST_DECK - rise * (k + 1);
    const ring = [st(S.u0, S.tread * k), st(S.u1, S.tread * k), st(S.u1, S.tread * (k + 1)), st(S.u0, S.tread * (k + 1))];
    const n = outward(ring);
    ring.forEach((p, i) => {
      // The riser (out) and the cheeks; the back is the step above.
      if (i !== 0) f.face(p, ring[(i + 1) % 4]!, FOOT, top, n[i]!, i === 2 ? STEP_RISER : PLINTH_WALL);
    });
    f.cap(ring, top, STEP, true);
  }
  // Balustrades along the deck's park edge (the site's south side), clear of the stair.
  const site = ccw(FROST_SITE);
  const sn = outward(site);
  site.forEach((p, i) => {
    const q = site[(i + 1) % site.length]!;
    const o = sn[i]!;
    // The south and south-east sides face the park (normals toward +z).
    if (o[1] < 0.3 || len(p, q) < 1) return;
    // The stair's span along this side (its frame's u), left open.
    const u = (x: XZ) => (x[0] - S.at[0]) * S.along[0] + (x[1] - S.at[1]) * S.along[1];
    const v = (x: XZ) => (x[0] - S.at[0]) * S.out[0] + (x[1] - S.at[1]) * S.out[1];
    const l = len(p, q);
    const spans: [number, number][] = [];
    if (Math.abs(v(p)) < 0.3 && Math.abs(v(q)) < 0.3) {
      const [up, uq] = [u(p), u(q)];
      const cut = (uu: number) => (uu - up) / (uq - up);
      const [t0, t1] = [cut(S.u0), cut(S.u1)].sort((a, b) => a - b) as [number, number];
      if (t0 > 0.02) spans.push([0.2 / l, t0]);
      if (t1 < 0.98) spans.push([t1, 1 - 0.2 / l]);
    } else spans.push([0.2 / l, 1 - 0.2 / l]);
    for (const [a, c] of spans) f.parapet(lerp(p, q, a), lerp(p, q, c), FROST_DECK, 1.05, [-o[0], -o[1]], WHITE);
  });

  // ---- The wings ----
  wing(f, ccw(FROST_NORTH_WING), styleBy(ccw(FROST_NORTH_WING), (o) => (o[1] < -0.3 || o[0] > 0.8 ? 'screen' : 'band')), FROST_NORTH_TOP);
  wing(f, ccw(FROST_WEST_WING), styleBy(ccw(FROST_WEST_WING), (o) => (o[0] < -0.7 || o[1] > 0.7 ? 'screen' : 'band')), FROST_WEST_TOP);
  // The dark blue banner on the north wing's east end (the photos' "Planetarium Aquarium" panel).
  {
    const r = ccw(FROST_NORTH_WING);
    const n = outward(r);
    let best = 0;
    r.forEach((_, i) => {
      if (n[i]![0] > n[best]![0]) best = i;
    });
    const p = r[best]!, q = r[(best + 1) % r.length]!;
    f.slab(lerp(p, q, 0.25), lerp(p, q, 0.75), FROST_DECK + 6, FROST_NORTH_TOP - 3, n[best]!, 0.3, BANNER);
  }
  // Roof gardens on the wings (the photos' trees over the parapets), and the rooftop plant.
  f.cap(ccw([[-5612, -1180], [-5596, -1187.6], [-5599.5, -1178], [-5611, -1172.6]]), FROST_NORTH_TOP + 0.03, GREEN, true);
  f.cap(ccw([[-5672.5, -1124], [-5653, -1124.5], [-5653, -1116], [-5672.5, -1116]]), FROST_WEST_TOP + 0.03, GREEN, true);
  for (const p of FROST_PLANT) f.prism(p.ring, p.bottom, p.top, PLANT, ROOF, null);

  // ---- The arm round the planetarium: raised a storey over the plaza on columns, glazed bands; the tall curved core ----
  const A = FROST_ARM;
  const arm = frostBand(A.r0, A.r1, A.a0, A.a1, A.steps);
  wing(f, arm, arm.map(() => 'band'), FROST_NORTH_TOP, false);
  f.cap(arm, FROST_ARM_BOTTOM, SOFFIT, false);
  wing(f, FROST_ARM_LINK, FROST_ARM_LINK.map(() => 'band'), FROST_NORTH_TOP, false);
  f.cap(FROST_ARM_LINK, FROST_ARM_BOTTOM, SOFFIT, false);
  const C = FROST_CORE;
  const core = frostBand(C.r0, C.r1, C.a0, C.a1, FROST_CORE_STEPS);
  f.prism(core, FROST_ARM_BOTTOM, C.top, WHITE, ROOF, SOFFIT);
  const cn = outward(core);
  core.forEach((p, i) => {
    const q = core[(i + 1) % core.length]!;
    for (let y = FROST_ARM_BOTTOM + FROST_LEVEL; y < C.top - 1; y += FROST_LEVEL) f.face(p, q, y - 1.2, y - 0.2, cn[i]!, GLASS, 0.02);
  });
  for (const c of frostArmColumns()) lathe(f.b, f.xz(c), base + FROST_DECK, [[0.45, 0], [0.45, FROST_ARM_BOTTOM - FROST_DECK]], 10, WHITE);

  // ---- The aquarium ----
  aquarium(f);
  stairs(f);

  // ---- Bridges and the shade over the plaza ----
  for (const br of FROST_BRIDGES) {
    const r = ccw(br.ring);
    f.prism(r, br.top - FROST_BRIDGE_DEPTH, br.top, WHITE, DECK, SOFFIT);
    const n = outward(r);
    // Balustrades on its two long sides.
    r.forEach((p, i) => {
      const q = r[(i + 1) % 4]!;
      if (br === FROST_BRIDGES[0] && n[i]![1] < 0) return;
      if (len(p, q) > 6) f.parapet(p, q, br.top, 1.1, [-n[i]![0], -n[i]![1]], GLASS_PALE, 0.06);
    });
  }
  f.prism(FROST_SHADE.ring, FROST_SHADE.bottom, FROST_SHADE.top, FIN, ROOF, SOFFIT);

  // ---- The planetarium ----
  sphere(f, f.light);
  return f.light;
}

function styleBy(ring: Ring, pick: (n: XZ) => Style): Style[] {
  return outward(ring).map(pick);
}

/** Open-air stair flights under the west sunshade. The middle flight
 * arrives on the bridge and the third climbs from the same edge. */
function stairs(f: Frost): void {
  for (const [a, b, z0, z1, lo, hi] of FROST_STAIRS) {
    if (lo === hi) {
      f.prism(ccw([[a, z0], [b, z0], [b, z1], [a, z1]]), lo - 0.26, hi, FIN, DECK, SOFFIT);
      continue;
    }
    const count = Math.ceil((hi - lo) / 0.21);
    const rise = (hi - lo) / count, run = (z1 - z0) / count;
    for (let i = 0; i < count; i++) {
      const y = lo + rise * (i + 1), z = z0 + run * i;
      f.cap([[a, z], [b, z], [b, z + run], [a, z + run]], y, STEP, true);
      f.face([a, z], [b, z], y - rise, y, [0, -Math.sign(run)], STEP_RISER);
      for (const x of [a, b]) {
        f.b.poly([f.at([x, z], y), f.at([x, z + run], y), f.at([x, z + run], y - 0.24), f.at([x, z], y - rise - 0.24)], FIN, [x === a ? -1 : 1, 0, 0], true);
      }
    }
    f.b.poly([f.at([a, z0], lo - 0.24), f.at([b, z0], lo - 0.24), f.at([b, z1], hi - 0.24), f.at([a, z1], hi - 0.24)], SOFFIT, down, true);
    for (const x of [a, b]) {
      const side = (h: number) => [f.at([x, z0], lo + h), f.at([x, z1], hi + h)];
      const rail = [...side(0), ...side(0.96).reverse()];
      f.b.poly(rail, WHITE, [1, 0, 0], true);
      f.b.poly(rail, WHITE, [-1, 0, 0], true);
    }
  }
}

function cone(b: Builder, light: Illumination, base: number) {
  const t = FROST_TANK, l = FROST_LENS;
  const at = (a: number, v: number): V3 => {
    const [x, y, z] = frostConePoint(a, v);
    const [wx, wz] = world([x, z]);
    return [wx, base + y, wz];
  };
  const [cx, cz] = world([l.x, l.z]);
  const centre: V3 = [cx, base + t.top - t.height, cz];
  const uv = (a: number): XZ => [0.5 + Math.cos(a) * 0.37, 0.625 + Math.sin(a) * 0.37];
  for (let i = 0; i < TANK_SEGMENTS; i++) {
    const a = full * i / TANK_SEGMENTS, c = full * (i + 1) / TANK_SEGMENTS;
    light.b.poly([centre, at(a, 0), at(c, 0)], WHITE, down, true);
    light.finish([0.99, 1, 1.04], k => k === 0 ? [0.5, 0.625] : uv(k === 1 ? a : c));
    for (const [v, end, color, glow] of [
      [0, 0.018, 0x142a37, [0.01, 0.025, 0.03]],
      [0.018, 0.092, 0x88cad8, [0.12, 0.68, 0.99]],
      [0.092, 0.102, 0x164261, [0.01, 0.05, 0.085]],
      [0.102, 0.94, 0x26496b, [0.008, 0.088, 0.21]],
      [0.94, 1, 0x397789, [0.05, 0.27, 0.46]],
    ] as [number, number, number, V3][]) {
      light.b.poly([at(a, v), at(c, v), at(c, end), at(a, end)], hex(color), down, true);
      light.finish(glow);
    }
  }
  const tank = world([t.x, t.z]);
  lathe(b, tank, base, [[t.radius, t.top], [t.radius, t.top + 0.45], [t.radius - 0.36, t.top + 0.45]], TANK_SEGMENTS, FIN);
  lathe(light.b, tank, base, [[t.radius, t.top + 0.015], [0, t.top + 0.015]], TANK_SEGMENTS, hex(0x1684a1));
  light.finish([0.015, 0.18, 0.3]);
}

/** The lightwell is open through the bow level. Both balconies have a
 * finished underside, visible from the plaza and from beneath the lens. */
function aquarium(f: Frost): void {
  const up = frostUpper(), full = ccw(FROST_AQUARIUM);
  const V = FROST_COVER, vista = FROST_VISTA;
  const tank = Array.from({ length: TANK_SEGMENTS }, (_, i) =>
    [V.x + Math.cos(i * Math.PI * 2 / TANK_SEGMENTS) * FROST_TANK_R, V.z + Math.sin(i * Math.PI * 2 / TANK_SEGMENTS) * FROST_TANK_R] as XZ);
  for (const { ring, top, bottom, role } of frostGalleries()) {
    if (role === 'frost-vessel') continue;
    if (role === 'frost-vista') {
      f.cap(up, top, DECK, true, [tank]);
      f.cap(up, bottom, SOFFIT, false, [tank]);
      continue;
    }
    if (role === 'frost-return') {
      f.prism(ring, FROST_DECK, top, WHITE, null, null);
      const n = outward(ring);
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length]!;
        for (const y of [FROST_DECK, FROST_AQ_LOW, FROST_BOW_DECK]) {
          f.face(p, q, y + 0.6, y + 3.65, n[i]!, GLASS, 0.03);
          mullions(f, p, q, y + 0.6, y + 3.65, n[i]!, 2.3);
        }
      });
      continue;
    }
    f.prism(ring, bottom, top, FIN, DECK, SOFFIT);
    if (role === 'frost-deep') {
      const n = outward(ring);
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length]!;
        // The landing meets the west edge of this gallery.
        if (p[0] < -5641 && q[0] < -5641) return;
        f.parapet(p, q, top, 0.93, n[i]!, GLASS_PALE, 0.075);
        f.slab(p, q, top + 0.93, top + 1.02, n[i]!, 0.12, FIN);
      });
    }
  }
  // The high ship's prow curves round the south end. A lip casts a
  // shadow over the inset, sloping soffit. Open slots at the bridges.
  for (const [r, y] of [[full, FROST_BOW_DECK], [up, vista]] as const) {
    const n = outward(r);
    const inset = insetConvex(r, 1.1);
    r.forEach((p, i) => {
      const next = (i + 1) % r.length, q = r[next]!, o = n[i]!;
      const skirt = y === FROST_BOW_DECK && o[1] > 0.11 && Math.min(q[1], p[1]) > -1120;
      const panels = Math.max(1, Math.round(len(p, q) / 7));
      for (let j = 0; j < panels; j++) {
        const a = (k: number) => f.at(lerp(inset[i]!, inset[next]!, k / panels), y - (skirt ? 4.7 : 1.26));
        const b = (k: number) => f.at(lerp(p, q, k / panels), y - 0.5);
        const face = [a(j), a(j + 1), b(j + 1), b(j)];
        if (skirt) {
          f.light.b.poly(face, WHITE, [o[0], -0.2, o[1]], true);
          f.light.finish([0, 0, 0], k => [k === 0 || k === 3 ? 0.61 : 0.752, k < 2 ? 0.003 : 0.06]);
        } else f.b.poly(face, SOFFIT, [o[0], -0.6, o[1]], true);
      }
      f.face(p, q, y - 0.5, y, o, FIN, 0.025);
      const count = Math.max(1, Math.ceil(len(p, q) / 2.2));
      for (let j = 0; j < count; j++) {
        const v = lerp(p, q, (j + 0.5) / count);
        if (y === vista && v[0] < -5642 && v[1] < -1127 && v[1] > -1133) continue;
        if (FROST_BRIDGES.some(br => br.top === y && inside(br.ring, v))) continue;
        f.parapet(lerp(p, q, j / count), lerp(p, q, (j + 1) / count), y, y === vista ? 0.35 : 1.02, o, WHITE);
      }
      const posts = Math.max(1, Math.floor(len(p, q) / 6));
      for (let j = 0; j < posts; j++) {
        const v = lerp(p, q, j / posts);
        const at: XZ = [v[0] - 1.2 * o[0], v[1] - 1.2 * o[1]];
        if (FROST_BRIDGES.some(br => inside(br.ring, at))) continue;
        const foot = y === vista ? FROST_BOW_DECK : FROST_DECK;
        lathe(f.b, f.xz(at), f.base, [[0.31, foot], [0.24, y - 1.6], [0.47, y - 0.45]], 8, WHITE);
      }
    });
  }
  cone(f.b, f.light, f.base);
  // The tensile cover on eight masts: a shallow white cone, its underside in shade.
  const masts = 8;
  for (let k = 0; k < masts; k++) {
    const a = ((k + 0.5) / masts) * Math.PI * 2;
    const m: XZ = [V.x + Math.cos(a) * (V.r - 0.6), V.z + Math.sin(a) * (V.r - 0.6)];
    lathe(f.b, f.xz(m), f.base + vista, [[0.16, 0], [0.12, V.rim - vista + 0.3]], 6, WHITE);
  }
  // White pairs of inclined struts pick up the scalloped rim.
  for (let i = 0; i < masts; i++) {
    const a = (i + 0.5) * Math.PI * 2 / masts;
    const point = (r: number, angle: number, y: number) => f.at([V.x + r * Math.cos(angle), V.z + r * Math.sin(angle)], y);
    for (const dir of [-1, 1]) {
      const axis = a + 0.17 * dir;
      const p = point(FROST_TANK_R + 0.16, axis, vista), q = point(V.r - 0.6, a, V.crown + 0.32);
      const square = (v: V3, k: number): V3 => [v[0] + 0.17 * Math.cos(k * Math.PI / 2), v[1], v[2] + 0.17 * Math.sin(k * Math.PI / 2)];
      const middle = point((FROST_TANK_R + V.r - 0.44) / 2, (axis + a) / 2, (vista + V.crown + 0.32) / 2);
      for (let k = 0; k < 4; k++) {
        f.b.poly([square(p, k), square(q, k), square(q, k + 1), square(p, k + 1)], FIN, middle);
      }
    }
  }
  const profile: [number, number][] = [[V.r, V.rim], [V.r * 0.66, V.rim + 0.33], [V.r * 0.3, V.crown - 0.25], [0.8, V.crown]];
  const sides = 32;
  for (let k = 0; k + 1 < profile.length; k++) {
    for (let s = 0; s < sides; s++) {
      const [a0, a1] = [(s / sides) * Math.PI * 2, ((s + 1) / sides) * Math.PI * 2];
      const pt = (r: number, y: number, a: number, dy = 0) => f.at([V.x + Math.cos(a) * r, V.z + Math.sin(a) * r], y + dy);
      const [r0, y0] = profile[k]!, [r1, y1] = profile[k + 1]!;
      // The rim sags between the masts: its height drops a little mid-span.
      const sag = (a: number, r: number) => (r === V.r ? -0.35 * Math.abs(Math.cos((a * masts) / 2)) : 0);
      const quad = (dy: number) => [pt(r0, y0 + sag(a0, r0), a0, dy), pt(r0, y0 + sag(a1, r0), a1, dy), pt(r1, y1, a1, dy), pt(r1, y1, a0, dy)];
      f.b.poly(quad(0), MEMBRANE, [0, 1, 0], true);
      f.b.poly(quad(-0.08), MEMBRANE_UNDER, [0, -1, 0], true);
    }
  }
}

/** Is (x, z) inside a convex ring (either winding)? */
function inside(ring: Ring, p: XZ): boolean {
  const s = ringArea(ring) >= 0 ? 1 : -1;
  return ring.every((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return s * ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) > 0;
  });
}

/**
 * The planetarium: a smooth white sphere (normals along its radii, so no facets), from just under the deck to its
 * crown. Its shell's panel joints are too fine to draw (they would shimmer): one white.
 */
function sphere(f: Frost, out: Illumination): void {
  const P = FROST_SPHERE;
  const SIDES = 48;
  const RINGS = 18;
  const lat0 = Math.asin((FROST_DECK - 0.3 - P.y) / P.r);
  const c = f.at([P.x, P.z], P.y);
  const v0 = out.pos.length / 3;
  for (let k = 0; k <= RINGS; k++) {
    const lat = lat0 + ((Math.PI / 2 - lat0) * k) / RINGS;
    for (let s = 0; s <= SIDES; s++) {
      const a = (s / SIDES) * Math.PI * 2;
      const n: V3 = [Math.cos(lat) * Math.cos(a), Math.sin(lat), Math.cos(lat) * Math.sin(a)];
      out.pos.push(c[0] + n[0] * P.r, c[1] + n[1] * P.r, c[2] + n[2] * P.r);
      out.nrm.push(n[0], n[1], n[2]);
      // A touch darker toward the deck (its shade and the city's grime).
      const t = 0.94 + 0.06 * Math.min(1, (lat - lat0) / 0.5);
      out.col.push(SPHERE[0] * t, SPHERE[1] * t, SPHERE[2] * t);
      const glow = 0.014 + 0.48 * (1 - k / RINGS) ** 3;
      out.finish([glow * 0.72, glow * 0.88, glow]);
    }
  }
  const row = SIDES + 1;
  for (let k = 0; k < RINGS; k++) {
    for (let s = 0; s < SIDES; s++) {
      const a = v0 + k * row + s, b = a + 1, d = a + row, e = d + 1;
      // Wound so the face's normal is outward (x right, z toward the viewer: counter-clockwise seen from outside).
      out.idx.push(a, d, b, b, d, e);
    }
  }
}

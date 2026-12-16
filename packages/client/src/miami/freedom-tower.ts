import * as THREE from 'three/webgpu';
import { prismCap, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import type { MiamiBlockout } from '@game/shared';

/**
 * The Freedom Tower (600 Biscayne Boulevard, 1925, Schultze & Weaver after Seville's Giralda; landmark `freedom-tower`,
 * #1469), drawn in its tile's massing instead of its plain prisms (miami-blockout-view.ts massing): no draw of its own,
 * freed and cut with the tile, and its collider stays the building's prisms (blockout-physics.ts), so nothing here is
 * solid that the player could not already touch.
 *
 * Read from Commons photos (DXR 2016 south-east view, Elisa Rolle 2012, Ines Hegedus-Garcia 2010; credits in
 * docs/miami/approximations.md) against the OSM footprint and NOAA 2021 LiDAR:
 * - the ochre base with pink cast-stone trim: a rusticated plinth, two tall storeys of hooded windows, a bracketed
 *   cornice and a balustrade with corner pinnacle clusters, the Baroque entrance bay on Biscayne Boulevard under the
 *   tower; the rear of the block rises to the LiDAR roof (23.3 m) behind the front range (about 17.6 m in the photos);
 * - the shaft to the LiDAR roof (56 m) with stone corner piers, three window bays a face and a corbelled cornice;
 * - the belfry: corner kiosks, the arcaded stage with obelisk pinnacles, the octagonal arcaded upper stage, the ribbed
 *   copper dome, its lantern and weather vane at the published 86.3 m (NPS).
 * Heights between the LiDAR roof and the published top are scaled from the perspective-corrected 2016 photo.
 */
export const FREEDOM_TOWER_ID = 'dt-w290629021';

/** The massing's arrays (miami-blockout-view.ts Arrays): world positions, normals, linear colours, indices. */
export interface MassingSink {
  readonly pos: number[];
  readonly nrm: number[];
  readonly col: number[];
  readonly idx: number[];
}

type V3 = [number, number, number];
type XZ = readonly [number, number];

const hex = (h: number): V3 => {
  const c = new THREE.Color(h);
  return [c.r, c.g, c.b];
};
/** Ochre stucco, the pink cast stone of the trim, the paler stone of the belfry, glass, copper, roofs. */
const OCHRE = hex(0xcf994e);
const OCHRE_DARK = hex(0xb98843);
const STONE = hex(0xd6b59b);
const STONE_SHADE = hex(0xb99880);
const CREAM = hex(0xdfcbb0);
/** The base's pink keystone plinth, the windows' painted frames, the museum's banners. */
const PLINTH = hex(0xc49a84);
const FRAME = hex(0x6f9384);
const BANNERS = [hex(0x6a3f9c), hex(0xe39322), hex(0x2f9fa3), hex(0x62b257)];
const GLASS = hex(0x2b3634);
const OPENING = hex(0x1c1f1f);
const DOOR = hex(0x5a3b2a);
const COPPER = hex(0x5f9888);
const COPPER_RIB = hex(0x4c7d70);
const SLATE = hex(0x55585a);
const ROOF = hex(0x9c958a);
const IRON = hex(0x2e2e2c);
/** The glass and the belfry's dark openings (linear): the night light finds the lit rooms by them (freedom-tower-light.ts). */
export const FREEDOM_TOWER_GLASS: readonly [number, number, number] = GLASS;
export const FREEDOM_TOWER_OPENING: readonly [number, number, number] = OPENING;

/** Where the tower stands: the shaft's centre (x, z) and base height, the direction out of its boulevard face, its half sizes along and across it. */
export interface FreedomTowerFrame {
  readonly centre: readonly [number, number];
  readonly base: number;
  readonly out: readonly [number, number];
  readonly half: readonly [number, number];
}

/** Front range (Biscayne Boulevard) and rear block heights (m over the base), and the front range's depth. */
const FRONT_TOP = 16.2;
const FRONT_PARAPET = 17.6;
const REAR_TOP = 23.3;
const FRONT_DEPTH = 7.5;
/** The tower: its shaft's roof (LiDAR), the belfry's stages, the published top. */
const SHAFT_TOP = 56;
const TOP = 86.3;
/** The octagonal upper stage's cornice top (scaled from the 2016 photo between the LiDAR roof and TOP). */
const UPPER_TOP = 73.2;

/** Triangles a solid: faces turned out from its centre, so every primitive is written in any winding. */
class Builder {
  constructor(private readonly out: MassingSink) {}

  /** One flat polygon (convex, in order), turned to face `out` (a point or direction it should face away from). */
  poly(points: V3[], col: V3, away: V3, direction = false): void {
    const [a, b, c] = points;
    const ux = b![0] - a![0], uy = b![1] - a![1], uz = b![2] - a![2];
    const vx = c![0] - a![0], vy = c![1] - a![1], vz = c![2] - a![2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) return;
    nx /= len; ny /= len; nz /= len;
    let cx = 0, cy = 0, cz = 0;
    for (const p of points) { cx += p[0]; cy += p[1]; cz += p[2]; }
    cx /= points.length; cy /= points.length; cz /= points.length;
    const [dx, dy, dz] = direction ? away : [cx - away[0], cy - away[1], cz - away[2]];
    const flip = nx * dx + ny * dy + nz * dz < 0;
    if (flip) { nx = -nx; ny = -ny; nz = -nz; }
    const v0 = this.out.pos.length / 3;
    for (const p of points) {
      this.out.pos.push(p[0], p[1], p[2]);
      this.out.nrm.push(nx, ny, nz);
      this.out.col.push(col[0], col[1], col[2]);
    }
    for (let i = 1; i + 1 < points.length; i++) {
      if (flip) this.out.idx.push(v0, v0 + i + 1, v0 + i);
      else this.out.idx.push(v0, v0 + i, v0 + i + 1);
    }
  }
}

/** A local frame on the ground: origin, `t` along (horizontal), `n` out (horizontal), y up; world = o + t*a + n*d + y. */
class Frame {
  constructor(readonly b: Builder, readonly o: V3, readonly t: XZ, readonly n: XZ) {}
  at(a: number, y: number, d: number): V3 {
    return [this.o[0] + this.t[0] * a + this.n[0] * d, this.o[1] + y, this.o[2] + this.t[1] * a + this.n[1] * d];
  }
  /** A flat panel on the plane d, facing out. */
  panel(a0: number, a1: number, y0: number, y1: number, d: number, col: V3): void {
    this.b.poly([this.at(a0, y0, d), this.at(a1, y0, d), this.at(a1, y1, d), this.at(a0, y1, d)], col, [this.n[0], 0, this.n[1]], true);
  }
  /** A box a0..a1, y0..y1, d0..d1; `skip` leaves faces out: b(ack, d0) t(op) u(nder) s(ides). */
  box(a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, col: V3, skip = ''): void {
    const c = this.at((a0 + a1) / 2, (y0 + y1) / 2, (d0 + d1) / 2);
    const q = (p: V3[]) => this.b.poly(p, col, c);
    if (!skip.includes('t')) q([this.at(a0, y1, d0), this.at(a1, y1, d0), this.at(a1, y1, d1), this.at(a0, y1, d1)]);
    if (!skip.includes('u')) q([this.at(a0, y0, d0), this.at(a1, y0, d0), this.at(a1, y0, d1), this.at(a0, y0, d1)]);
    q([this.at(a0, y0, d1), this.at(a1, y0, d1), this.at(a1, y1, d1), this.at(a0, y1, d1)]);
    if (!skip.includes('b')) q([this.at(a0, y0, d0), this.at(a1, y0, d0), this.at(a1, y1, d0), this.at(a0, y1, d0)]);
    if (!skip.includes('s')) {
      q([this.at(a0, y0, d0), this.at(a0, y0, d1), this.at(a0, y1, d1), this.at(a0, y1, d0)]);
      q([this.at(a1, y0, d0), this.at(a1, y0, d1), this.at(a1, y1, d1), this.at(a1, y1, d0)]);
    }
  }
  /** A round-headed opening (dark) on the plane d: jambs to `spring`, then a half circle. */
  arch(a: number, width: number, y0: number, spring: number, d: number, col: V3): void {
    const r = width / 2;
    const pts: V3[] = [this.at(a - r, y0, d), this.at(a + r, y0, d)];
    for (let k = 0; k <= 8; k++) {
      const th = (k / 8) * Math.PI;
      pts.push(this.at(a + r * Math.cos(th), spring + r * Math.sin(th), d));
    }
    this.b.poly(pts, col, [this.n[0], 0, this.n[1]], true);
  }
  /** A flat disc (oculus, quatrefoil, cartouche) on the plane d. */
  disc(a: number, y: number, r: number, d: number, col: V3, sides = 8, ry = r): void {
    const pts: V3[] = [];
    for (let k = 0; k < sides; k++) {
      const th = ((k + 0.5) / sides) * Math.PI * 2;
      pts.push(this.at(a + r * Math.cos(th), y + ry * Math.sin(th), d));
    }
    this.b.poly(pts, col, [this.n[0], 0, this.n[1]], true);
  }
  /** A window: glass just proud of the wall, stone jambs, sill and a hood (`pediment`: a deeper, stepped one). */
  window(a: number, w: number, y0: number, h: number, pediment = false): void {
    const r = w / 2;
    this.panel(a - r, a + r, y0, y0 + h, 0.03, GLASS);
    // The painted sash: a mullion and a transom over the glass.
    this.panel(a - 0.045, a + 0.045, y0, y0 + h, 0.05, FRAME);
    this.panel(a - r, a + r, y0 + h * 0.62, y0 + h * 0.62 + 0.08, 0.05, FRAME);
    // Jambs: their faces only (their sides are a few centimetres deep and under the hood).
    this.box(a - r - 0.14, a - r, y0, y0 + h, 0, 0.12, STONE, 'btus');
    this.box(a + r, a + r + 0.14, y0, y0 + h, 0, 0.12, STONE, 'btus');
    this.box(a - r - 0.22, a + r + 0.22, y0 - 0.16, y0, 0, 0.18, STONE, 'b');
    this.box(a - r - 0.2, a + r + 0.2, y0 + h, y0 + h + 0.2, 0, 0.16, STONE, 'b');
    if (pediment) this.box(a - r - 0.32, a + r + 0.32, y0 + h + 0.2, y0 + h + 0.42, 0, 0.26, STONE_SHADE, 'b');
  }
  /** A balustrade: plinth, balusters every `pitch` m, a rail; posts at both ends. */
  balustrade(a0: number, a1: number, y: number, d: number, col: V3, h = 1.2, pitch = 0.34): void {
    this.box(a0, a1, y, y + 0.2, d - 0.16, d + 0.16, col, 'u');
    this.box(a0, a1, y + h - 0.16, y + h, d - 0.18, d + 0.18, col, 'u');
    const n = Math.max(1, Math.floor((a1 - a0 - 0.5) / pitch));
    const step = (a1 - a0 - 0.5) / n;
    for (let i = 0; i < n; i++) {
      const a = a0 + 0.25 + (i + 0.5) * step;
      this.box(a - 0.065, a + 0.065, y + 0.2, y + h - 0.16, d - 0.065, d + 0.065, col, 'tu');
    }
    for (const a of [a0, a1]) this.box(a - 0.2, a + 0.2, y, y + h + 0.1, d - 0.2, d + 0.2, col, 'u');
  }
  /**
   * A carved cartouche: an oval shield in a scrolled surround (the darker stone reads as the carving's shadow), a
   * shell over it and a drop under it. `r` is the shield's half width.
   */
  cartouche(a: number, y: number, r: number, d: number): void {
    this.disc(a, y, r * 1.25, d, STONE_SHADE, 10, r * 1.6);
    for (const [da, dy] of [[-0.95, 1.05], [0.95, 1.05], [-1.05, -0.9], [1.05, -0.9]] as const) this.disc(a + da * r, y + dy * r, r * 0.42, d + 0.04, STONE, 6);
    this.disc(a, y, r * 0.95, d + 0.08, STONE, 10, r * 1.28);
    this.disc(a, y + r * 0.1, r * 0.6, d + 0.14, CREAM, 8, r * 0.85);
    this.disc(a, y + r * 1.7, r * 0.55, d + 0.1, STONE, 6, r * 0.4);
    this.disc(a, y - r * 1.75, r * 0.3, d + 0.1, STONE, 6, r * 0.45);
  }
  /** A round window in a carved stone frame with four lobes (the entrance's quatrefoils). */
  quatrefoil(a: number, y: number, r: number, d: number): void {
    this.disc(a, y, r * 1.55, d, STONE_SHADE, 8);
    for (const [da, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) this.disc(a + da * r * 1.05, y + dy * r * 1.05, r * 0.62, d + 0.05, STONE, 6);
    this.disc(a, y, r * 1.15, d + 0.08, STONE, 8);
    this.disc(a, y, r * 0.8, d + 0.12, GLASS, 8);
    this.panel(a - 0.04, a + 0.04, y - r * 0.8, y + r * 0.8, d + 0.14, FRAME);
  }
  /**
   * A swept gable side: slabs from a0 (height y1) to a1 (y0) under a concave curve, with a volute where it lands.
   */
  sweep(a0: number, a1: number, y0: number, y1: number, d0: number, d1: number, col: V3): void {
    const n = 7;
    for (let k = 0; k < n; k++) {
      const top = y0 + (y1 - y0) * (1 - (k + 0.5) / n) ** 2.2;
      this.box(a0 + ((a1 - a0) * k) / n, a0 + ((a1 - a0) * (k + 1)) / n, y0 - 0.02, top, d0, d1, col, 'bu');
    }
    this.disc(a1 - Math.sign(a1 - a0) * 0.35, y0 + 0.55, 0.55, d1 + 0.03, STONE_SHADE, 8);
    this.disc(a1 - Math.sign(a1 - a0) * 0.35, y0 + 0.55, 0.3, d1 + 0.07, CREAM, 6);
  }
}

/** A solid of revolution or an n-gon prism stack: rings of [radius, y], faces turned out from its axis at mid height. */
function lathe(b: Builder, c: XZ, y0: number, profile: [number, number][], sides: number, col: V3, rib?: V3, turn = 0): void {
  for (let k = 0; k + 1 < profile.length; k++) {
    const [r0, h0] = profile[k]!, [r1, h1] = profile[k + 1]!;
    for (let s = 0; s < sides; s++) {
      const a0 = turn + (s / sides) * Math.PI * 2, a1 = turn + ((s + 1) / sides) * Math.PI * 2;
      const p = (r: number, h: number, a: number): V3 => [c[0] + r * Math.cos(a), y0 + h, c[1] + r * Math.sin(a)];
      const pts = r1 < 1e-4 ? [p(r0, h0, a0), p(r0, h0, a1), p(0, h1, 0)] : r0 < 1e-4 ? [p(0, h0, 0), p(r1, h1, a1), p(r1, h1, a0)] : [p(r0, h0, a0), p(r0, h0, a1), p(r1, h1, a1), p(r1, h1, a0)];
      // Out from the axis at the face's own height (a flat ring: up when it closes inwards, down when it opens).
      const away: V3 = Math.abs(h1 - h0) < 1e-6 ? [0, r1 < r0 ? 1 : -1, 0] : [c[0], y0 + (h0 + h1) / 2, c[1]];
      b.poly(pts, rib && s % 2 ? rib : col, away, Math.abs(h1 - h0) < 1e-6);
    }
  }
}

/** A cone pinnacle on a small square pedestal (the belfry's obelisks, the base's corner clusters). */
function pinnacle(f: Frame, a: number, y: number, d: number, h: number, r: number, col: V3): void {
  f.box(a - r * 1.25, a + r * 1.25, y, y + h * 0.22, d - r * 1.25, d + r * 1.25, col, 'u');
  const p = f.at(a, 0, d);
  lathe(f.b, [p[0], p[2]], f.o[1] + y + h * 0.22, [[r, 0], [r * 0.9, h * 0.12], [0, h * 0.78]], 6, col);
}

/** The building's prisms: the outer base outline (largest low prism) and the shaft (largest tall one). */
function pick(d: MiamiBlockout, b: number) {
  let wing = -1, tower = -1, wingArea = 0, towerArea = 0;
  for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
    const area = Math.abs(ringArea2(prismRings(d, p)[0]!));
    const top = d.prismTop[p]!;
    if (top < 30 && area > wingArea) [wing, wingArea] = [p, area];
    if (top > 40 && top < 60 && area > towerArea) [tower, towerArea] = [p, area];
  }
  if (wing < 0 || tower < 0) throw new Error('Freedom Tower: base or shaft prism missing');
  return { base: prismRings(d, wing)[0]!, tower: prismRings(d, tower)[0]! };
}

/** Clip a ring to the half plane (p - o)·n >= 0 (sign 1) or <= 0 (sign -1). */
function clip(ring: readonly XZ[], o: XZ, n: XZ, sign: number): XZ[] {
  const f = (p: XZ) => sign * ((p[0] - o[0]) * n[0] + (p[1] - o[1]) * n[1]);
  const out: XZ[] = [];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!, q = ring[(i + 1) % ring.length]!;
    const fp = f(p), fq = f(q);
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/** Draws the Freedom Tower (building `b`, its base at y `base`) into a tile's massing arrays. */
export function freedomTower(out: MassingSink, d: MiamiBlockout, b: number, base: number): FreedomTowerFrame {
  const bld = new Builder(out);
  const { base: outline, tower } = pick(d, b);
  // The tower's frame: `e` out of its Biscayne Boulevard face (the edge furthest east), `s` along it.
  let c: XZ = [0, 0];
  for (const p of tower) c = [c[0] + p[0] / tower.length, c[1] + p[1] / tower.length];
  let front = 0;
  for (let i = 0; i < tower.length; i++) {
    const p = tower[i]!, q = tower[(i + 1) % tower.length]!;
    if (p[0] + q[0] > tower[front]![0] + tower[(front + 1) % tower.length]![0]) front = i;
  }
  const fp = tower[front]!, fq = tower[(front + 1) % tower.length]!;
  const fl = Math.hypot(fq[0] - fp[0], fq[1] - fp[1]);
  let s: XZ = [(fq[0] - fp[0]) / fl, (fq[1] - fp[1]) / fl];
  let e: XZ = [s[1], -s[0]];
  if (e[0] < 0) { e = [-e[0], -e[1]]; s = [-s[0], -s[1]]; }
  const ext = (ring: readonly XZ[], axis: XZ) => {
    const v = ring.map((p) => (p[0] - c[0]) * axis[0] + (p[1] - c[1]) * axis[1]);
    return [Math.min(...v), Math.max(...v)] as const;
  };
  const [te0, te1] = ext(tower, e), [ts0, ts1] = ext(tower, s);
  const centre: XZ = [c[0] + e[0] * (te0 + te1) / 2 + s[0] * (ts0 + ts1) / 2, c[1] + e[1] * (te0 + te1) / 2 + s[1] * (ts0 + ts1) / 2];
  const he = (te1 - te0) / 2, hs = (ts1 - ts0) / 2;

  // ---- The base: a front range on Biscayne Boulevard and the taller block behind it ----
  const frontE = ext(outline, e)[1];
  const cutAt: XZ = [centre[0] + e[0] * (frontE - (te0 + te1) / 2 - FRONT_DEPTH), centre[1] + e[1] * (frontE - (te0 + te1) / 2 - FRONT_DEPTH)];
  const parts = [
    { ring: clip(outline, cutAt, e, 1), top: FRONT_TOP, rear: false },
    { ring: clip(outline, cutAt, e, -1), top: REAR_TOP, rear: true },
  ];
  for (const { ring, top, rear } of parts) {
    if (ring.length < 3) continue;
    const ccw = ringArea2(ring as [number, number][]) > 0;
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!, q = ring[(i + 1) % ring.length]!;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.3) continue;
      const t: XZ = [(q[0] - p[0]) / len, (q[1] - p[1]) / len];
      const n: XZ = ccw ? [t[1], -t[0]] : [-t[1], t[0]];
      const f = new Frame(bld, [p[0], base, p[1]], t, n);
      const onCut = Math.abs((p[0] - cutAt[0]) * e[0] + (p[1] - cutAt[1]) * e[1]) < 0.05 && Math.abs((q[0] - cutAt[0]) * e[0] + (q[1] - cutAt[1]) * e[1]) < 0.05;
      if (onCut) {
        // The rear block's face over the front range's roof: a plain wall with its top storey's windows.
        if (!rear) continue;
        f.panel(0, len, FRONT_TOP - 0.2, REAR_TOP, 0, OCHRE);
        bays(len, (a) => f.window(a, 1.3, 18.4, 2.2));
        continue;
      }
      // The entrance bay's place along the Biscayne Boulevard wall (under the tower), kept clear of windows.
      const door = (centre[0] - p[0]) * t[0] + (centre[1] - p[1]) * t[1];
      const front = !rear && n[0] * e[0] + n[1] * e[1] > 0.95 && door > 7 && door < len - 7;
      wall(f, len, top, rear, front ? door : undefined);
      if (front) entrance(f, door);
    }
    // Roofs: the front range's behind its balustrade, the rear block's flat.
    const cap = prismCap([ring as [number, number][]]);
    const y = base + (rear ? REAR_TOP : FRONT_TOP);
    for (let k = 0; k < cap.tris.length; k += 3) {
      const tri = [cap.tris[k]!, cap.tris[k + 1]!, cap.tris[k + 2]!].map((i): V3 => [cap.ring[i]![0], y, cap.ring[i]![1]]);
      bld.poly(tri, ROOF, [0, 1, 0], true);
    }
  }

  // ---- The shaft ----
  const at = (u: number, v: number): V3 => [centre[0] + e[0] * u + s[0] * v, base, centre[1] + e[1] * u + s[1] * v];
  // Its four faces, each a frame along the face (counter-clockwise seen from above) with `n` out.
  const faces: { f: Frame; w: number }[] = [
    { f: new Frame(bld, at(he, -hs), s, e), w: 2 * hs },
    { f: new Frame(bld, at(he, hs), [-e[0], -e[1]], s), w: 2 * he },
    { f: new Frame(bld, at(-he, hs), [-s[0], -s[1]], [-e[0], -e[1]]), w: 2 * hs },
    { f: new Frame(bld, at(-he, -hs), e, [-s[0], -s[1]]), w: 2 * he },
  ];
  for (const { f, w } of faces) shaftFace(f, w);
  belfry(bld, faces, he, hs, centre, base);
  return { centre, base, out: e, half: [he, hs] };
}

/** Window bays along a wall: about every 4.3 m, clear of its ends. */
function bays(len: number, each: (a: number) => void): void {
  if (len < 3.2) return;
  const n = Math.max(1, Math.floor((len - 2.4) / 4.3));
  const step = (len - 2.4) / n;
  for (let i = 0; i < n; i++) each(1.2 + (i + 0.5) * step);
}

/** One base wall: plinth, two hooded storeys, string course, cornice and balustrade (front), or a third storey (rear). */
function wall(f: Frame, len: number, top: number, rear: boolean, door?: number): void {
  const clear = (a: number, by: number) => door === undefined || Math.abs(a - door) > by;
  f.panel(0, len, 0, top, 0, OCHRE);
  // The front range stands on its terrace's pink plinth, proud enough to carry the balustrade.
  const plinth = rear ? 0.22 : 0.55;
  f.box(0, len, 0, 2.0, 0, plinth, PLINTH, 'bu');
  f.box(0, len, 2.0, 2.2, 0, 0.3, STONE, 'bu');
  f.box(0, len, 8.2, 8.55, 0, 0.18, STONE, 'bu');
  bays(len, (a) => {
    if (!clear(a, 7)) return;
    f.panel(a - 0.5, a + 0.5, 0.6, 1.4, plinth + 0.01, GLASS);
    f.window(a, 1.5, 3.4, 3.6);
    f.box(a - 1.1, a + 1.1, 3.05, 3.25, 0, 0.55, STONE, '');
    f.window(a, 1.5, 9.6, 3.0, true);
    // The upper window's carved surround: ears at the head, a keystone into the hood, an apron under the sill.
    for (const side of [-1, 1]) f.box(a + side * 1.0 - 0.14, a + side * 1.0 + 0.14, 12.1, 12.75, 0, 0.15, STONE_SHADE, 'bu');
    f.box(a - 0.2, a + 0.2, 12.5, 13.15, 0, 0.3, CREAM, 'bu');
    f.box(a - 0.75, a + 0.75, 8.85, 9.42, 0, 0.1, STONE_SHADE, 'btu');
    f.box(a - 0.2, a + 0.2, 6.9, 7.35, 0, 0.22, CREAM, 'bu');
  });
  // Stone pilaster strips between the bays, and at the corners.
  if (len >= 3.2) {
    const n = Math.max(1, Math.floor((len - 2.4) / 4.3));
    const step = (len - 2.4) / n;
    for (let i = 1; i < n; i++) if (clear(1.2 + i * step, 6.6)) f.box(1.2 + i * step - 0.35, 1.2 + i * step + 0.35, 2.2, rear ? REAR_TOP - 0.8 : FRONT_TOP - 1.2, 0, 0.1, STONE, 'bu');
  }
  for (const a of [0, len - 1.1]) f.box(a, a + 1.1, 2.2, rear ? REAR_TOP - 0.8 : FRONT_TOP - 1.2, 0, 0.14, STONE, 'bu');
  if (door !== undefined) {
    // The museum's four banners down the boulevard front: on the corner piers and the piers beside the entrance.
    const at = [0.55, door - 5.3, door + 5.3, len - 0.55];
    at.forEach((a, i) => {
      if (i === 1 || i === 2) f.box(a - 0.75, a + 0.75, 2.2, FRONT_TOP - 1.2, 0, 0.14, STONE, 'bu');
      f.box(a - 0.5, a + 0.5, 3.5, 14.3, 0.14, 0.2, BANNERS[i]!, 'b');
    });
  }
  if (!rear) {
    // The terrace balustrade along the plinth, open at the entrance steps.
    const runs: [number, number][] = door === undefined ? [[0.3, len - 0.3]] : [[0.3, door - 3.4], [door + 3.4, len - 0.3]];
    for (const [a0, a1] of runs) {
      if (a1 - a0 > 1.5) f.balustrade(a0, a1, 2.0, 0.36, PLINTH, 1.0, 0.5);
    }
    f.box(0, len, FRONT_TOP - 1.2, FRONT_TOP - 0.55, 0, 0.32, STONE, 'b');
    for (let a = 0.5; a < len - 0.3; a += 1.1) f.box(a - 0.12, a + 0.12, FRONT_TOP - 0.55, FRONT_TOP - 0.25, 0, 0.5, STONE_SHADE, 'b');
    f.box(-0.2, len + 0.2, FRONT_TOP - 0.25, FRONT_TOP, -0.2, 0.75, STONE, '');
    f.balustrade(0.3, len - 0.3, FRONT_TOP, 0.25, STONE, FRONT_PARAPET - FRONT_TOP);
    // Pinnacle clusters at the corners.
    for (const a of [0.55, len - 0.55]) {
      f.box(a - 0.6, a + 0.6, FRONT_TOP, FRONT_PARAPET + 0.6, -0.6, 0.6, STONE, 'u');
      for (const [da, dd] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]] as const) pinnacle(f, a + da, FRONT_PARAPET + 0.6, dd, 2.1, 0.17, STONE);
    }
  } else {
    f.box(0, len, 16.3, 16.6, 0, 0.16, STONE, 'bu');
    bays(len, (a) => f.window(a, 1.3, 18.4, 2.2));
    f.box(-0.1, len + 0.1, REAR_TOP - 0.8, REAR_TOP - 0.2, 0, 0.45, STONE, 'b');
    f.box(-0.1, len + 0.1, REAR_TOP - 0.2, REAR_TOP + 0.5, -0.2, 0.3, STONE, 'b');
  }
}

/**
 * The Baroque entrance (read from the 2016 south-east photo): a stone frontispiece with paired columns beside the
 * round-arched door, a broken pediment round a cartouche, the arched window and its iron balcony between quatrefoils,
 * and over the cornice a gable with swept sides, a window, a curved head and pinnacles.
 */
function entrance(f: Frame, a: number): void {
  const w = 3.1, face = 0.6;
  f.box(a - w, a + w, 0, FRONT_TOP - 1.2, 0, face, STONE, 'b');
  // Steps up to the door, the door in its arch with a fanlight grille.
  f.box(a - 2.6, a + 2.6, 0, 0.5, face, face + 0.75, PLINTH, 'bu');
  f.box(a - 2.2, a + 2.2, 0.5, 1.0, face, face + 0.4, PLINTH, 'bu');
  f.arch(a, 2.3, 1.0, 4.9, face + 0.02, DOOR);
  for (let k = 0; k < 8; k++) {
    const th = ((k + 0.5) / 8) * Math.PI;
    f.b.poly([f.at(a, 4.9, face + 0.04), f.at(a + 1.15 * Math.cos(th - 0.14), 4.9 + 1.15 * Math.sin(th - 0.14), face + 0.04), f.at(a + 1.15 * Math.cos(th + 0.14), 4.9 + 1.15 * Math.sin(th + 0.14), face + 0.04)], k % 2 ? IRON : GLASS, [f.n[0], 0, f.n[1]], true);
  }
  f.panel(a - 0.04, a + 0.04, 1.0, 4.9, face + 0.04, IRON);
  f.box(a - 1.5, a - 1.15, 1.0, 4.9, face, face + 0.2, STONE_SHADE, 'bu');
  f.box(a + 1.15, a + 1.5, 1.0, 4.9, face, face + 0.2, STONE_SHADE, 'bu');
  // Paired columns on pedestals, the entablature they carry breaking forward over them.
  for (const side of [-1, 1]) {
    f.box(a + side * 2.25 - 0.75, a + side * 2.25 + 0.75, 0, 1.7, face, face + 0.75, PLINTH, 'bu');
    for (const da of [1.9, 2.6]) {
      const p = f.at(a + side * da, 0, face + 0.38);
      lathe(f.b, [p[0], p[2]], f.o[1] + 1.7, [[0.3, 0], [0.24, 0.2], [0.22, 4.1], [0.33, 4.3], [0.33, 4.6]], 8, CREAM);
    }
    f.box(a + side * 2.25 - 0.85, a + side * 2.25 + 0.85, 6.3, 7.2, face, face + 0.85, STONE_SHADE, 'b');
    f.box(a + side * 2.25 - 1.0, a + side * 2.25 + 1.0, 7.2, 7.5, face, face + 0.9, STONE, 'b');
    // The broken pediment's raking halves, each ending in a scroll, and the statues on them.
    for (let k = 0; k < 4; k++) f.box(a + side * (3.1 - k * 0.5), a + side * (2.6 - k * 0.5), 7.5, 7.9 + k * 0.33, face, face + 0.8, STONE, 'bu');
    f.disc(a + side * 1.25, 8.75, 0.42, face + 0.82, STONE_SHADE, 8);
    f.box(a + side * 2.35 - 0.22, a + side * 2.35 + 0.22, 8.5, 9.9, face + 0.15, face + 0.6, CREAM, 'bu');
    f.disc(a + side * 2.35, 10.1, 0.2, face + 0.6, CREAM, 6);
    // Carved panels up the bay's edges, and the quatrefoil windows on the wall beside it.
    for (const y of [9.2, 10.9, 12.6]) f.box(a + side * 2.75 - 0.22, a + side * 2.75 + 0.22, y, y + 1.3, face, face + 0.1, STONE_SHADE, 'bu');
    f.quatrefoil(a + side * 4.35, 11.3, 0.62, 0.02);
  }
  f.box(a - 1.5, a + 1.5, 5.75, 6.3, face, face + 0.3, STONE_SHADE, 'bu');
  f.cartouche(a, 7.6, 0.8, face + 0.32);
  // The arched window over the door: a carved architrave, its keystone, and the iron balcony on a stone shelf.
  f.box(a - 1.25, a + 1.25, 9.3, 13.6, face, face + 0.16, STONE_SHADE, 'bu');
  f.arch(a, 1.5, 9.6, 12.2, face + 0.18, GLASS);
  f.panel(a - 0.04, a + 0.04, 9.6, 12.9, face + 0.2, FRAME);
  f.panel(a - 0.75, a + 0.75, 12.16, 12.24, face + 0.2, FRAME);
  f.box(a - 0.22, a + 0.22, 12.85, 13.5, face + 0.16, face + 0.36, CREAM, 'bu');
  f.box(a - 1.5, a + 1.5, 9.3, 9.55, face, face + 0.7, STONE, 'b');
  f.box(a - 1.45, a + 1.45, 9.55, 10.45, face + 0.62, face + 0.66, IRON, 'tu');
  f.disc(a, 14.2, 0.42, face + 0.02, STONE_SHADE, 8);
  // The cornice breaks forward over the bay; over it the gable.
  f.box(a - w - 0.2, a + w + 0.2, FRONT_TOP - 1.2, FRONT_TOP, 0, face + 0.75, STONE, 'b');
  const top = FRONT_TOP + 4.3;
  f.box(a - 1.35, a + 1.35, FRONT_TOP, top, 0.1, 0.95, STONE, 'u');
  for (const side of [-1, 1]) {
    f.box(a + side * 1.2 - 0.2, a + side * 1.2 + 0.2, FRONT_TOP + 0.3, top - 0.35, 0.95, 1.1, CREAM, 'bu');
    f.sweep(a + side * 1.35, a + side * 4.5, FRONT_TOP, top - 0.9, 0.15, 0.8, STONE);
    pinnacle(f, a + side * 1.75, top - 1.0, 0.55, 2.3, 0.2, CREAM);
    pinnacle(f, a + side * 4.75, FRONT_TOP, 0.5, 2.2, 0.2, CREAM);
  }
  f.panel(a - 0.5, a + 0.5, FRONT_TOP + 1.2, FRONT_TOP + 3.1, 0.97, GLASS);
  f.panel(a - 0.035, a + 0.035, FRONT_TOP + 1.2, FRONT_TOP + 3.1, 0.99, FRAME);
  f.box(a - 0.7, a + 0.7, FRONT_TOP + 0.95, FRONT_TOP + 1.2, 0.95, 1.15, STONE_SHADE, 'bu');
  f.box(a - 0.7, a + 0.7, FRONT_TOP + 3.1, FRONT_TOP + 3.35, 0.95, 1.15, STONE_SHADE, 'bu');
  // The curved head, a shell in it, and the finial.
  f.box(a - 1.6, a + 1.6, top - 0.3, top, 0, 1.15, STONE_SHADE, 'b');
  f.arch(a, 2.9, top, top, 0.55, STONE);
  f.disc(a, top + 0.55, 0.45, 0.6, STONE_SHADE, 8);
  const p = f.at(a, 0, 0.5);
  lathe(f.b, [p[0], p[2]], f.o[1] + top + 1.4, [[0.3, 0], [0.42, 0.35], [0.16, 0.7], [0.22, 0.95], [0, 1.7]], 6, CREAM);
}

/** A shaft face: ochre infill between stone corner piers, three window bays a floor, a corbelled cornice. */
function shaftFace(f: Frame, w: number): void {
  const y0 = FRONT_TOP - 0.5;
  f.panel(0, w, y0, SHAFT_TOP, 0, OCHRE);
  for (const a of [0, w - 2.1]) f.box(a, a + 2.1, y0, SHAFT_TOP - 1.8, -0.01, 0.2, STONE, 'bu');
  const cols = [w / 2 - 3.3, w / 2, w / 2 + 3.3];
  // A recessed panel line between the bays.
  for (const a of [w / 2 - 1.65, w / 2 + 1.65]) f.box(a - 0.18, a + 0.18, 18, SHAFT_TOP - 2.6, 0, 0.07, OCHRE_DARK, 'bu');
  for (let row = 0; row < 12; row++) {
    const y = 17.9 + row * 3.0;
    for (const a of cols) f.window(a, 1.2, y, 1.8, row === 11);
  }
  // The top storey's carving: a cartouche over each window's hood, a moulded band under its sills.
  for (const a of cols) f.cartouche(a, SHAFT_TOP - 2.45, 0.26, 0.02);
  f.box(2.1, w - 2.1, 50.2, 50.5, 0, 0.14, STONE, 'bu');
  // Raised quoin blocks up the corner piers.
  for (let y = y0 + 1; y < SHAFT_TOP - 3; y += 2.4) for (const a of [0.25, w - 1.85]) f.box(a, a + 1.6, y, y + 1.3, 0.2, 0.26, CREAM, 'bu');
  // Corbel table and cornice.
  f.box(0, w, SHAFT_TOP - 1.8, SHAFT_TOP - 1.4, -0.01, 0.3, STONE, 'bu');
  for (let a = 0.6; a < w - 0.4; a += 0.9) f.box(a - 0.14, a + 0.14, SHAFT_TOP - 1.4, SHAFT_TOP - 0.7, 0, 0.55, STONE_SHADE, 'b');
  f.box(-0.4, w + 0.4, SHAFT_TOP - 0.7, SHAFT_TOP, -0.2, 0.8, STONE, 'b');
  f.balustrade(0.9, w - 0.9, SHAFT_TOP, 0.5, STONE, 1.1, 0.36);
}

/** The belfry: four corner kiosks, the arcaded stage and its pinnacles, the octagonal upper stage, dome and lantern. */
function belfry(bld: Builder, faces: { f: Frame; w: number }[], he: number, hs: number, centre: XZ, base: number): void {
  const inset = 1.7;
  // Corner kiosks: square aedicules with an arched opening a face and a slate pyramid cap.
  for (const { f } of faces) {
    const k = 2.3;
    f.box(0.2, 0.2 + k, SHAFT_TOP, SHAFT_TOP + 3.4, -k + 0.6, 0.6, CREAM, 'u');
    f.arch(1.35, 0.9, SHAFT_TOP + 0.6, SHAFT_TOP + 2.2, 0.62, OPENING);
    f.box(0.05, 0.35 + k, SHAFT_TOP + 3.4, SHAFT_TOP + 3.8, -k + 0.45, 0.75, STONE, '');
    const p = f.at(1.35, 0, 0.6 - k / 2);
    lathe(bld, [p[0], p[2]], base + SHAFT_TOP + 3.8, [[1.3, 0], [0.7, 1.0], [0, 2.2]], 8, SLATE);
    lathe(bld, [p[0], p[2]], base + SHAFT_TOP + 6.0, [[0.07, 0], [0, 1.0]], 4, IRON);
  }
  // The shaft's walkway round the belfry, and the arcaded stage's roof.
  const stageTop = 65.3;
  for (const [d, y] of [[0, SHAFT_TOP], [-inset, stageTop]] as const) {
    const ring = faces.map(({ f }) => f.at(-d, y, d));
    bld.poly(ring, ROOF, [0, 1, 0], true);
  }
  for (const { f, w } of faces) {
    const a0 = inset, a1 = w - inset, mid = w / 2, d = -inset;
    f.panel(a0, a1, SHAFT_TOP, stageTop - 0.8, d, CREAM);
    f.arch(mid, 2.4, SHAFT_TOP + 1.8, SHAFT_TOP + 5.2, d + 0.02, OPENING);
    for (const side of [-1, 1]) {
      f.box(mid + side * 1.55 - 0.3, mid + side * 1.55 + 0.3, SHAFT_TOP, stageTop - 1.4, d, d + 0.35, STONE, 'bu');
      f.window(mid + side * 3.0, 0.9, SHAFT_TOP + 2.6, 1.5, true);
    }
    f.box(mid - 1.8, mid + 1.8, SHAFT_TOP + 1.4, SHAFT_TOP + 1.8, d, d + 0.5, STONE, 'b');
    f.balustrade(mid - 1.4, mid + 1.4, SHAFT_TOP + 1.8, d + 0.45, STONE, 0.9, 0.3);
    f.cartouche(mid, stageTop - 2.1, 0.55, d + 0.1);
    for (const side of [-1, 1]) for (const y of [SHAFT_TOP + 2.2, SHAFT_TOP + 4.4, SHAFT_TOP + 6.4]) f.box(mid + side * 1.55 - 0.18, mid + side * 1.55 + 0.18, y, y + 1.4, d + 0.35, d + 0.42, CREAM, 'bu');
    for (const side of [-1, 1]) f.disc(mid + side * 3.0, SHAFT_TOP + 6.1, 0.45, d + 0.03, STONE_SHADE, 8);
    for (const a of [a0, a1 - 0.9]) f.box(a, a + 0.9, SHAFT_TOP, stageTop - 0.8, d, d + 0.2, STONE, 'bu');
    f.box(a0 - 0.35, a1 + 0.35, stageTop - 0.8, stageTop, d - 0.1, d + 0.5, STONE, 'b');
    f.balustrade(a0 + 0.2, a1 - 0.2, stageTop, d + 0.2, STONE, 0.9, 0.36);
    // Obelisk pinnacles at the corners and two a side.
    for (const a of [a0 + 0.2, mid - 1.6, mid + 1.6]) pinnacle(f, a, stageTop, d + 0.2, 3.6, 0.3, CREAM);
  }
  // The octagonal upper stage, arcaded on its four main faces, with columns at its corners.
  const [cx, cz] = centre;
  // Vertices at turn + k/8 turns, so a face is square to each of the shaft's.
  const turn = Math.atan2(faces[0]!.f.n[1], faces[0]!.f.n[0]) - Math.PI / 8;
  const y0 = base + stageTop + 0.9;
  const up = UPPER_TOP - stageTop - 0.9;
  lathe(bld, [cx, cz], y0, [[3.1, 0], [3.1, up]], 8, CREAM, undefined, turn);
  for (let k = 0; k < 8; k++) {
    const a = turn + (k / 8) * Math.PI * 2 + Math.PI / 8;
    const r = 3.1 * Math.cos(Math.PI / 8);
    const t: XZ = [-Math.sin(a), Math.cos(a)], n: XZ = [Math.cos(a), Math.sin(a)];
    const f = new Frame(bld, [cx + n[0] * r, base, cz + n[1] * r], t, n);
    if (k % 2 === 0) f.arch(0, 1.5, stageTop + 2.0, stageTop + 4.8, 0.02, OPENING);
    else f.disc(0, stageTop + 4.4, 0.4, 0.02, OPENING, 8);
    // Columns at the octagon's corners.
    const ca = a + Math.PI / 8, cr = 3.1 + 0.12;
    lathe(bld, [cx + Math.cos(ca) * cr, cz + Math.sin(ca) * cr], y0, [[0.26, 0], [0.22, up - 0.7], [0.34, up - 0.4]], 6, STONE);
  }
  lathe(bld, [cx, cz], base + UPPER_TOP - 0.7, [[3.1, 0], [3.55, 0], [3.55, 0.7], [0, 0.7]], 8, STONE, undefined, turn);
  // Urn finials at the octagon's corners, a drum, the ribbed copper dome, the lantern and the vane.
  for (let k = 0; k < 8; k++) {
    const a = turn + (k / 8) * Math.PI * 2;
    lathe(bld, [cx + Math.cos(a) * 3.2, cz + Math.sin(a) * 3.2], base + UPPER_TOP, [[0.22, 0], [0.32, 0.5], [0.15, 0.9], [0, 1.3]], 6, STONE);
  }
  lathe(bld, [cx, cz], base + UPPER_TOP, [[2.45, 0], [2.45, 1.5], [2.6, 1.6], [2.6, 1.9], [0, 1.9]], 8, CREAM, undefined, turn);
  const dome: [number, number][] = [[2.45, 0]];
  for (let k = 1; k <= 6; k++) {
    const th = (k / 6) * (Math.PI / 2);
    dome.push([0.6 + 1.85 * Math.cos(th), 3.4 * Math.sin(th) ** 0.85]);
  }
  lathe(bld, [cx, cz], base + UPPER_TOP + 1.9, dome, 16, COPPER, COPPER_RIB, turn);
  lathe(bld, [cx, cz], base + UPPER_TOP + 5.3, [[0.6, 0], [0.9, 0], [0.9, 0.3]], 8, COPPER_RIB, undefined, turn);
  lathe(bld, [cx, cz], base + UPPER_TOP + 5.6, [[0.85, 0], [0.85, 2.0], [1.0, 2.1], [1.0, 2.3]], 16, OPENING, COPPER_RIB, turn);
  lathe(bld, [cx, cz], base + UPPER_TOP + 7.9, [[0.95, 0], [0.7, 0.5], [0.25, 1.0], [0.2, 1.3]], 8, COPPER, undefined, turn);
  const fin = UPPER_TOP + 9.2;
  lathe(bld, [cx, cz], base + fin, [[0.22, 0], [0.3, 0.25], [0.04, 0.5], [0.06, TOP - fin - 0.5], [0, TOP - fin]], 6, IRON);
  const vane = new Frame(bld, [cx, base, cz], faces[0]!.f.t, faces[0]!.f.n);
  // The vane: a galleon under sail.
  vane.box(-0.75, 0.75, TOP - 2.0, TOP - 1.7, -0.03, 0.03, IRON, '');
  vane.box(-0.5, 0.05, TOP - 1.6, TOP - 0.75, -0.02, 0.02, IRON, '');
  vane.box(0.15, 0.6, TOP - 1.6, TOP - 0.95, -0.02, 0.02, IRON, '');
}

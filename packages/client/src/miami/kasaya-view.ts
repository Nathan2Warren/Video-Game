import * as THREE from 'three/webgpu';
import { miamiToLocal, miamiToWorld, type MiamiBlockout, type MiamiGroundField } from '@game/shared';
import { MASSING_FOOT, prismRings, ringArea2 } from '@game/shared/miami-blockout-code';
import { BayfrontBuilder, railing, type Plan } from '@game/shared/miami-bayfront';
import { GATE_7, kasayaPrisms, KASAYA_BOWL, KASAYA_CANOPY, KASAYA_NE, PROMENADE, PV_CIRCLES } from '@game/shared/miami-kasaya';
import type { MassingSink } from './freedom-tower';
import { BOARD, DOOR, GATE, HEDGE, KasayaGlass, NAME, PV, WINDOW, type Pt3, type Rect } from './kasaya-glass';
import { lampGeometry } from './miami-lamps-view';

const shell = 0xe1e4e5;
const seam = 0xb6bfc3;
const iron = 0x687f91;
const concrete = 0xc6bfb4;
const glassLight: Pt3 = [18, 3.3, 0.55];
const signLight: Pt3 = [2.3, 1.85, 1.48];

function placed(x: number, z: number): Plan {
  const p = miamiToWorld(x, z);
  return [p.x, p.z];
}

/** Coordinates in world x/z and metres over miamiBaseY. Faces go straight into the
 * resident tile. Only the pieces with a night response need a second material. */
class Arena {
  readonly glass = new KasayaGlass();
  private readonly paint = new THREE.Color();

  constructor(readonly out: MassingSink, readonly base: number) {}

  face(points: Pt3[], tint: number): void {
    const [a, b, c] = points as [Pt3, Pt3, Pt3];
    const u = new THREE.Vector3(...b).sub(new THREE.Vector3(...a));
    const v = new THREE.Vector3(...c).sub(new THREE.Vector3(...a));
    const n = u.cross(v).normalize();
    const start = this.out.pos.length / 3;
    const color = this.paint.setHex(tint);
    for (const p of points) {
      this.out.pos.push(...p);
      this.out.nrm.push(n.x, n.y, n.z);
      this.out.col.push(color.r, color.g, color.b);
    }
    for (let i = 2; i < points.length; i++) this.out.idx.push(start, start + i - 1, start + i);
  }

  cap(ring: Plan[], y: number, color: number, down = false, holes: Plan[][] = []): void {
    const vector = (r: Plan[]) => r.map(([x, z]) => new THREE.Vector2(x, z));
    const triangles = THREE.ShapeUtils.triangulateShape(vector(ring), holes.map(vector));
    const pts = [ring, ...holes].flat().map(([x, z]): Pt3 => [x, this.base + y, z]);
    for (const [i, j, k] of triangles) {
      // Earcut winds in flat x,z, so a front face points down in game space.
      this.face(down ? [pts[i!]!, pts[j!]!, pts[k!]!] : [pts[i!]!, pts[k!]!, pts[j!]!], color);
    }
  }

  /** Walk the measured edge with its outward normal on the left in x,z. */
  wall(p: Plan, q: Plan) {
    const w = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u = (q[0] - p[0]) / w, v = (q[1] - p[1]) / w;
    const at = (s: number, y: number, d = 0): Pt3 => [p[0] + s * u - v * d, this.base + y, p[1] + s * v + u * d];
    const rect = (a: number, b: number, lo: number, hi: number, d = 0) =>
      [at(a, lo, d), at(b, lo, d), at(b, hi, d), at(a, hi, d)];
    const panel = (lo: number, hi: number, d: number, color: number, a = 0, b = w) => this.face(rect(a, b, lo, hi, d), color);
    const pane = (a: number, b: number, lo: number, hi: number, d: number, uv: Rect, glow = glassLight) =>
      this.glass.face(rect(a, b, lo, hi, d), 0xffffff, glow, uv);
    return { w, at, rect, panel, pane };
  }
}

type Wall = ReturnType<Arena['wall']>;

/** Actual divided-light panes on a grey limestone grid, with individual bays
 * following the curve. The low tier is glazed right down to the entrance deck. */
function curtain(wall: Wall, lo: number, hi: number, rows: number, doors: boolean, width = 6): void {
  const columns = Math.max(1, Math.round(wall.w / width));
  const bay = wall.w / columns;
  const pitch = (hi - lo) / rows;
  for (let j = 0; j < rows; j++) {
    const foot = lo + j * pitch;
    const door = doors && j === 0;
    const light = (j % 3 === 1 ? 0.52 : door ? 0.68 : 1);
    for (let i = 0; i < columns; i++) {
      const a = i * bay;
      const edge = Math.min(0.31, bay * 0.065);
      const scale = light * (i % 2 ? 0.81 : 1);
      wall.pane(a + edge, a + bay - edge, foot + (door ? 0.04 : 0.29), foot + pitch - 0.27, 0.075,
        door ? DOOR : WINDOW, [glassLight[0] * scale, glassLight[1] * scale, glassLight[2] * scale]);
    }
    wall.panel(foot + pitch - 0.22, foot + pitch - 0.14, 0.095, 0x575855);
  }
}

function bowl(a: Arena, lobby: Plan[], roof: Plan[], soffit: number): void {
  // Aluminium skin between the glass entrance and bay. Fine horizontal joints,
  // broken slot windows, and the two oblique ends which frame the front.
  const board = [22, 23, 24];
  const length = (i: number) => a.wall(lobby[i]!, lobby[(i + 1) % lobby.length]!).w;
  const total = board.reduce((n, i) => n + length(i), 0);
  let used = 0;
  // The west sail flares from the actual lobby to the eave. Its oblique free end
  // is a folded return, not a decal across the glazing. The four staggered dark
  // slots are architectural openings. No colour sequence or show screens.
  const back = a.wall(lobby[20]!, lobby[21]!);
  const front = a.wall(roof[20]!, roof[21]!);
  const crown = 38.45;
  const lean = (y: number) => (y - PROMENADE) / (crown - PROMENADE);
  const edge = (u: number, y: number, d = 0): Pt3 => {
    const t = lean(y);
    const foot = back.at(back.w * u * 0.78, y, 0.21 + d);
    const head = front.at(front.w * u * 1.23, y, 0.38 + d);
    return [foot[0] + (head[0] - foot[0]) * t, foot[1], foot[2] + (head[2] - foot[2]) * t];
  };
  const band = (l: number, r: number, low: number, high: number, d: number, color: number) =>
    a.face([edge(l, low, d), edge(r, low, d), edge(r, high, d), edge(l, high, d)], color);
  band(0, 1, PROMENADE, crown, 0, 0xeef1f3);
  for (let y = 8.1; y < crown; y += 1.1) band(0, 1, y, y + 0.05, 0.065, seam);
  for (const u of [0.25, 0.5, 0.75]) band(u, u + 0.005, PROMENADE, crown, 0.07, seam);
  for (const [u, v, y] of [[0.08, 0.41, 13.4], [0.45, 1, 20.8], [0.05, 0.49, 25.5], [0.27, 1, 32.8]] as const) {
    band(u, v, y, y + 0.83, 0.14, 0x18232b);
  }
  for (const u of [0, 1]) {
    const tip = back.at(u * back.w * 0.78, crown, 0.21);
    const points = [edge(u, PROMENADE), edge(u, crown), tip];
    a.face(u ? points : points.reverse(), 0xb7bec5);
  }
  a.face([edge(1, crown), edge(0, crown), back.at(0, crown, 0.21), back.at(back.w * 0.78, crown, 0.21)], shell);
  lobby.forEach((p, i) => {
    const next = (i + 1) % lobby.length;
    const wall = a.wall(p, lobby[next]!);
    const { w, panel, pane, rect, at } = wall;
    const front = i >= 20 && i <= 26;
    const east = i >= 41 && i <= 49;
    const north = i >= 5 && i <= 10;
    panel(MASSING_FOOT, soffit, 0, 0x8e8c82);
    if (front || east || north) {
      const foot = front ? PROMENADE : east ? 7.6 : 3.9;
      curtain(wall, foot, soffit - 2.8, 6, true);
      panel(soffit - 2.8, soffit, 0.04, 0x28333c);
      a.glass.face(rect(0, w, soffit - 2.65, soffit - 2.51, 0.09), iron, [0.42, 0.56, 0.77]);
      if (board.includes(i)) {
        const part = ([l, t, r, b]: Rect): Rect => [l + (used / total) * (r - l), t, l + ((used + w) / total) * (r - l), b];
        panel(11.7, 32.98, 0.25, 0x202228);
        pane(0, w, 11.96, 32.7, 0.36, part(BOARD), signLight);
        pane(0, w, 10.07, 11.93, 0.47, part(NAME), signLight);
        used += w;
      }
      if (i === 21) pane(1.65, w - 0.4, 10, 11.7, 0.17, GATE, signLight);
      if (i === 7 || i === 8 || i === 46 || i === 47) {
        const mid = (NAME[0] + NAME[2]) / 2;
        const left = i === 7 || i === 46;
        pane(0, w, 26, 28, 0.22, [left ? NAME[0] : mid, NAME[1], left ? mid : NAME[2], NAME[3]], signLight);
      }
      if (i === 26) {
        a.face([at(w - 0.4, 6.8, 0.58), at(w, 6.8, 0.58), at(w, soffit, 0.58), at(w - 5.7, soffit, 0.58)], shell);
      }
      if (north) return;
      // The roof bridges the gap between the surveyed eave and the inset curtain wall.
      const [rx, rz] = roof[i]!;
      const [sx, sz] = roof[next]!;
      const y = a.base + soffit - 0.045;
      a.glass.face([[rx, y, rz], [sx, y, sz], [lobby[next]![0], y, lobby[next]![1]], [p[0], y, p[1]]],
        0xc7c9c6, [0.19, 0.18, 0.23]);
      return;
    }
    curtain(wall, 2.8, 10.1, 2, true);
    panel(10.1, soffit, 0.095, i % 3 ? shell : 0xdee1e2);
    panel(10, 10.22, 0.12, 0x979d9f);
    panel(10.12, soffit, 0.14, seam, 0, 0.062);
    for (let y = 11.4; y < soffit - 0.2; y += 1.23) panel(y, y + 0.032, 0.13, seam);
    for (const [first, last, h] of [[14, 16, 21], [16, 19, 31], [18, 19, 18], [13, 14, 13], [28, 31, 13], [36, 39, 22], [50, 52, 25], [0, 2, 17]] as const) {
      if (i >= first && i <= last) {
        panel(h, h + 0.86, 0.17, 0x2f3334);
        a.glass.face(rect(0, w, h + 0.1, h + 0.76, 0.21), 0x14212b, [0.17, 0.11, 0.058]);
      }
    }
  });
}

/** Fourteen real cut-outs. The PV glass closes each aperture at deck-roof height.
 * Recessed cylindrical reveals, lower white rims and crossing mounting bars are
 * visible looking up from the plaza as well as from the aerial camera. */
function canopy(a: Arena, outline: Plan[], under: number, top: number): void {
  const sides = 18;
  const holes: Plan[][] = [];
  for (const [x, z] of PV_CIRCLES) {
    const [cx, cz] = placed(x, z);
    const circle = (r: number): Plan[] => Array.from({ length: sides }, (_, i) => {
      const t = (2 * Math.PI * i) / sides;
      return [cx + r * Math.cos(t), cz + r * Math.sin(t)];
    });
    const inner = circle(2.25);
    const outer = circle(2.68);
    holes.push(inner);
    a.glass.face(inner.map(([u, v]): Pt3 => [u, a.base + top, v]), 0xe4f4ff, [1.7, 1.62, 1.48], PV, true);
    for (const [i, p] of inner.entries()) {
      const j = (i + 1) % sides;
      const q = inner[j]!;
      const w = a.wall(p, q);
      w.panel(under - 0.36, top, 0, 0xf2f2e8);
      const f = a.wall(outer[j]!, outer[i]!);
      f.panel(under - 0.36, under, 0, 0xe1e1d8);
      const lip = [w.at(0, under - 0.36), w.at(w.w, under - 0.36), f.at(0, under - 0.36), f.at(f.w, under - 0.36)];
      a.glass.face(lip, 0xf5eee5, [1.65, 1.04, 0.64]);
      a.glass.face([w.at(0, top + 0.035), w.at(w.w, top + 0.035), f.at(0, top + 0.035), f.at(f.w, top + 0.035)], 0x657888, [0.88, 0.49, 0.25]);
    }
    for (const u of [-0.68, 0.68]) {
      const y = a.base + top - 0.09;
      a.glass.face([[cx + u, y, cz - 2.16], [cx + u, y, cz + 2.16], [cx + u + 0.14, y, cz + 2.16], [cx + u + 0.14, y, cz - 2.16]], 0xe6e6dd, [0.14, 0.13, 0.12]);
    }
  }
  a.cap(outline, top, 0xd5d7d8, false, holes);
  a.cap(outline, under, 0xb2b4b4, true, holes);
}

function dress(a: Arena, b: BayfrontBuilder): void {
  const y = a.base + PROMENADE;
  const { x, z, width, run, rise } = GATE_7;
  // Rail lines follow the stair pitch, leaving generous clear paths between them.
  for (const dz of [-13.9, -9, -4.5, 5.5, 9.5, 13.9]) {
    for (let k = 0; k <= 7; k++) {
      b.box(x + run * (k / 7), y - rise * (1 - k / 7) + 0.54, z + dz, 0.075, 1.05, 0.075, 0, iron);
    }
    for (const h of [0.56, 1.06]) {
      const [u, v] = placed(x, z + dz);
      const q = [[u, y + h - rise, v], [u + run, y + h, v], [u + run, y + h + 0.08, v], [u, y + h - rise + 0.08, v]] as Pt3[];
      a.face(q, iron);
      a.face(q.reverse(), iron);
      a.face([[u, y + h - rise + 0.08, v - 0.05], [u, y + h - rise + 0.08, v + 0.05],
        [u + run, y + h + 0.08, v + 0.05], [u + run, y + h + 0.08, v - 0.05]], seam);
      if (h > 1) {
        for (const t of [0.15, 0.55, 0.85]) {
          const x = u + t * run, foot = y + h - rise + t * rise;
          a.glass.face([[x, foot - 0.14, v - 0.08], [x, foot - 0.14, v + 0.08],
            [x, foot + 0.57, v + 0.08], [x, foot + 0.57, v - 0.08]], 0xfafaf2, [3.1, 2.2, 1.29]);
        }
      }
    }
  }
  railing(b, [x + run, z + width / 2], [-5679, -628], y, iron);
  railing(b, [-5679, -628], [-5563, -628], y, iron);
  railing(b, [-5563, -628], [-5563, -664], y, iron);
  railing(b, [x + run, -699], [x + run, z - width / 2], y, iron);
  for (let i = 0; i < 28; i++) b.box(-5678 + i * 4.1, y + 0.009, -633.8, 0.045, 0.015, 11.5, 0, 0xa19a90);
  for (const h of [1.2, 2.52, 3.82, 5.1, 6.38]) b.box(-5621, a.base + h, -627.94, 116, 0.06, 0.07, 0, 0xb6b0a9);

  // Reuse the district's pole model. Its opaque parts go into the tile and
  // the lamp head joins the same night batch as the glass.
  const lamp = lampGeometry('park-lantern');
  const pos = lamp.getAttribute('position'), color = lamp.getAttribute('color'), glow = lamp.getAttribute('glow');
  for (const [px, pz] of [[-5699, -678], [-5699, -652], [-5684, -638], [-5660, -629], [-5631, -629], [-5602, -629], [-5573, -629]] as const) {
    const [u, v] = placed(px, pz);
    for (let i = 0; i < pos.count; i += 3) {
      const tri = [i, i + 1, i + 2].map((j): Pt3 => [pos.getX(j) + u, pos.getY(j) + y, pos.getZ(j) + v]);
      if (glow.getX(i)) a.glass.face(tri, 0xfbe4c5, [2.5, 1.8, 1.3]);
      else a.face(tri, new THREE.Color(color.getX(i), color.getY(i), color.getZ(i)).getHex());
    }
  }
  lamp.dispose();
}

/** One solid envelope per actual blockout prism. Including every step here, rather
 * than rebuilding it from nominal dimensions, keeps even the quantised landings exact. */
export function kasayaView(out: MassingSink, data: MiamiBlockout, b: number, base: number, night: THREE.Node<'float'>, field: MiamiGroundField | null): THREE.Mesh<THREE.BufferGeometry, THREE.Material>[] {
  const id = data.ids[b]!;
  const start = data.buildingPrism[b]!;
  const a = new Arena(out, base);
  const roof = prismRings(data, start)[0]!;
  const site = new BayfrontBuilder(data, field, true);
  const plan = kasayaPrisms(id, roof.map(([x, z]): Plan => {
    const p = miamiToLocal(x, z);
    return [p.x, p.z];
  }));
  if (id === KASAYA_BOWL) dress(a, site);
  for (let p = start; p < data.buildingPrism[b + 1]!; p++) {
    const part = plan?.prisms[p - start - 1]?.role;
    const hi = data.prismTop[p]!;
    const lo = data.prismBottom[p]! || MASSING_FOOT;
    const raw = prismRings(data, p)[0]!;
    const ring = ringArea2(raw) < 0 ? raw : [...raw].reverse();
    if (part === 'lobby') {
      bowl(a, ring, roof, hi);
      continue;
    }
    const isCanopy = id === KASAYA_CANOPY && p === start;
    const trim = part === 'stair' || part === 'east-step';
    const wing = !plan;
    const color = trim ? 0xc2bbb1 : part === 'pier' ? iron : part ? concrete : id === KASAYA_NE ? 0xc4b7a0 : shell;
    if (isCanopy) canopy(a, ring, lo, hi);
    else {
      a.cap(ring, hi, trim ? 0xded7c8 : part === 'planter' ? 0x697339 : part ? 0xcac3b8 : 0xc5c6c2);
      if (lo > 0 && part !== 'pier') a.cap(ring, lo, 0xc5c5be, true);
    }
    ring.forEach((point, i) => {
      const w = a.wall(point, ring[(i + 1) % ring.length]!);
      w.panel(lo, hi, 0, color);
      if (trim && w.w > 7) w.panel(hi - 0.053, hi, 0.018, 0xf2eee4);
      if (part === 'pier') {
        w.panel(lo + 0.95, lo + 1.48, 0.02, 0xb44942);
        w.panel(hi - 1.45, hi - 0.1, 0.09, 0xb7bcb9);
      }
      if (part === 'planter') {
        const n = Math.ceil(w.w / 1.4);
        for (let j = 0; j < n; j++) {
          const s = (j * w.w) / n, t = ((j + 1) * w.w) / n;
          const v = hi + 0.09 * Math.sin(8.4 * j + p);
          const tint = p % 2 ? 0x994837 : 0x65813f;
          a.glass.face(w.rect(s, t, hi - 1.18, v, 0.12), tint, [0, 0, 0], HEDGE);
          a.glass.face([w.at(s, v, 0.12), w.at(t, v, 0.12), w.at(t, hi + 0.16, -0.56), w.at(s, hi + 0.16, -0.56)], tint, [0, 0, 0], HEDGE);
        }
      }
      if (wing) {
        w.panel(hi - 0.33, hi, 0.08, seam);
        const north = id === KASAYA_NE;
        if (!north || i < 7) {
          w.panel(0.45, hi - 0.81, 0.015, 0x868780);
          curtain(w, 0.5, hi - 0.8, north ? 4 : 3, true, 7);
        }
      }
    });
  }
  for (const { xyz, colors, indices } of site.batches.values()) {
    const at = (i: number): Pt3 => [xyz[i * 3]!, xyz[i * 3 + 1]!, xyz[i * 3 + 2]!];
    for (let i = 0; i < indices.length; i += 3) {
      a.face([at(indices[i]!), at(indices[i + 1]!), at(indices[i + 2]!)], colors[indices[i]!]!);
    }
  }
  return [a.glass.mesh(night, id)];
}

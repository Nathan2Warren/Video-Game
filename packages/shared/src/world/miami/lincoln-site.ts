import { BayfrontBuilder, siteParts, type Plan, type Point3 } from './bayfront-shapes';
import type { MiamiBlockout } from './blockout';
import type { BlockoutPart } from './blockout-physics';
import type { MiamiGroundField } from './ground';
import { lincolnWest, LINCOLN_WEST_CANOPIES, type LincolnMall } from './lincoln-road';
import { lincolnEast, LINCOLN_EAST_CANOPIES } from './lincoln-east';
import { folly, signalSolids } from './lincoln-follies';

export { lincolnEast, lincolnWest, type LincolnMall };
export { LINCOLN_SIGNALS } from './lincoln-follies';
export const FILLMOOR_DRIVE = 'sb-w1029423236';
export const LINCOLN_OPEN: ReadonlySet<string> = new Set([...LINCOLN_WEST_CANOPIES, ...LINCOLN_EAST_CANOPIES, FILLMOOR_DRIVE]);

export function centre(ring: Plan[]): Plan {
  let x = 0, z = 0;
  for (const [u, v] of ring) { x += u; z += v; }
  return [x / ring.length, z / ring.length];
}

const ivory = 0xe6d6b9, copper = 0xa97545, cream = 0xfaf0d6, teal = 0x287274;

/** The planted islands keep their survey edges. A narrow cast cap follows each
 * segment even at the round ends. The stone under water shares the collision mesh. */
function bed(b: BayfrontBuilder, ring: Plan[], wet: boolean): void {
  const h = ring.map(([x, z]) => b.ground(x, z));
  const top = Math.max(...h) + (wet ? 0.32 : 0.27);
  b.slab(ring, Math.min(...h) - 0.12, top, wet ? 0x377479 : 0x496335);
  for (let i = 0; i < ring.length; ++i) {
    const a = ring[i]!, c = ring[(i + 1) % ring.length]!;
    b.beam(a, c, top, 0.22, 0.23, ivory);
    if (!b.visual) continue;
    b.beam(a, c, top - 0.115, 0.052, 0.19, wet ? teal : copper, false);
    if (wet) continue;
    // Clumps of variegated blades along the inside of the coping.
    const length = Math.hypot(a[0] - c[0], a[1] - c[1]);
    const [mx, mz] = centre(ring);
    for (let j = 0; j < length; j += 0.48) {
      const t = j / length;
      const u = a[0] + (c[0] - a[0]) * t, v = a[1] + (c[1] - a[1]) * t;
      const inset = Math.min(0.5, 0.32 / Math.hypot(mx - u, mz - v));
      const x = u + (mx - u) * inset, z = v + (mz - v) * inset;
      for (let k = 0; k < 5; k++) {
        const angle = 2.4 * k + j + i;
        const dx = Math.sin(angle) * 0.31, dz = Math.cos(angle) * 0.31;
        const y = top + 0.29 + 0.16 * Math.sin(k + j);
        b.quad([x, top, z], [x + dx - dz * 0.3, y, z + dz + dx * 0.3],
          [x + 1.3 * dx, y + 0.1, z + 1.3 * dz], [x + dx + dz * 0.3, y, z + dz - dx * 0.3],
          [0x506627, 0x819543, 0x466038, 0x78923d, 0x96a04e][k]!, false);
      }
    }
  }
}

function shade(b: BayfrontBuilder, s: LincolnMall['shades'][number]): void {
  const { x, z, w, d, yaw } = s;
  const y = b.ground(x, z), c = Math.cos(yaw), t = Math.sin(yaw);
  for (const end of [-1, 1]) {
    const u = x + c * end * w * 0.36, v = z - t * end * w * 0.36;
    const base = b.ground(u, v);
    b.box(u, (y + 3.2 + base) / 2, v, 0.24, y + 3.2 - base, 0.24, -yaw, ivory);
    b.box(u, y + 3.13, v, 0.26, 0.23, d, -yaw, teal, false);
  }
  b.box(x, y + 3.32, z, w, 0.17, d, -yaw, cream);
  if (!b.visual) return;
  for (let i = -w / 2 + 0.2; i < w / 2; i += 0.38)
    b.box(x + c * i, y + 3.22, z - t * i, 0.105, 0.105, d, -yaw, copper, false);
  b.glow = 1.7;
  b.box(x, y + 3.14, z, w * 0.8, 0.06, 0.12, -yaw, 0xffc986, false);
  b.glow = 0;
}

function parasol(b: BayfrontBuilder, x: number, z: number, i: number): void {
  const h = b.ground(x, z);
  b.box(x, h + 1.3, z, 0.045, 2.6, 0.045, 0, copper, false);
  const tip = (n: number, y: number): Point3 => [x + Math.sin(n * Math.PI / 4) * 1.42, h + y, z + Math.cos(n * Math.PI / 4) * 1.42];
  const fabric = [0xa5412b, teal, 0xd79334, 0x315768][i % 4]!;
  for (let j = 0; j < 8; ++j) {
    const tint = j % 2 ? fabric : cream;
    b.face([[x, h + 2.68, z], tip(j, 2.23), tip(j + 1, 2.23)], [0, 1, 2], tint, false);
    b.quad(tip(j, 2.23), tip(j, 2.09), tip(j + 1, 2.09), tip(j + 1, 2.23), tint, false);
  }
}

/** Local trim is shallow relief on the existing, still destructible shop masses. */
function shop(b: BayfrontBuilder, s: LincolnMall['shops'][number], i: number): void {
  const { x, z, w, yaw } = s;
  const c = Math.cos(yaw), t = Math.sin(yaw);
  const y = b.ground(x, z);
  const part = (u: number, v: number, h: number, width: number, depth: number, height: number, col: number) =>
    b.box(x + u * c + t * v, y + h, z - u * t + c * v, width, height, depth, -yaw, col, false);
  const trim = [0x284644, 0x433a37, 0x405360, 0x755740][i % 4]!;
  const n = Math.max(3, Math.round(w / 1.45));
  for (let k = 0; k < n; k++) {
    const u = w * ((k + 0.5) / n - 0.5);
    b.glow = (k + i) % 3 ? 0.72 : 0.35;
    part(u, 0.055, 1.42, w / n, 0.07, 3.18, (k + i) % 3 ? 0xb99c79 : 0x847e6d);
    b.glow = 0;
    part(u - w / (2 * n), 0.145, 1.44, 0.078, 0.16, 3.32, trim);
    if (k === Math.floor(n / 2)) part(u + 0.25, 0.21, 1.18, 0.04, 0.105, 0.68, copper);
    else part(u, 0.11, 0.16, w / n, 0.15, 0.5, trim);
  }
  part(0, 0.145, 2.47, w, 0.12, 0.095, trim);
  part(0, 0.18, 3.42, w, 0.38, 0.95, trim);
  part(0, 0.52, 3.94, w, 1.2, 0.14, ivory);
  b.glow = 1.3;
  part(0, 0.62, 3.85, w * 0.92, 0.24, 0.045, 0xffd698);
  b.glow = 0;
}

export function* mallSteps(b: BayfrontBuilder, m: LincolnMall, half: 'west' | 'east' = 'west'): Generator<void> {
  for (const ring of m.planters) { bed(b, ring, false); yield; }
  for (const ring of m.fountains) { bed(b, ring, true); yield; }
  const buildRoof = half === 'east' ? folly : shade;
  for (const s of m.shades) { buildRoof(b, s); yield; }
  if (half === 'east' && !b.visual) signalSolids(b);
  if (b.visual) {
    for (const [i, t] of m.tables.entries()) parasol(b, t.x, t.z, i);
    for (const [i, s] of m.shops.entries()) { shop(b, s, i); yield; }
  } else {
    // The client instances the existing models at these same anchors.
    for (const [x, z] of m.lamps) b.box(x, b.ground(x, z) + 1.7, z, 0.13, 3.4, 0.13, 0, 0);
    for (const [x, z] of m.bins) b.box(x, b.ground(x, z) + 0.45, z, 0.53, 0.9, 0.53, 0, 0);
    for (const { x, z, yaw } of m.benches) b.box(x, b.ground(x, z) + 0.27, z, 1.7, 0.54, 0.53, -yaw, 0);
    for (const t of m.tables) {
      b.box(t.x, b.ground(t.x, t.z) + 0.38, t.z, 2 * t.r, 0.76, 2 * t.r, 0, 0);
      for (const { x, z, yaw } of t.chairs) b.box(x, b.ground(x, z) + 0.25, z, 0.43, 0.5, 0.43, -yaw, 0);
    }
  }
}

const parts = new WeakMap<MiamiBlockout, readonly BlockoutPart[]>();
export function lincolnParts(data: MiamiBlockout, field: MiamiGroundField | null): readonly BlockoutPart[] {
  if (!field && parts.has(data)) return parts.get(data)!;
  if (!data.ids.includes('sb-w589360337')) return [];
  const b = new BayfrontBuilder(data, field, false);
  const build = mallSteps(b, lincolnWest(data));
  while (!build.next().done) { /* build once at wake */ }
  const east = new BayfrontBuilder(data, field, false);
  const buildEast = mallSteps(east, lincolnEast(data), 'east');
  while (!buildEast.next().done) { /* share the same deterministic pass */ }
  const result = [...siteParts(b, -120000), ...siteParts(east, -130000)];
  if (!field) parts.set(data, result);
  return result;
}

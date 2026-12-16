import { ShapeUtils, Vector2 } from 'three/webgpu';
import { RIBBON_RADIUS, type VenueFront } from '@game/shared/miami-venue-fronts';
import { hexToLinear } from '../kit/assemble';
import type { DecoBuilder, DecoFrame } from './deco-kit';

type Vec = [number, number, number];

const colour = (hex: string): Vec => hexToLinear(Number.parseInt(hex.slice(1), 16));
const scaled = ([r, g, b]: Vec, strength: number): Vec => [r * strength, g * strength, b * strength];
const navy = colour('#170e27');
const brass = colour('#e7ab58');
const bottles = [brass, navy, colour('#235f54'), colour('#733125')];

/** A cut-paper dancer with a flared hem, raised arms and a flower in her hair. Mirrored partners
 * sit on different planes in front of the footlights. Only the silhouette is visible from the street. */
const pose = (reach: boolean) => {
  const arm = reach
    ? [[-0.31, 1.22], [-0.47, 1.28], [-0.64, 1.39], [-0.76, 1.42], [-0.77, 1.45], [-0.64, 1.44], [-0.47, 1.37], [-0.32, 1.33]]
    : [[-0.29, 1.3], [-0.36, 1.45], [-0.41, 1.64], [-0.43, 1.72], [-0.39, 1.78], [-0.37, 1.68], [-0.28, 1.49], [-0.22, 1.38]];
  const points = [
    [-0.22, 0], [-0.145, 0.055], [-0.1, 0.32], [-0.11, 0.52], [-0.145, 0.68],
    [-0.24, 0.7], [-0.32, 0.76], [-0.38, 0.77], [-0.26, 0.835], [-0.17, 0.94], [-0.125, 1.02],
    [-0.15, 1.14], [-0.16, 1.2], ...arm, [-0.14, 1.32], [-0.05, 1.34], [-0.045, 1.415],
    [-0.105, 1.46], [-0.135, 1.535], [-0.13, 1.59], [-0.19, 1.61], [-0.2, 1.675], [-0.13, 1.72],
    [-0.075, 1.67], [-0.02, 1.685], [0.06, 1.675], [0.115, 1.625], [0.125, 1.56],
    [0.15, 1.52], [0.125, 1.51], [0.105, 1.45], [0.055, 1.43], [0.06, 1.34], [0.14, 1.32],
    [0.27, 1.45], [0.235, 1.67], [0.135, 1.74], [0.13, 1.77], [0.21, 1.76], [0.29, 1.69],
    [0.345, 1.51], [0.36, 1.41], [0.22, 1.235], [0.14, 1.17], [0.115, 1.055], [0.13, 0.995],
    [0.25, 0.9], [0.445, 0.84], [0.355, 0.785], [0.28, 0.77], [0.225, 0.715], [0.12, 0.685],
    [0.15, 0.49], [0.227, 0.315], [0.31, 0.07], [0.41, 0], [0.27, 0], [0.14, 0.235],
    [0.08, 0.39], [0, 0.61], [-0.02, 0.36], [-0.04, 0.24], [-0.095, 0.04], [-0.075, 0],
  ].map(([x, y]) => new Vector2(x, y));
  return { points, triangles: ShapeUtils.triangulateShape(points, []) };
};
const partners = [pose(false), pose(true)];

/** A shallow, sealed set behind an existing opening. All geometry goes to the owning hero's slots.
 * The glass shader depicts a room, so here we keep the reveals and bars and replace only that pane. */
export function venueStage(b: DecoBuilder, f: DecoFrame, front: VenueFront, door: boolean,
  left: number, right: number, sill: number, head: number, glass: number): void {
  const p = (u: number, y: number, o: number): Vec => [f.ox + u * f.ux + o * f.nx, f.oy + y, f.oz + u * f.uz + o * f.nz];
  const normal: Vec = [f.nx, 0, f.nz];
  const width = right - left;
  const mid = (left + right) / 2;
  const floor = Math.max(0.3, sill);
  const back = door ? front.show.out : glass - 0.48;
  const top = Math.min(head, front.show.y);
  const tropical = front.key === 'mangos';
  const beam = colour(front.show.colour);
  const rim = colour(front.show.accent);
  const white = b._white;
  const uv = [white, white, white, white];
  const lit = (a: number, z: number, y0: number, y1: number, o: number, c: Vec, glow: number) =>
    b._quad('neon', [p(a, y0, o), p(z, y0, o), p(z, y1, o), p(a, y1, o)], normal, uv, c, [glow, 0]);

  // Close every sightline, even when the camera grazes the front. A solid backing remains at far LOD.
  b._front(f, 'metal', left, right, sill, head, back, navy);
  b._box(f, 'metal', left, right, sill - 0.05, floor, back, glass, navy, ['bottom', 'back']);
  b._box(f, 'metal', left, right, top, head + 0.03, back, glass, navy, ['top', 'back']);
  for (const [u, direction] of [[left, 1], [right, -1]] as const) {
    b._quad('metal', [p(u, floor, back), p(u, floor, glass), p(u, top, glass), p(u, top, back)],
      [direction * f.ux, 0, direction * f.uz], uv, navy);
  }
  if (front.status2026 !== 'open') return;
  // Keep the back of the room in shadow. The spot texture adds a soft falloff on the cyclorama.
  lit(left, right, floor, top, back + 0.01, scaled(beam, 0.12), door ? 0.064 : 0.026);
  const wash = (x: number, y: number, w: number, h: number, c: Vec, strength: number) =>
    b._spot(p(x, y, back + 0.025), [f.ux * w, 0, f.uz * w], [0, h, 0], normal, scaled(c, strength));
  wash(mid, (floor + top) / 2, width * 0.5, (top - floor) / 2, beam, door ? 1.1 : 0.49);
  const was = b._setDetail(true);
  if (door) {
    // A fan of graduating slats behind the stage. Two ranks of amber footlights at the lip.
    for (let i = -6; i <= 6; i++) {
      const u = mid + (i * width) / 14;
      const t = Math.abs(i) / 6;
      lit(u - 0.018, u + 0.018, floor + 0.2, top - 0.15 - t * 0.65, back + 0.05, i % 2 ? beam : rim, 0.57);
    }
    for (const side of [-1, 1]) wash(mid + side * width * 0.2, 1.16, width * 0.29, 0.84, rim, 1.4);
    b._box(f, 'metal', left, right, floor, floor + 0.25, back, back + 0.94, navy, ['back', 'bottom']);
    for (const h of [0.05, 0.18]) lit(left, right, floor + h, floor + h + 0.032, back + 0.95, rim, 1.35);
    if (tropical) for (const side of [-1, 1]) {
      const offset = mid + side * 0.64;
      const depth = back + (side > 0 ? 0.52 : 0.72);
      const pose = partners[side > 0 ? 1 : 0]!;
      const cutout = pose.points.map(({ x, y }) =>
        p(offset + side * x + (side > 0 ? y * 0.086 : 0), floor + 0.25 + y * (side > 0 ? 1.07 : 1), depth));
      for (const tri of pose.triangles) {
        const [a, z, c] = tri;
        b._tri3('neon', [cutout[a!]!, cutout[z!]!, cutout[c!]!], normal, uv, navy, [0, 0]);
      }
    }
  } else {
    // Back bar. Bottles in alternating glass colours and a brass lip under each backlit shelf.
    const n = Math.max(2, Math.floor((width - 0.1) / 0.25));
    for (const y of [1.37, 1.99]) {
      wash(mid, y + 0.11, width * 0.5, 0.54, rim, 0.76);
      lit(left, right, y - 0.026, y, back + 0.27, rim, 0.78);
      for (let i = 0; i < n; i++) {
        if ((i * 3 + Math.floor(mid + y * 6)) % 7 === 2) continue;
        const u = left + ((i + 0.5) * width) / n;
        const h = y + 0.17 + ((i + Math.floor(y * 5)) % 3) * 0.05;
        const c = bottles[(i + Math.floor(mid + y * 5)) % 4]!;
        b._front(f, 'metal', u - 0.056, u + 0.056, y, h, back + 0.19, c);
        b._front(f, 'metal', u - 0.022, u + 0.022, h, h + 0.095, back + 0.19, c);
        lit(u - 0.038, u + 0.038, y + 0.05, y + 0.115, back + 0.196, brass, 0.16);
      }
    }
    b._box(f, 'metal', left, right, floor, 1.15, back, glass - 0.04, navy, ['back', 'bottom']);
    lit(left, right, 1.03, 1.09, glass - 0.03, beam, 1.45);
    lit(left, right, 2.58, 2.61, glass - 0.05, rim, 0.68);
  }
  if (!tropical) {
    // Long reflected highlights across the Palais glazing, behind the fixed mullions.
    for (const x of [0.2, 0.26]) {
      const u = left + x * width;
      const o = glass - 0.01;
      const dx = width * 0.31;
      const w = width * (x === 0.2 ? 0.038 : 0.012);
      b._quad('halo', [p(u, floor, o), p(u + w, floor, o), p(u + dx + w, top, o), p(u + dx, top, o)], normal, uv, scaled(rim, 0.18));
    }
  }
  b._setDetail(was);
}

/** A coloured ribbon across the existing shade and a pool on the actual sidewalk grade. */
export function venueLights(b: DecoBuilder, f: DecoFrame, front: VenueFront, ground: (x: number, z: number) => number): void {
  if (front.status2026 !== 'open') return;
  const { entranceU: u, awning: a, pool } = front;
  const x = f.ox + f.ux * u;
  const z = f.oz + f.uz * u;
  const edge = (side: number): Vec => [x + f.nx * a.out + side * f.ux * a.width / 2, f.oy + a.y, z + f.nz * a.out + side * f.uz * a.width / 2];
  b._neonTube(edge(-1), edge(1), colour(a.colour), [f.nx, 0, f.nz], 0.85, undefined, RIBBON_RADIUS);
  const px = x + f.nx * 4.25, pz = z + f.nz * 4.25;
  const ax = f.ux * pool.radius, az = f.uz * pool.radius;
  const bx = f.nx * pool.reach, bz = f.nz * pool.reach;
  const rise = (dx: number, dz: number) => (ground(px + dx, pz + dz) - ground(px - dx, pz - dz)) / 2;
  b._spot([px, ground(px, pz) + 0.083, pz], [ax, rise(ax, az), az], [bx, rise(bx, bz), bz], [0, 1, 0], scaled(colour(front.show.colour), 0.32));
}

import type { BayfrontBuilder, Plan, Point3 } from './bayfront-shapes';
import { clipToBox } from './ground-mesh';
import { hashId } from './marina';

export const TORCH: Plan = [-5589.08, -295.8]; // OSM n4595581949
export const TORCH_FLAME_HEIGHT = 6.1;
const stone = 0xe5caa3;
const bronze = 0x543a28;
const rim = 0xb78952;

type Surface = (u: number, height: number, relief: number) => Point3;

/** The 18 ft obelisk and 8 ft curved wall face west toward Biscayne Boulevard. */
export function memorial(b: BayfrontBuilder): void {
  const [x, z] = TORCH;
  const base = b.ground(x, z);
  const wall = (i: number): Plan => [x + 3.6 - 0.038 * i * i, z + i];
  for (let i = -6; i < 6; i++) {
    b.glow = 0.09 - 0.009 * Math.abs(i + 0.5);
    b.beam(wall(i), wall(i + 1), base + 1.22, 2.44, 0.48, 0xd6c4a7);
    if (b.visual) {
      // Continue the foot below the grade at the south return.
      b.beam(wall(i), wall(i + 1), base - 0.06, 0.14, 0.49, 0xb7a48b, false);
      b.beam(wall(i), wall(i + 1), base + 2.405, 0.08, 0.57, 0xeaddc1, false);
    }
  }
  b.glow = 0.055;
  b.box(x, base + 0.16, z, 2, 0.32, 2, 0, 0xe2d4b9);
  b.glow = 0.035;
  b.box(x, base + 2.88, z, 0.85, 5.22, 0.85, 0, stone);
  b.glow = 0;
  if (!b.visual) return;
  plaza(b, x, z);

  // Positive u runs to the visitor's right. Interpolate the actual flat
  // faces of the wall so the smaller details follow its bend at both ends.
  const face: Surface = (u, h, relief) => {
    const i = Math.floor(u), a = wall(i)[0], slope = wall(i + 1)[0] - a;
    return [a + (u - i) * slope - (0.24 + relief) * Math.hypot(1, slope), base + h, z + u];
  };
  // Twenty round plaques, with the documented empty space after Costa Rica.
  // The bronze relief suggests the seals without inventing national emblems.
  for (let i = 0; i < 21; i++) {
    if (i !== 6) plaque(b, face, (i - 10) * 0.535, 1.08, 0.218);
  }
  inscription(b, face, 'THE TORCH OF', [-5.28, 1.69], 0.382, 0.055, 0x433126);
  inscription(b, face, 'FRIENDSHIP', [0.84, 1.69], 0.462, 0.055, 0x433126);

  // The stone-clad shaft carries a larger round seal over a dedication tablet.
  b.box(x, base - 0.055, z, 2.005, 0.12, 2.005, 0, 0xb7a48b, false);
  // Carry the warm light down each face, leaving the core visible at the joints.
  const corners: Plan[] = [[-0.435, -0.435], [0.435, -0.435], [0.435, 0.435], [-0.435, 0.435]];
  const course = (5.49 - 0.32) / 7;
  const wash = (i: number) => 0.05 + 0.31 * (i / 7) ** 4;
  for (let i = 0; i < 7; i++) {
    const low = base + 0.32 + i * course + 0.008, high = low + course - 0.016;
    for (let j = 0; j < corners.length; j++) {
      const [a, u] = corners[j]!, [d, v] = corners[(j + 1) % corners.length]!;
      b.quad([x + a, low, z + u], [x + a, high, z + u], [x + d, high, z + v], [x + d, low, z + v],
        0xedd7b5, false, [wash(i), wash(i + 1), wash(i + 1), wash(i)]);
    }
  }
  b.glow = 0.07;
  const front: Surface = (u, h, relief) => [x - 0.425 - relief, base + h, z + u];
  plaque(b, front, 0, 2.46, 0.31);
  b.box(x - 0.438, base + 1.46, z, 0.05, 0.8, 0.6, 0, bronze, false);
  b.box(x - 0.465, base + 1.46, z, 0.016, 0.73, 0.53, 0, rim, false);
  b.box(x - 0.475, base + 1.46, z, 0.008, 0.69, 0.49, 0, 0x745136, false);
  const tablet: Surface = (u, h) => [x - 0.484, base + h, z + u];
  inscription(b, tablet, '1960', [-0.19, 1.42], 0.102, 0.016, 0xffdb92);
  b.glow = 0;
  bowl(b, x, base, z);
}

// The plaza in the Park Trust's photo is brick. Group the paving into
// larger hexagons so it fits in the stone draw without a separate texture.
function plaza(b: BayfrontBuilder, x: number, z: number): void {
  const radius = 0.46, half = radius * Math.sqrt(3) / 2;
  const red = [0xad705d, 0xb57260, 0xa86a59, 0xb97863];
  const west = -4.75, east = 4.05, side = 6.55;
  const onX = (u: number) => u <= west + 1e-6 || u >= east - 1e-6;
  const onZ = (v: number) => Math.abs(v) >= side - 1e-6;
  const outer = ([u, v]: Plan): Point3 => {
    const a = x + u + (onX(u) ? Math.sign(u) * 0.24 : 0);
    const d = z + v + (onZ(v) ? Math.sign(v) * 0.24 : 0);
    return [a, b.ground(a, d) + 0.015, d];
  };
  for (let i = -7; i <= 6; i++) {
    for (let j = -9; j <= 9; j++) {
      const u = 1.5 * radius * i, v = half * (2 * j + (i & 1));
      const ring = clipToBox([
        [u + radius, v], [u + radius / 2, v - half], [u - radius / 2, v - half],
        [u - radius, v], [u - radius / 2, v + half], [u + radius / 2, v + half],
      ], west, east, -side, side);
      if (ring.length < 3) continue;
      const points = ring.map(([a, d]): Point3 => [x + a, b.ground(x + a, z + d) + 0.044, z + d]);
      const indices: number[] = [];
      for (let k = 2; k < points.length; k++) indices.push(0, k - 1, k);
      const wash = ring.map(([a, d]) => 0.18 * Math.max(0, 1 - (a * a + d * d) / 25) ** 2);
      const color = red[Math.floor(hashId('torch', 32 * i + j) * red.length)]!;
      b.face(points, indices, color, false, wash);
      // A grey course slopes into the lawn. Follow every clipped brick edge
      // so the perimeter shares the paving's grade at every joint.
      for (let k = 0; k < ring.length; k++) {
        const l = (k + 1) % ring.length;
        const [a, d] = ring[k]!, [p, q] = ring[l]!;
        if ((onX(a) && onX(p)) || (onZ(d) && onZ(q)))
          b.quad(points[l]!, points[k]!, outer(ring[k]!), outer(ring[l]!), 0xb9aa96, false);
      }
    }
  }
}

function plaque(b: BayfrontBuilder, at: Surface, u: number, y: number, radius: number): void {
  const ring = (i: number, r: number, depth: number) => {
    const a = i * Math.PI / 6;
    return at(u + r * radius * Math.cos(a), y + r * radius * Math.sin(a), depth);
  };
  const centre = at(u, y, 0.048), boss = at(u, y, 0.073);
  for (let i = 0; i < 12; i++) {
    const a = ring(i, 1, 0.043), d = ring(i + 1, 1, 0.043);
    const p = ring(i, 0.8, 0.025), q = ring(i + 1, 0.8, 0.025);
    b.quad(ring(i, 1, -0.01), ring(i + 1, 1, -0.01), d, a, bronze, false);
    b.quad(a, d, q, p, rim, false, [0.14, 0.14, 0.05, 0.05]);
    b.face([p, q, centre], [0, 1, 2], 0x66513a, false);
    b.face([ring(i, 0.53, 0.032), ring(i + 1, 0.53, 0.032), boss], [0, 1, 2], 0x967047, false, [0.04, 0.04, 0.13]);
  }
}

// Stroke paths on a four by six grid. The name uses the same stone draw
// as the wall, including on Low, with no lettering texture to stream.
const strokes: Record<string, number[][]> = {
  T: [[0, 6, 4, 6], [2, 6, 2, 0]],
  H: [[0, 0, 0, 6], [4, 0, 4, 6], [0, 3, 4, 3]],
  E: [[4, 6, 0, 6, 0, 0, 4, 0], [0, 3, 3.5, 3]],
  O: [[0, 1, 0, 5, 1, 6, 3, 6, 4, 5, 4, 1, 3, 0, 1, 0, 0, 1]],
  R: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3], [1.7, 3, 4, 0]],
  C: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 1, 1, 0, 3, 0, 4, 1]],
  F: [[0, 0, 0, 6, 4, 6], [0, 3, 3.5, 3]],
  I: [[2, 0, 2, 6], [1, 0, 3, 0], [1, 6, 3, 6]],
  N: [[0, 0, 0, 6, 4, 0, 4, 6]],
  D: [[0, 0, 0, 6, 2.5, 6, 4, 4.5, 4, 1.5, 2.5, 0, 0, 0]],
  S: [[4, 5, 3, 6, 1, 6, 0, 5, 0, 4, 1, 3, 3, 3, 4, 2, 4, 1, 3, 0, 1, 0, 0, 1]],
  P: [[0, 0, 0, 6, 3, 6, 4, 5, 4, 4, 3, 3, 0, 3]],
  '1': [[0, 4, 2, 6, 2, 0], [0, 0, 4, 0]],
  '9': [[0, 0, 3, 0, 4, 1, 4, 5, 3, 6, 1, 6, 0, 5, 0, 4, 1, 3, 4, 3]],
  '6': [[4, 6, 1, 6, 0, 5, 0, 1, 1, 0, 3, 0, 4, 1, 4, 2, 3, 3, 0, 3]],
};

function inscription(b: BayfrontBuilder, at: Surface, title: string, [start, baseline]: Plan, spacing: number, unit: number, color: number): void {
  for (const [i, letter] of [...title].entries()) {
    if (letter === ' ') continue;
    for (const path of strokes[letter === '0' ? 'O' : letter]!) {
      for (let k = 2; k < path.length; k += 2) {
        const x = path[k - 2]!, y = path[k - 1]!;
        const dx = path[k]! - x, dy = path[k + 1]! - y;
        const scale = 0.38 / Math.hypot(dx, dy);
        const corner = (t: number, side: number) => at(
          start + i * spacing + (x + dx * t - dy * side * scale) * unit,
          baseline + (y + dy * t + dx * side * scale) * unit,
          0.022
        );
        // Shorten the overlap at diagonal joints to avoid spikes on the curves.
        const cap = dx && dy ? scale * 0.42 : scale;
        b.quad(corner(-cap, -1), corner(-cap, 1), corner(1 + cap, 1), corner(1 + cap, -1), color, false);
      }
    }
  }
}

function bowl(b: BayfrontBuilder, x: number, base: number, z: number): void {
  // Cone-shaped bronze torch. The hot inner lip meets the animated flame.
  const top = base + TORCH_FLAME_HEIGHT;
  const ring = (i: number, r: number, h: number): Point3 => {
    const a = i * Math.PI / 8;
    return [x + r * Math.cos(a), top + h, z + r * Math.sin(a)];
  };
  for (let i = 0; i < 16; i++) {
    const band = (r: number, h: number, r1: number, h1: number, color: number, lo: number, hi: number) =>
      b.quad(ring(i, r, h), ring(i + 1, r, h), ring(i + 1, r1, h1), ring(i, r1, h1), color, false, [lo, lo, hi, hi]);
    band(0.24, -0.64, 0.24, -0.53, bronze, 0.1, 0.16);
    band(0.24, -0.53, 0.55, -0.07, 0x70503a, 0.13, 0.4);
    band(0.55, -0.07, 0.55, 0, rim, 0.45, 0.85);
    band(0.55, 0, 0.47, 0, 0xd28d4a, 0.85, 1.45);
    b.face([ring(i, 0.47, 0), ring(i + 1, 0.47, 0), [x, top, z]], [0, 1, 2], 0xbf591f, false, [1.45, 1.45, 3.2]);
  }
}

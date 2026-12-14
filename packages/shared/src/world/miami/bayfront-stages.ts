import type { BayfrontBuilder } from './bayfront-shapes';

type Point = [number, number, number];
const RAD = Math.PI / 180;
const STONE = 0xd9c9ad;
const STEEL = 0x48535a;
const IVORY = 0xfff1d4;

export function* buildStages(b: BayfrontBuilder): Generator<void> {
  const stage = b.building('dt-w301237024');
  amphitheatre(b, stage);
  yield;
  yield* bowl(b, stage.base);
  yield;
  bandShell(b, b.building('dt-w435845981'));
}

type House = ReturnType<BayfrontBuilder['building']>;

/** Axes of the OSM long sides. The apron is on the negative-v edge of the north stage. */
function axes(b: BayfrontBuilder, cx: number, cz: number, yaw: number, y: number) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  const at = (u: number, h: number, v: number): Point => [cx + u * c - v * s, y + h, cz + u * s + v * c];
  const box = (u: number, h: number, v: number, w: number, height: number, depth: number, color: number, solid = true) => {
    const [x, top, z] = at(u, h, v);
    b.box(x, top, z, w, height, depth, yaw, color, solid);
  };
  return { at, box };
}

function amphitheatre(b: BayfrontBuilder, { base, height, ring }: House): void {
  const { at, box } = axes(b, -5429.76, -136.66, -44.83 * RAD, base);
  const deck = 1.2;
  b.slab(ring, base - 0.25, base + deck, 0x877d70);
  b.slab(ring, base + height - 0.5, base + height, 0x969999);
  box(0, height / 2, 8.85, 21.8, height, 1.4, 0x2c3237);
  for (const side of [-1, 1]) {
    box(side * 10.45, 6.85, 2.6, 0.9, 12, 12, STEEL);
    box(side * 10.3, 7, -8.65, 0.78, 11.8, 0.78, STEEL);
    for (let i = 1; i <= 6; i++) {
      const h = (i * deck) / 6;
      box(side * 7.6, h / 2, -9.61 - (6.5 - i) * 0.46, 3.2, h, 0.46, STONE);
    }
  }
  if (b.visual === false) return;
  // Proscenium in shadow, open sides at the apron, a deep double-chord roof truss.
  box(0, deck + 0.035, 0, 21.8, 0.07, 19, 0x373437, false);
  box(0, deck / 2, -9.65, 11.8, deck, 0.08, 0x353333, false);
  box(0, 6.6, 8.05, 17, 9.4, 0.2, 0x171f26, false);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 13; i++) box(side * 9.85, 6.5, -2.9 + i * 0.85, 0.6, 10.6, 0.62, 0x202225, false);
    for (let i = 0; i < 8; i++) box(side * 9.05, 10.58 - i * 0.46, -8.8 - i * i * 0.01, 1.15, 0.41, 0.92, 0x191d20, false);
    box(side * 10.28, 7, -9.08, 0.26, 11.65, 0.1, 0xccc6bd, false);
  }
  // Amber lip and work lights in the truss. No change to the scene's real lights.
  b.glow = 1.65;
  box(0, deck, -9.74, 11.5, 0.065, 0.09, 0xffc478, false);
  for (let i = -4; i <= 4; i++) box(i * 2, height - 2.33, -9.69, 0.28, 0.27, 0.05, 0xffdaa0, false);
  b.glow = 0;
  for (const v of [-9.34, -5, -0.5, 4]) {
    for (const h of [height - 1.94, height - 0.6]) box(0, h, v, 21.8, 0.22, 0.26, 0xacaeae, false);
    for (let i = 0; i < 16; i++) {
      const x = -10.83 + 1.35 * i;
      const a = height - (i % 2 ? 1.9 : 0.65),
        z = height - (i % 2 ? 0.65 : 1.9);
      b.quad(at(x, a, v), at(x + 1.35, z, v), at(x + 1.49, z, v), at(x + 0.14, a, v), 0xa7aba8, false);
    }
    for (let i = -4; i <= 4; i++) box(i * 2, height - 2.25, v, 0.5, 0.52, 0.68, 0x23242c, false);
  }
}

/** The NOAA 2023 orthomosaic shows two seating arcs, three aisles across a raked lawn, then a curved solar canopy.
 * Bearings are clockwise from north. The arc tightens at the back of the lawn to leave the flanking tree rows clear. */
function polar(radius: number, bearing: number, y: number): Point {
  return [-5429.76 + radius * Math.sin(bearing * RAD), y, -136.66 - radius * Math.cos(bearing * RAD)];
}

/** Individual folded seat backs on a common pan. The concrete treads and clear aisle lanes are the walking surface. */
function seats(b: BayfrontBuilder, r: number, a: number, y: number, aisle: boolean): void {
  const along = (d: number, h: number): Point => polar(r + d, a, y + h);
  const across = (d: number, h: number): Point => polar(r + d, a + 10, y + h);
  const seat = (d: number, h: number, f: number): Point => {
    const [x, top, z] = along(d, h),
      end = across(d, h);
    return [x + (end[0] - x) * f, top, z + (end[2] - z) * f];
  };
  const width = 2 * r * Math.sin(5 * RAD);
  const start = (aisle ? 0.78 : 0.02) / width,
    end = 1 - (aisle ? 0.02 : 0.78) / width;
  // Tree wells for the five OSM trunks inside the two seat banks. Leave
  // the aisle pavement under the canopy, with no seat pan across a trunk.
  if (
    [
      [20.8, -33.7],
      [34.5, 6.6],
      [35.2, -34.4],
      [39.1, -10.6],
      [19.4, -100.1],
    ].some(([radius, angle]) => Math.abs(r - radius!) < 1.3 && angle! > a - 1 && angle! < a + 11)
  )
    return;
  if (aisle) {
    b.glow = 1.8;
    b.quad(seat(-0.36, 0.025, 0.045), seat(-0.36, 0.025, 0.071), seat(0.35, 0.025, 0.071), seat(0.35, 0.025, 0.045), 0xffc683, false);
    b.glow = 0;
  }
  const count = Math.floor(((end - start) * width) / 0.58);
  const pitch = (end - start) / count;
  b.quad(seat(-0.18, 0.43, start), seat(-0.18, 0.43, end), seat(0.23, 0.43, end), seat(0.23, 0.43, start), 0x273744, false);
  b.quad(seat(0.07, 0.06, start), seat(0.07, 0.06, end), seat(0.07, 0.44, end), seat(0.07, 0.44, start), 0x1a2a33, false);
  for (let j = 0; j < count; j++) {
    const left = start + j * pitch,
      right = left + pitch * 0.91;
    b.quad(
      seat(0.2, 0.41, left),
      seat(0.2, 0.41, right),
      seat(0.3, 0.87, right - 0.03 * pitch),
      seat(0.3, 0.87, left + 0.03 * pitch),
      j % 3 === 0 ? 0x394859 : 0x34424e,
      false
    );
  }
}

function* bowl(b: BayfrontBuilder, base: number): Generator<void> {
  const at = (r: number, i: number, y: number) => {
    const angle = 10 - 2.5 * Math.min(1, Math.max(0, (r - 47.5) / 19.5));
    return polar(r, -45 + (i - 6) * angle, y);
  };
  let r = 17;
  let y = base;
  const strip = (end: number, target: number, color: number, row = false) => {
    // Where the hill is already in the DEM, take its grade once. Never add the full rake on top of it.
    const [x, , z] = at(end, 6, target);
    const top = Math.max(target, b.ground(x, z) + 0.09);
    const start = row ? top : y;
    for (let i = 0; i < 12; i++) {
      const left = at(r, i, start),
        right = at(r, i + 1, start);
      const farLeft = at(end, i, top),
        farRight = at(end, i + 1, top);
      b.quad(left, right, farRight, farLeft, color);
      if (row) {
        b.quad(at(r, i, y), at(r, i + 1, y), right, left, 0xa09484);
        if (b.visual !== false) seats(b, (r + end) / 2, -105 + 10 * i, start, i % 2 === 0);
      }
      if (end > 47.5 && end <= 67 && b.visual !== false && (i === 2 || i === 6 || i === 10)) {
        const edge = (radius: number, height: number, sign: number): Point => {
          const angle = 10 - (2.5 * (radius - 47.5)) / 19.5;
          return polar(radius, -45 + (i - 6) * angle + (sign * 1.52) / (RAD * radius), height + 0.04);
        };
        b.quad(edge(r, start, -1), edge(r, start, 1), edge(end, top, 1), edge(end, top, -1), STONE, false);
      }
      if (i === 0) b.quad(at(r, i, base - 0.15), left, farLeft, at(end, i, base - 0.15), 0xb4aa97);
      if (i === 11) b.quad(at(r, i + 1, base - 0.15), at(end, i + 1, base - 0.15), farRight, right, 0xb4aa97);
    }
    r = end;
    y = top;
  };
  // gb5-bay-amph-01 measures a 0.49 m shoulder between the upper walk and lawn. Rake and row pitch estimated.
  for (let i = 1; i <= 10; i++) {
    yield;
    strip(17 + i * 1.1, base + 0.07 + i * 0.107, STONE, true);
  }
  strip(30.4, base + 1.14, 0xe2d4bf);
  for (let i = 1; i <= 12; i++) {
    yield;
    strip(30.4 + i * 1.05, base + 1.14 + i * 0.107, STONE, true);
  }
  strip(45, base + 2.424, 0xe2d4bf);
  strip(47.5, base + 2.914, 0x849254);
  for (let i = 1; i <= 4; i++) strip(47.5 + i * 4.875, base + 2.914 + i * 0.74, i % 2 ? 0x789348 : 0x809950);
  strip(70, base + 5.874, STONE);
  for (let i = 0; i < 12; i++) {
    b.quad(at(r, i, base - 0.2), at(r, i, y), at(r, i + 1, y), at(r, i + 1, base - 0.2), 0xc2b399);
  }
  solarArc(b, y);
}

function solarArc(b: BayfrontBuilder, y: number): void {
  for (let i = 0; i < 12; i++) {
    const a = -90 + i * 7.5;
    const [x, , z] = polar(69.1, a + 3.75, y);
    b.box(x, y + 2.25, z, 0.4, 4.5, 0.48, (a + 3.75) * RAD, 0xabb4b3);
    const inner = (direction: number, offset: number) => polar(64, direction, y + 4.06 + offset);
    const outer = (direction: number, offset: number) => polar(74, direction, y + 5.1 + offset);
    b.quad(inner(a, 0), inner(a + 7.5, 0), outer(a + 7.5, 0), outer(a, 0), 0x8b938d);
    if (b.visual === false) continue;
    b.quad(inner(a + 3.75, 0), inner(a + 3.75, -0.2), outer(a + 3.75, -0.25), outer(a + 3.75, 0), STEEL, false);
    for (let j = 0; j < 6; j++) {
      const from = a + j * 1.25 + 0.035,
        to = from + 1.18;
      b.quad(inner(from, 0.08), inner(to, 0.08), outer(to, 0.08), outer(from, 0.08), j % 2 ? 0x233956 : 0x273e59, false);
    }
  }
}

function bandShell(b: BayfrontBuilder, { ring, height, base }: House): void {
  const { box, at } = axes(b, -5434.8, 142.09, 39.8 * RAD, base);
  b.slab(ring, base - 0.25, base + 0.6, STONE);
  box(0, 2.55, -5.34, 18.9, 4.5, 0.47, 0xcdbb9c);
  for (const side of [-1, 1]) {
    for (const v of [-4.7, 4.7]) box(side * 7.48, 2.8, v, 0.34, 5.4, 0.34, IVORY);
    box(side * 7.48, height - 1.85, 0, 0.48, 0.43, 11.2, IVORY);
  }
  if (b.visual) {
    for (let j = -22; j <= 22; j++) box(j * 0.39, 2.61, -5.06, 0.29, 3.92, 0.12, j % 2 ? 0xb17d57 : 0x966244, false);
    b.glow = 1.25;
    for (let j = -3; j <= 3; j++) box(j * 2, 4.95, 5.68, 0.48, 0.09, 0.14, 0xffddac, false);
    b.glow = 0;
  }
  // Three parallel white vaults. The ends of each canopy narrow to form the scalloped profile seen from above.
  for (const rib of [-1, 0, 1]) {
    const point = (side: number, t: number) => at(side * (9.55 - 1.9 * t * t), height - 1.74 * t * t, rib * 3.76 + t * 1.88);
    for (let i = -4; i < 4; i++) {
      const a = i / 4,
        next = (i + 1) / 4;
      b.quad(point(-1, a), point(-1, next), point(1, next), point(1, a), IVORY);
    }
    if (b.visual !== false) box(0, height - 1.82, rib * 3.76 + 1.88, 16.9, 0.18, 0.18, 0xd9dacd, false);
  }
  // Four measured Tina Hills seating risers (gb5-bay-hills-01..04). The middle aisle halves each step.
  const { box: tier } = axes(b, -5440.96, 149.47, 38.8 * RAD, base);
  let h = 0;
  for (const [i, rise] of [0.32, 0.31, 0.32, 0.39].entries()) {
    const depth = i * 1.09;
    for (const side of [-1, 1]) tier(side * 7.9, (h + rise) / 2, depth + 0.545, 14.2, h + rise, 1.09, STONE);
    tier(0, (h + rise / 2) / 2, depth + 0.2725, 1.6, h + rise / 2, 0.545, IVORY);
    tier(0, (h + rise) / 2, depth + 0.8175, 1.6, h + rise, 0.545, IVORY);
    h += rise;
  }
}

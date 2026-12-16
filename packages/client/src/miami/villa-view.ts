import { hipRing, recordRoofM, villaPlan, type FacadeShape, type FaceFrame, type Hip, type VillaSpec } from '@game/shared/miami-heroes';
import { hexToLinear } from '../kit/assemble';
import type { DecoBuilder, DecoSlot } from './deco-kit';

type V = [number, number, number];
type Point = [number, number];
type Frame = { ox: number; oy: number; oz: number; ux: number; uz: number; nx: number; nz: number };
const pi = Math.PI;
const at = (f: Frame, u: number, y: number, o = 0): V => [f.ox + u * f.ux + o * f.nx, f.oy + y, f.oz + u * f.uz + o * f.nz];
const dir = (f: Frame, u: number, y: number, o: number): V => [u * f.ux + o * f.nx, y, u * f.uz + o * f.nz];
const tint = (c: V, k: number): V => [c[0] * k, c[1] * k, c[2] * k];
const rgb = (hex: string) => hexToLinear(parseInt(hex.slice(1), 16));
const iron = hexToLinear(0x24242a), gold = hexToLinear(0xc39a4e), oak = hexToLinear(0x703820);
const shadow = hexToLinear(0x685446), white = hexToLinear(0xfff6df), leaf = hexToLinear(0x90aa6e);

/** Local planes off the street face, in quarter turns. */
function turn(f: Frame, u: number, o: number, q: number): Frame {
  const [ox, oy, oz] = at(f, u, 0, o);
  const [ux, , uz] = dir(f, Math.cos(q * pi / 2), 0, Math.sin(q * pi / 2));
  return { ox, oy, oz, ux, uz, nx: -uz, nz: ux };
}

/** Casa's envelope and fittings all join the district's existing tile batches. */
export function* buildVilla(b: DecoBuilder, r: FacadeShape, v: VillaSpec, face: FaceFrame,
  outline: readonly (readonly [number, number])[], base: number): Generator<void> {
  const plan = villaPlan(v, face, outline, recordRoofM(r), r.site);
  base += plan.plinth;
  const f: Frame = { ox: face.x, oy: base, oz: face.z, ux: face.ux, uz: face.uz, nx: face.nx, nz: face.nz };
  const { a, b: right, back, left, near, far, tower, towerFront, high, low } = plan;
  const { u, w, u1 } = v;
  const wall = rgb(r.colours.wall), stone = rgb(r.colours.trim), clay = rgb(r.colours.accent!);
  const glass = rgb(r.colours.glass), trim = rgb(r.colours.frame);
  const ornament = (id: string, u: number, y: number, o: number, h: number, yaw = 0) => {
    const [x, top, z] = at(f, u, y, o);
    b.ornaments.push({ id, x, y: top, z, h, yaw: Math.atan2(f.nx, f.nz) + yaw });
  };
  const detail = (on: boolean) => b._setDetail(on);
  const panel = (g: Frame, x: number, y: number, w: number, h: number, o: number, c: V, slot: DecoSlot = 'wall') =>
    b._front(g, slot, x - w / 2, x + w / 2, y, y + h, o, c);
  const band = (g: Frame, l: number, end: number, y: number, h: number, d: number, c = wall, off = 0) =>
    b._box(g, 'wall', l, end, y, y + h, off, off + d, c, ['back']);
  const bar = (g: Frame, x: number, y: number, x2: number, y2: number, o: number, radius: number, c = iron) =>
    b._tube('metal', at(g, x, y, o), at(g, x2, y2, o), radius, c, 4);
  // Faced strips for fine ironwork. Unlike a dark inset each opening shows the garden behind it.
  function line(g: Frame, x: number, y: number, x2: number, y2: number, o: number, width: number, c = iron, both = false) {
    const k = width / (2 * Math.hypot(x2 - x, y2 - y));
    const dx = (y2 - y) * k, dy = (x - x2) * k;
    const points: [V, V, V, V] = [at(g, x - dx, y - dy, o), at(g, x + dx, y + dy, o),
      at(g, x2 + dx, y2 + dy, o), at(g, x2 - dx, y2 - dy, o)];
    for (const s of both ? [1, -1] : [1]) b._quad('paint', points, dir(g, 0, 0, s), [[0, 0], [0, 1], [1, 1], [1, 0]], c);
  }
  function lattice(g: Frame, x: number, end: number, y: number, top: number, o: number, pitch: number, both = true) {
    const width = end - x, h = top - y;
    for (const s of [-1, 1]) for (let t = -h + pitch / 2; t < width - 0.01; t += pitch) {
      const lo = Math.max(0, -t), hi = Math.min(h, width - t);
      const start = s === 1 ? x : end;
      line(g, start + s * (t + lo), y + lo, start + s * (t + hi), y + hi, o + s * 0.012, pitch * 0.23, iron, both);
    }
  }
  function rosette(g: Frame, x: number, y: number, o: number, size: number, c: V) {
    function p(i: number): Point {
      const a = pi * i / 8, radius = size * (0.8 + 0.2 * Math.cos(a * 4));
      return [x + Math.cos(a) * radius, y + Math.sin(a) * radius * 1.5];
    }
    for (let i = 0; i < 16; i++) line(g, ...p(i), ...p(i + 1), o, 0.026, c);
  }
  // Turned stonework, moulded pots and the clipped, slightly uneven outlines of the four cypresses.
  function lathe(g: Frame, x: number, o: number, y: number, profile: Point[], c: V, slot: DecoSlot, sides = 12) {
    const foliage = slot === 'foliage';
    const p = (i: number, j: number): V => {
      const [r, h] = profile[j]!;
      const a = 2 * pi * i / sides;
      // De-correlate neighbouring sprays. A repeated wave around a ring reads as a spiral at street distance.
      const ripple = foliage && j > 1 ? Math.sin(4.3 * x + j * 7.41 + (i % sides) * (1.7 + j * 2.21)) : 0;
      const radius = r * (1 + 0.065 * ripple);
      return at(g, x + radius * Math.cos(a), y + h + 0.06 * ripple * r, o + radius * Math.sin(a));
    };
    for (let i = 0; i < sides; i++) for (let j = 1; j < profile.length; j++) {
      const [r0, y0] = profile[j - 1]!, [r1, y1] = profile[j]!;
      const a = 2 * pi * (i + 0.5) / sides, d = Math.hypot(y1 - y0, r1 - r0);
      const n = dir(g, Math.cos(a) * (y1 - y0) / d, (r0 - r1) / d, Math.sin(a) * (y1 - y0) / d);
      const k = foliage ? 0.61 + 0.14 * Math.sin(i * (3.7 + j * 2.3) + j * 13 + x) : 0.76 + 0.24 * Math.sin(a);
      const du = foliage ? 4 / sides : 1 / sides;
      b._quad(slot, [p(i, j - 1), p(i + 1, j - 1), p(i + 1, j), p(i, j)], n,
        [[i * du, y0], [(i + 1) * du, y0], [(i + 1) * du, y1], [i * du, y1]], tint(c, k));
    }
  }

  function hip(h: Hip) {
    const eave = hipRing(h, 0), ridge = hipRing(h, 1);
    const rise = h.y1 - h.y0;
    const run = Math.min(h.u1 - h.u0, h.o1 - h.o0) / 2;
    const slope = Math.hypot(run, rise);
    b._box(f, 'wall', h.u0, h.u1, h.y0 - 0.13, h.y0, h.o0, h.o1, wall, ['top']);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const [x, o] = eave[i]!, [end, z] = eave[j]!;
      const len = Math.hypot(end - x, z - o);
      const [dx, dz] = [(end - x) / len, (z - o) / len];
      const [x0, o0] = ridge[i]!, [x1, o1] = ridge[j]!;
      const a = at(f, x, h.y0, o), c = at(f, x0, h.y1, o0);
      const n = dir(f, dz * rise / slope, run / slope, -dx * rise / slope);
      const points: [V, V, V, V] = [a, at(f, end, h.y0, z), at(f, x1, h.y1, o1), c];
      b._quad('clay', points, n, [[0, 0], [len, 0], [len - run, slope], [run, slope]], clay);
      b._tube('wall', at(f, x + Math.sign(x0 - x) * 0.1, h.y0 + 0.035, o + Math.sign(o0 - o) * 0.1), c, 0.09, tint(clay, 1.14), 6);
      if (i < 2 && len > 2 * run) b._tube('wall', c, points[2], 0.105, clay, 8);
      // Hollow curved ends silhouette the eaves. The scanned barrel relief carries up all four pitches.
      if (i !== 2 && !(i === 0 && h.o0 < -24)) continue;
      detail(true);
      const count = Math.ceil(len / 0.235);
      const lip = (k: number, t: number, depth: number) => {
        const u = (k + 0.5 + 0.49 * Math.cos(t)) * len / count;
        return at(f, x + dx * u - dz * depth, h.y0 + 0.104 * Math.sin(t) + depth * rise / run, o + dz * u + dx * depth);
      };
      for (let k = 0; k < count; k++) for (let l = 0; l < 3; l++) {
        const a = pi * l / 3, z = a + pi / 3;
        const nx = Math.cos((a + z) / 2);
        b._quad('wall', [lip(k, a, 0.002), lip(k, z, 0.002), lip(k, z, 0.25), lip(k, a, 0.25)],
          dir(f, dx * nx, Math.sin((a + z) / 2), dz * nx), [[0, 0], [0.1, 0], [0.1, 0.3], [0, 0.3]], tint(clay, 0.85 + 0.13 * (k % 4)));
      }
      detail(false);
    }
  }
  for (const p of plan.boxes) {
    if (p.finish === 'planter') {
      const x = (p.u0 + p.u1) / 2, o = (p.o0 + p.o1) / 2;
      // Sunken foot, ochre ceramic belly, bronze lip and scalloped garland around the double palms.
      lathe(f, x, o, p.y1, [[0.42, p.y0 - p.y1], [0.42, -0.82], [0.56, -0.39], [0.53, -0.12],
        [0.58, -0.09], [0.58, 0], [0.49, 0], [0.47, -0.12]], hexToLinear(0xd66a14), 'paint', 16);
      lathe(f, x, o, p.y1, [[0.475, -0.11], [0, -0.11]], shadow, 'paint');
      for (let j = 0; j < 24; j++) {
        const garland = (k: number) => {
          const t = pi * k / 12;
          return at(f, x + 0.556 * Math.cos(t), p.y1 - 0.33 + 0.085 * Math.cos(t * 6), o + 0.556 * Math.sin(t));
        };
        b._tube('metal', garland(j), garland(j + 1), 0.034, gold, 4);
      }
    } else if (p.finish === 'hedge') {
      // Shade the clipped face in small sections. Keep it plumb against the solid up to the crowns.
      b._box(f, 'foliage', p.u0, p.u1, p.y0, p.y1, p.o0, p.o1, tint(leaf, 0.44), ['bottom', 'front']);
      const count = Math.ceil((p.u1 - p.u0) / 0.62);
      const pitch = (p.u1 - p.u0) / count;
      for (let j = 0; j < count; j++) {
        const x = p.u0 + pitch * (j + 0.5);
        const h = 0.14 + 0.07 * Math.cos(19 * j), c = tint(leaf, 0.62 + 0.09 * Math.sin(2.72 * j));
        lathe(f, x, 3.90, p.y1 - 0.04, [[0.385, 0], [0.39, h * 0.59], [0.3, h], [0, h + 0.04]], c, 'foliage', 7);
        // Share edge colours between adjoining sections. Irregular leaf clusters catch more sky at the top.
        const shade = (i: number, k: number) => tint(leaf, (0.19 + 0.064 * k) * (1 + 0.28 * Math.sin(i * 34.7 + k * (7.9 + i))));
        const a = x - pitch / 2, z = x + pitch / 2;
        for (let k = 0; k < 6; k++) {
          const y0 = p.y0 + (p.y1 - p.y0) * k / 6, y1 = p.y0 + (p.y1 - p.y0) * (k + 1) / 6;
          b._quad('foliage', [at(f, a, y0, p.o1), at(f, z, y0, p.o1), at(f, z, y1, p.o1), at(f, a, y1, p.o1)],
            dir(f, 0, 0, 1), [[a, y0], [z, y0], [z, y1], [a, y1]], c, [],
            [shade(j, k), shade(j + 1, k), shade(j + 1, k + 1), shade(j, k + 1)]);
        }
      }
    } else if (p.finish === 'stucco' || p.finish === 'stone') {
      b._box(f, 'wall', p.u0, p.u1, p.y0, p.y1, p.o0, p.o1, p.finish === 'stone' ? stone : wall, p.y0 < 0 ? ['bottom'] : []);
    }
  }
  for (const roof of plan.roofs) {
    hip(roof);
    yield;
  }
  // Windows sit in stepped, dark-edged frames. True round-headed glass and separate fanlights.
  function window(g: Frame, x: number, y: number, width: number, height: number, arch = false, bars = false, wood = false) {
    const rad = width / 2, l = x - rad, end = x + rad, top = y + height - (arch ? rad : 0);
    const c = wood ? oak : trim;
    const lit = Math.sin(93 * x + 17 * y) < (r.litShare ?? 0.4) * 2 - 1 ? 0.94 : 0;
    const n = dir(g, 0, 0, 1);
    const pane = (x: number, y: number): V => at(g, x, y, 0.046);
    panel(g, x, y - 0.05, width + 0.18, top - y + 0.1, 0.021, shadow);
    b._quad('glass', [pane(l, y), pane(end, y), pane(end, top), pane(l, top)], n, [[l, y], [end, y], [end, top], [l, top]],
      [lit, 0, 0], glass, [[lit, 0, 0], [lit, 0, 1], [lit, 1, 1], [lit, 1, 0]]);
    if (arch) {
      const p = (i: number, d: number, o: number) => at(g, x + Math.cos(i * pi / 10) * d, top + Math.sin(i * pi / 10) * d, o);
      for (let i = 0; i < 10; i++) {
        b._tri3('glass', [pane(x, top), p(i, rad, 0.046), p(i + 1, rad, 0.046)], n, [[0, 0], [0, 1], [1, 1]], [lit, 0.85, 0.5], glass);
        b._quad('wall', [p(i, rad, 0.09), p(i + 1, rad, 0.09), p(i + 1, rad + 0.085, 0.09), p(i, rad + 0.085, 0.09)],
          n, [[0, 0], [0.2, 0], [0.2, 0.1], [0, 0.1]], c);
      }
    }
    detail(true);
    for (const xx of [l, end, x]) panel(g, xx, y, 0.068, top - y, 0.095, c);
    panel(g, x, top - 0.04, width + 0.12, 0.08, 0.098, c);
    for (let j = 1; j < 4; j++) panel(g, x, y + j * (top - y) / 4, width, 0.032, 0.101, c);
    band(g, l - 0.11, end + 0.11, y - 0.08, 0.09, 0.17, trim);
    if (bars) {
      // The opaque glass backs these fine strips. Save full tubes for the freestanding railings.
      for (let j = 0; j <= 7; j++) line(g, l + width * j / 7, y, l + width * j / 7, top + 0.08, 0.16, 0.036);
      for (const yy of [y + 0.17, top - 0.17]) line(g, l - 0.05, yy, end + 0.05, yy, 0.162, 0.06);
    }
    detail(false);
  }
  function rail(g: Frame, l: number, end: number, y: number, o: number) {
    bar(g, l, y + 1, end, y + 1, o, 0.036);
    bar(g, l, y + 0.07, end, y + 0.07, o, 0.026);
    const n = Math.ceil((end - l) / 0.166);
    for (let i = 0; i <= n; i++) {
      const x = l + (end - l) * i / n;
      if (i % 4 === 2) rosette(g, x, y + 0.54, o + 0.02, 0.13, gold);
      if (i === 0 || i === n) bar(g, x, y, x, y + 1, o, 0.029);
      else line(g, x, y, x, y + 1, o, 0.032, iron, true);
    }
  }
  // Street elevation. Three arched doors over the south balcony, a triplet of little windows below.
  function ledgeShade(l: number, end: number, y: number, drop: number, depth: number, c: V) {
    const dark = tint(c, 0.28);
    b._quad('wall', [at(f, l, y - drop, depth), at(f, end, y - drop, depth), at(f, end, y, depth), at(f, l, y, depth)],
      dir(f, 0, 0, 1), [[l, y - drop], [end, y - drop], [end, y], [l, y]], c, [], [c, c, dark, dark]);
  }
  ledgeShade(0, a, high - 0.44, 0.42, 0.008, wall);
  ledgeShade(a, face.length, low - 0.13, 0.52, 0.008, wall);
  // The barrel mouths and shadow line should still read on the shaded east elevation.
  for (const [l, end, y] of [[-0.32, a + 0.32, high], [a + 0.32, face.length + 0.32, low]] as const) {
    const count = Math.ceil((end - l) / 0.235);
    b._front(f, 'paint', l, end, y - 0.12, y, 0.325, shadow);
    for (let i = 0; i < count; i++) {
      const x = l + (i + 0.5) * (end - l) / count;
      panel(f, x, y - 0.055, 0.18, 0.095, 0.332, tint(clay, 0.37 + (i % 4) * 0.1), 'paint');
    }
  }
  band(f, -0.08, a + 0.08, high - 0.45, 0.22, 0.25, trim);
  band(f, a, face.length, 7.77, 0.12, 0.17, trim);
  band(f, 0, 3.9, 4.95, 0.1, 0.18, trim);
  for (const x of [1.72, 4.18, 6.64]) window(f, x, 8.32, 1.17, 2.69, true);
  for (const x of [0.86, 1.92, 2.98]) window(f, x, 5.05, 0.67, 1.45, true);
  window(f, 6.38, 4.42, 1.52, 2.15);
  window(f, u, 7.83, 1.21, 2.44);
  for (const x of [12.91, 14.42]) window(f, x, 4.54, 1.26, 2.18, true);
  for (const x of [12.92, 14.32, 17.04, 18.45]) window(f, x, 8.01, 0.91, 1.98);
  for (const x of [17.18, 18.92]) window(f, x, 5.05, 1.03, 1.64);
  for (const x of [1.13, 3.32, 5.34, 7, 12.8, 14.74, 16.75, 19]) window(f, x, 1.22, 1.04, 1.95, false, true);
  for (const [l, end, y, d] of [[0.53, 7.53, 8.26, 1.18], [5.22, 7.47, 4.38, 0.84],
    [u - 0.83, u + 0.83, 7.78, 1], [12, 15.36, 4.5, 0.88]] as const) {
    ledgeShade(l, end, y - 0.17, d * 0.94, 0.009, wall);
    band(f, l, end, y - 0.17, 0.17, d, trim);
    detail(true);
    rail(f, l, end, y, d - 0.05);
    for (const x of [l, end]) rail(turn(f, x, 0, 1), 0, d, y, 0);
    detail(false);
  }
  yield;
  // The limestone portal is successive orders of pointed archivolts, stepped down to the oak tympanum.
  band(f, a - 0.74, right + 0.74, 3.45, 3.38, 0.49, tint(stone, 0.62));
  ledgeShade(a, right, 6.44, 0.68, 0.502, tint(stone, 0.62));
  panel(f, u, 3.45, w, 0.75, 0.5, oak);
  for (const side of [-1, 1]) {
    const jamb = u + side * (w / 2 + 0.37);
    panel(f, jamb, 0.32, 0.72, 6.34, 0.76, tint(stone, 0.32));
    for (const dx of [-0.19, 0.12]) {
      lathe(f, jamb + dx * side, 0.75, 0.3, [[0.18, 0], [0.18, 0.26], [0.128, 0.36], [0.128, 3.47],
        [0.19, 3.57], [0.19, 3.78], [0.132, 3.85], [0.132, 5.78], [0.206, 5.98], [0.216, 6.29]], stone, 'wall', 8);
    }
    for (const y of [3.82, 6.27]) {
      band(f, jamb - 0.39, jamb + 0.39, y - 0.08, 0.1, 0.925, shadow);
      band(f, jamb - 0.39, jamb + 0.39, y, 0.27, 0.95, tint(stone, 0.39));
      band(f, jamb - 0.44, jamb + 0.44, y + 0.27, 0.085, 1.02, stone);
      for (let j = -1; j <= 1; j++) {
        const x = jamb + j * 0.23;
        rosette(f, x, y + 0.14, 0.965, 0.101, white);
        band(f, x - 0.04, x + 0.04, y + 0.085, 0.1, 0.10, stone, 0.931);
      }
    }
    b._spot(at(f, jamb, 3.96, 0.97), dir(f, 1.08, 0, 0), [0, 2.6, 0], dir(f, 0, 0, 1), [0.38, 0.19, 0.059]);
    // Fold the two panelled leaves in against the passage reveals.
    const door = side === -1 ? turn(f, a + 0.04, 0, -1) : turn(f, right - 0.04, -w / 2, 1);
    b._box(door, 'wall', 0, w / 2, 0.3, 3.44, -0.04, 0.04, oak);
    for (let i = 0; i < 4; i++) {
      const bottom = 0.46 + i * 0.72;
      panel(door, w / 4, bottom, w / 2 - 0.22, 0.62, 0.046, tint(oak, 0.43));
      panel(door, w / 4, bottom + 0.06, w / 2 - 0.33, 0.5, 0.064, oak);
      for (const x of [0.095, w / 2 - 0.095]) panel(door, x, bottom + 0.28, 0.065, 0.065, 0.072, gold, 'metal');
    }
    function arch(t: number, offset: number, depth: number): V {
      const angle = t * 1.27;
      return at(f, u + side * (w / 2 + offset) * (Math.cos(angle) - Math.cos(1.27)) / (1 - Math.cos(1.27)),
        3.98 + (1.48 + offset) * Math.sin(angle), depth);
    }
    for (let i = 0; i < 12; i++) {
      const t = i / 12, t1 = (i + 1) / 12;
      const p = arch(t, 0, 0.51), q = arch(t1, 0, 0.51);
      b._quad('wall', [p, q, [q[0], base + 3.45, q[2]], [p[0], base + 3.45, p[2]]],
        dir(f, 0, 0, 1), [[0, 0], [0.2, 0], [0.2, 2], [0, 2]], tint(oak, i % 2 ? 0.7 : 0.85));
      for (const [offset, d, radius, c] of [[0, 0.57, 0.084, shadow], [0.11, 0.66, 0.084, stone],
        [0.25, 0.62, 0.068, shadow], [0.4, 0.72, 0.109, stone], [0.54, 0.59, 0.052, shadow]] as const) {
        b._tube('wall', arch(t, offset, d), arch(t1, offset, d), radius, tint(c, 0.93 + (i % 3) * 0.067), 6);
      }
    }
    // Two rows of bronze studs across planked oak below the pointed arch.
    for (let j = 0; j < 6; j++) {
      const x = u + side * (j + 0.5) * w / 12;
      for (const y of [3.71, 4.05]) {
        panel(f, x, y, 0.079, 0.089, 0.55, iron, 'paint');
        panel(f, x, y + 0.03, 0.05, 0.05, 0.562, gold, 'metal');
      }
    }
  }
  for (const [y, h, d, c] of [[6.45, 0.15, 0.77, stone], [6.67, 0.36, 0.64, stone],
    [7.02, 0.16, 0.81, shadow], [7.17, 0.3, 0.78, stone], [7.47, 0.21, 0.97, stone]] as const) {
    band(f, a - d, right + d, y, h, d, c);
  }
  panel(f, u, 7.18, w + 1.55, 0.29, 0.788, tint(stone, 0.32));
  for (let i = -7; i <= 7; i++) band(f, u + 0.27 * i - 0.076, u + 0.27 * i + 0.076, 7.24, 0.21, 0.92, stone);
  for (let i = -2; i <= 2; i++) {
    const x = u + i * 0.54;
    panel(f, x, 6.17, 0.25, 0.54, 0.54, shadow);
    band(f, x - 0.105, x + 0.105, 6.29, 0.27, 0.86, tint(stone, 0.81));
    band(f, x - 0.14, x + 0.14, 6.52, 0.11, 0.9, stone);
  }
  panel(f, u, 5.94, 0.7, 0.42, 0.55, iron);
  rosette(f, u, 6.14, 0.56, 0.14, gold);
  b._spot(at(f, u, 6.78, 1.01), dir(f, 2.2, 0, 0), [0, 1.65, 0], dir(f, 0, 0, 1), [0.4, 0.21, 0.06]);
  const ledge = plan.cap - 1.63;

  // The campanile's two blind arches sit above the diagonal tiled shoulder of the south wing.
  for (const [y, radius, depth] of [[ledge - 0.49, 0.33, towerFront], [plan.cap - 1.2, 0.22, towerFront - 0.06]] as const) {
    const p = (t: number) => at(f, tower + Math.cos(t * pi / 10) * radius, y + Math.sin(t * pi / 10) * radius, depth + 0.024);
    for (let i = 0; i < 10; i++) {
      b._tri3('wall', [at(f, tower, y, depth + 0.024), p(i), p(i + 1)], dir(f, 0, 0, 1), [[0, 0], [0.1, 0], [0.1, 0.1]], tint(stone, 0.52));
      b._tube('wall', p(i), p(i + 1), 0.051, trim, 5);
    }
    band(f, tower - radius, tower + radius, y - 0.06, 0.06, 0.089, stone, depth);
  }
  const verge = (t: number, o: number) => at(f, tower + 0.36 + t * 2.64, low + (1 - t) * (v.step + 0.38), o);
  for (const o of [-0.2, 0.16]) {
    b._tri3('wall', [verge(0, o), verge(1, o), at(f, tower + 0.36, low, o)],
      dir(f, 0, 0, Math.sign(o)), [[0, 1], [2.64, 0], [0, 0]], wall);
  }
  b._quad('wall', [verge(0, -0.2), verge(0, 0.16), verge(1, 0.16), verge(1, -0.2)],
    [0, 1, 0], [[0, 0], [0, 0.36], [2.64, 0.36], [2.64, 0]], clay);
  for (let i = 0; i < 12; i++) {
    const c = tint(clay, 0.66 + 0.12 * (i % 4));
    b._tube('paint', verge(i / 12, 0.14), verge((i + 1) / 12, 0.14), 0.115 - 0.009 * (i % 2), c, 7);
  }
  yield;

  // Alley and the two plainer party elevations.
  for (const [g, len, pitch] of [[turn(f, face.length, back, 2), face.length - left, 3.88],
    [turn(f, 0, far, 1), -far, 4.7], [turn(f, face.length, 0, -1), -back, 5.3]] as const) {
    band(g, 0, len, 4.1, 0.1, 0.1, stone);
    const count = Math.floor(len / pitch);
    for (let j = 0; j < count; j++) {
      const x = (j + 0.5) * len / count;
      window(g, x, 1.34, 1, 1.74, j === 2, true, true);
      window(g, x, 5.13, 1.15, 1.83, j % 2 === 0, false, true);
      window(g, x, 8.66, 1, 1.62, false, false, true);
    }
  }
  yield;
  // Loggias. The negative space below each arch opens onto a lit gallery a player can walk along.
  for (const row of plan.arcades) {
    const g = turn(f, row.u, row.o, row.side ? -1 : 0);
    const inner = turn(g, 0, -1.55, 0);
    const pitch = row.length / row.count;
    rail(g, 0, row.length, 4.23, -0.11);
    for (let i = 0; i < row.count; i++) {
      const x = pitch * (i + 0.5);
      for (const y of [0.34, 4.24]) {
        window(inner, x, y + 0.09, 1.62, 2.97, true, false, true);
        const end = y + 3.72;
        const rr = pitch / 2 - 0.17;
        const p = (k: number, o: number): V => at(g, x + rr * Math.cos(k * pi / 10), end - 1.54 + 1.23 * Math.sin(k * pi / 10), o);
        for (let j = 0; j < 10; j++) {
          const l = p(j, 0), r = p(j + 1, 0);
          const up = (q: V): V => [q[0], base + end, q[2]];
          for (const o of [0, -0.32]) {
            const a = p(j, o), z = p(j + 1, o);
            b._quad('wall', [a, z, up(z), up(a)], dir(g, 0, 0, o ? -1 : 1), [[0, 0], [0.3, 0], [0.3, 1], [0, 1]], wall);
          }
          const angle = pi * (j + 0.5) / 10;
          b._quad('wall', [l, r, p(j + 1, -0.32), p(j, -0.32)], dir(g, -Math.cos(angle), -Math.sin(angle), 0),
            [[0, 0], [0.3, 0], [0.3, 0.32], [0, 0.32]], stone);
        }
        band(g, x - pitch / 2, x + pitch / 2, end - 0.03, 0.2, 0.45, wall, -0.38);
        const bulb = at(g, x, end - 0.52, -0.78);
        b._spot(at(g, x, end - 0.24, 0.018), dir(g, 1.65, 0, 0), [0, 1.2, 0], dir(g, 0, 0, 1), [0.8, 0.41, 0.11]);
        b._neonTube(bulb, at(g, x, end - 0.3, -0.78), gold, dir(g, 0, 0, 1), 0.8, undefined, 0.086);
        b._spot(at(g, x, y + 0.013, -0.78), dir(g, 1.4, 0, 0), dir(g, 0, 0, 0.85), [0, 1, 0], [0.72, 0.34, 0.09]);
      }
      window(inner, x, 8.64, 1.28, 1.77, false, false, true);
    }
    for (let i = 0; i <= row.count; i++) {
      const x = i * pitch;
      b._box(g, 'wall', x - 0.17, x + 0.17, 4.24, 8.06, -0.35, -0.01, wall);
      for (const y of [0.34, 4.24]) for (const k of [0, 2.09]) band(g, x - 0.24, x + 0.24, y + k, 0.18, 0.48, stone, -0.42);
    }
    yield;
  }
  const inside = turn(f, u1, near, 2);
  for (const x of [1.8, 4.5, 7.3, 10.4]) {
    window(inside, x, 4.76, 1.38, 2.41, true, false, true);
    window(inside, x, 8.5, 1.3, 1.84, false, false, true);
  }
  // Fountain elevation, with twin pilasters, a fan pediment and tessellated blue-and-gold panels.
  const pool = turn(f, u1, far, 1);
  const length = near - far;
  band(pool, 0, length, 4.16, 0.23, 0.33, stone);
  for (let i = 0; i < 5; i++) {
    const x = length * (i + 0.5) / 5;
    window(pool, x, 8.45, 1.28, 1.91, true, false, true);
    band(pool, x - 1.45, x + 1.45, 0.31, 3.73, 0.15, stone);
    panel(pool, x, 0.49, 2.52, 3.26, 0.16, white);
    panel(pool, x, 0.64, 2.22, 2.94, 0.17, hexToLinear(0x315575));
    lattice(pool, x - 1.1, x + 1.1, 0.65, 3.58, 0.19, 0.43, false);
    rosette(pool, x, 2.16, 0.25, 0.8, gold);
    b._spot(at(pool, x, 1.18, 0.31), dir(pool, 1.47, 0, 0), [0, 1.83, 0], dir(pool, 0, 0, 1), [0.81, 0.42, 0.12]);
    for (const side of [-1, 1]) lathe(pool, x + side * 1.35, 0.29, 0.3,
      [[0.21, 0], [0.21, 0.23], [0.135, 0.35], [0.135, 3.37], [0.22, 3.5], [0.22, 3.83]], trim, 'wall', 8);
    if (i % 2 === 0) {
      for (let j = 0; j < 12; j++) {
        const t = (j / 12 - 0.5) * pi, z = t + pi / 12;
        const p = (a: number, dy: number) => at(pool, x + 1.45 * Math.sin(a), 4.39 + dy * Math.cos(a), 0.22);
        b._quad('wall', [p(t, 0), p(z, 0), p(z, 0.87), p(t, 0.87)], dir(pool, 0, 0, 1), [[0, 0], [0.3, 0], [0.3, 1], [0, 1]], stone);
        b._tube('wall', p(t, 0.87), p(z, 0.87), 0.085, trim, 5);
      }
      ornament('props/estate/bust-marble', u1 - 0.32, 1.65, far + x, 0.91, -pi / 2);
      lathe(pool, x, 0.24, 1.06, [[0.14, 0], [0.56, 0.29], [0.56, 0.37], [0.48, 0.4], [0, 0.26]], stone, 'wall');
    }
  }
  yield;
  // Inlaid central lozenge, Greek key border, fans and paired scrolls under the pool water.
  const basin = r.site?.find((it) => it.type === 'pool');
  if (basin) {
    const coords = basin.outline.map(([x, z]) => [(x - f.ox) * f.ux + (z - f.oz) * f.uz, (x - f.ox) * f.nx + (z - f.oz) * f.nz] as const);
    const l = Math.min(...coords.map((p) => p[0])), end = Math.max(...coords.map((p) => p[0]));
    const z0 = Math.min(...coords.map((p) => p[1])), z1 = Math.max(...coords.map((p) => p[1]));
    const cx = (l + end) / 2, cz = (z0 + z1) / 2;
    const blue = hexToLinear(0x06336b), red = hexToLinear(0xc53224), aqua = hexToLinear(0x118fbe);
    function mosaic(x: number, o: number, w: number, d: number, y: number, c: V) {
      const p = (i: number, j: number): V => at(f, x + i * w / 2, y, o + j * d / 2);
      b._quad('tile', [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], [0, 1, 0], [[0, 0], [2 * w, 0], [2 * w, 2 * d], [0, 2 * d]], c, [0.52]);
    }
    for (const [inset, c] of [[0, blue], [0.13, gold], [0.24, blue], [0.48, gold], [0.55, aqua]] as const)
      mosaic(cx, cz, end - l - inset * 2, z1 - z0 - inset * 2, 0.052 + inset * 0.046, c);
    for (const [size, c] of [[3.7, blue], [3.46, gold], [3.32, blue], [2.98, gold], [2.76, red]] as const)
      mosaic(cx, cz, size, size, 0.134 - size * 0.012, c);
    const motif = (x: number, z: number, radius: number, petals: number, c: V) => {
      function p(k: number, r: number): V {
        const angle = pi * k / 24;
        const d = radius * r * (0.74 + 0.26 * Math.cos(petals * angle));
        return at(f, x + d * Math.cos(angle), 0.127, z + d * Math.sin(angle));
      }
      for (let i = 0; i < 48; i++) b._quad('tile', [p(i, 0.59), p(i, 1), p(i + 1, 1), p(i + 1, 0.59)],
        [0, 1, 0], [[0, 0], [0.25, 0], [0.25, 0.25], [0, 0.25]], c, [0.74]);
    };
    motif(cx, cz, 1.32, 8, gold);
    motif(cx, cz, 0.48, 6, white);
    for (const s of [-1, 1]) {
      const z = cz + s * 3.6;
      motif(cx, z, 1.39, 5, gold);
      for (const sign of [-1, 1]) {
        motif(cx + sign * 1.82, z, 0.84, 6, blue);
        if (s > 0) continue;
        const x = cx + sign * ((end - l) / 2 - 0.36);
        for (let i = 0; i < 35; i++) {
          const o = z0 + 0.64 + i * (z1 - z0 - 1.28) / 34;
          mosaic(x, o, 0.145, 0.17, 0.09, gold);
          if (i % 6 === 0) b._spot(at(f, x, 0.17, o), dir(f, 0.47, 0, 0), dir(f, 0, 0, 0.47), [0, 1, 0], [0.95, 0.88, 0.46]);
        }
      }
    }
    for (const o of plan.urns) {
      ornament('props/casino/urn-garden', l - 0.56, 1.04, o, 0.87);
    }
  }
  yield;
  // Cast lattice, framed panels and folded gates.
  for (const p of plan.boxes) {
    if (p.finish !== 'screen') continue;
    const n = Math.ceil((p.u1 - p.u0) / 1.62), pitch = (p.u1 - p.u0) / n;
    b._box(f, 'metal', p.u0, p.u1, p.y1 - 0.09, p.y1, p.o0, p.o1, iron);
    for (let i = 0; i <= n; i++) {
      const x = p.u0 + i * pitch;
      b._box(f, 'metal', x - 0.047, x + 0.047, p.y0, p.y1 + 0.06, p.o0, p.o1, iron);
      if (i < n) lattice(f, x, x + pitch, p.y0, p.y1 - 0.055, p.o1 - 0.045, 0.176);
    }
    if (n === 1) {
      band(f, p.u0 - 0.08, p.u1 + 0.08, 1.21, 0.11, 0.9, trim, p.o0 - 0.1);
      rosette(f, p.u0 + pitch / 2, 2.45, p.o1 + 0.03, 0.22, gold);
    }
  }
  for (const s of [-1, 1]) {
    const g = turn(f, u + s * 1.4, s < 0 ? 3.26 : 1.86, s);
    lattice(g, 0, 1.4, 0.42, 2.55, 0, 0.138);
    for (const y of [0.38, 2.59]) bar(g, 0, y, 1.4, y, 0, 0.053);
    for (const x of [0, 1.4]) bar(g, x, 0.34, x, 2.68, 0, 0.063);
    rosette(g, 0.7, 1.46, 0.03, 0.38, gold);
    b._spot(at(f, u + s * 1.84, 1.17, 3.8), dir(f, 0.67, 0, 0), [0, 1.56, 0], dir(f, 0, 0, 1), [0.36, 0.19, 0.06]);
    ornament('props/casino/statue-marble-amphora', u + s * 2.44, 0.74, 0.91, 1.65, -s * 0.56);
    b._spot(at(f, u + s * 1.85, 0.33, 1.21), dir(f, 1.28, 0, 0), dir(f, 0, 0, 1.45), [0, 1, 0], [0.81, 0.39, 0.16]);
  }
  for (const [x, h] of plan.cypresses) {
    const profile: Point[] = [[0.9, 0], [1.02, 1.96]];
    // Clipped cypresses broaden above the fence, then narrow continuously to a round crown.
    for (let i = 1; i <= 23; i++) {
      const t = i / 23, y = 1.96 + (h - 1.96) * t;
      const radius = (1.14 + 0.06 * Math.sin(x)) * Math.sqrt(1 - t * t) * (1 + 0.075 * Math.sin(t * 2 * pi));
      profile.push([radius, y]);
    }
    lathe(f, x, 1.59, 0.3, profile, tint(leaf, 0.52 + 0.09 * Math.sin(x)), 'foliage', 15);
  }
}

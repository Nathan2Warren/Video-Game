import type { MiamiBlockout } from '@game/shared';
import { prismRings } from '@game/shared/miami-blockout-code';
import { edgeFrames, offsetRing, ringArea2, type EdgeFrame, type TowerEntry, type TowerShaft } from '@game/shared/miami-towers';
import { CityGlass, crestProfile, GALLERY_END, NORTH_OPENING, PARAMOON } from './paramoon';
import type { ShaftPrism } from './shaft-kit';

type Point = readonly [number, number, number];
type Ring = readonly (readonly [number, number])[];
interface Facade {
  d: MiamiBlockout;
  b: number;
  entry: TowerEntry;
  shaft: TowerShaft;
  prisms: readonly ShaftPrism[];
  base: number;
  /** Close-up trim shares the existing balcony tile. The glass stays in the skin. */
  detail?: (points: Point[], normal: Point, colour: number, light?: Point) => void;
  mesh?: {
    readonly vertices: number;
    idx: number[];
    vertex(x: number, y: number, z: number, n: Point, u: number, v: number, col: Point, look: number[], shape: number[], paint: number[]): void;
  };
  solid: number;
  litTrim: number;
  curtain: number;
  packColour(hex: string): number;
}

// All sections below are estimated from the referenced elevations. Work in the measured
// wall's frame, left to right as seen from outside. Use the existing skin and balcony runs.
export function biscayneFacades({ d, b, entry, shaft, prisms, base, mesh, detail, solid, litTrim, curtain, packColour }: Facade): void {
  const ten = entry.id === 'dt-w237435619', bay = entry.id === 'dt-w319427738';
  const marina = entry.id === 'dt-w319427739', marquis = entry.id === 'dt-w483326775';
  const paramoon = entry.id === PARAMOON;
  if (!(ten || bay || marina || marquis || paramoon) || !prisms.length) return;

  const { fromM: foot, floorM: pitch } = shaft;
  const main = prisms.reduce((a, p) => a.top > p.top ? a : p);
  const ring = main.rings[0]!, top = main.top;
  const walls = edgeFrames(ring);
  const fascia = edgeFrames(prismRings(d, d.buildingPrism[b]!)[0]!);
  const white = packColour('#fffefa'), silver = packColour('#c2d2d8');
  const look = [solid, 3, pitch, foot], shape = [0, 0, 0, top];
  const quad = (a: Point, b: Point, c: Point, d: Point, colour: number, light?: Point, fixed = false) => {
    const near = paramoon && !fixed;
    if (near !== !!detail) return;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const length = Math.hypot(x, y, z);
    if (length < 1e-5) return;
    const normal: Point = [x / length, y / length, z / length];
    if (detail) return detail([a, b, c, d], normal, colour, light);
    if (!mesh) return;
    const first = mesh.vertices;
    const paint = [0, 0, colour, colour];
    const surface = light ? [litTrim, 3, pitch, foot] : look;
    for (const [px, py, pz] of [a, b, c, d]) mesh.vertex(px, base + py, pz, normal, px + pz, py, light ?? [0, 0, 0], surface, shape, paint);
    mesh.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  // A wall-mounted section with two returns, soffit and cap. A shifted head gives a diagonal brace.
  const on = ({ ax, az, dx, dz, nx, nz, len }: EdgeFrame) => {
    const start = dx * nz - dz * nx > 0 ? 0 : len;
    const at = (u: number, y: number, depth: number): Point =>
      [ax + (u - start) * nz + depth * nx, y, az - (u - start) * nx + depth * nz];
    return (l: number, r: number, lo: number, hi: number, out: number, colour: number, back = 0, shift = 0, light?: Point) => {
      const a = at(l, lo, out), b = at(r, lo, out), c = at(r + shift, hi, out), d = at(l + shift, hi, out);
      const e = at(l, lo, back), f = at(r, lo, back), g = at(r + shift, hi, back), h = at(l + shift, hi, back);
      quad(a, b, c, d, colour, light);
      quad(e, a, d, h, colour);
      quad(b, f, g, c, colour);
      quad(e, f, b, a, colour);
      quad(d, c, g, h, colour);
      if (back !== 0) quad(f, e, h, g, colour);
    };
  };

  // Structural slab edges with a mitred outer arris around the short facets of the bay. Each strip
  // has real depth from above and below. Leave the glass behind visible between successive decks.
  const shelves = (outline: Ring, edges: number[], levels: number[], out: number, thick: number, colour: number, rail?: number) => {
    const front = offsetRing(outline, out);
    const soffit = packColour('#a0b1bd');
    for (const i of edges) {
      const j = (i + 1) % outline.length;
      const [x0, z0] = outline[i]!, [x1, z1] = outline[j]!;
      const [u0, v0] = front[i]!, [u1, v1] = front[j]!;
      for (const y of levels) {
        const lo = y - thick;
        const a: Point = [u0, lo, v0], b: Point = [u1, lo, v1], c: Point = [u1, y, v1], d: Point = [u0, y, v0];
        quad(a, b, c, d, colour);
        quad([x0, lo, z0], [x1, lo, z1], b, a, soffit);
        quad(d, c, [x1, y, z1], [x0, y, z0], silver);
        if (!edges.includes((i + outline.length - 1) % outline.length)) quad([x0, lo, z0], a, d, [x0, y, z0], colour);
        if (!edges.includes(j)) quad(b, [x1, lo, z1], [x1, y, z1], c, colour);
        if (rail !== undefined) quad(d, c, [u1, y + 0.68, v1], [u0, y + 0.68, v0], rail);
      }
    }
  };
  const levels = (every: number) => {
    const result: number[] = [];
    for (let i = every; foot + i * pitch < top - 1; i += every) result.push(foot + i * pitch);
    return result;
  };

  if (paramoon) {
    const sky = prisms[5];
    if (!sky?.silvered) throw new Error('Paramoon needs its three terraces');
    const outline = sky.rings[0]!;
    const outer = offsetRing(outline, 0.24), inner = offsetRing(outline, -0.32);
    const { height, fraction, tips, north: tip, middle } = crestProfile(outer);
    const at = ([x, z]: Ring[number], y: number): Point => [x, y, z];
    const clockwise = ringArea2(outline) < 0;
    const navy = packColour('#103047'), satin = packColour('#42607a');
    const light: Point = [0.035, 0.057, 0.072];
    const frames = edgeFrames(outer);
    // Each mullion samples the actual rising edge. Separate outside/inside
    // strips close the rim without flattening it across a whole survey edge.
    for (const [i, w] of frames.entries()) {
      if (fraction[i]! < NORTH_OPENING) continue;
      const j = (i + 1) % outer.length;
      const [l, r] = clockwise ? [i, j] : [j, i];
      const gallery = fraction[i]! < GALLERY_END;
      const low = gallery ? sky.top + 2 * pitch : sky.top - 0.87, head = 0.14;
      const bays = Math.max(1, Math.round(w.len / 1.48));
      const post = (bay: number) => {
        const u = bay / bays;
        const lerp = (a: number, b: number) => a + u * (b - a);
        // Cubic Hermite arcs follow the tangent at each surveyed corner.
        // Interpolate both lips so the return follows the curve in plan.
        const na = sky.silvered!.foot[l]!, nb = sky.silvered!.foot[r]!;
        const arc = (points: Ring): Ring[number] => {
          const [x0, z0] = points[l]!, [x1, z1] = points[r]!;
          const h = u * u * (3 - 2 * u);
          const scale = Math.hypot(x1 - x0, z1 - z0) * u * (1 - u);
          const tangents = (k: number) => ((1 - u) * na[k]! - u * nb[k]!) * scale;
          return [x0 + (x1 - x0) * h + tangents(2), z0 + (z1 - z0) * h - tangents(0)];
        };
        const a = arc(outer), c = arc(inner);
        const nx = lerp(na[0]!, nb[0]!), nz = lerp(na[2]!, nb[2]!);
        const len = Math.hypot(nx, nz);
        const normal: Point = [nx / len, 0, nz / len];
        return { a, c, normal, top: height(a[1]), along: u * w.len };
      };
      let start = post(0);
      for (let k = 1; k <= bays; k++) {
        const end = post(k);
        const { a, c, top: ha } = start, { a: b, c: d, top: hb } = end;
        if (mesh) {
          const v = mesh.vertices;
          for (const [p, y] of [[start, low], [end, low], [end, hb - head], [start, ha - head]] as const) {
            mesh.vertex(p.a[0], base + y, p.a[1], p.normal, p.along, y, [0.006, 0.115, 0.32],
              [curtain, w.len / bays, pitch, foot], [0.1, 0, CityGlass.Cobalt, 214], [(i + 1) / frames.length, 1.12, satin, navy]);
          }
          mesh.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
        }
        quad(at(a, ha - head), at(b, hb - head), at(b, hb), at(a, ha), silver, light);
        quad(at(b, hb), at(d, hb), at(c, ha), at(a, ha), silver);
        quad(at(d, low), at(c, low), at(c, ha), at(d, hb), silver);
        // A folded stainless fin, with the dark reveal on its shaded side.
        const y0 = gallery ? low : sky.from;
        const fin = (u: number, out: number, y: number): Point =>
          [a[0] + start.normal[2] * u + start.normal[0] * out, y, a[1] - start.normal[0] * u + start.normal[2] * out];
        const y1 = ha - head;
        quad(fin(-0.082, 0.31, y0), fin(0.082, 0.31, y0), fin(0.082, 0.31, y1), fin(-0.082, 0.31, y1), silver);
        quad(fin(-0.082, -0.17, y0), fin(-0.082, 0.31, y0), fin(-0.082, 0.31, y1), fin(-0.082, -0.17, y1), navy);
        // Close both cut ends. The thin top edge runs into an exposed
        // steel jamb, with a small fixed red marker below the highest point.
        for (const p of [start, end]) {
          if (p === start ? k > 1 : k < bays) continue;
          if (!tips.includes(outer[p === start ? l : r]!)) continue;
          const [left, right] = p === end ? [p.a, p.c] : [p.c, p.a];
          const jamb = (y: number, h: number, glow?: Point) =>
            quad(at(left, y), at(right, y), at(right, y + h), at(left, y + h), silver, glow, true);
          jamb(low, p.top - low - 0.31);
          jamb(p.top - 0.31, 0.31, [1.7, 0.034, 0.009]);
          const x = p.a[0] + 0.34 * p.normal[0], z = p.a[1] + 0.34 * p.normal[2];
          const edge = (u: number, y: number): Point => [x + u * p.normal[2], y, z - u * p.normal[0]];
          quad(edge(-0.1, low), edge(0.1, low), edge(0.1, p.top - 0.28), edge(-0.1, p.top - 0.28), navy, undefined, true);
          quad(edge(-0.12, p.top - 0.28), edge(0.12, p.top - 0.28), edge(0.12, p.top), edge(-0.12, p.top), silver, [2, 0.013, 0.006], true);
        }
        start = end;
      }
      // The two narrow openings on either side of the east sky lounge.
      if (w.nx > 0 && fraction[i]! > 0.38 && fraction[i]! < 0.74) {
        const floor = sky.top + pitch;
        const bar = on(w);
        if (fraction[i]! < 0.48 || fraction[i]! > 0.61) {
          bar(0, w.len, floor, floor + pitch, 0.2, packColour('#102834'));
          bar(0, w.len, floor, floor + 0.86, 0.31, packColour('#355463'));
          bar(0, w.len, floor + pitch - 0.42, floor + pitch - 0.27, 0.33, white, 0, 0, [0.38, 0.82, 1.16]);
        }
        for (const y of [floor, floor + pitch]) bar(0, w.len, y - 0.13, y + 0.13, 0.57, white);
      }
    }
    // A short rounded silver return closes the gap between the tips of
    // the blue fins. Its parapet stops below both tips, at the inner roof.
    {
      const [east, west] = tips.sort((a, b) => b[0] - a[0]);
      const [x0, z0] = east!, [x1, z1] = west!;
      const control = 2 * (tip - 0.16) - (z0 + z1) / 2;
      const low = sky.top + 2 * pitch, high = prisms[2]!.top;
      const count = Math.ceil((x0 - x1) / 1.42), width = (x0 - x1) / count;
      const nose = (i: number) => {
        const u = i / count, t = 1 - u;
        const z = t * t * z0 + 2 * u * t * control + u * u * z1;
        const dz = 2 * (t * (control - z0) + u * (z1 - control));
        const len = Math.hypot(x1 - x0, dz);
        const n: Point = [-dz / len, 0, (x1 - x0) / len];
        const p: Ring[number] = [x0 - i * width, z];
        return { p, n };
      };
      for (let i = 0; i < count; i++) {
        const a = nose(i), b = nose(i + 1);
        if (mesh) {
          const v = mesh.vertices;
          for (const [p, x, y] of [[a, i, low], [b, i + 1, low], [b, i + 1, high], [a, i, high]] as const) {
            mesh.vertex(p.p[0], base + y, p.p[1], p.n, x * width, y, [0.13, 0.2, 0.26],
              [curtain, width, pitch, foot], [0.15, 0, CityGlass.Silver, high], [0.9, 1.2, navy, satin]);
          }
          mesh.idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
        }
        quad(at(a.p, high), at(b.p, high), at(b.p, high + 0.2), at(a.p, high + 0.2), silver);
        // The small cantilever above the north gallery wraps the return.
        const ledge = (p: typeof a, y: number): Point => [p.p[0] + p.n[0] * 0.78, y, p.p[1] + p.n[2] * 0.78];
        const y = low + 1.48 * pitch;
        quad(ledge(a, y), ledge(b, y), ledge(b, y + 0.42), ledge(a, y + 0.42), white);
        quad(at(a.p, y), at(b.p, y), ledge(b, y), ledge(a, y), satin);
        quad(ledge(a, y + 0.42), ledge(b, y + 0.42), at(b.p, y + 0.42), at(a.p, y + 0.42), white);
      }
    }
    // The two different shoulder decks stop at the blue spine.
    for (const p of [prisms[3]!, prisms[4]!]) {
      const ring = p.terraceRim!;
      const walls = edgeFrames(ring);
      const wings = walls.flatMap((w, i) => Math.abs(w.az + w.dz * w.len / 2 - middle) < 5 ? [] : [i]);
      shelves(ring, wings, [p.top], 1.85, 0.46, white);
      shelves(ring, wings.filter((i) => walls[i]!.len > 5), [p.top - pitch * 2], 0.45, 0.22, white);
      const front = offsetRing(ring, 1.88);
      for (const i of wings) {
        const j = (i + 1) % ring.length;
        const [a, b] = ringArea2(ring) < 0 ? [front[i]!, front[j]!] : [front[j]!, front[i]!];
        quad(at(a, p.top - 0.28), at(b, p.top - 0.28), at(b, p.top - 0.13), at(a, p.top - 0.13), white, [0.43, 0.37, 0.27]);
        if (p === prisms[4]) {
          quad(at(a, p.top + 0.85), at(b, p.top + 0.85), at(b, p.top + 0.94), at(a, p.top + 0.94), silver);
          const count = Math.ceil(walls[i]!.len / 1.9);
          const atRail = (t: number, y: number): Point =>
            [a[0] + t * (b[0] - a[0]), y, a[1] + t * (b[1] - a[1])];
          for (let k = 0; k < count; k++) {
            const t = k / count, u = t + 0.055 / walls[i]!.len;
            quad(atRail(t, p.top), atRail(u, p.top), atRail(u, p.top + 0.91), atRail(t, p.top + 0.91), satin);
          }
        } else {
          quad(at(a, p.top), at(b, p.top), at(b, p.top + 0.87), at(a, p.top + 0.87), packColour('#6b929f'));
        }
      }
    }
    // A deeper recess under the fin, with white piers behind the glass
    // guards. Short rails and posts let the penthouse windows read through.
    const north = fraction.flatMap((t, k) => t < GALLERY_END ? [k] : []);
    const south = fraction.flatMap((t, k) => t > 0.8 ? [k] : []);
    const depth = 2.14, lip = offsetRing(outline, depth + 0.04);
    const levels = [sky.top - pitch, sky.top, sky.top + pitch, sky.top + 2 * pitch];
    shelves(outline, south, [sky.top - 2 * pitch, sky.top - pitch, sky.top], depth, 0.28, white);
    shelves(offsetRing(outline, -1.22), north, levels, depth + 1.22, 0.4, white);
    for (const i of [...north, ...south]) {
      const w = frames[i]!, j = (i + 1) % lip.length;
      const [a, b] = clockwise ? [lip[i]!, lip[j]!] : [lip[j]!, lip[i]!];
      const last = fraction[i]! < GALLERY_END ? levels[3]! : sky.top;
      for (let floor = 0; floor < 3; floor++) {
        const y = last - pitch * floor;
        quad(at(a, y - 0.28), at(b, y - 0.28), at(b, y - 0.07), at(a, y - 0.07), white, [0.67, 0.6, 0.5]);
        const foot = y - pitch;
        // The open upper gallery uses the rail and its closely spaced
        // uprights, leaving the recessed door reveals visible behind it.
        if (fraction[i]! > 0.8) quad(at(a, foot), at(b, foot), at(b, foot + 0.86), at(a, foot + 0.86), packColour('#395567'));
        quad(at(a, foot + 0.86), at(b, foot + 0.86), at(b, foot + 0.96), at(a, foot + 0.96), silver);
      }
      if (fraction[i]! < GALLERY_END && w.len > 3) {
        const bar = on(w);
        bar(0, 0.76, levels[0]!, last, 0.98, white, -1.6);
        if (w.len > 6) bar(w.len / 2, w.len / 2 + 0.27, levels[0]!, last, 0.45, white, -1.6);
        for (let d = 0; d < w.len; d += 1.36) {
          const post = (u: number, y: number): Point =>
            [a[0] + w.nz * u + w.nx * 0.08, y, a[1] - w.nx * u + w.nz * 0.08];
          for (const floor of levels.slice(0, 3)) {
            quad(post(d, floor), post(d + 0.06, floor), post(d + 0.06, floor + 0.9), post(d, floor + 0.9), silver);
          }
        }
      }
    }
  }
  if (ten) {
    // Three bays and a narrower return. The east wall of the tower sits behind the podium face.
    const front = walls.filter((w) => w.nx > 0.98).sort((a, b) => b.len - a.len);
    for (const [i, f] of front.entries()) {
      const bar = on(f), count = i === 0 ? 3 : 1;
      for (let k = i ? 1 : 0; k <= count; k++) {
        const u = f.len * k / count;
        bar(u - 0.46, u + 0.46, foot, top, 1.83, white);
      }
      for (const y of levels(2)) bar(0, f.len, y - 0.3, y + 0.3, 1.59, white);
      bar(0, f.len, foot, foot + 0.9, 1.62, white);
      // The top double-height recess has a dark inset below the upper beam.
      bar(0, f.len, top - 2 * pitch + 0.4, top - 1, 0.19, packColour('#657e8c'));
      bar(0, f.len, top - 1.05, top, 1.72, white);
    }
    // Broad concrete cheeks flank the recessed side windows.
    for (const f of walls.filter((w) => Math.abs(w.nz) > 0.98 && w.len > 40)) {
      const bar = on(f);
      for (const [a, b] of [[0, 0.1], [0.26, 0.37], [0.48, 0.62], [0.79, 0.86], [0.96, 1]] as const) {
        bar(a * f.len, b * f.len, foot, top, 0.7, white);
      }
      for (const y of levels(2)) bar(0, f.len, y - 0.32, y + 0.32, 0.55, white);
      bar(0, f.len, top - 1.05, top, 0.62, white);
    }
    const f = fascia.find((w) => w.nx > 0.98 && w.len > 20);
    if (f) on(f)(0, f.len, foot, foot + 0.68, 0.5, white, -4.2);
  }

  if (bay) {
    // The two long east facets carry the piers. The leading corner turns north through short
    // surveyed facets. Keep the balcony edges continuous around the turn, including the short ones.
    const edgeIndices = walls.flatMap((f, i) => f.nx > 0.7 && f.facing < 115 ? [i] : []);
    shelves(ring, edgeIndices, levels(1), 1.78, 0.31, white, packColour('#50a8b6'));
    shelves(ring, edgeIndices, [top], 1.92, 0.84, white);
    for (const f of walls.filter((w) => w.nx > 0.93 && w.len > 15)) {
      const bar = on(f), wide = f.len > 30;
      const divisions = wide ? 4 : 2;
      for (let i = wide ? 0 : 1; i <= divisions; i++) {
        const u = f.len * i / divisions, half = wide && (i === 1 || i === 3) ? 0.85 : 0.34;
        const y = wide && i === 2 ? foot + 3 * pitch : foot;
        bar(u - half, u + half, y, top, 2.16, white);
      }
      if (wide) {
        bar(f.len / 4, 3 * f.len / 4, foot + 3 * pitch - 1.1, foot + 3 * pitch, 2.15, white);
      }
      bar(0, f.len, foot, foot + 0.92, 2.22, white);
    }
  }

  if (marina) {
    for (const p of prisms) {
      const outline = p.rings[0]!, sides = edgeFrames(outline);
      const east = sides.flatMap((w, i) => w.nx > 0.3 && w.facing > 20 && w.facing < 165 ? [i] : []);
      shelves(outline, east, [p.top], 1.17, 0.69, white);
      // The kit drops balcony geometry on very short facets. Carry the floor edges around
      // the turn to tie the inset glazing to the projecting bands on the long wall.
      const gaps = east.filter((i) => p.faces[i] !== 'F' && sides[i]!.nx > 0.5);
      shelves(outline, gaps, levels(1).filter((y) => y < p.top - 1), shaft.depthM, 0.21, silver);
      for (const w of sides.filter((w) => w.nx > 0.58 && w.len > 4)) {
        const post = on(w);
        post(0, 0.24, p.from, p.top, 1.2, silver);
      }
    }
    // A pair of V supports at the southeast pool terrace, set back from the outer edge of the deck.
    const f = fascia.find((w) => w.nx > 0.98 && w.len > 30);
    if (!f) return;
    const brace = on(f);
    const deck = Math.max(...entry.podium.tiers.map((t) => t.y1));
    const head = deck + 2 * pitch;
    for (const u of [f.len - 12.5, f.len - 6.5]) {
      for (const s of [-1, 1]) brace(u - 0.48, u + 0.48, deck, head, -1.4, white, -2.28, s * 2.9);
    }
    brace(f.len - 16.1, f.len - 2.9, head - 0.48, head, -1.3, white, -6.5);
  }

  if (marquis) {
    // Deep south terraces face the park beside the darker, flush east glazing. The main balcony
    // run stops before the corner seam. Both stacks share the shaft's two-storey cadence.
    const f = walls.find((w) => w.nx > 0.95);
    if (!f) return;
    const east = on(f);
    const dark = packColour('#263344');
    for (const u of [0.32, f.len * 0.74, f.len - 0.32]) {
      east(u - 0.14, u + 0.14, foot, top, 0.93, silver);
    }
    east(0, f.len, top - 2.6, top, 0.8, dark);
    east(0, f.len, top - 0.38, top, 0.96, silver);
    for (const w of walls.filter((w) => w.nz > 0.98 && w.len > 20)) {
      const side = on(w);
      const reach = w.len > 30 ? 2.95 : 1.85;
      const end = w.len - 0.42;
      for (const u of [0.3, w.len / 2, end - 0.3]) side(u - 0.3, u + 0.3, foot, top, 0.45, dark);
      for (const y of levels(2)) {
        side(0, end, y - 0.46, y, reach, silver);
        side(0, end, y, y + 1.03, reach - 0.09, dark, reach - 0.21);
      }
      side(0, end, top - 0.48, top, reach, silver);
    }
  }
}

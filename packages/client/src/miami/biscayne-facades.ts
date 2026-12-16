import type { MiamiBlockout } from '@game/shared';
import { prismRings } from '@game/shared/miami-blockout-code';
import { edgeFrames, offsetRing, type EdgeFrame, type TowerEntry, type TowerShaft } from '@game/shared/miami-towers';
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
  mesh: {
    readonly vertices: number;
    idx: number[];
    vertex(x: number, y: number, z: number, n: Point, u: number, v: number, col: Point, look: number[], shape: number[], paint: number[]): void;
  };
  solid: number;
  packColour(hex: string): number;
}

// All sections below are estimated from the elevations in the four records. Work in the measured
// wall's frame, left to right as seen from outside. Every quad joins its owner's existing skin run.
export function biscayneFacades({ d, b, entry, shaft, prisms, base, mesh, solid, packColour }: Facade): void {
  const ten = entry.id === 'dt-w237435619', bay = entry.id === 'dt-w319427738';
  const marina = entry.id === 'dt-w319427739', marquis = entry.id === 'dt-w483326775';
  if (!(ten || bay || marina || marquis) || !prisms.length) return;

  const { fromM: foot, floorM: pitch } = shaft;
  const main = prisms.reduce((a, p) => a.top > p.top ? a : p);
  const ring = main.rings[0]!, top = main.top;
  const walls = edgeFrames(ring);
  const fascia = edgeFrames(prismRings(d, d.buildingPrism[b]!)[0]!);
  const white = packColour('#fffefa'), silver = packColour('#c2d2d8');
  const look = [solid, 3, pitch, foot], shape = [0, 0, 0, top];
  const quad = (a: Point, b: Point, c: Point, d: Point, colour: number) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const length = Math.hypot(x, y, z);
    if (length < 1e-5) return;
    const normal: Point = [x / length, y / length, z / length];
    const first = mesh.vertices;
    const paint = [0, 0, colour, colour];
    for (const [px, py, pz] of [a, b, c, d]) mesh.vertex(px, base + py, pz, normal, px + pz, py, [0, 0, 0], look, shape, paint);
    mesh.idx.push(first, first + 1, first + 2, first, first + 2, first + 3);
  };

  // A wall-mounted section with two returns, soffit and cap. A shifted head gives a diagonal brace.
  const on = ({ ax, az, dx, dz, nx, nz, len }: EdgeFrame) => {
    const start = dx * nz - dz * nx > 0 ? 0 : len;
    const at = (u: number, y: number, depth: number): Point =>
      [ax + (u - start) * nz + depth * nx, y, az - (u - start) * nx + depth * nz];
    return (l: number, r: number, lo: number, hi: number, out: number, colour: number, back = 0, shift = 0) => {
      const a = at(l, lo, out), b = at(r, lo, out), c = at(r + shift, hi, out), d = at(l + shift, hi, out);
      const e = at(l, lo, back), f = at(r, lo, back), g = at(r + shift, hi, back), h = at(l + shift, hi, back);
      quad(a, b, c, d, colour);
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

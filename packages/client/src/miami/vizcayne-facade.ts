import { edgeFrames, type EdgeFrame, type TowerShaft } from '@game/shared/miami-towers';
import type { ShaftPrism } from './shaft-kit';

type Point = readonly [number, number];

export const VIZCAYNE_ID = 'dt-w1105389913';
// The balcony doors and projecting ends reflect a brighter blue than the
// inset apartment windows. The latter use the tower record's teal glass.
export const VIZCAYNE_BAY_GLASS = '#009ee9';

/** The projecting concrete picks up blue light from the glazing. Fade into
 * shade at the wall, keeping the separate white edge and glass rail intact.
 * Each detail quad starts with the two wall vertices, then the outer pair. */
export function shadeVizcayneSlabs(
  paint: number[], uv: readonly number[], start: number, slab: number, colour: readonly [number, number, number],
): void {
  for (let v = start; v < uv.length / 2; v += 4) {
    if (uv[v * 2] !== slab) continue;
    for (let k = 0; k < 4; k++) {
      const i = (v + k) * 4, shade = k < 2 ? 0.3 : 1.4;
      paint[i] = colour[0] * shade;
      paint[i + 1] = colour[1] * shade;
      paint[i + 2] = colour[2] * shade;
    }
  }
}

/** Photo estimates above the common amenity terrace. South turns a quarter
 * turn, so classify each elevation by the length of its own surveyed edge.
 * The kit uses the same cuts for distant windows and near balcony geometry. */
export function vizcayneShaft(prisms: ShaftPrism[], shaft: TowerShaft): ShaftPrism[] {
  const main = prisms.find(p => p.rings[0]?.length === 4);
  if (!main) return prisms;
  const { fromM: foot, floorM: pitch, floors, depthM: depth, colours } = shaft;
  const roof = main.top;
  const summit = Math.max(...prisms.map((p) => p.top));
  // The white shoulders end below the narrow glazed ends. Keep the central
  // apartments up to the LiDAR roof, with only a solid screen above that.
  const shoulder = floors - 3;
  const setback = 10.6;
  const edges = edgeFrames(main.rings[0]!);
  const level = (i: number) => i === floors ? roof : foot + pitch * i;
  const shaped: ShaftPrism[] = [];
  const at = (f: EdgeFrame, u: number, out = 0): Point =>
    [f.ax + f.dx * u + f.nx * out, f.az + f.dz * u + f.nz * out];

  // Four balcony plans. The end stack flares, then splits into two
  // around the vertical glass strip. The upper outer bays turn the corner.
  for (const [lo, hi] of [[0, 17], [17, 28], [28, shoulder], [shoulder, floors]] as const) {
    const ring: Point[] = [], depths: number[] = [];
    let faces = '';
    for (const f of edges) {
      const half = f.len / 2, broad = f.len > 35;
      const corner = lo === 17 ? 1.35 : 1.72;
      // Each point starts a run to the next cut. F has a projecting slab,
      // W has punched windows and P is an unbroken bank of glass.
      const cut = (u: number, role: 'F' | 'W' | 'P', d = depth, out = 0) => {
        ring.push(at(f, half + u, out));
        faces += role;
        depths.push(d);
      };
      if (lo === shoulder) {
        if (broad) {
          cut(-half + setback, 'W');
          cut(-7, 'P');
          cut(-6.3, 'F');
          cut(6.3, 'P');
          cut(7, 'W');
        } else {
          cut(-half, 'W', depth, -setback);
          cut(-3.58, 'P', depth, -setback);
          cut(-3.58, 'P', depth, 1.38);
          cut(-2.29, 'P', depth, 2.8);
          cut(2.29, 'P', depth, 2.8);
          cut(3.58, 'P', depth, 1.38);
          cut(3.58, 'W', depth, -setback);
        }
      } else if (broad) {
        if (lo === 0) {
          cut(-half, 'W');
          cut(-10.8, 'F', 1.12);
          cut(-7, 'P', 1.12);
        } else {
          cut(-half, 'F', corner);
          cut(-half + (lo === 17 ? 3.3 : 4.6), 'W', corner);
          cut(-7, 'P');
        }
        cut(-6.3, 'F');
        cut(6.3, 'P');
        if (lo === 0) {
          cut(7, 'F', 1.12);
          cut(10.8, 'W', 1.12);
        } else {
          cut(7, 'W');
          cut(half - (lo === 17 ? 3.3 : 4.6), 'F', corner);
        }
      } else {
        const w = lo === 17 ? 3.45 : 5.36;
        if (lo === 0) cut(-half, 'W');
        else {
          cut(-half, 'F', corner);
          cut(-half + w, 'W', corner);
        }
        if (lo < 28) {
          const width = lo === 0 ? 3.3 : 5, nose = lo === 0 ? 2.24 : 2.48;
          cut(-width, 'F', nose - 0.73);
          cut(-width * 0.48, 'F', nose);
          cut(width * 0.48, 'F', nose);
          cut(width, 'W', nose - 0.73);
        } else {
          cut(-8.25, 'F');
          cut(-3.58, 'P');
          cut(-3.58, 'P', depth, 1.38);
          cut(-2.29, 'P', depth, 2.8);
          cut(2.29, 'P', depth, 2.8);
          cut(3.58, 'P', depth, 1.38);
          cut(3.58, 'F');
          cut(8.25, 'W');
        }
        if (lo > 0) cut(half - w, 'F', corner);
      }
    }
    // A change in plan has one floor slab, owned by the section above.
    const levels: number[] = [];
    for (let i = Math.max(1, lo); i < hi; i++) levels.push(level(i));
    shaped.push({ rings: [ring], faces, depths, levels, from: level(lo), top: level(hi),
      openTop: hi < shoulder, parapetAt: roof, raised: false });
  }

  // Pale blades, lintels and solid ventilation grilles. These are finishes
  // on the prism, all in the same tile and destruction run as the glazing.
  const trim = (f: EdgeFrame, l: number, r: number, from: number, top: number, out: number, finish = colours.frame) => {
    const ring = [at(f, l, -0.04), at(f, r, -0.04), at(f, r, out), at(f, l, out)];
    shaped.push({ rings: [ring], faces: 'SSSS', raised: true, from, top, finish });
  };
  for (const f of edges) {
    const c = f.len / 2, ledge = level(shoulder);
    const bar = (u: number, half: number, y: number, top: number, depth: number) => trim(f, c + u - half, c + u + half, y, top, depth);
    if (f.len > 35) {
      for (const side of [-1, 1]) bar(side * 6.65, 0.35, foot, roof, 2.03);
      bar(0, 0.4, foot, roof, 2.05);
      bar(0, 7.05, level(17) - 0.94, level(17), 2.12);
      bar(0, 7.04, roof - 1.36, roof, 2.14);
    } else {
      // Carry the chamfered bay through the parapet as a solid, dark grille.
      // Corner posts and closely spaced mullions trace it from the split in
      // the balconies. The two exposed ends follow each tower's rotation.
      const nose: Point[] = [[-3.58, -3.2], [-3.58, 1.38], [-2.29, 2.8], [2.29, 2.8], [3.58, 1.38], [3.58, -3.2]];
      const screen = nose.map(([u, out]) => at(f, c + u, out));
      // Recess the grille lid below the surveyed cap and its white edging.
      // The two lids overlap in plan and would flicker at the same height.
      shaped.push({ rings: [screen], faces: 'SSSSSS', finish: '#306375', from: roof, top: summit - 0.08, raised: false });
      for (const side of [-1, 1]) {
        bar(side * 8.6, 0.35, level(28), ledge, 1.88);
        bar(side * 3.58, 0.19, level(28), summit, 1.54);
        bar(side * 2.29, 0.16, level(28), summit, 2.98);
      }
      for (const u of [-1.15, 0, 1.15]) bar(u, 0.066, level(28), summit, 2.9);
      bar(0, 2.45, summit - 0.24, summit, 3.01);
      bar(0, 2.32, roof - 0.18, roof, 2.94);
      bar(0, 5.02, level(17) - 0.74, level(17), 2.44);
      bar(0, 5.03, level(28) - 0.84, level(28), 2.58);
    }
    for (const side of [-1, 1]) {
      const start = f.len > 35 ? 7.08 : 3.64;
      bar(side * (start + c - 0.5) / 2, (c - 0.5 - start) / 2, ledge - 0.63, ledge, 1.91);
    }
  }
  for (const cap of prisms) {
    if (cap === main) continue;
    shaped.push(cap);
    for (const f of edgeFrames(cap.rings[0]!)) {
      if (f.len < 4) continue;
      const bays = Math.round(f.len / 3.2);
      for (let i = 0; i < bays; i++) {
        trim(f, i * f.len / bays + 0.08, (i + 1) * f.len / bays - 0.08, cap.from + 0.17, cap.top - 0.19, 0.13, '#446e7b');
      }
    }
  }
  return shaped;
}

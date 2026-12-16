import type { FacadeGeometry, FaceFrame, HeroSolidKind } from './deco-facade';

/** A three-storey courtyard villa. All distances in the street face's frame, including the garden. */
export interface VillaSpec {
  edge: number;
  /** Portal centre and opening width. */
  u: number;
  w: number;
  /** Clear court limits across the front, then distances behind the front to the near and far galleries. */
  u0: number;
  u1: number;
  from: number;
  to: number;
  /** Hip rise, eaves step and top of the bell gable. */
  rise: number;
  step: number;
  h: number;
}

export interface VillaBox {
  u0: number;
  u1: number;
  o0: number;
  o1: number;
  y0: number;
  y1: number;
  kind: HeroSolidKind;
  /** Some solid bounds are represented by profiled surfaces or open ironwork instead of a box. */
  finish: 'stucco' | 'stone' | 'hedge' | 'screen' | 'iron' | 'arcade' | 'fountain' | 'cypress' | 'planter';
}

export type Hip = Pick<VillaBox, 'u0' | 'u1' | 'o0' | 'o1' | 'y0' | 'y1'>;

/** The same hip section for the drawn slopes and the walkable terraces. */
export function hipRing(h: Hip, t: number): [number, number][] {
  const d = Math.min(h.u1 - h.u0, h.o1 - h.o0) * 0.5 * t;
  return [[h.u0 + d, h.o0 + d], [h.u1 - d, h.o0 + d], [h.u1 - d, h.o1 - d], [h.u0 + d, h.o1 - d]];
}

/** Square the very slight survey skew to the street edge. Keep the rear return from the measured outline. */
export function villaPlan(v: VillaSpec, f: FaceFrame, outline: readonly (readonly [number, number])[], ridge: number, site: FacadeGeometry['site']) {
  // Model the fittings from a common 30 cm terrace datum. The deck may need a plinth to clear
  // sloping terrain. Only the interior levels move with it, never the surveyed eaves or ridge.
  const plinth = (site?.find((s) => s.type === 'deck')?.h ?? 0.3) - 0.3;
  const cap = v.h - plinth;
  const project = (x: number, z: number, dx: number, dz: number) => (x - f.x) * dx + (z - f.z) * dz;
  const back = Math.min(...outline.map(([x, z]) => project(x, z, f.nx, f.nz)));
  const left = Math.min(...outline.map(([x, z]) => project(x, z, f.ux, f.uz)));
  const { u, w, u0, u1, rise, step } = v;
  const near = -v.from, far = -v.to;
  const a = u - w / 2, b = u + w / 2;
  const high = ridge - plinth - rise, low = high - step;
  const boxes: VillaBox[] = [];
  const roofs: Hip[] = [];
  function box(u0: number, u1: number, o0: number, o1: number, y0: number, y1: number,
    kind: HeroSolidKind = 'mass', finish: VillaBox['finish'] = 'stucco') {
    if (y0 < 0) y0 -= plinth;
    boxes.push({ u0, u1, o0, o1, y0, y1, kind, finish });
  }
  function roof(u0: number, u1: number, o0: number, o1: number, eave: number) {
    roofs.push({ u0: u0 - 0.32, u1: u1 + 0.32, o0: o0 - 0.32, o1: o1 + 0.32, y0: eave, y1: eave + rise });
  }
  // The street wing bridges an open passage. A west cross wing closes the back of the court.
  box(0, a, near, 0, -0.5, high);
  box(b, f.length, near, 0, -0.5, low);
  box(a, b, near, 0, 3.45, low);
  box(0, u0, far, near, -0.5, high);
  box(u1, f.length, far, near, -0.5, low);
  box(left, f.length, back, far, -0.5, low);
  roof(0, a, near, 0, high);
  roof(a, f.length, near, 0, low);
  roof(0, u0, far, near, high);
  roof(u1, f.length, far, near, low);
  roof(left, f.length, back, far, low);

  // Raised arcade on the court's west and south edges. Both walks are open under the upper gallery.
  const gallery = 1.55;
  const arcades = [
    { u: u0, o: far + gallery, length: u1 - u0, count: 4, side: false },
    { u: u0 + gallery, o: near, length: near - far - gallery, count: 5, side: true },
  ];
  for (const row of arcades) {
    const { u, o, length, count, side } = row;
    if (side) box(u0, u, o - length, o, 3.98, 4.24, 'canopy');
    else box(u, u + length, far, o, 3.98, 4.24, 'canopy');
    for (let k = 0; k <= count; k++) {
      const x = side ? u - 0.18 : u + k * length / count;
      const z = side ? o - k * length / count : o - 0.18;
      box(x - 0.17, x + 0.17, z - 0.17, z + 0.17, -0.5, 4, 'column', 'stone');
    }
    if (side) box(u - 0.16, u - 0.06, o - length, o, 4.24, 5.2, 'rail', 'iron');
    else box(u, u + length, o - 0.16, o - 0.06, 4.24, 5.2, 'rail', 'iron');
  }
  // The upper arcade and its cornice stand over the same gallery slab.
  for (const { u, o, length, side } of arcades) {
    if (side) box(u - 0.38, u + 0.07, o - length, o, 6.42, 8.13, 'canopy', 'arcade');
    else box(u, u + length, o - 0.38, o + 0.07, 6.42, 8.13, 'canopy', 'arcade');
  }
  const urns = [-21.12, -17.05, -13.15, -9.08];
  for (const o of urns) box(7.31, 7.97, o - 0.33, o + 0.33, -0.5, 1.04, 'column', 'stone');
  for (const s of [-1, 1]) {
    const x = u + s * 2.44;
    box(x - 0.38, x + 0.38, 0.53, 1.29, -0.5, 0.74, 'column', 'stone');
  }

  box(u1 - 0.34, u1, far, near, 4.16, 4.39, 'canopy', 'fountain');
  for (let i = 0; i < 5; i++) for (const sign of [-1, 1]) {
    const o = far + (i + 0.5) * (near - far) / 5 + sign * 1.35;
    box(u1 - 0.51, u1, o - 0.22, o + 0.22, -0.5, 4.13, 'column', 'fountain');
  }
  // Fountain basins project into the court at waist height.
  for (let i = 0; i < 5; i += 2) {
    const o = far + (i + 0.5) * (near - far) / 5;
    box(u1 - 0.8, u1, o - 0.55, o + 0.55, 1.06, 1.46, 'column', 'fountain');
  }
  // Narrow stepped bell gable. The two posts leave daylight under the cap.
  const tower = a - 0.33, towerFront = -0.38;
  box(tower - 0.53, tower + 0.53, towerFront - 1.17, towerFront, high, cap - 1.5);
  box(tower - 0.62, tower + 0.62, towerFront - 1.27, towerFront + 0.09, cap - 1.63, cap - 1.5, 'parapet', 'stone');
  box(tower - 0.43, tower + 0.43, towerFront - 1.11, towerFront - 0.06, cap - 1.5, cap - 0.66);
  for (const s of [-1, 1]) {
    const x = tower + s * 0.275;
    box(x - 0.085, x + 0.085, towerFront - 1.02, towerFront - 0.15, cap - 0.66, cap - 0.14);
  }
  box(tower - 0.38, tower + 0.38, towerFront - 1.05, towerFront - 0.12, cap - 0.14, cap, 'parapet');

  // Limestone piers, open iron leaves, and the clipped street border, behind the terrace steps.
  for (const s of [-1, 1]) {
    const pier = u + s * 1.84;
    const start = s < 0 ? 0.12 : pier + 0.38;
    const end = s < 0 ? pier - 0.38 : f.length - 0.12;
    box(start, end, 3.13, 3.44, -0.5, 0.92, 'wall', 'stone');
    box(start, end, 3.21, 3.34, 0.92, 2.62, 'rail', 'screen');
    // A pair of palms shares a glazed planter in the gap at each end of the clipped border.
    const pot = u + s * 3.16;
    box(pot - 0.58, pot + 0.58, 3.47, 4.63, -0.5, 0.86, 'column', 'planter');
    box(s < 0 ? start : pot + 0.58, s < 0 ? pot - 0.58 : end, 3.47, 4.29, -0.5, 1.56, 'wall', 'hedge');
    box(pier - 0.38, pier + 0.38, 2.93, 3.68, -0.5, 1.26, 'wall', 'stone');
    box(pier - 0.35, pier + 0.35, 2.97, 3.64, 1.26, 2.91, 'column', 'screen');
    const leaf = u + s * 1.4;
    box(leaf - 0.05, leaf + 0.05, 1.86, 3.26, 0.3, 2.65, 'rail', 'iron');
    const jamb = u + s * (w / 2 + 0.38);
    box(jamb - 0.38, jamb + 0.38, 0, 0.75, -0.5, 6.85, 'pylon', 'stone');
  }
  const cypresses = [[1.33, 8.03], [4.65, 10.25], [15.36, 9.23], [18.86, 7.78]] as const;
  for (const [x] of cypresses) box(x - 0.83, x + 0.83, 0.76, 2.42, -0.5, 2.22, 'column', 'cypress');
  return { plinth, cap, cypresses, urns, boxes, roofs, high, low, a, b, back, left, near, far, tower, towerFront, arcades };
}

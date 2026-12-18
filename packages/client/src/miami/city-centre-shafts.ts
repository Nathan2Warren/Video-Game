import { centreRake, eastGarden, EAST_PART, edgeFrames, REACH_PART, RISE_PART, type EdgeFrame, type TowerShaft } from '@game/shared/miami-towers';
import { type ShaftPrism, packColour } from './shaft-kit';

type Pt = readonly [number, number, number];
type Ring = readonly (readonly [number, number])[];

/** Preserve the survey footprint up to each shoulder. The last storey of the
 * hotel pulls back behind the garden and keeps its normal window programme. */
export function centreShaft(prisms: ShaftPrism[], s: TowerShaft): ShaftPrism[] {
  const p = prisms[0]!;
  if (s.part === RISE_PART || s.part === REACH_PART) {
    const rise = s.part === RISE_PART;
    const { topRing, shoulder } = centreRake(p.rings[0]!, p.top, rise);
    return [
      { ...p, top: shoulder, openTop: true, parapetAt: p.top },
      { ...p, from: shoulder, topRing, raised: false, faces: rise ? 'PPPS' : 'PSPP' },
    ];
  }
  if (s.type === 'podium-setback' && !s.part) {
    // The two office wings stand flush on the retail roofs. The survey
    // splits their straight walls at adjoining parcels (within 0.12 m).
    return prisms.map((slab, i) => {
      const k = s.prisms[i]![0];
      const corners = k === 5 ? [1, 2, 3, 4] : k === 7 ? [0, 4, 5, 8] : null;
      if (!corners) return slab;
      return { ...slab, rings: [corners.map(j => slab.rings[0]![j]!)], faces: 'PPPP', raised: false };
    });
  }
  if (s.part !== EAST_PART) return prisms;
  const { room, deck, at } = eastGarden(p.rings[0]!, p.top);
  // The vertical fins flank a continuous strip of dark glass. Keep every
  // corner of the original footprint, dividing just the two narrow edges.
  const glass = [at(0, 0), at(1, 0), at(1, 0.32), at(1, 0.68), at(1, 1), at(0, 1), at(0, 0.68), at(0, 0.32)];
  const cap = p.top - 4 * s.floorM;
  return [
    { ...p, rings: [glass], top: cap, faces: 'PFPFPFPF', raised: false, openTop: true, parapetAt: deck },
    { ...p, from: cap, top: deck, faces: 'PPPP', raised: false },
    { rings: [room], from: deck, top: p.top, raised: false, faces: 'PPPP' },
  ];
}

/** These three skins and their outlines already belong to the kit. Add the
 * photo-specific white returns, raking fascias and planted roof in that same batch. */
export function centreTrim(s: TowerShaft, prisms: ShaftPrism[], emit: (points: Pt[], normal: Pt, colour: number, light?: Pt) => void) {
  const rise = s.part === RISE_PART, reach = s.part === REACH_PART;
  if (!rise && !reach && s.part !== EAST_PART) return;
  const p = prisms[0]!;
  const ring = (rise || reach ? p : prisms[1]!).rings[0]!;
  const white = packColour(s.colours.frame), ink = packColour('#243745'), bronze = packColour('#665b4c');
  const quad = (a: Pt, b: Pt, c: Pt, d: Pt, col: number, light?: Pt) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const len = Math.hypot(x, y, z);
    if (len < 0.0001) return;
    emit([a, b, c, d], [x / len, y / len, z / len], col, light);
  };
  // A section on the actual edge, with a variable-height head at the right end.
  const on = (f: EdgeFrame) => {
    const along = f.dx * f.nz - f.dz * f.nx > 0;
    const at = (u: number, y: number, out: number): Pt => {
      const t = along ? u : f.len - u;
      return [f.ax + f.dx * t + f.nx * out, y, f.az + f.dz * t + f.nz * out];
    };
    return (u: number, v: number, lo: number, hi: number, rear: number, front: number, col: number, slope = 0, light?: Pt) => {
      const a = at(u, lo, front), b = at(v, lo + slope, front), c = at(v, hi + slope, front), d = at(u, hi, front);
      const e = at(u, lo, rear), g = at(v, lo + slope, rear), h = at(v, hi + slope, rear), j = at(u, hi, rear);
      quad(a, b, c, d, col, light);
      if (rear === front) return;
      quad(e, a, d, j, col);
      quad(b, g, h, c, col);
      quad(d, c, h, j, col);
      quad(e, g, b, a, col);
    };
  };
  const edges = edgeFrames(ring);
  if (rise || reach) {
    const depth = s.depthM + 0.08;
    const roof = s.roofM;
    const { fraction, shoulder } = centreRake(ring, roof, rise);
    const rake = roof - shoulder;
    const bayGlass = packColour(reach ? '#496577' : '#425f73');
    for (const f of edges) {
      const beam = on(f);
      if (f.len < 40) {
        const lowEnd = (f.nz < 0) === rise;
        const top = lowEnd ? shoulder : roof;
        beam(0, f.len, top - 0.4, top, 0, depth, white);
        for (let i = 1; i < 3 && !lowEnd; i++) {
          const y = shoulder + i * s.floorM;
          beam(0, f.len, y - 0.18, y + 0.1, 0, depth, white);
        }
        continue;
      }
      // Staggered, unequal glazed bays divide Rise's stripes. Reach has a stronger
      // full-height white frame, with horizontal ties between selected groups.
      const lowFirst = (f.dz > 0) === rise;
      const run = f.len * fraction;
      const limit = (u: number) => shoulder + rake * Math.min(1, (lowFirst ? u : f.len - u) / run);
      const bays = rise ? [0.16, 0.35, 0.46, 0.57, 0.75] : [0.08, 0.26, 0.44, 0.61, 0.8];
      for (const [i, fraction] of bays.entries()) {
        const u = f.len * fraction, width = i % 3 === 1 ? 3.2 : 2.2;
        const breaks = [0, 9 + i % 3, 21 - i % 4, s.floors];
        for (let j = 0; j < 3; j++) {
          const low = p.from + breaks[j]! * s.floorM;
          const a = u + (j % 2 === i % 2 ? width : 0);
          const high = Math.min(limit(a - 0.52), limit(a + width + 0.38), p.from + breaks[j + 1]! * s.floorM);
          beam(a, a + width, low, high, 0, depth, bayGlass);
          beam(a - 0.52, a + 0.12, low, high, 0, depth + 0.16, white);
          for (let y = low + s.floorM; y < high - 0.2; y += s.floorM) {
            beam(a, a + width, y - 0.08, y + 0.08, depth + 0.04, depth + 0.04, ink);
          }
          if (reach || j !== 1) beam(a + width, a + width + 0.38, low, high, 0, depth + 0.1, white);
          if (j) beam(u - 0.52, u + width * 2, low - 0.22, low + 0.12, depth, depth + 0.21, white);
        }
      }
      // End each horizontal return where it meets the inclined fascia.
      for (let i = 0; i < 3; i++) {
        const y = shoulder + i * s.floorM, setback = run * (y - shoulder) / rake;
        beam(lowFirst ? setback : 0, lowFirst ? f.len : f.len - setback, y - 0.2, y, 0, depth, white);
      }
      const mid = lowFirst ? run : f.len - run;
      for (const [a, b] of [[0, mid], [mid, f.len]] as const) {
        beam(a, b, limit(a) - 0.52, limit(a), 0, depth + 0.3, white, limit(b) - limit(a));
      }
    }
    return;
  }
  const { room, deck, at } = eastGarden(ring, s.roofM);
  for (const f of edges) {
    const beam = on(f);
    // Paired pale ledges on the two narrow elevations leave a dark central reveal.
    const short = f.len < 25;
    for (let i = 2; i < s.floors - 3; i++) {
      const y = p.from + s.floorM * i;
      if (short) {
        beam(0, f.len * 0.32, y - 0.18, y + 0.09, 0, 1.56, white);
        beam(f.len * 0.68, f.len, y - 0.18, y + 0.09, 0, 1.56, white);
      } else {
        beam(0, f.len * 0.33, y - 0.18, y + 0.09, 0, 0.88, white);
        beam(f.len * 0.45, f.len, y - 0.18, y + 0.09, 0, 0.88, white);
      }
    }
    beam(0, f.len, deck - 0.66, deck, 0, 0.5, ink);
    beam(0, f.len, deck, deck + 0.37, -0.25, 0, bronze, 0, [0.25, 0.107, 0.038]);
    beam(0, f.len, deck + 0.99, deck + 1.08, -0.17, 0, white);
    const count = Math.round(f.len / 2.4);
    for (let i = 0; i < count; i++) {
      const u = i * f.len / count;
      beam(u, u + 0.068, deck + 0.37, deck + 1, -0.12, 0, ink);
    }
  }
  for (const f of edgeFrames(room)) {
    const beam = on(f);
    beam(0, f.len, s.roofM - 0.88, s.roofM, 0, 0.48, ink);
    beam(0, f.len, s.roofM - 1, s.roofM - 0.88, 0, 0.4, bronze, 0, [0.6, 0.28, 0.095]);
    const count = Math.round(f.len / 2.7);
    for (let i = 0; i < count; i++) {
      const u = i * f.len / count;
      beam(u + 0.14, u + f.len / count - 0.14, deck + 0.7, s.roofM - 1.2, 0, 0.04, ink, 0, [0.23 + i % 3 * 0.07, 0.133, 0.052]);
    }
  }
  // Faceted clusters of different heights leave the middle clear for a future lift and venue.
  const greens = ['#344e23', '#627c30', '#466729', '#7c9139'].map(packColour);
  const foliage = (u: number, v: number, i: number) => {
    const [x, z] = at(u, v);
    const h = 1.5 + (i * 17 % 13) / 9, w = 0.72 + (i * 7 % 11) / 23;
    const points = (y: number, r: number): Ring => Array.from({ length: 4 }, (_, j) => {
      const a = i + j * Math.PI * 0.5 + y * 0.12;
      return [x + Math.cos(a) * r, z + Math.sin(a) * r];
    });
    const level = (y: number, r: number): Pt[] => points(y, r).map(([x, z]) => [x, deck + y, z]);
    const bottom = level(0, w * 0.7), waist = level(h * 0.61, w), top = level(h, w * 0.44);
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4;
      quad(bottom[k]!, bottom[j]!, waist[j]!, waist[k]!, greens[i % 3]!);
      quad(waist[k]!, waist[j]!, top[j]!, top[k]!, greens[(i + j % 2) % 4]!);
    }
    quad(top[3]!, top[2]!, top[1]!, top[0]!, greens[(i + 1) % 4]!);
  };
  for (let j = 0; j < 34; j++) {
    foliage(0.025 + j * 0.0285, 0.06, j);
    foliage(0.025 + j * 0.0285, 0.94, j + 3);
  }
  for (let j = 0; j < 8; j++) foliage(0.98, 0.15 + j / 10, j + 7);
}

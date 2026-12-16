import { edgeFrames } from '@game/shared/miami-towers';

type Point = readonly [x: number, y: number, z: number];
type Quad = (a: Point, b: Point, c: Point, d: Point, normal: Point, balcony: boolean) => void;
type Section = [along: number, height: number, width: number];

/**
 * Curves on one half of each elevation, mirrored about the centre. Along and height are fractions of
 * the surveyed wall and the rise above the podium. Widths and projections are in metres. The bay
 * elevation carries the terrace edges, the flanks have a narrower fork behind the corner columns.
 */
export function musesFrame(ring: readonly (readonly [number, number])[], from: number, roof: number, layer: 'podium' | 'far' | { floors: number }, emit: Quad): void {
  const far = layer === 'far';
  const rise = roof - from;
  for (const wall of edgeFrames(ring)) {
    const { ax, az, len, nx, nz } = wall;
    if (layer === 'podium' && nx < 0.9) continue;
    const bay = Math.abs(nx) > 0.9;
    // Horizontal coordinate grows to the viewer's right, for either winding of the OSM ring.
    const start = wall.dx * nz - wall.dz * nx > 0 ? 0 : len;
    const point = (u: number, y: number, out: number): Point =>
      [ax + (u - start) * nz + nx * out, y, az - (u - start) * nx + nz * out];

    // A bowed outer face and two returns into the glass. The proxy only needs the front strip.
    const section = (u: number, y: number, width: number, depth: number) => {
      // Keep the thinnest strips legible when the whole tower is only forty pixels across.
      const side = far ? Math.max(1.1, width / 2) : width / 2;
      if (far) return [point(u - side, y, depth), point(u + side, y, depth)];
      // At pedestrian height the lobby legs sit on the existing collision face. Flare out above head height.
      if (layer === 'podium') {
        const t = Math.max(0, Math.min(1, (y - 2.2) / 7));
        depth = 0.08 + (depth - 0.08) * t * t * (3 - 2 * t);
      }
      return [
        point(u - side, y, -0.06), point(u - side, y, depth * 0.72),
        point(u - side * 0.72, y, depth * 0.94), point(u, y, depth),
        point(u + side * 0.72, y, depth * 0.94), point(u + side, y, depth * 0.72),
        point(u + side, y, -0.06),
      ];
    };
    const surface = (a: Point, b: Point, c: Point, d: Point, balcony = false) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const size = Math.hypot(x, y, z);
      emit(a, b, c, d, [x / size, y / size, z / size], balcony);
    };
    for (const sign of [-1, 1]) {
      const along = (u: number) => len * (0.5 + sign * (0.5 - u));
      const rib = (a: Section, b: Section, c: Section, d: Section, depth: number) => {
        const steps = far ? 4 : 14;
        let last = section(along(a[0]), from + rise * a[1], a[2], depth);
        for (let i = 1; i <= steps; i++) {
          const t = i / steps, s = 1 - t;
          const at = (k: 0 | 1 | 2) => s ** 3 * a[k] + 3 * s * s * t * b[k] + 3 * s * t * t * c[k] + t ** 3 * d[k];
          const next = section(along(at(0)), from + rise * at(1), at(2), depth);
          for (let j = 1; j < next.length; j++) surface(last[j - 1]!, last[j]!, next[j]!, next[j - 1]!);
          last = next;
        }
      };

      const reach = bay ? 2.05 : 1.1;
      if (layer === 'podium') {
        // The east wall of the podium continues the shaft down to the Biscayne lobby.
        rib([0.19, -from / rise, 3.1], [0.065, -0.056, 2.8], [0.005, -0.024, 3.4], [0.035, 0, 3.5], reach);
        rib([0.47, (5.4 - from) / rise, 2.35], [0.47, -0.072, 2.4], [0.439, -0.02, 2.4], [0.43, 0, 2.65], reach - 0.08);
        continue;
      }
      // Splayed feet, lower twin arches, then a pair of branching piers that meet at the waist.
      const pier: Section = [0.29, 0.21, 2.25];
      const foot: Section = [0.29, 0.08, 2.9];
      const waist: Section = [0.48, 0.445, bay ? 1.72 : 1.6];
      const shoulder: Section = [0.055, 0.735, 1.7];
      rib([0.035, 0, 3.5], [0.14, 0.032, 3.5], [0.29, 0.023, 3.3], foot, reach);
      rib([0.43, 0, 2.65], [0.41, 0.042, 2.4], [0.29, 0.04, 2.7], foot, reach - 0.08);
      rib(foot, [0.29, 0.115, 2.6], [0.29, 0.17, 2.3], pier, reach);
      rib(pier, [0.29, 0.28, 2.2], [0.025, 0.39, 2.1], [0.025, 0.52, 1.7], reach);
      rib(pier, [0.29, 0.28, 1.7], [0.48, 0.39, 1.2], waist, reach - 0.12);
      rib(waist, [0.48, 0.5, 1.64], [0.055, 0.675, 1.55], shoulder, reach - 0.12);
      rib(shoulder, [0.055, 0.81, 1.65], [0.125, 0.955, 1.45], [0.15, 1, 1.35], reach - 0.12);
      rib([0.016, 0, 1.1], [0.011, 0.28, 1.3], [0.01, 0.38, 2.3], [0.025, 0.52, 1.7], 0.91);
      rib([0.025, 0.52, 1.7], [0.025, 0.69, 1.7], [0.013, 0.88, 1.25], [0.013, 1, 1.15], 0.91);
    }

    if (layer === 'podium') continue;
    // A shallow scallop ties the ribs together just below the measured roof.
    const lip = (u: number, top: boolean) => point(u * len, roof - (top ? 0 : 0.85 + 1.35 * Math.sin(Math.PI * u)), bay ? 2.06 : 1.12);
    const spans = far ? 4 : 16;
    for (let k = 0; k < spans; k++) {
      const u = k / spans, v = (k + 1) / spans;
      surface(lip(u, false), lip(v, false), lip(v, true), lip(u, true));
      if (!far) {
        surface(point(u * len, roof, 0), lip(u, true), lip(v, true), point(v * len, roof, 0));
        surface(point(u * len, lip(u, false)[1], 0), point(v * len, lip(v, false)[1], 0), lip(v, false), lip(u, false));
      }
    }

    if (!bay || far) continue;
    const { floors } = layer;
    // Continuous terraces above the fork, paired balconies below. Round the ends back into the glass.
    const ledge = (lo: number, hi: number, y: number) => {
      const left = len * lo, right = len * hi;
      const us = [left, left + 0.45, left + 1.3, right - 1.3, right - 0.45, right];
      const depths = [0.02, 1.08, 1.52, 1.52, 1.08, 0.02];
      for (let i = 1; i < us.length; i++) {
        const a = us[i - 1]!, b = us[i]!;
        const p = (j: number, top: boolean) => point(us[j]!, top ? y : y - 0.29, depths[j]!);
        surface(p(i - 1, false), p(i, false), p(i, true), p(i - 1, true), true);
        surface(point(a, y, 0), p(i - 1, true), p(i, true), point(b, y, 0), true);
        surface(point(a, y - 0.29, 0), point(b, y - 0.29, 0), p(i, false), p(i - 1, false), true);
      }
    };
    for (let i = 1; i <= floors - 3; i++) {
      const h = i / floors, y = from + rise * h;
      const gap = Math.max(0, (0.445 - h) / 0.235);
      if (gap > 0) {
        const end = 0.48 - 0.19 * Math.min(1, gap);
        ledge(0.015, end, y);
        ledge(1 - end, 0.985, y);
      } else {
        const inset = 0.034 + 0.11 * Math.max(0, (h - 0.68) / 0.32);
        ledge(inset, 1 - inset, y);
      }
    }
  }
}

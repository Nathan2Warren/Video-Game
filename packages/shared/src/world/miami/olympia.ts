/** East Flagler, #1477. The office's measured front edge points west and slightly
 * south. Distances run right along it as seen from the street and out towards
 * the kerb. The historic ticket kiosk leaves a passage behind it. */
export const OLYMPIA_OFFICE = 'dt-w467892172';
export const OLYMPIA_MARQUEE = 'dt-w484573208';
export const OLYMPIA_SOFFIT = 3.8;

type Point = [number, number];
const angle = Math.atan2(1.27, 30.05);
const c = Math.cos(angle), s = Math.sin(angle);

function plan(points: Point[]): Point[] {
  return points.map(([u, v]) => [
    Number((-5871.97 - u * c - v * s).toFixed(3)),
    Number((92.96 + u * s - v * c).toFixed(3)),
  ]);
}

/** In blockout order, relative to miamiBaseY. Full street level stays open
 * below the readerboard except where the freestanding booth stands. */
export const OLYMPIA_SOLIDS = [
  { owner: OLYMPIA_MARQUEE, role: 'ticket-booth', bottom: 0, top: 3.1, ring: plan([
    [-1.52, 3.45], [-0.99, 3.98], [0.99, 3.98], [1.52, 3.45],
    [1.52, 2.48], [0.99, 1.95], [-0.99, 1.95], [-1.52, 2.48],
  ]) },
  // A stepped metal cap connects the kiosk to the soffit above it.
  { owner: OLYMPIA_MARQUEE, role: 'kiosk-cap', bottom: 3.1, top: OLYMPIA_SOFFIT,
    ring: plan([[-0.86, 3.38], [0.86, 3.38], [0.86, 2.39], [-0.86, 2.39]]) },
  // The blade's mounting spine keys into the office wall. The lit panel
  // stays on its outer 1.2 m, with the backing plate behind it.
  { owner: OLYMPIA_OFFICE, role: 'blade', bottom: 5.5, top: 11.5,
    ring: plan([[-0.2, 1.55], [0.2, 1.55], [0.2, -0.1], [-0.2, -0.1]]) },
] as const;

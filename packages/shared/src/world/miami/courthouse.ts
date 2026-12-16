/** Historic Courthouse (#1477), the offline plan in packet-local metres.
 * The building's whole-footprint P90 is a tread on the pyramid. The kit's
 * first two part slots still belong to the OSM cross and square respectively.
 * The view and both physics worlds read the same quantised prisms. */
export const COURTHOUSE_ID = 'dt-w294683600';
export const COURTHOUSE_CROSS = 'pt-w1105389931';
export const COURTHOUSE_SHAFT = 'pt-w467888602';
export const COURTHOUSE_PODIUM = 14.7;
export const COURTHOUSE_PEAK = 102.4;

type Point = [number, number];

export function courthousePlan(base: Point[], cross: Point[], shaft: Point[]) {
  const prisms: { role: string; bottom: number; top: number; ring: Point[] }[] = [];
  const add = (role: string, bottom: number, top: number, ring: Point[]) => prisms.push({ role, bottom, top, ring });
  add('podium', 0, COURTHOUSE_PODIUM, base);
  add('cross', COURTHOUSE_PODIUM, 29.3, cross);
  add('shaft', 29.3, 68.7, shaft);

  // Keep the slight turn of the surveyed shaft. Clip its four corners above
  // the twelfth window row. The upper cornices take the parapet out again.
  const [nw, sw] = shaft;
  const dx = sw![0] - nw![0], dz = sw![1] - nw![1];
  const len = Math.hypot(dx, dz);
  const x = shaft.reduce((s, p) => s + p[0], 0) / 4;
  const z = shaft.reduce((s, p) => s + p[1], 0) / 4;
  function tier(role: string, y: number, r: number, cut: number) {
    const p = (u: number, v: number): Point => [
      x + (u * dz + v * dx) / len, z + (v * dz - u * dx) / len,
    ];
    const a = r - cut;
    const s = r * 1.06;
    const b = s - cut;
    const ring = cut > 0 ? [p(-a, -s), p(-r, -b), p(-r, b), p(-a, s), p(a, s), p(r, b), p(r, -b), p(a, -s)]
      : [p(-r, -s), p(-r, s), p(r, s), p(r, -s)];
    add(role, prisms.at(-1)!.top, y, ring);
  }
  tier('lantern', 79.6, 11.2, 3.4);
  tier('shoulder', 81.1, 11.6, 3.5);
  tier('attic', 86.8, 10.5, 3.4);
  tier('parapet', 87.5, 10.9, 3.4);
  // The three OSM polygons pick up different intermediate treads of the
  // same pyramid in the NOAA returns. Preserve each height at that level.
  const levels = [88.5, 89.45, 90.45, 91.45, 92.44, 93.4, 94.29, 95.2, 96.0, 96.67, 97.6, 98.5, 99.4, 100.2];
  levels.forEach((h, i) => tier('tread', h, 10.2 - i * 0.68, Math.max(0, 2.9 - i * 0.29)));
  tier('cupola', 101.6, 1.1, 0.44);
  tier('cap', COURTHOUSE_PEAK, 0.58, 0.26);

  // South portico. The first step starts at the local grade, and the
  // outer cheek walls carry the historic lamps, clear of the walking line.
  const [ax, az] = base[2]!, [bx, bz] = base[3]!;
  const l = Math.hypot(bx - ax, bz - az);
  const point = (s: number, t: number): Point => [
    (ax + bx) / 2 + ((bx - ax) * s - (bz - az) * t) / l,
    (az + bz) / 2 + ((bz - az) * s + (bx - ax) * t) / l,
  ];
  const strip = (u: number, v: number, a: number, b: number) => [point(u, a), point(u, b), point(v, b), point(v, a)];
  add('landing', 0, 2, strip(-12.2, 12.2, -0.1, 1.65));
  for (let k = 0; k < 9; k++) {
    const offset = 1.65 + k * 0.4;
    add('stair', 0, 1.8 - k * 0.2, strip(-12.2, 12.2, offset, offset + 0.4));
  }
  for (const s of [-12.7, 12.7]) add('cheek', 0, 2.6, strip(s - 0.5, s + 0.5, 0, 5.25));
  return prisms;
}

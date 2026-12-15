import type { BayfrontBuilder, Point3 } from '@game/shared/miami-bayfront';

const shell = 0xeee8d9, trim = 0x8b9b9c;

/** A terracotta grille in front of the theatre pylon. The eight inner edges
 * of every cell return to a separate luminous backing, keeping the openings
 * legible in profile. This is high relief over the shared solid pylon. */
export function theatreScreen(b: BayfrontBuilder): void {
  const { ring, base } = b.building('sb-w120105957');
  // Use the projecting, south-facing entrance bay. The blockout is quantised
  // and may start the outline at a different vertex from the facade record.
  const i = ring.findIndex(([x, z], k) => {
    const [u, v] = ring[(k + 1) % ring.length]!;
    return (z + v) * 0.5 > -1778 && Math.abs(u - x) > 12;
  });
  if (i < 0) throw new Error('Missing Lincoln Theatre entrance');
  const a = ring[i]!, c = ring[(i + 1) % ring.length]!;
  const yaw = Math.atan2(c[1] - a[1], c[0] - a[0]);
  const sign = a[0] < c[0] ? 1 : -1;
  const dx = Math.cos(yaw) * sign, dz = Math.sin(yaw) * sign;
  const at = (u: number, h: number, depth: number): Point3 => [
    (a[0] + c[0]) * 0.5 + u * dx - depth * dz, base + h,
    (a[1] + c[1]) * 0.5 + u * dz + depth * dx,
  ];
  const face = (u0: number, u1: number, bottom: number, top: number, depth: number, col: number) =>
    b.quad(at(u0, bottom, depth), at(u1, bottom, depth), at(u1, top, depth), at(u0, top, depth), col, false);

  const cols = 9, rows = 16, pitch = 0.8, rise = 1.09;
  const width = cols * pitch / 2, low = 6.48, high = low + rows * rise;
  face(-width - 0.1, width + 0.1, low - 0.1, high + 0.1, 0.17, trim);
  b.glow = 2.1;
  face(-width, width, low, high, 0.19, 0xa9855a);
  b.glow = 0;
  const corners = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]] as const;
  for (let j = 0; j < rows; j++) {
    for (let k = 0; k < cols; k++) {
      const u = (k + 0.5) * pitch - width, h = low + (j + 0.5) * rise;
      const depth = 0.355 + 0.035 * (k % 2);
      const loop = (v: number, inner: boolean) => corners.map(([x, y], n) => {
        const r = !inner ? 1 : n % 2 ? 0.82 : (j + k) % 2 ? 0.38 : 0.24;
        return at(u + x * pitch * r / 2, h + y * rise * r / 2, v);
      });
      const outside = loop(depth, false), rim = loop(depth, true), back = loop(0.2, true);
      for (let n = 0; n < 8; ++n) {
        const next = (n + 1) % 8;
        b.quad(outside[n]!, outside[next]!, rim[next]!, rim[n]!, shell, false);
        b.quad(rim[n]!, rim[next]!, back[next]!, back[n]!, trim, false);
      }
    }
  }
  // Full-height ribs also close the returns between alternating module depths.
  for (let k = 0; k <= cols; k++) {
    const u = -width + k * pitch;
    b.box(...at(u, (low + high) / 2, 0.295), 0.07, high - low, 0.25, yaw, shell, false);
  }
  for (const y of [low, high]) b.box(...at(0, y, 0.3), 2 * width + 0.12, 0.085, 0.26, yaw, trim, false);
  b.site();
}

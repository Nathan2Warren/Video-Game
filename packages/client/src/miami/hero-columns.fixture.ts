/** Triangles bucketed on a 1 m grid in x/z, for vertical rays. */
export class Columns {
  private readonly cells = new Map<number, number[]>();
  constructor(
    private readonly pos: Float32Array,
    private readonly tris: ArrayLike<number>,
    private readonly ox = 0,
    private readonly oz = 0,
  ) {
    for (let t = 0; t < tris.length; t += 3) {
      const xs = [0, 1, 2].map((k) => pos[tris[t + k]! * 3]! + ox);
      const zs = [0, 1, 2].map((k) => pos[tris[t + k]! * 3 + 2]! + oz);
      for (let cx = Math.floor(Math.min(...xs)); cx <= Math.floor(Math.max(...xs)); cx++)
        for (let cz = Math.floor(Math.min(...zs)); cz <= Math.floor(Math.max(...zs)); cz++) {
          const k = cx * 100003 + cz;
          (this.cells.get(k) ?? this.cells.set(k, []).get(k)!).push(t);
        }
    }
  }

  /** The first surface a ray straight down from (x, from, z) meets, or 0 (the ground) if none. */
  top(x: number, z: number, from: number): number {
    let best = 0;
    for (const t of this.cells.get(Math.floor(x) * 100003 + Math.floor(z)) ?? []) {
      const p = [0, 1, 2].map((k) => {
        const i = this.tris[t + k]! * 3;
        return [this.pos[i]! + this.ox, this.pos[i + 1]!, this.pos[i + 2]! + this.oz] as const;
      });
      const [a, b, c] = p as [readonly [number, number, number], readonly [number, number, number], readonly [number, number, number]];
      const d = (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(d) < 1e-9) continue;
      const u = ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / d;
      const v = ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / d;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      const y = a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
      if (y <= from + 1e-6 && y > best) best = y;
    }
    return best;
  }
}

/** Distance from (x, z) to segment a-b. */
export function segDist(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [dx, dz] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

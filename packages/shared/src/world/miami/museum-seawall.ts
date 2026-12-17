import { miamiToLocal, navd88ToGameY } from './frame';

/**
 * Museum Park (#1475). The nine estimated runs of c261455-1-1#0-est.13…21
 * from assets/miami/waterfront.json (#1341), in packet metres, north to south
 * then west. Match the actual polyline (including recessed plazas), not
 * the bounding box. Loaded with the coast, outside the startup bundle.
 */
const runs = [
  { crest: 1.56, points: [[-5380.84, -1323.83], [-5377.1, -1269.49], [-5375.98, -1269.58], [-5372.78, -1229.91]] },
  { crest: 1.6, points: [[-5372.78, -1229.91], [-5367.95, -1169.95], [-5394.88, -1155.42], [-5394.76, -1150.77]] },
  { crest: 1.72, points: [[-5394.76, -1150.77], [-5393.93, -1119.13], [-5364.59, -1105.47], [-5363.09, -1074.12]] },
  { crest: 1.39, points: [[-5363.09, -1074.12], [-5361.18, -1034.17], [-5389.72, -1019.44], [-5388.9, -996.17]] },
  { crest: 1.74, points: [[-5388.9, -996.17], [-5388.69, -990.31], [-5360.09, -976.67], [-5358.52, -918.84]] },
  { crest: 1.46, points: [[-5358.52, -918.84], [-5358.28, -909.9], [-5364.19, -901.8], [-5440.55, -898.61]] },
  { crest: 1.39, points: [[-5440.55, -898.61], [-5535.87, -894.64]] },
  { crest: 1.46, points: [[-5535.87, -894.64], [-5631.18, -890.66]] },
  { crest: 1.38, points: [[-5631.18, -890.66], [-5720.66, -886.93], [-5720.42, -881.09]] },
] as const;

const breaks = [...runs.map(r => r.points[0]), runs.at(-1)!.points.at(-1)!];

/** Project the source breaks onto the decimetre coast before offsetting the
 * wall. Several breaks lie inside a single long edge. Both builders use the
 * same fractions, in the edge's own order. */
export function museumWallCuts(ax: number, az: number, bx: number, bz: number): number[] {
  const a = miamiToLocal(ax, az);
  const dx = bx - ax, dz = bz - az;
  const cuts: number[] = [];
  if (Math.max(a.x, a.x + dx) < -5721 || Math.min(a.x, a.x + dx) > -5357 ||
      Math.max(a.z, a.z + dz) < -1324 || Math.min(a.z, a.z + dz) > -881) return cuts;
  for (const [x, z] of breaks) {
    const u = x - a.x, v = z - a.z;
    const t = (u * dx + v * dz) / (dx * dx + dz * dz);
    if (t > 0 && t < 1 && Math.hypot(u - t * dx, v - t * dz) < 0.1) cuts.push(t);
  }
  return cuts.sort((a, b) => a - b);
}

/** A run is level between cuts. Use the midpoint so both the original
 * perimeter and the collider half a wall thickness out hit the same run.
 * The east face advances south, then the south face runs west. */
export function museumWallCrest(cx: number, cz: number): number | undefined {
  const { x, z } = miamiToLocal(cx, cz);
  if (x < -5721 || x > -5357 || z < -1324 || z > -881) return;
  // Allow for the 0.25 m wall offset and decimetre coast rounding.
  for (const { points, crest } of runs) {
    for (let i = 1; i < points.length; i++) {
      const [ax, az] = points[i - 1]!, [bx, bz] = points[i]!;
      const dx = bx - ax, dz = bz - az;
      const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
      if (t >= 0 && t <= 1 && Math.hypot(x - ax - t * dx, z - az - t * dz) < 0.4) return navd88ToGameY(crest);
    }
  }
}

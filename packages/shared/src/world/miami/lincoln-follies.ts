import { SIGNAL_POLE } from '../../props';
import { BayfrontBuilder, type Plan } from './bayfront-shapes';
import type { LincolnMall } from './lincoln-road';

/** Only the two Lincoln approaches. Both poles and the full mast arms are
 * inside the west kerb of Collins. Centres estimated from the lane pair. */
export const LINCOLN_SIGNALS = [
  { x: 5.2, z: -1783.64, yaw: -Math.PI / 2 + 0.031 },
  { x: 175.2, z: -1773.47, yaw: Math.PI / 2 + 0.03 },
] as const;

export function signalSolids(b: BayfrontBuilder): void {
  for (const { x, z, yaw } of LINCOLN_SIGNALS) {
    const y = b.ground(x, z);
    const { height, radius, arm, armY } = SIGNAL_POLE;
    b.box(x, y + height / 2, z, radius * 2, height, radius * 2, -yaw, 0);
    b.box(x + Math.cos(yaw) * arm / 2, y + armY, z - Math.sin(yaw) * arm / 2, arm, 0.18, 0.18, -yaw, 0);
  }
}

/** Two original thin concrete plates. Narrow bays have a swept oval rim,
 * the wide ones pinch towards the middle. The slab and columns are shared
 * by Rapier and the view, including the overhang. */
export function folly(b: BayfrontBuilder, s: LincolnMall['shades'][number]): void {
  const { x, z, w, d, yaw } = s;
  const c = Math.cos(yaw), t = Math.sin(yaw);
  const at = (u: number, v: number): Plan => [x + u * c + v * t, z - u * t + v * c];
  const fan = w > 5;
  const rim = (scale: number): Plan[] => Array.from({ length: 32 }, (_, i) => {
    const a = i * Math.PI / 16, r = Math.cos(a), q = Math.sin(a);
    const u = Math.sign(r) * Math.pow(Math.abs(r), 0.69);
    const v = Math.sign(q) * Math.pow(Math.abs(q), 0.71);
    return at(u * w * scale / 2, v * d * scale / 2 * (fan ? 0.71 + 0.28 * u * u : 0.85 + 0.15 * u));
  });
  const plate = rim(1);
  const top = Math.max(...plate.map(p => b.ground(...p))) + (fan ? 3.92 : 3.48);
  b.slab(plate, top - 0.215, top, 0xf3ead1);
  const inlay = fan ? 0x60a49c : 0xe6a568;
  for (const end of [-1, 1]) {
    const [px, pz] = at(w * 0.36 * end, 0);
    const base = b.ground(px, pz);
    const stem = Array.from({ length: 10 }, (_, i): Plan => [px + 0.15 * Math.cos(i * Math.PI / 5), pz + 0.15 * Math.sin(i * Math.PI / 5)]);
    b.slab(stem, base - 0.06, top - 0.21, 0xf1e6ce);
    if (!b.visual) continue;
    b.box(px, top - 0.27, pz, 0.43, 0.13, 0.43, -yaw, inlay, false);
    b.box(px, base + 0.17, pz, 0.34, 0.34, 0.34, -yaw, 0x7f8a81, false);
  }
  if (!b.visual) return;
  const strip = rim(0.91);
  for (let i = 0; i < plate.length; i++) {
    const n = (i + 1) % plate.length;
    b.beam(plate[i]!, plate[n]!, top - 0.096, 0.045, 0.044, inlay, false);
    b.glow = 1.9;
    b.beam(strip[i]!, strip[n]!, top - 0.24, 0.043, 0.093, 0xffd69c, false);
    b.glow = 0;
  }
}

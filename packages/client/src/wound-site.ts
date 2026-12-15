import type { Vector3 } from 'three/webgpu';
import type { QualityTier } from './quality';

export interface Site {
  part: string;
  /** Bone-local position and surface direction in the undeformed frame. */
  point: Vector3;
  normal: Vector3;
  up: Vector3;
  stage: number;
  spread: number;
  stain: number;
  detailed: boolean;
}

export function advance(site: Site, large: boolean): void {
  site.stage = Math.min(3, Math.max(large ? 2 : 1, site.stage + 1));
  if (site.stain === 0) site.spread = 0;
  site.stain = 1;
}

export function soak(site: Site, dt: number, immersed: boolean): void {
  if (dt <= 0) return;
  if (immersed) site.stain = site.stain <= dt / 5 + 1e-8 ? 0 : site.stain - dt / 5;
  else if (site.stain > 0) site.spread = Math.min(1, site.spread + dt / 8);
}

interface Mark {
  key: string;
  id: number;
  age: number;
  site?: Site;
}

export function nearestSite<T extends Mark>(marks: readonly T[], key: string, hit: Site, scale: number): T | undefined {
  let best: T | undefined;
  let distance = 0.06 ** 2;
  for (const mark of marks) {
    const s = mark.site;
    if (mark.key !== key || !s || s.part !== hit.part || s.normal.dot(hit.normal) <= 0.6) continue;
    const d = s.point.distanceToSquared(hit.point) * scale * scale;
    if (d > distance || (d === distance && best && mark.id > best.id)) continue;
    distance = d;
    best = mark;
  }
  return best;
}

const limits = {
  low: { bodies: 0, enter: 0, leave: 0 },
  medium: { bodies: 3, enter: 7, leave: 9 },
  high: { bodies: 6, enter: 10, leave: 13 },
};

export function selectDetail(tier: QualityTier, candidates: (Mark & { distance: number })[]): Set<number> {
  const { bodies, enter, leave } = limits[tier];
  const selected = new Set<number>();
  if (!bodies) return selected;
  const counts = new Map<string, number>();
  const eligible = candidates.filter((m) => m.site && m.distance <= (m.site.detailed ? leave : enter));
  eligible.sort((a, b) => a.distance - b.distance || a.age - b.age || a.id - b.id);
  for (const m of eligible) {
    const n = counts.get(m.key) ?? 0;
    if (n >= 2 || (!n && counts.size >= bodies)) continue;
    counts.set(m.key, n + 1);
    selected.add(m.id);
  }
  return selected;
}

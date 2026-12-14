import type { Matrix4 } from 'three/webgpu';

/** Only surfaces with a stable local frame can own marks. The fixed world's local frame is world space. */
export interface DamageReceiver {
  owner: string;
  generation: number;
  material: 'asphalt' | 'concrete' | 'metal' | 'glass' | 'sand' | 'wood';
  localToWorld: Matrix4 | null;
  wet?: boolean;
}

export interface SurfaceStamp {
  id: number;
  receiver: DamageReceiver;
  created: number;
}

/** The layers own their stamps. No second list of contacts can outlive a recycled layer slot. */
export class FixedSurface {
  private next = 0;
  private surface: DamageReceiver = { owner: 'world', generation: 0, material: 'concrete', localToWorld: null };
  time = 0;

  stamp(): SurfaceStamp {
    return { id: ++this.next, receiver: this.surface, created: this.time };
  }

  owns(stamp: SurfaceStamp): boolean {
    return stamp.receiver === this.surface;
  }

  reset(): void {
    this.surface = { ...this.surface, generation: this.surface.generation + 1 };
    this.time = 0;
  }
}

/** A spent source survives pool eviction. Only a new settling episode after movement can deposit again. */
export class PoolSources {
  private spent = new Map<string, { x: number; y: number; z: number; settled: boolean }>();

  get count(): number { return this.spent.size; }

  eligible(point: { key: string; x: number; y: number; z: number }): boolean {
    const p = this.spent.get(point.key);
    if (!p) return true;
    if (!p.settled && Math.hypot(point.x - p.x, point.y - p.y, point.z - p.z) >= 0.5) return true;
    p.settled = true;
    return false;
  }

  deposit({ key, x, y, z }: { key: string; x: number; y: number; z: number }): void {
    this.spent.set(key, { x, y, z, settled: true });
  }

  finish(still: ReadonlySet<string>): void {
    for (const [key, p] of this.spent) if (!still.has(key)) p.settled = false;
  }

  retire(source: string): void {
    this.spent.delete(source);
    for (const key of this.spent.keys()) if (key.startsWith(source + '^') || key.startsWith(source + '~')) this.spent.delete(key);
  }

  clear(): void { this.spent.clear(); }
}

/** World-space bounds from the owning chunk. Retire affected anchors without a burst of extra raycasts. */
export interface SupportBounds {
  x: number; y: number; z: number;
  hx: number; hy: number; hz: number;
  yaw?: number;
}

export function containsAnchor(box: SupportBounds, point: { x: number; y: number; z: number }): boolean {
  const dx = point.x - box.x;
  const dz = point.z - box.z;
  const c = box.yaw ? Math.cos(box.yaw) : 1;
  const s = box.yaw ? Math.sin(box.yaw) : 0;
  // Cover the renderer's lift above the receiver, including road markings.
  return Math.abs(point.y - box.y) <= box.hy + 0.05 &&
    Math.abs(dx * c - dz * s) <= box.hx + 0.05 && Math.abs(dx * s + dz * c) <= box.hz + 0.05;
}

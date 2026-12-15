import * as THREE from 'three/webgpu';
import { beachGround, insideLand, overBridge, toLocal, type Bridge, type Land, type Road } from '@game/shared';
import type { DamageReceiver, SupportBounds } from './damage-receiver';

export type FixedLookup = (p: THREE.Vector3) => DamageReceiver | null;
interface Panel extends DamageReceiver {
  localToWorld: THREE.Matrix4;
  inverse: THREE.Matrix4;
  width: number;
  height: number;
  seen: boolean;
}

export function groundTags(lands: readonly Land[], roads: readonly Road[], water: (x: number, y: number, z: number) => boolean): FixedLookup {
  const ground = (material: DamageReceiver['material'], owner: string = material): DamageReceiver =>
    ({ owner, material, generation: 0, localToWorld: null });
  const concrete = ground('concrete');
  const asphalt = ground('asphalt');
  const sand = ground('sand');
  const patches = lands.filter(l => l.kind === 'sand' || l.kind === 'bridge' || l.piled)
    .map(l => ({ land: l, receiver: ground(l.piled ? 'wood' : l.kind === 'sand' ? 'sand' : 'asphalt', l.name) }));
  return p => {
    if (water(p.x, p.y, p.z)) return null;
    if (p.y < -0.06) {
      const slope = beachGround(lands, p.x, p.z);
      return slope !== undefined && Math.abs(slope - p.y) < 0.06 ? sand : concrete;
    }
    if (p.y > 0.06) return concrete;
    for (const { land, receiver } of patches) if (insideLand(land, p.x, p.z)) return receiver;
    for (const road of roads) {
      const ns = road.axis === 'ns';
      const along = ns ? p.z : p.x;
      if (along >= road.from && along <= road.to && Math.abs((ns ? p.x : p.z) - road.at) < road.width / 2) return asphalt;
    }
    return concrete;
  };
}

/** A drawbridge loses its fixed frame as soon as the leaves start to move. Retire only
 * their deck bounds. Neither moving steel nor water under the opening is a fixed floor. */
export class BridgeSupports {
  private previous: number[] = [];
  constructor(private decks: readonly Bridge[], private angles: readonly number[]) {}

  moving(x: number, z: number) {
    return this.decks.some((b, i) => {
      if (!this.angles[i] || !overBridge(b, x, z)) return false;
      const along = toLocal(b, x, z)[1];
      return along >= b.openNorth && along <= b.openSouth;
    });
  }

  changes(): SupportBounds[] {
    const changed: SupportBounds[] = [];
    this.decks.forEach((b, i) => {
      const angle = this.angles[i] ?? 0;
      if (angle && !this.previous[i]) {
        const mid = (b.openNorth + b.openSouth) / 2;
        const half = (b.openSouth - b.openNorth) / 2;
        const ew = b.axis === 'ew';
        changed.push({ x: ew ? -mid : b.x, z: ew ? b.x : mid, y: 8, hy: 8,
          hx: ew ? half : b.width / 2, hz: ew ? b.width / 2 : half });
      }
      this.previous[i] = angle;
    });
    return changed;
  }
}

/** Register only the current view's stable, intact faces. Local +Z points out of the panel. */
export class Panels {
  private active = new Map<string, Panel>();
  private serial = 0;
  private ray = new THREE.Ray();
  private plane = new THREE.Plane(new THREE.Vector3(0, 0, 1));
  private point = new THREE.Vector3();

  register(owner: string, material: 'metal' | 'wood' | 'glass', frame: THREE.Matrix4, width: number, height: number) {
    let panel = this.active.get(owner);
    if (!panel || panel.material !== material) {
      panel = { owner, material, generation: ++this.serial, localToWorld: new THREE.Matrix4(), inverse: new THREE.Matrix4(),
        width, height, seen: true };
      this.active.set(owner, panel);
    }
    panel.seen = true;
    panel.width = width;
    panel.height = height;
    panel.localToWorld.copy(frame);
    panel.inverse.copy(frame).invert();
    return panel;
  }

  sweep() {
    for (const [id, panel] of this.active) {
      if (!panel.seen) this.active.delete(id);
      panel.seen = false;
    }
  }

  remove(owner: string) { this.active.delete(owner); }
  get size() { return this.active.size; }
  clear() { this.active.clear(); }
  owns(r: DamageReceiver) { return !r.localToWorld || this.active.get(r.owner) === r; }

  trace(at: THREE.Vector3, dir: THREE.Vector3, max: number, margin: number) {
    let nearest;
    for (const panel of this.active.values()) {
      this.ray.set(at, dir).applyMatrix4(panel.inverse);
      if (this.ray.direction.z >= 0 || !this.ray.intersectPlane(this.plane, this.point)) continue;
      const t = this.ray.origin.distanceTo(this.point);
      if (t >= max || Math.abs(this.point.x) > panel.width / 2 || Math.abs(this.point.y) > panel.height / 2) continue;
      max = t;
      const fits = Math.abs(this.point.x) + margin <= panel.width / 2 && Math.abs(this.point.y) + margin <= panel.height / 2;
      nearest = { panel, point: this.point.clone(), fits, t };
    }
    return nearest;
  }
}

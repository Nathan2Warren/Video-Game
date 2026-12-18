import { Vector3, WebGPUCoordinateSystem, type Camera } from 'three/webgpu';
import { HitZone, ZOMBIE_BRUTE_LOOK, ZOMBIE_BRUTE_SCALE, ZOMBIE_LOOK, type PedSnapshot, type PhysicsWorld, type ShotEvent, type SwingEvent } from '@game/shared';
import { zonePart } from './dismember';
import type { PedestrianView } from './pedestrians-view';

const LIFETIME_MS = 280;
const LIMIT = 6;

// Leave the centre open for the regular crosshair hit flash. A second pair of fins also
// distinguishes a critical hit when its colour is hard to see.
const CSS = `
.zb-hit{position:fixed;top:0;left:0;z-index:4;pointer-events:none;width:46px;height:18px;margin:-9px 0 0 -23px;color:#fffbea;filter:drop-shadow(0 1px 1px #120600) drop-shadow(0 0 1px #120600)}
.zb-hit::before,.zb-hit::after{content:"";position:absolute;top:0;left:0;width:8px;height:100%;background:currentColor;clip-path:path("M0 0L8 7V11L0 18V13L4.5 9L0 5Z")}
.zb-hit::after{left:auto;right:0;transform:scaleX(-1)}
.zb-hit.head{color:#ff6145;width:60px;margin-left:-30px}
.zb-hit.head::before,.zb-hit.head::after{width:15px;clip-path:path("M0 0L7 7V11L0 18V13L4 9L0 5ZM8 0L15 7V11L8 18V13L12 9L8 5Z")}
`;

interface Mark {
  node: HTMLElement;
  id: number;
  at: number;
  head: boolean;
  part: string;
  height: number;
}

/** Server-confirmed impacts only. Reuse one short flash per target, independent of gore settings. */
export class ZombieHits {
  private readonly pool: Mark[] = [];
  private readonly style = document.createElement('style');
  private readonly point = new Vector3();
  private readonly direction = new Vector3();

  constructor(private readonly people: Pick<PedestrianView, 'infectedImpact'>) {
    this.style.textContent = CSS;
    document.head.append(this.style);
  }

  record(event: ShotEvent | SwingEvent, local: number, peds: readonly PedSnapshot[], now: number): void {
    const shot = 'shooter' in event;
    if (!event.target || (shot ? event.shooter !== local : event.attacker !== local || event.kind !== 'person')) return;
    const ped = peds.find((p) => p.id === event.target);
    if (!ped || ped.look < ZOMBIE_LOOK) return;

    let mark = this.pool.find((m) => m.id === ped.id);
    // A shell may land several pellets on one body in one snapshot. Keep the critical one.
    if (mark?.at === now && mark.head) return;
    mark ??= this.pool.find((m) => !m.id);
    if (!mark && this.pool.length === LIMIT) mark = this.pool.reduce((a, b) => a.at <= b.at ? a : b);
    if (!mark) {
      const node = document.createElement('i');
      node.hidden = true;
      node.setAttribute('aria-hidden', 'true');
      document.body.append(node);
      mark = { node, id: 0, at: 0, head: false, part: '', height: 0 };
      this.pool.push(mark);
    }
    mark.id = ped.id;
    mark.at = now;
    mark.head = shot ? event.head : event.sever === HitZone.Head;
    const size = ped.look === ZOMBIE_BRUTE_LOOK ? ZOMBIE_BRUTE_SCALE : 1;
    mark.height = shot ? Math.max(0.08, Math.min(2 * size, event.to[1] - ped.y)) : (ped.crawl ? 0.35 : 1.2) * size;
    const torso = !ped.crawl && mark.height < 1.16 * size ? 'abdomen' : 'chest';
    mark.part = mark.head ? 'head' : zonePart((shot ? event.zone : event.sever) ?? HitZone.Torso) ?? torso;
    mark.node.className = mark.head ? 'zb-hit head' : 'zb-hit';
  }

  /** Draw after the pedestrians are posed. Discard hidden hits so they cannot reappear through cover. */
  frame(now: number, enabled: boolean, camera: Camera, physics: Pick<PhysicsWorld, 'raycast'>): void {
    for (const mark of this.pool) {
      if (!mark.id) continue;
      const t = (now - mark.at) / LIFETIME_MS;
      if (!enabled || t >= 1 || !this.project(mark, camera, physics)) {
        mark.id = 0;
        mark.node.hidden = true;
        continue;
      }
      const x = Math.round((1 + this.point.x) * innerWidth * 0.5);
      const y = Math.round((1 - this.point.y) * innerHeight * 0.5);
      const scale = 1 + 0.22 * Math.max(0, 1 - 4 * t) + 0.12 * t * t;
      mark.node.style.transform = `translate(${x}px,${y}px) scale(${scale})`;
      mark.node.style.opacity = String(Math.min(1, (1 - t) * 1.7));
      mark.node.hidden = false;
    }
  }

  private project(mark: Mark, camera: Camera, physics: Pick<PhysicsWorld, 'raycast'>): boolean {
    if (!this.people.infectedImpact(mark.id, mark.part, mark.height, this.point)) return false;
    const eye = camera.position;
    const dir = this.direction.subVectors(this.point, eye);
    const p = this.point.project(camera);
    const near = camera.coordinateSystem === WebGPUCoordinateSystem ? 0 : -1;
    if (!(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z >= near && p.z < 1)) return false;
    const d = dir.length();
    return d > 0.05 && !physics.raycast(eye.x, eye.y, eye.z, dir.x / d, dir.y / d, dir.z / d, d);
  }

  dispose(): void {
    for (const { node } of this.pool) node.remove();
    this.pool.length = 0;
    this.style.remove();
  }
}

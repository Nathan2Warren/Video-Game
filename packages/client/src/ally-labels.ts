import { Vector3, type Camera, type Object3D } from 'three/webgpu';
import { bodyHeight, type PhysicsWorld, type PlayerSnapshot, type RosterRow } from '@game/shared';

const RANGE = 35;
const CSS = `
.ally-labels{position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2}
.ally-labels span{position:absolute;top:0;left:0;white-space:nowrap;color:#acffec;background:#08201ee6;border:1px solid #7afce578;border-radius:14px;padding:3px 9px;font:700 13px/1.2 system-ui,sans-serif;box-shadow:0 1px 4px #0005}
`;

/** Both players must still be in the same survival run. The roster contains connected players only. */
export function allyNames(rows: readonly RosterRow[], local: number): Map<number, string> {
  const names = new Map<number, string>();
  if (rows.some((p) => p.id === local && p.survivor)) {
    for (const p of rows) if (p.id !== local && p.survivor) names.set(p.id, p.name || `Player ${p.id}`);
  }
  return names;
}

type Peer = Pick<PlayerSnapshot, 'health' | 'down' | 'stance' | 'vehicle'>;

/** Output is in normalized device coordinates. Reject off-screen and distant tags before casting
 * to the character's upper body, so the label above their head never peeks over a wall. */
export function projectAlly(out: Vector3, peer: Peer, body: Pick<Object3D, 'position' | 'visible'>, camera: Camera, physics: Pick<PhysicsWorld, 'raycast'>): boolean {
  if (!body.visible || peer.health <= 0 || peer.down || peer.vehicle) return false;
  const at = body.position;
  const eye = camera.position;
  if (at.distanceToSquared(eye) > RANGE * RANGE) return false;
  const h = bodyHeight(peer);
  out.set(at.x, at.y + h + 0.18, at.z).project(camera);
  if (!(Math.abs(out.x) < 1 && Math.abs(out.y) < 1 && Math.abs(out.z) < 1)) return false;
  const dx = at.x - eye.x, dy = at.y + h * 0.8 - eye.y, dz = at.z - eye.z;
  const distance = Math.hypot(dx, dy, dz);
  return distance > 0.1 && !physics.raycast(eye.x, eye.y, eye.z, dx / distance, dy / distance, dz / distance, distance);
}

/** DOM only. Reuse the standings event and the interpolated avatars, including their interior visibility. */
export class AllyLabels {
  private readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly point = new Vector3();
  private readonly labels = new Map<number, HTMLElement>();
  private names = new Map<number, string>();

  constructor() {
    this.style.textContent = CSS;
    this.root.className = 'ally-labels';
    this.root.hidden = true;
    document.head.append(this.style);
    document.body.append(this.root);
  }

  roster(rows: readonly RosterRow[], local: number): void {
    this.names = allyNames(rows, local);
    for (const [id, label] of this.labels) if (!this.names.has(id)) {
      label.remove();
      this.labels.delete(id);
    }
  }

  show(enabled: boolean, peers: readonly PlayerSnapshot[], avatars: ReadonlyMap<number, Object3D>, camera: Camera, physics: PhysicsWorld): void {
    if (!enabled || !this.names.size) {
      if (!this.root.hidden) this.root.hidden = true;
      return;
    }
    if (this.root.hidden) this.root.hidden = false;
    for (const [id, name] of this.names) {
      const peer = peers.find((p) => p.id === id);
      const body = avatars.get(id);
      const visible = !!(peer && body && projectAlly(this.point, peer, body, camera, physics));
      let label = this.labels.get(id);
      if (!visible && !label) continue;
      if (!label) {
        label = document.createElement('span');
        this.labels.set(id, label);
        this.root.append(label);
      }
      if (label.hidden === visible) label.hidden = !visible;
      if (!visible) continue;
      if (label.textContent !== name) label.textContent = name;
      const x = Math.round((this.point.x + 1) * innerWidth / 2);
      const y = Math.round((1 - this.point.y) * innerHeight / 2);
      label.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
    }
  }

  dispose(): void {
    this.labels.clear();
    this.names.clear();
    this.style.remove();
    this.root.remove();
  }
}

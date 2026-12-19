import type { PerspectiveCamera } from 'three/webgpu';
import { isDead, utilityPowered, type FieldGear, type SimPlayer, type ZombieStateMessage } from '@game/shared';

export function canWatch(s: ZombieStateMessage, g: FieldGear, player?: SimPlayer): boolean {
  return !!player && !isDead(player) && !player.down && !player.vehicle && !player.ride && s.joined &&
    !s.crossing && (s.phase === 'wave' || s.phase === 'breather') && g.kind === 'camera' && !g.packed &&
    Math.hypot(g.x - player.x, g.y - player.y, g.z - player.z) <= 50 &&
    !!s.fort?.gear && utilityPowered(g, s.fort.gear, s.fort.power, s.wave, s.phase);
}

/** Reuse the scene's single camera. No render target or second pass. The shop's existing
 * modal input guard keeps movement and attacks disabled until the viewer exits. */
export class SecurityFeed {
  private panel?: HTMLDialogElement;
  private label?: HTMLElement;
  private camera = 0;
  private until = 0;
  get active(): boolean { return !!this.panel?.open; }

  watch(id: number): void {
    if (!this.panel) {
      const panel = this.panel = document.createElement('dialog');
      panel.className = 'sq-camera';
      panel.setAttribute('aria-label', 'Security camera');
      this.label = document.createElement('span');
      const button = document.createElement('button');
      button.textContent = 'Exit feed';
      button.onclick = () => this.close();
      panel.append(this.label, button);
      document.body.append(panel);
    }
    this.camera = id;
    this.until = performance.now() + 15000;
    this.panel.showModal();
  }

  frame(s: ZombieStateMessage | null, player: SimPlayer | undefined, camera: PerspectiveCamera): void {
    if (!this.active) return;
    const g = s?.fort?.gear?.find(v => v.id === this.camera);
    const seconds = Math.ceil((this.until - performance.now()) / 1000);
    if (!s || !g || seconds <= 0 || !canWatch(s, g, player)) return this.close();
    const label = 'LIVE · CAM ' + g.id + ' · ' + seconds + 's';
    if (this.label!.textContent !== label) this.label!.textContent = label;
    const x = Math.sin(g.yaw), z = Math.cos(g.yaw);
    camera.position.set(g.x - x * 0.32, g.y + 1.23, g.z - z * 0.32);
    camera.lookAt(g.x - x * 10, g.y + 0.5, g.z - z * 10);
  }

  close(): void { if (this.active) this.panel!.close(); }
  dispose(): void { this.panel?.remove(); }
}

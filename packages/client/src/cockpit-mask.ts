import type * as THREE from 'three/webgpu';
import { SCREEN_ONLY_LAYER } from './screen-only';
import { SHADOW_ONLY_LAYER } from './shadow-casters';

/** Substitute the close-up cockpit for the local exterior and pilot during the main draw only. */
export class CockpitMask {
  private readonly masked = new Map<THREE.Object3D, number>();

  readonly hide = (o: THREE.Object3D): void => {
    if (!(o as THREE.Mesh).isMesh && !(o as THREE.Sprite).isSprite) return;
    const layers = o.layers;
    this.masked.set(o, layers.mask);
    if (layers.isEnabled(0)) layers.enable(SHADOW_ONLY_LAYER);
    layers.disable(0);
    layers.disable(SCREEN_ONLY_LAYER);
  };

  restore(): void {
    for (const [mesh, mask] of this.masked) mesh.layers.mask = mask;
    this.masked.clear();
  }
}

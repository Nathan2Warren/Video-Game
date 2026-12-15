import * as THREE from 'three/webgpu';

/**
 * The four extra joints in civilian-40 hang from Spine2, with local X across the shoulders.
 * Drag lifts the cloth with speed. A travelling wave reaches the hem after the shoulders,
 * without moving the player's rig or changing collision. Only the cape mesh gets stowed.
 */
export class BiscayneCape {
  private readonly folds: { joint: THREE.Object3D; rest: THREE.Quaternion }[] = [];
  private cloth?: THREE.Object3D;
  private lift = 0;
  private phase = 0;

  constructor(model: THREE.Object3D) {
    model.traverse((node) => {
      if ((node as THREE.Mesh<THREE.BufferGeometry, THREE.Material>).material?.name === 'BiscayneSilk') this.cloth = node;
      if (node.name.startsWith('BiscayneCape')) this.folds.push({ joint: node, rest: node.quaternion.clone() });
    });
  }

  update(dt: number, speed: number, stow: boolean): void {
    if (!this.cloth) return;
    this.cloth.visible = !stow;
    if (stow) {
      this.lift = 0;
      return;
    }
    const drag = Math.min(1, speed / 7);
    this.lift += (drag - this.lift) * (1 - Math.exp(-dt / 0.22));
    this.phase += dt * (2.4 + 6 * this.lift);
    for (let i = 0; i < this.folds.length; i++) {
      const { joint, rest } = this.folds[i]!;
      const wave = Math.sin(this.phase - i * 1.25);
      const bend = this.lift * (i === 0 ? 0.19 : 0.12) + wave * (i + 1) * (0.009 + this.lift * 0.019);
      joint.quaternion.copy(rest);
      joint.rotateX(-bend);
      joint.rotateY(0.025 * Math.sin(this.phase * 0.65 - i));
    }
  }
}

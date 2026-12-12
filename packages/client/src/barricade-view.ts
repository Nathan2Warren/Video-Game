import * as THREE from 'three/webgpu';
import { BARRICADE_HALF_SPAN, BARRICADE_HP, BARRICADE_LIMIT, type Barricade } from '@game/shared';

const width = 2 * BARRICADE_HALF_SPAN;

/** Slatted timber on steel feet, with a high-contrast hazard stripe and inset durability strip on both faces. */
function panelParts() {
  const parts: { pose: THREE.Matrix4; color: THREE.Color }[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number, angle = 0) => {
    const pose = new THREE.Matrix4().makeRotationZ(angle).scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
    parts.push({ pose, color: new THREE.Color(tint) });
  };
  for (const side of [-1, 1]) {
    const post = side * (BARRICADE_HALF_SPAN - 0.24);
    box(post, 0.055, 0, 0.24, 0.11, 0.54, 0x35404a);
    box(post, 0.68, 0, 0.145, 1.33, 0.17, 0x4b5355);
    box(post, 1.29, 0, 0.16, 0.085, 0.19, 0xe39b2d);
    box(0, 0.58, 0.119 * side, 2.83, 0.13, 0.05, 0x573723, side * 0.28);
  }
  for (const [i, color] of [0x805333, 0x96673f, 0xa57848, 0x865931].entries()) {
    box(0, 0.265 + i * 0.216, 0, width, 0.192, 0.134, color);
  }
  box(0, 1.119, 0, width, 0.171, 0.13, 0x2e3031);
  for (let i = -6; i <= 6; i++) box(0.228 * i, 1.119, 0, 0.099, 0.158, 0.135, 0xffb423, 0.54);
  box(0, 1.279, 0, 2.46, 0.126, 0.08, 0x172226);
  return parts;
}

/** One lazily allocated draw for the whole squad. Rebuild the instance transforms only when a wall event arrives. */
export class BarricadeView {
  readonly group = new THREE.Group();
  panels: readonly Barricade[] = [];
  private parts?: ReturnType<typeof panelParts>;
  private mesh?: THREE.InstancedMesh;

  dispose(): void {
    // Scene teardown releases the geometry and material. Instances also own a matrix and colour buffer.
    this.mesh?.dispose();
  }

  update(panels: readonly Barricade[]): void {
    this.panels = panels;
    this.group.visible = panels.length > 0;
    if (!panels.length) return;
    const parts = this.parts ??= panelParts();
    if (!this.mesh) {
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.86 }), BARRICADE_LIMIT * (parts.length + 1));
      this.mesh.name = 'Squad barricades';
      this.group.add(this.mesh);
    }
    const mesh = this.mesh;
    const origin = new THREE.Matrix4();
    const part = new THREE.Matrix4();
    const color = new THREE.Color();
    let i = 0;
    for (const panel of panels) {
      origin.makeRotationY(panel.yaw).setPosition(panel.x, panel.y, panel.z);
      for (const piece of parts) {
        mesh.setMatrixAt(i, part.multiplyMatrices(origin, piece.pose));
        mesh.setColorAt(i++, piece.color);
      }
      const health = panel.hp / BARRICADE_HP;
      part.makeScale(2.4 * health, 0.076, 0.087).setPosition(-1.2 * (1 - health), 1.279, 0).premultiply(origin);
      mesh.setMatrixAt(i, part);
      mesh.setColorAt(i++, color.setHex(health > 0.55 ? 0xa6ed6b : health > 0.25 ? 0xffb32c : 0xff5221));
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

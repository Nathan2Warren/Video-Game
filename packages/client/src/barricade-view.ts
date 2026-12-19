import * as THREE from 'three/webgpu';
import { BARRICADE_HALF_SPAN, BARRICADE_HP, BARRICADE_LIMIT, type Barricade } from '@game/shared';

const width = 2 * BARRICADE_HALF_SPAN;

/** The first hit splits a slat. Another gives way at each quarter mark. */
export function panelParts(broken: number) {
  const parts: { pose: THREE.Matrix4; color: THREE.Color }[] = [];
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, tint: number, angle = 0) => {
    const pose = new THREE.Matrix4().makeRotationZ(angle).scale(new THREE.Vector3(w, h, d)).setPosition(x, y, z);
    parts.push({ pose, color: new THREE.Color(tint) });
  };
  for (const side of [-1, 1]) {
    const post = side * (BARRICADE_HALF_SPAN - 0.24);
    box(post, 0.055, 0, 0.24, 0.11, 0.54, 0x35404a);
    box(post, 0.68, 0, 0.145, 1.33, 0.17, 0x4b5355);
    // A pair of warning plates stays visible even when the fill is down to a sliver.
    if (broken === 4) {
      box(post, 1.34, 0, 0.2, 0.36, 0.19, 0xd82918);
      box(post, 1.39, 0, 0.055, 0.16, 0.2, 0xfff8dd);
      box(post, 1.245, 0, 0.055, 0.055, 0.2, 0xfff8dd);
    } else box(post, 1.32, 0, 0.16, 0.22, 0.19, 0xe39b2d);
    box(0, 0.58, 0.119 * side, 2.83, 0.13, 0.05, 0x573723, side * 0.28);
  }
  // Leave the ends nailed to the posts. Stagger the gaps and expose pale splinters on both faces.
  for (const [i, color, stage, split] of [
    [0, 0x805333, 4, -0.1], [1, 0x96673f, 2, 0.28], [2, 0xa57848, 1, -0.32], [3, 0x865931, 3, 0.08],
  ] as const) {
    const y = 0.265 + i * 0.216;
    if (broken < stage) {
      box(0, y, 0, width, 0.192, 0.134, color);
      continue;
    }
    for (const side of [-1, 1]) {
      const end = split + side * (0.28 + 0.09 * broken);
      const length = BARRICADE_HALF_SPAN - side * end;
      box(end + side * length / 2, y - 0.038, 0, length, 0.19, 0.134, color, side * 0.076 / length);
      const strand = stage % 2 ? side : -side;
      box(end - side * 0.034, y - 0.08, 0, 0.1, 0.098, 0.126, 0xbb7941, strand * 0.28);
      box(end - side * 0.074, y - 0.08 + strand * 0.062, 0, 0.184, 0.035, 0.112, 0xe9b474, strand * -0.27);
    }
  }
  box(0, 1.119, 0, width, 0.171, 0.13, 0x2e3031);
  for (let i = -6; i <= 6; i++) box(0.228 * i, 1.119, 0, 0.099, 0.158, 0.135, 0xffb423, 0.54);
  box(0, 1.32, 0, 2.46, 0.228, 0.14, 0x11181c);
  for (const x of [-0.6, 0, 0.6]) box(x, 1.32, 0, 0.032, 0.18, 0.18, 0x11181c);
  return parts;
}

/** One lazily allocated draw for the whole squad. Rebuild the instance transforms only when a wall event arrives. */
export class BarricadeView {
  readonly group = new THREE.Group();
  panels: readonly Barricade[] = [];
  private stages?: ReturnType<typeof panelParts>[];
  private mesh?: THREE.InstancedMesh;

  dispose(): void {
    // Scene teardown releases the geometry and material. Instances also own a matrix and colour buffer.
    this.mesh?.dispose();
  }

  update(panels: readonly Barricade[]): void {
    this.panels = panels;
    this.group.visible = panels.some(p => !p.socket);
    if (!this.group.visible) return;
    const stages = this.stages ??= [0, 1, 2, 3, 4].map(panelParts);
    if (!this.mesh) {
      const capacity = BARRICADE_LIMIT * (Math.max(...stages.map((parts) => parts.length)) + 2);
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.86 }), capacity);
      this.mesh.name = 'Squad barricades';
      this.group.add(this.mesh);
    }
    const mesh = this.mesh;
    const origin = new THREE.Matrix4();
    const part = new THREE.Matrix4();
    const color = new THREE.Color();
    let i = 0;
    for (const panel of panels) {
      if (panel.socket) continue;
      origin.makeRotationY(panel.yaw).setPosition(panel.x, panel.y, panel.z);
      const health = panel.hp / BARRICADE_HP;
      if (panel.style === 'sandbags') {
        for (let row = 0; row < 5; row++) {
          const count = row % 2 ? 6 : 5;
          for (let col = 0; col < count; col++) {
            if (row > 2 && (col + row) % 3 > health * 3) continue;
            const w = width / count;
            part.makeRotationZ(Math.sin(row + col * 7) * 0.035).scale(new THREE.Vector3(w - 0.016, 0.206, 0.51))
              .setPosition((col + 0.5) * w - width / 2, 0.105 + row * 0.21, 0).premultiply(origin);
            mesh.setMatrixAt(i, part);
            mesh.setColorAt(i++, color.setHex([0x877552, 0x9b8860, 0xa5926e][(row + col) % 3]!));
          }
        }
        continue;
      }
      const broken = health === 1 ? 0 : Math.min(4, 1 + Math.floor(4 * (1 - health)));
      for (const piece of stages[broken]!) {
        mesh.setMatrixAt(i, part.multiplyMatrices(origin, piece.pose));
        mesh.setColorAt(i++, piece.color);
      }
      // Mirror the fill so each side reads left to right, between the backing and its quarter marks.
      color.setHex(health > 0.5 ? 0xa6ed6b : health > 0.25 ? 0xffb32c : 0xff4526);
      for (const side of [-1, 1]) {
        part.makeScale(2.4 * health, 0.166, 0.012).setPosition(-side * 1.2 * (1 - health), 1.32, side * 0.078).premultiply(origin);
        mesh.setMatrixAt(i, part);
        mesh.setColorAt(i++, color);
      }
    }
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}

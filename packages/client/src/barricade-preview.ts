import * as THREE from 'three/webgpu';
import {
  BARRICADE_COST, SANDBAG_COST, BARRICADE_HALF_SPAN, BARRICADE_HEIGHT, BARRICADE_LIMIT,
  barricadeObstruction, barricadeSite, blocksGear, facingBarricade, isDead,
  type Barricade, type FieldGear, type SimPlayer, type Simulation,
} from '@game/shared';
import { panelParts } from './barricade-view';

/** Reuse the wall's actual planks and braces. Keep the check/cross and corners legible at night. */
function createGhost(group: THREE.Group) {
  const pieces = panelParts(0);
  const cube = new THREE.BoxGeometry();
  const wall = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, opacity: 0.55, toneMapped: false,
  }), pieces.length);
  const tint = new THREE.Color();
  pieces.forEach(({ pose, color }, i) => {
    wall.setMatrixAt(i, pose);
    wall.setColorAt(i, tint.setScalar(0.36 + 0.64 * color.r));
  });
  const marks = new THREE.InstancedMesh(cube, new THREE.MeshBasicMaterial({ toneMapped: false }), 10);
  group.add(wall, marks);
  // Keep the check or cross clear of the player in third person.
  const badgeX = BARRICADE_HALF_SPAN * 0.58;
  let shown: boolean | undefined;
  const transform = new THREE.Matrix4(), size = new THREE.Vector3();
  let i = 0;
  const bar = (x: number, y: number, width: number, height: number, angle = 0) => {
    transform.makeRotationZ(angle).scale(size.set(width, height, 0.035)).setPosition(x, y, 0.17);
    marks.setMatrixAt(i++, transform);
  };
  for (const side of [-1, 1]) for (const top of [-1, 1]) {
    const y = top > 0 ? BARRICADE_HEIGHT : 0.06;
    bar(side * (BARRICADE_HALF_SPAN - 0.15), y, 0.30, 0.04);
    bar(side * (BARRICADE_HALF_SPAN - 0.02), y - top * 0.10, 0.04, 0.20);
  }
  return {
    show(clear: boolean) {
      if (shown === clear) return;
      shown = clear;
      wall.material.color.setHex(clear ? 0x3dffbb : 0xff4252);
      marks.material.color.setHex(clear ? 0x7bffcf : 0xff7665);
      i = 8;
      if (clear) {
        bar(badgeX - 0.11, 0.68, 0.20, 0.065, -0.76);
        bar(badgeX + 0.075, 0.75, 0.38, 0.065, 0.88);
      } else {
        for (const tilt of [-1, 1]) bar(badgeX, 0.72, 0.42, 0.065, tilt * Math.PI / 4);
      }
      marks.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      group.remove(wall, marks);
      cube.dispose();
      for (const mesh of [wall, marks]) {
        mesh.material.dispose();
        mesh.dispose();
      }
    },
  };
}

/** A local hint only. The server rechecks the full crowd and the live scene when the order arrives. */
export class BarricadePreview {
  readonly group = new THREE.Group();
  private ghost: ReturnType<typeof createGhost> | undefined;
  private checked: readonly Barricade[] | undefined;
  private nextProbe = 0;
  private clear = false;
  private feet = 0;

  constructor() { this.reset(); }

  update(sim: Simulation, p: SimPlayer | undefined, yaw: number, panels: readonly Barricade[],
    scrap: number, gear?: readonly FieldGear[], bags = false): boolean {
    if (!p) {
      this.reset();
      return false;
    }
    const site = barricadeSite(p, yaw);
    const { position, rotation } = this.group;
    const now = performance.now();
    // Recheck immediately on aim, height or panel changes. At rest poll for moving cars and players.
    if (!this.group.visible || now >= this.nextProbe || panels !== this.checked ||
        position.x !== site.x || position.z !== site.z || rotation.y !== site.yaw || p.y !== this.feet) {
      this.clear = !barricadeObstruction(sim, p, site, panels);
      this.feet = p.y;
      this.checked = panels;
      this.nextProbe = now + 100;
      position.set(site.x, Math.abs(site.y - p.y) <= 0.3 ? site.y : p.y, site.z);
      rotation.y = site.yaw;
    }
    site.y = position.y;
    const valid = this.clear && scrap >= (bags ? SANDBAG_COST : BARRICADE_COST) && panels.length < BARRICADE_LIMIT &&
      !isDead(p) && !p.vehicle && !p.down && !p.ride && !p.mode && !p.jack && !p.pilot && !p.airborne &&
      !facingBarricade(panels, p, yaw) && !(gear && blocksGear(site, gear));
    this.group.scale.y = bags ? 1.05 / BARRICADE_HEIGHT : 1;
    this.group.visible = true;
    (this.ghost ??= createGhost(this.group)).show(valid);
    return valid;
  }

  reset(): void {
    this.group.visible = false;
    this.checked = undefined;
  }

  dispose(): void {
    this.reset();
    this.ghost?.dispose();
    this.ghost = undefined;
  }
}

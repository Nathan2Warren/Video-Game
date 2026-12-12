import * as THREE from 'three/webgpu';
import { attribute, vertexColor } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUPPLY_SITES } from '@game/shared';
import { paint } from './rental-shack-view';

/** A field case, with the same stencil on the lid and both faces so it reads from the street and up close. */
function caseGeometry(aid: boolean): THREE.BufferGeometry {
  const shell = aid ? 0x069d92 : 0xeb8522;
  const lid = aid ? 0x1bc5ae : 0xffb532;
  const glow = aid ? 0x44ffe3 : 0xffc143;
  const rubber = 0x17232b;
  const strap = 0x293644;
  const steel = 0xa5b8bd;
  const parts: THREE.BufferGeometry[] = [];
  const add = (part: THREE.BufferGeometry, color: number, emission = 0.07) => {
    const g = part.index ? part.toNonIndexed() : part;
    g.deleteAttribute('uv');
    paint(g, color);
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(emission), 1));
    parts.push(g);
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, emission?: number) =>
    add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color, emission);

  // Rubber foot, moulded body, gasket and lid. The luminous seam stays visible in a dark storefront.
  add(new RoundedBoxGeometry(0.908, 0.07, 0.55, 1, 0.024).translate(0, 0.035, 0), rubber);
  add(new RoundedBoxGeometry(0.89, 0.31, 0.52, 1, 0.035).translate(0, 0.205, 0), shell, 0.23);
  box(0.9, 0.026, 0.536, 0, 0.356, 0, rubber);
  box(0.912, 0.014, 0.552, 0, 0.374, 0, glow, 1.6);
  add(new RoundedBoxGeometry(0.91, 0.11, 0.55, 1, 0.024).translate(0, 0.425, 0), lid, 0.21);
  for (const sign of [-1, 1]) {
    const x = sign * 0.306;
    // Two full-length webbing straps with steel toggles at the lid seam.
    box(0.078, 0.474, 0.57, x, 0.254, 0, strap);
    for (const side of [-1, 1]) {
      box(0.104, 0.126, 0.032, x, 0.352, side * 0.295, rubber);
      box(0.068, 0.082, 0.02, x, 0.355, side * 0.316, steel);
      box(0.05, 0.016, 0.008, x, 0.335, side * 0.329, glow, 1);
      box(0.023, 0.28, 0.026, sign * 0.4, 0.21, side * 0.26, lid);
      // Mounts for the recessed grips on the short ends.
      box(0.062, 0.078, 0.037, sign * 0.466, 0.26, side * 0.114, rubber);
    }
    box(0.036, 0.044, 0.205, sign * 0.481, 0.26, 0, strap);
  }

  // A cross and three slashes stay distinguishable without colour.
  const mark = (angle: number, size: number, y: number, z: number) => {
    const stripe = (width: number, height: number, x: number, dy: number) => {
      const g = new THREE.PlaneGeometry(width * size, height * size).translate(x * size, dy * size, 0);
      if (!aid) g.rotateZ(-0.23);
      add(g.rotateX(angle).translate(0, y, z), 0xfff9e4, 1.8);
    };
    if (aid) {
      stripe(1, 1 / 3, 0, 0);
      for (const s of [-1, 1]) stripe(1 / 3, 1 / 3, 0, s / 3);
    } else {
      for (const i of [-1, 0, 1]) stripe(0.22, 0.92, i * 0.36, 0);
    }
  };
  box(0.39, 0.014, 0.38, 0, 0.482, 0, strap);
  mark(-Math.PI / 2, 0.295, 0.491, 0);
  for (const side of [-1, 1]) {
    box(0.3, 0.236, 0.016, 0, 0.207, side * 0.265, strap);
    mark(side === 1 ? 0 : Math.PI, 0.188, 0.207, side * 0.276);
  }

  // A solid chevron so both approaches see the pickup, with normal depth testing against walls.
  const v = new THREE.Shape();
  v.moveTo(-0.14, 0.09);
  v.lineTo(-0.14, 0.15);
  v.lineTo(0, 0.06);
  v.lineTo(0.14, 0.15);
  v.lineTo(0.14, 0.09);
  v.lineTo(0, 0);
  v.closePath();
  add(new THREE.ExtrudeGeometry(v, { depth: 0.023, bevelEnabled: false }).translate(0, 0.62, -0.0115), glow, 2.4);
  const merged = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return merged;
}

/** Two draws for all unopened sites. Repack only on a search or a new run. */
export class SupplyCases {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62 });
  private readonly aid = new THREE.InstancedMesh(caseGeometry(true), this.material, SUPPLY_SITES.length);
  private readonly ammo = new THREE.InstancedMesh(caseGeometry(false), this.material, SUPPLY_SITES.length);
  private mask = -1;

  constructor() {
    this.group.name = 'supply-cases';
    this.aid.name = 'aid';
    this.ammo.name = 'ammo';
    this.material.emissiveNode = vertexColor().rgb.mul(attribute('glow', 'float'));
    this.group.add(this.aid, this.ammo);
    this.setMask(0);
  }

  setMask(searched: number): void {
    if (this.mask === searched) return;
    this.mask = searched;
    const pose = new THREE.Matrix4();
    this.aid.count = this.ammo.count = 0;
    SUPPLY_SITES.forEach((site, i) => {
      if (searched & (1 << i)) return;
      const mesh = site.kind === 'aid' ? this.aid : this.ammo;
      mesh.setMatrixAt(mesh.count++, pose.makeRotationY(site.yaw).setPosition(site.x, 0, site.z));
    });
    for (const mesh of [this.aid, this.ammo]) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const mesh of [this.aid, this.ammo]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.material.dispose();
    this.group.clear();
  }
}

import * as THREE from 'three/webgpu';
import { attribute, vertexColor } from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ALL_SUPPLIES, CARE_REACH, RECALL_SITES, SUPPLY_SITES, type RecallSite } from '@game/shared';
import { paint } from './rental-shack-view';

/** Solid arrows read from both sides of a shop, with normal depth testing against walls. */
function chevron(): THREE.BufferGeometry {
  const v = new THREE.Shape();
  v.moveTo(-0.14, 0.09);
  v.lineTo(-0.14, 0.15);
  v.lineTo(0, 0.06);
  v.lineTo(0.14, 0.15);
  v.lineTo(0.14, 0.09);
  v.lineTo(0, 0);
  v.closePath();
  return new THREE.ExtrudeGeometry(v, { depth: 0.023, bevelEnabled: false }).translate(0, 0, -0.0115);
}

function siteGeometry(kind: 'aid' | 'ammo' | 'upgrade' | 'recall'): THREE.BufferGeometry {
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
  const finish = () => {
    const merged = mergeGeometries(parts)!;
    for (const part of parts) part.dispose();
    return merged;
  };

  if (kind === 'recall') {
    // A low projector leaves the player's view clear inside the ring. Its overhead
    // heart matches the map glyph and reads from all four approaches.
    const violet = 0xbc7aff;
    const white = 0xfff2ff;
    add(new THREE.RingGeometry(CARE_REACH - 0.065, CARE_REACH, 48).rotateX(-Math.PI / 2).translate(0, 0.035, 0), violet, 1.5);
    add(new THREE.CylinderGeometry(0.46, 0.52, 0.12, 12).translate(0, 0.06, 0), strap);
    add(new THREE.CylinderGeometry(0.41, 0.41, 0.05, 12).translate(0, 0.145, 0), violet, 1.8);
    add(new THREE.CylinderGeometry(0.31, 0.31, 0.04, 12).translate(0, 0.19, 0), rubber);
    const y = 2.55;
    add(new RoundedBoxGeometry(0.72, 0.72, 0.72, 2, 0.1).translate(0, y, 0), 0x6720b6, 0.72);
    add(new THREE.ConeGeometry(0.16, 0.2, 4).rotateZ(Math.PI).translate(0, 2.01, 0), violet, 1.5);
    const heart = new THREE.Shape();
    heart.moveTo(0, -0.22);
    heart.bezierCurveTo(0.43, 0.1, 0.14, 0.34, 0, 0.14);
    heart.bezierCurveTo(-0.14, 0.34, -0.43, 0.1, 0, -0.22);
    for (let i = 0; i < 4; i++) {
      const turn = i * Math.PI / 2;
      add(new THREE.ShapeGeometry(heart, 10).translate(0, y, 0.365).rotateY(turn), white, 1.4);
    }
    return finish();
  }

  if (kind === 'upgrade') {
    // A twin-sided standing console, with blue status strips and a pair of rising chevrons.
    const blue = 0x4ebfff;
    const gold = 0xffbd49;
    add(new RoundedBoxGeometry(0.64, 0.11, 0.43, 1, 0.03).translate(0, 0.055, 0), rubber);
    box(0.55, 0.025, 0.35, 0, 0.117, 0, blue, 1.8);
    add(new RoundedBoxGeometry(0.5, 0.71, 0.28, 1, 0.035).translate(0, 0.48, 0), 0x194067, 0.32);
    for (const sign of [-1, 1]) {
      box(0.05, 0.62, 0.31, sign * 0.218, 0.48, 0, gold, 0.42);
      box(0.016, 0.42, 0.065, sign * 0.25, 0.53, 0, blue, 1.8);
      box(0.35, 0.36, 0.022, 0, 0.57, sign * 0.146, rubber);
      add(chevron().rotateZ(Math.PI).translate(0, 0.65, sign * 0.163), gold, 1.8);
      for (const i of [-1, 0, 1]) box(0.17, 0.018, 0.02, 0, 0.27 + i * 0.043, sign * 0.144, rubber);
    }
    box(0.55, 0.028, 0.345, 0, 0.832, 0, blue, 1.8);
    add(new RoundedBoxGeometry(0.57, 0.07, 0.37, 1, 0.022).translate(0, 0.878, 0), strap);
    box(0.32, 0.012, 0.126, 0, 0.913, 0, blue, 2.4);
    for (const y of [1.16, 1.3]) add(chevron().rotateZ(Math.PI).translate(0, y, 0), blue, 2.4);
    return finish();
  }

  // Rubber foot, moulded body, gasket and lid. The luminous seam stays visible in a dark storefront.
  const aid = kind === 'aid';
  const shell = aid ? 0x069d92 : 0xeb8522;
  const lid = aid ? 0x1bc5ae : 0xffb532;
  const glow = aid ? 0x44ffe3 : 0xffc143;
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

  add(chevron().translate(0, 0.62, 0), glow, 2.4);
  return finish();
}

/** At most one draw per model. Restocks hide the console until its case is searched again. */
export class SupplyCases {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62 });
  private readonly aid = new THREE.InstancedMesh(siteGeometry('aid'), this.material, SUPPLY_SITES.length);
  private readonly ammo = new THREE.InstancedMesh(siteGeometry('ammo'), this.material, SUPPLY_SITES.length);
  private readonly upgrade = new THREE.InstancedMesh(siteGeometry('upgrade'), this.material, SUPPLY_SITES.length);
  private beacons?: THREE.InstancedMesh;
  private readonly meshes = [this.aid, this.ammo, this.upgrade];
  private mask = -1;
  private upgraded = -1;

  constructor() {
    this.group.name = 'supply-cases';
    this.aid.name = 'aid';
    this.ammo.name = 'ammo';
    this.upgrade.name = 'upgrade';
    this.material.emissiveNode = vertexColor().rgb.mul(attribute('glow', 'float'));
    this.group.add(...this.meshes);
    this.setMask(0);
  }

  /** Only allocate the shared model in a run that reaches a revive wave. */
  recalls(sites?: readonly RecallSite[]): void {
    if (!sites?.length) {
      if (this.beacons) this.beacons.visible = false;
      return;
    }
    if (!this.beacons) {
      this.beacons = new THREE.InstancedMesh(siteGeometry('recall'), this.material, RECALL_SITES);
      this.beacons.name = 'revive-points';
      this.group.add(this.beacons);
    }
    const mesh = this.beacons;
    const pose = new THREE.Matrix4();
    mesh.visible = true;
    mesh.count = sites.length;
    sites.forEach((site, i) => mesh.setMatrixAt(i, pose.makeTranslation(site.x, site.y, site.z)));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  setMask(searched: number, upgraded = ALL_SUPPLIES): void {
    if (this.mask === searched && this.upgraded === upgraded) return;
    this.mask = searched;
    this.upgraded = upgraded;
    const pose = new THREE.Matrix4();
    for (const mesh of this.meshes) mesh.count = 0;
    SUPPLY_SITES.forEach((site, i) => {
      const bit = 1 << i;
      if (searched & upgraded & bit) return;
      const mesh = searched & bit ? this.upgrade : this[site.kind];
      mesh.setMatrixAt(mesh.count++, pose.makeRotationY(site.yaw).setPosition(site.x, 0, site.z));
    });
    for (const mesh of this.meshes) {
      mesh.visible = mesh.count > 0;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    this.beacons?.geometry.dispose();
    this.beacons?.dispose();
    this.material.dispose();
    this.group.clear();
  }
}

import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CITY_EVENT_RADIUS, cityEventSite, type CityEventKind, type CityEventState } from '@game/shared';
import { box, paint } from './rental-shack-view';

const rubber = 0x1b2429, steel = 0x9fafb2, white = 0xfff7e5, red = 0xe43b2d, yellow = 0xfcb32e;
const sides = [-1, 1];

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  return merged;
}

/** Street-facing fragments small enough to leave the rest of the claim circle open. Cosmetic only. */
function propGeometry(kind: CityEventKind): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, tilt = 0) =>
    parts.push(box(w, h, d, 0, 0, 0, color).rotateZ(tilt).translate(x, y, z));
  const disc = (x: number, y: number, z: number, r: number, d: number, color: number) =>
    parts.push(paint(new THREE.CylinderGeometry(r, r, d, 12).rotateX(Math.PI / 2).translate(x, y, z), color));

  switch (kind) {
    case 'convoy': // Crumpled patrol vehicle nose and detached wheel.
      block(0, 0.49, -0.19, 1.57, 0.68, 0.9, 0x55603b, -0.08);
      block(0, 0.84, -0.22, 1.6, 0.1, 0.95, 0x809056, 0.08);
      block(0, 0.27, 0.34, 1.74, 0.14, 0.18, steel, -0.08);
      for (let i = -3; i <= 3; i++) block(i * 0.113, 0.56 - i * 0.009, 0.27, 0.067, 0.29, 0.04, rubber);
      for (const s of sides) {
        disc(s * 0.59, 0.57 - s * 0.05, 0.28, 0.142, 0.05, rubber);
        disc(s * 0.59, 0.57 - s * 0.05, 0.31, 0.107, 0.04, s < 0 ? white : 0x515350);
      }
      disc(0.45, 0.34, 0.65, 0.34, 0.21, rubber);
      disc(0.45, 0.34, 0.65, 0.19, 0.23, steel);
      disc(0.45, 0.34, 0.65, 0.1, 0.24, rubber);
      break;
    case 'police': // Light bar on a blue and white roadblock, with a dispatch radio.
      for (const s of sides) {
        block(s * 0.63, 0.05, 0, 0.17, 0.1, 0.68, rubber);
        block(s * 0.63, 0.5, 0, 0.09, 0.91, 0.1, steel);
        block(s * 0.2, 1.09, 0, 0.38, 0.14, 0.19, s < 0 ? red : 0x248aff);
      }
      block(0, 0.72, 0, 1.83, 0.42, 0.13, white);
      block(0, 0.97, 0, 0.9, 0.09, 0.21, rubber);
      for (let i = -3; i <= 3; i++) block(i * 0.23, 0.72, 0, 0.12, 0.39, 0.14, 0x164591, -0.44);
      block(-0.4, 0.2, 0.32, 0.52, 0.4, 0.35, rubber);
      block(-0.22, 0.56, 0.32, 0.022, 0.55, 0.022, steel, -0.15);
      block(-0.47, 0.26, 0.5, 0.23, 0.07, 0.02, 0x9eda53);
      break;
    case 'truck': // Armored cargo hatch and a bundle of salvaged metal.
      block(0, 0.65, -0.27, 1.34, 1.3, 0.32, 0x44546a);
      block(0, 0.65, -0.09, 1.13, 1.12, 0.09, steel);
      block(0, 0.65, -0.035, 1.01, 1, 0.05, 0x5f7481);
      for (const s of sides) {
        block(0.55, 0.65 + s * 0.35, 0, 0.13, 0.18, 0.12, rubber);
        block(0, 0.65, 0.025, 0.63, 0.064, 0.06, white, s * 0.78);
      }
      disc(0, 0.65, 0.075, 0.12, 0.09, rubber);
      for (let i = 0; i < 3; i++) block(-0.24, 0.06 + i * 0.114, 0.4, 0.88 - i * 0.08, 0.1, 0.45, steel);
      for (const s of sides) block(-0.24 + s * 0.26, 0.18, 0.4, 0.06, 0.36, 0.48, yellow);
      break;
    case 'cache': // Open foam-lined gun case.
      block(0, 0.21, 0, 1.68, 0.42, 0.76, 0x596736);
      block(0, 0.74, -0.31, 1.68, 0.66, 0.14, 0x85904a);
      block(0, 0.74, -0.23, 1.54, 0.54, 0.05, 0x424944);
      for (const s of sides) block(s * 0.57, 0.33, 0.385, 0.12, 0.16, 0.04, yellow);
      block(-0.43, 0.76, -0.14, 0.38, 0.16, 0.14, 0x98643b, 0.12);
      block(-0.04, 0.79, -0.14, 0.5, 0.15, 0.15, rubber);
      block(0.44, 0.8, -0.14, 0.5, 0.055, 0.06, rubber);
      block(-0.2, 0.65, -0.14, 0.085, 0.18, 0.085, rubber, -0.32);
      block(0.07, 0.63, -0.14, 0.19, 0.21, 0.1, steel);
      break;
    case 'helicopter': // Snapped rescue chopper tail, striped rotor tips and a medical case.
      block(-0.12, 0.31, -0.18, 1.66, 0.34, 0.37, white, 0.19);
      block(0.48, 0.74, -0.18, 0.37, 1.02, 0.17, red, -0.32);
      for (const tilt of [0.52, 0.52 + Math.PI / 2]) {
        block(0.46, 0.81, 0.06, 1.28, 0.096, 0.042, rubber, tilt);
        for (const s of sides) block(0.46 + s * 0.59 * Math.cos(tilt), 0.81 + s * 0.59 * Math.sin(tilt), 0.06, 0.1, 0.1, 0.05, yellow, tilt);
      }
      disc(0.46, 0.81, 0, 0.105, 0.28, steel);
      block(-0.45, 0.23, 0.31, 0.64, 0.46, 0.36, red);
      block(-0.45, 0.23, 0.5, 0.32, 0.095, 0.02, white);
      block(-0.45, 0.23, 0.5, 0.095, 0.32, 0.02, white);
      break;
    case 'survivor': // Hand-painted SOS placard over a collapsed barricade.
      block(-0.08, 0.76, -0.17, 0.08, 1.52, 0.08, 0x815135, 0.12);
      block(0, 1.29, -0.08, 1.19, 0.57, 0.085, white);
      for (const s of sides) {
        block(0, 0.33, s * 0.22, 1.62, 0.21, 0.2, s < 0 ? 0x75452a : 0x9e734a, s * 0.31);
        block(s * 0.4, 0.19, 0, 0.38, 0.38, 0.57, 0x7e8582);
        block(s * 0.11, 1.29, -0.025, 0.061, 0.4, 0.04, red);
        block(0, 1.29 + s * 0.17, -0.025, 0.22, 0.061, 0.04, red);
        for (const offset of [-1, 0, 1]) block(s * 0.36, 1.29 + offset * 0.17, -0.025, 0.26, 0.061, 0.04, red);
        for (const t of sides) block(s * 0.36 - t * 0.1, 1.29 + t * 0.085, -0.025, 0.061, 0.17, 0.04, red);
      }
      break;
    case 'power': // Transformer, ribbed insulators and high-voltage emblem.
      block(0, 0.09, 0, 1.32, 0.18, 0.8, rubber);
      block(0, 0.71, 0, 1.14, 1.1, 0.62, yellow);
      for (const x of [-0.36, 0, 0.36]) {
        block(x, 1.44, 0, 0.09, 0.38, 0.09, steel);
        for (const y of [1.33, 1.43, 1.53]) block(x, y, 0, 0.2, 0.056, 0.2, rubber);
      }
      for (const s of sides) block(s * 0.05, 0.75 + s * 0.14, 0.32, 0.087, 0.43, 0.036, rubber, -0.6);
      block(0, 0.75, 0.32, 0.39, 0.085, 0.036, rubber, 0.1);
      for (const y of [0.37, 0.46, 0.55]) block(0.37, y, 0.32, 0.22, 0.041, 0.03, rubber);
      break;
  }
  return merge(parts);
}

/** Bright even during a blackout. Keep the entire marker within the server's interaction radius. */
function marker() {
  const r = CITY_EVENT_RADIUS;
  const parts: THREE.BufferGeometry[] = [new THREE.RingGeometry(r - 0.11, r, 64)];
  for (let i = 0; i < 8; i++) {
    parts.push(new THREE.PlaneGeometry(0.1, 0.24).translate(0, r - 0.27, 0).rotateZ(i * Math.PI / 4));
  }
  return new THREE.Mesh(merge(parts).rotateX(-Math.PI / 2).translate(0, 0.045, 0),
    new THREE.MeshBasicMaterial({ color: 0xffb222, toneMapped: false }));
}

export class CityEventView {
  readonly group = new THREE.Group();
  private prop: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
  private ring: ReturnType<typeof marker> | undefined;
  private kind?: CityEventKind;
  private site: number | undefined;

  constructor() { this.reset(); }

  update(event: CityEventState | undefined, tick: number): void {
    if (!event || event.claimedBy !== undefined || tick >= event.expiresAt) {
      this.group.visible = false;
      return;
    }
    if (event.site !== this.site) {
      const site = cityEventSite(event.site);
      if (!site) return this.reset();
      this.site = event.site;
      this.group.position.set(site.x, site.y, site.z);
      this.group.rotation.y = site.yaw;
    }
    if (!this.prop) {
      this.prop = new THREE.Mesh(propGeometry(event.kind), new THREE.MeshStandardMaterial({ vertexColors: true }));
      this.ring = marker();
      this.group.add(this.prop, this.ring);
    } else if (this.kind !== event.kind) {
      this.prop.geometry.dispose();
      this.prop.geometry = propGeometry(event.kind);
    }
    this.kind = event.kind;
    this.group.visible = true;
  }

  reset(): void {
    this.group.visible = false;
    this.site = undefined;
  }

  dispose(): void {
    this.reset();
    for (const mesh of [this.prop, this.ring]) {
      mesh?.geometry.dispose();
      mesh?.material.dispose();
    }
    this.group.clear();
    this.group.removeFromParent();
    this.prop = this.ring = undefined;
  }
}

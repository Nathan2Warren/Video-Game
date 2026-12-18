import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ARMORED_TRUCK_SHAPE, MERCHANT_SITES, TRUCK_DOOR_BACK, VAN_HALF, type MerchantState } from '@game/shared';
import type { AssetLibrary } from './assets';
import { ARMORED_STYLE } from './car-styles';
import { PROFILES, type QualityTier } from './quality';
import { releaseClone } from './release';
import { box, canvasTexture, fitText, paint } from './rental-shack-view';

/** One set of fittings for all visits. Work in the armored truck's 6 m frame, rear hatch at +Z. */
export class ZombieMerchantView {
  readonly group = new THREE.Group();
  private readonly content = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private loading?: Promise<void>;
  private parked = false;
  private ready = false;
  private disposed = false;

  constructor(private readonly assets: AssetLibrary, private readonly tier: QualityTier,
    private readonly compile: (content: THREE.Group) => Promise<void>) {
    this.group.name = 'zombie-merchant';
    this.group.add(this.content);
    this.group.visible = false;
    this.group.scale.setScalar(VAN_HALF.z / ARMORED_TRUCK_SHAPE.halfLength);
  }

  update(state: MerchantState | null | undefined): void {
    if (this.disposed) return;
    const site = state && MERCHANT_SITES[state.site];
    this.parked = !!site;
    this.group.visible = this.parked && this.ready;
    if (!site) return;
    this.group.position.set(site.x, site.y, site.z);
    this.group.rotation.y = site.yaw;
    void this.prepare();
  }

  /** Start in the break before wave five. Late joiners can also request this at arrival. */
  prepare(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    return this.loading ??= this.load();
  }

  dispose(): void {
    this.disposed = true;
    this.group.visible = false;
    this.group.removeFromParent();
    releaseClone(this.group);
    this.content.clear();
    this.group.clear();
    for (const part of this.owned) part.dispose();
    this.owned.length = 0;
  }

  private async load(): Promise<void> {
    const profile = PROFILES[this.tier];
    const model = this.assets.has(ARMORED_STYLE.model)
      ? await this.assets.instantiate(ARMORED_STYLE.model, profile.carLod).catch((e: unknown) => console.warn('Merchant van unavailable', e))
      : undefined;
    if (this.disposed) {
      if (model) releaseClone(model);
      return;
    }
    const trim = 0x19282b, amber = 0xffae30, steel = 0x849899;
    const body: THREE.BufferGeometry[] = [];
    if (model) {
      model.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = profile.propShadows;
        mesh.receiveShadow = true;
        const m = mesh.material as THREE.MeshStandardMaterial;
        if (m.name === 'Livery') mesh.visible = false;
        if (!ARMORED_STYLE.body.includes(m.name)) return;
        const painted = m.clone();
        painted.color.setHex(0x509a96);
        mesh.material = painted;
        this.owned.push(painted);
      });
      this.content.add(model);
    } else {
      // Asset-free builds still need a visible obstacle matching the parked collider.
      body.push(box(2.1, 1.88, 2.76, 0, 1.5, 0.94, 0x236465), box(2, 0.75, 2.5, 0, 0.94, -1.7, 0x236465),
        box(1.91, 0.94, 1.22, 0, 1.77, -1.04, trim), box(2, 0.1, 1.29, 0, 2.26, -1.04, 0x236465));
      for (const x of [-0.94, 0.94]) for (const z of [-2.2, 1.6]) {
        body.push(paint(new THREE.CylinderGeometry(0.46, 0.46, 0.3, 16).rotateZ(Math.PI / 2).translate(x, 0.46, z), trim));
      }
    }

    // The former vault opening becomes a recessed shop with a serving ledge, stock and card reader.
    const z = TRUCK_DOOR_BACK;
    body.push(box(1.38, 1.4, 0.06, 0, 1.6, z - 0.38, trim), box(1.5, 0.18, 0.48, 0, 0.99, z - 0.11, trim),
      box(1.53, 0.065, 0.55, 0, 1.11, z - 0.06, 0xd79248), box(1.32, 0.05, 0.31, 0, 1.61, z - 0.21, steel),
      box(0.5, 0.28, 0.21, -0.31, 1.78, z - 0.2, 0xad3b29), box(0.1, 0.05, 0.13, -0.31, 1.94, z - 0.2, trim),
      box(0.06, 0.2, 0.01, -0.31, 1.78, z - 0.09, 0xfff5cb), box(0.2, 0.06, 0.01, -0.31, 1.78, z - 0.08, 0xfff5cb),
      box(0.24, 0.22, 0.14, 0.42, 1.25, z + 0.06, trim));
    const glow = [box(0.18, 0.09, 0.01, 0.42, 1.29, z + 0.135, 0x59edc7),
      box(1.3, 0.045, 0.08, 0, 2.16, z + 0.05, 0xffe9ad)];
    for (const [x, y] of [[-0.32, 1.3], [0.3, 1.79]] as const) {
      body.push(box(0.5, 0.31, 0.26, x, y, z - 0.2, 0x687645), box(0.52, 0.05, 0.28, x, y + 0.12, z - 0.2, 0x9c9b58));
      for (const dx of [-0.16, 0.16]) body.push(box(0.04, 0.31, 0.29, x + dx, y, z - 0.2, trim));
    }
    for (let i = 0; i < 10; i++) body.push(box(0.15, 0.1, 0.46, i * 0.15 - 0.675, 2.23, z - 0.05, i % 2 ? trim : amber));

    // Both roof faces and both flanks share one lit sign. No point lights or animated materials.
    body.push(box(1.86, 0.48, 0.18, 0, 2.68, 0.8, trim));
    const signs: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      body.push(box(0.07, 1.36, 0.45, side * 0.68, 1.59, z - 0.17, trim),
        box(0.06, 0.6, 2.26, side * 1.07, 1.75, 1.45, trim), box(0.02, 0.065, 2.72, side * 1.06, 1.32, 1.27, amber),
        box(0.2, 0.065, 0.23, side * 0.82, 2.47, 2.32, trim));
      glow.push(paint(new THREE.CylinderGeometry(0.07, 0.09, 0.13, 12).translate(side * 0.82, 2.56, 2.32), amber));
      signs.push(new THREE.PlaneGeometry(1.8, 0.45).rotateY(side < 0 ? Math.PI : 0).translate(0, 2.68, 0.8 + side * 0.092),
        new THREE.PlaneGeometry(2.2, 0.55).rotateY(side * Math.PI / 2).translate(side * 1.102, 1.75, 1.45));
    }
    const map = canvasTexture(512, 128, (c) => {
      c.fillStyle = '#072d32';
      c.fillRect(0, 0, 512, 128);
      c.strokeStyle = '#ffbc4e';
      c.lineWidth = 7;
      c.strokeRect(5, 5, 502, 118);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillStyle = '#ffbc4e';
      fitText(c, '⇄', 62, 64, 90, 80);
      c.fillStyle = '#fffae7';
      fitText(c, 'MERCHANT', 298, 68, 76, 382);
    });
    this.owned.push(map);
    this.batch(body, new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.16, roughness: 0.7 }), profile.propShadows);
    this.batch(glow, new THREE.MeshBasicNodeMaterial({ vertexColors: true }));
    this.batch(signs, new THREE.MeshBasicNodeMaterial({ map }));
    // Keep the signs and counter hidden until the vehicle's materials are ready too.
    await this.compile(this.content).catch((e: unknown) => console.warn('Merchant warm-up failed', e));
    if (this.disposed) return;
    this.ready = true;
    this.group.visible = this.parked;
  }

  private batch(parts: THREE.BufferGeometry[], material: THREE.Material, shadow = false): void {
    const geometry = mergeGeometries(parts, false)!;
    for (const part of parts) part.dispose();
    this.owned.push(geometry, material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = mesh.receiveShadow = shadow;
    this.content.add(mesh);
  }
}

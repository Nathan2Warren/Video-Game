import * as THREE from 'three/webgpu';
import type { QualityTier } from './quality';
import type { Rig } from './ragdoll/rig';
import type { HitPlace, Wound } from './wounds';
import { advance, nearestSite, selectDetail, soak, type Site } from './wound-site';
import { projectSkin, sewRim } from './wound-surface';
import { clothNoise, injuryMaterial } from './wound-material';

function release(mesh: THREE.Mesh | undefined): void {
  if (!mesh) return;
  mesh.removeFromParent();
  mesh.geometry.dispose();
}

/** Shared render resources for the development preview. Wounds owns all per-life state. */
export class WoundArt {
  private noise: THREE.DataTexture | null;
  private material: THREE.MeshStandardNodeMaterial;
  private rim = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.69, side: THREE.DoubleSide });
  private frustum = new THREE.Frustum();
  private sphere = new THREE.Sphere(new THREE.Vector3(), 0.22);
  private view = new THREE.Matrix4();

  constructor(private tier: QualityTier, private camera: THREE.Camera,
    readonly immersed: (key: string) => boolean = () => false,
    private wetness: (key: string) => number = () => 0,
    readonly burned: (key: string) => boolean = () => false,
    private extreme = false) {
    this.noise = tier === 'low' ? null : clothNoise();
    this.material = injuryMaterial(this.noise);
  }

  locate(wounds: Wound[], key: string, place: HitPlace, big: boolean): { site: Site; match: Wound | undefined } {
    const { bone, part } = place;
    const inverse = bone.matrixWorld.clone().invert();
    const site = {
      part, point: place.at.clone().applyMatrix4(inverse), normal: place.normal.clone().transformDirection(inverse),
      up: new THREE.Vector3(0, 1, 0).transformDirection(inverse),
      stage: 0, spread: 0, stain: 1, detailed: false,
    };
    const match = nearestSite(wounds, key, site, bone.matrixWorld.getMaxScaleOnAxis());
    const previous = match?.site?.stage;
    advance(match?.site ?? site, big);
    if (match) {
      match.age = 0;
      match.big ||= big;
      if (previous !== match.site?.stage) this.dropRim(match);
    }
    return { site, match };
  }

  bind(w: Wound, rig: Rig): void {
    if (!w.site || !w.mesh.parent) return;
    const patch = projectSkin(rig, w.site, w.mesh.parent as THREE.Bone, this.material);
    // Non-Rocketbox bodies and seams keep their original bone mark.
    w.mesh.visible = !patch;
    if (!patch) return;
    w.patch = patch;
    w.mesh.position.copy(patch.anchor);
    const cloth = !['head', 'Lforearm', 'Rforearm'].includes(w.part);
    patch.mesh.userData.fabric = new THREE.Vector4(+cloth, w.seed % 337, 0, 0);
    patch.mesh.userData.injury = new THREE.Vector4(w.site.stage, w.site.spread, w.site.stain, 1);
  }

  private dropRim(w: Wound): void {
    // Retain only a scalar when culling. Re-entry while paused must not
    // move the strip or keep the old skeleton and vertex buffer alive.
    if (w.rim?.strip) w.stripAngle = w.rim.strip.angle;
    release(w.rim);
    w.rim = undefined;
    if (w.site) w.site.detailed = false;
  }

  detach(w: Wound): void {
    this.dropRim(w);
    release(w.patch?.mesh);
    w.patch = undefined;
  }

  /** Prefer the oldest nonresident or distant mark when the global cap is full. */
  eviction(wounds: Wound[]): number {
    const distance = this.tier === 'high' ? 13 : 9;
    const i = wounds.findIndex((w) => !w.mesh.parent ||
      w.mesh.getWorldPosition(this.sphere.center).distanceToSquared(this.camera.position) > distance * distance ||
      !this.frustum.intersectsSphere(this.sphere));
    return i < 0 ? 0 : i;
  }

  update(wounds: Wound[], dt: number): void {
    this.frustum.setFromProjectionMatrix(this.view.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse), this.camera.coordinateSystem);
    const near = [];
    for (const w of wounds) {
      const site = w.site;
      if (!site) continue;
      soak(site, dt, this.immersed(w.key));
      const patch = w.patch;
      if (!patch) continue;
      patch.mesh.userData.injury.set(site.stage, site.spread, site.stain, Math.max(0, 1 - w.age / 32));
      patch.mesh.userData.fabric.z = this.wetness(w.key);
      if (this.tier === 'low' || !patch.tailored || site.stage < 2) continue;
      w.mesh.getWorldPosition(this.sphere.center);
      if (this.frustum.intersectsSphere(this.sphere)) {
        near.push({ key: w.key, id: w.id, age: w.age, site, distance: this.sphere.center.distanceTo(this.camera.position) });
      }
    }
    const selected = selectDetail(this.tier, near);
    const owners = new Map<string, number>();
    if (this.extreme) {
      for (const w of wounds) {
        if (selected.has(w.id) && w.site?.stage === 3 && w.patch?.detail) {
          owners.set(w.key, Math.max(w.id, owners.get(w.key) ?? 0));
        }
      }
    }
    for (const w of wounds) {
      if (!w.site || !w.patch) continue;
      const loose = owners.get(w.key) === w.id;
      if (w.rim && (!selected.has(w.id) || !!w.rim.strip !== loose)) this.dropRim(w);
      if (selected.has(w.id) && !w.rim) {
        const rim = sewRim(w.patch, w.site.stage, w.seed % 337, this.rim, loose);
        if (!rim) w.patch.tailored = false;
        else {
          if (rim.strip && w.stripAngle !== undefined) {
            rim.strip.angle = w.stripAngle;
            rim.strip.pose(rim);
          }
          w.rim = rim;
          w.site.detailed = true;
        }
      }
      if (w.rim?.strip && w.mesh.parent) {
        const tilt = this.sphere.center.copy(w.site.normal).transformDirection(w.mesh.parent.matrixWorld).y;
        w.rim.strip.update(w.rim, tilt, dt);
      }
    }
  }

  dispose(): void {
    this.noise?.dispose();
    this.material.dispose();
    this.rim.dispose();
  }
}

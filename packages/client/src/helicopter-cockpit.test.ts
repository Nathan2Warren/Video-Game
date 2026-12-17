import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { VehicleModel } from '@game/shared';
import { CockpitMask } from './cockpit-mask';
import { bankCamera } from './helicopter-cockpit';
import { HAWK_OFFSET, helicopterCabin, helicopterLever } from './helicopter-cockpit-model';
import { SCREEN_ONLY_LAYER } from './screen-only';
import { SHADOW_ONLY_LAYER } from './shadow-casters';

describe('helicopter cockpits', () => {
  it('leaves the windscreen and side windows open at each eye, with the dash below', () => {
    const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    for (const hawk of [false, true]) for (const low of [false, true]) {
      const cabin = new THREE.Mesh(helicopterCabin(hawk, low), material);
      for (const x of hawk ? [-HAWK_OFFSET, HAWK_OFFSET] : [0]) {
        const eye = new THREE.Vector3(x, 0, 0);
        const hits = (dx: number, dy: number, dz: number) =>
          new THREE.Raycaster(eye, new THREE.Vector3(dx, dy, dz).normalize()).intersectObject(cabin);
        // Keep the gunsight, Black Hawk projection and a margin below the aiming point unobstructed.
        for (const dx of [-0.28, 0, 0.28]) {
          for (const dy of [-0.09, 0, 0.23]) expect(hits(dx, dy, -1)).toHaveLength(0);
        }
        if (!hawk) {
          // The lower front station is beyond the pilot's dash and just beneath the sight.
          expect(hits(0, -0.125, -1)[0]!.distance).toBeGreaterThan(1.25);
          expect(hits(0, -0.125, -1)[0]!.distance).toBeLessThan(1.8);
        }
        expect(hits(1, 0, 0)).toHaveLength(0);
        expect(hits(-1, 0, 0)).toHaveLength(0);
        expect(hits(0, -0.4, -1)[0]!.distance).toBeGreaterThan(0.6);
      }
      cabin.geometry.dispose();
    }
    for (const collective of [false, true]) {
      const geometry = helicopterLever(collective);
      geometry.computeBoundingSphere();
      expect(geometry.boundingSphere!.radius).toBeGreaterThan(0.2);
      geometry.dispose();
    }
    material.dispose();
  });

  it('keeps the frames and linked controls lighter on Low', () => {
    for (const hawk of [true, false]) {
      const triangles = (low: boolean) => {
        const cabin = helicopterCabin(hawk, low);
        const stick = helicopterLever(false, low);
        const lever = helicopterLever(true, low);
        const count = (g: THREE.BufferGeometry) => (g.index?.count ?? g.getAttribute('position').count) / 3;
        // The controls and panel are drawn once per seat. Only the Black Hawk has a projection.
        const total = count(cabin) + (hawk ? 2 : 1) * (count(stick) + count(lever) + 2) + (hawk ? 2 : 0);
        for (const geometry of [cabin, stick, lever]) geometry.dispose();
        return total;
      };
      const medium = triangles(false);
      expect(triangles(true)).toBeLessThan(medium * 0.5);
      expect(medium).toBeLessThan(hawk ? 55000 : 36000);
    }
  });

  it('banks the horizon without turning the pilot’s aim', () => {
    const camera = new THREE.PerspectiveCamera();
    const pose = { id: 80, model: VehicleModel.Apache, x: 0, y: 11, z: 0, pitch: 0.26, yaw: 1.45, roll: 0.35, steer: 1, shift: 0, siren: false, health: 250, wrecked: false };
    for (const offset of [0, 1.4, -1.4]) {
      camera.rotation.set(-0.3, pose.yaw + offset, 0, 'YXZ');
      const before = camera.getWorldDirection(new THREE.Vector3());
      bankCamera(camera, pose);
      expect(camera.getWorldDirection(new THREE.Vector3()).distanceTo(before)).toBeLessThan(1e-6);
      if (!offset) expect(camera.rotation.z).toBeCloseTo(-pose.roll);
    }
  });

  it('restores exterior and player draw layers exactly after a cockpit frame', () => {
    const mask = new CockpitMask();
    const hull = new THREE.Mesh();
    const pilot = new THREE.Mesh();
    pilot.layers.set(SCREEN_ONLY_LAYER);
    hull.add(pilot);
    const original = [hull.layers.mask, pilot.layers.mask];
    hull.traverse(mask.hide);
    expect(hull.layers.isEnabled(0)).toBe(false);
    expect(hull.layers.isEnabled(SHADOW_ONLY_LAYER)).toBe(true);
    expect(pilot.layers.isEnabled(SCREEN_ONLY_LAYER)).toBe(false);
    mask.restore();
    expect([hull.layers.mask, pilot.layers.mask]).toEqual(original);
  });
});

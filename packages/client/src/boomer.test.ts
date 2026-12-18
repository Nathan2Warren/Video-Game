import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { ZOMBIE_LOOK } from '@game/shared';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import type { AssetLibrary } from './assets';
import { BoomerBodies } from './boomer-body';
import { PedestrianView } from './pedestrians-view';
import { DistantInfected } from './distant-infected';
import { infect, poseInfected, unposeInfected } from './infected';
import { buildForms } from './infected-forms';
import { loadGlb } from './test/glb';

describe('Boomer silhouette', () => {
  it.each([true, false])('keeps amber growths small and leaves the torso to the rig with wounds = %s', (wounds) => {
    const sections = buildForms(wounds).filter(s => s.strain === 'boomer');
    const sacs = sections.filter(s => s.accent);
    expect(sacs.some(s => s.path.some(([, y, z]) => y > 0 && z < 0))).toBe(true);
    expect(sacs.some(s => s.path.some(([, y, z]) => y > 0 && z > 0))).toBe(true);
    expect(sacs.some(s => s.mount === 'belly' && s.path[0]![0] < 0)).toBe(true);
    expect(sacs.some(s => s.mount === 'belly' && s.path[0]![0] > 0)).toBe(true);
    expect(sections.every(s => s.path.every(([, , , r, d = r]) => Math.max(r, d) < 10))).toBe(true);
    expect(sections.length).toBeLessThanOrEqual(34);
  });

  it('reshapes the clothing and legs once without changing the civilian scan, UVs or rig', async () => {
    const original = (await loadGlb('models/characters/civilian-37.glb')).scene;
    const bodies = new BoomerBodies();
    const a = clone(original), b = clone(original);
    const body = (model: THREE.Object3D) => (model.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh).geometry;
    const source = body(original);
    const rest = source.getAttribute('position');
    const snapshot = rest.array.slice();
    infect(a);
    infect(b);
    const shirt = (model: THREE.Object3D) => (model.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh).material as THREE.Material;
    const regular = shirt(a);
    bodies.dress(a);
    bodies.dress(b);
    const g = body(a);
    expect(g).not.toBe(source);
    expect(shirt(a)).not.toBe(regular);
    expect(shirt(a)).toBe(shirt(b));
    const cloth = g.getAttribute('clothUV');
    expect(cloth.count).toBe(g.getAttribute('position').count);
    expect(cloth.count).toBeGreaterThan(rest.count);
    // The loose hem is part of the original skinned draw.
    expect(cloth.getZ(rest.count)).toBeLessThan(-80);
    expect(g.index!.count).toBeGreaterThan(source.index!.count);
    expect(body(b)).toBe(g);
    expect(rest.array).toEqual(snapshot);
    for (const attribute of ['skinIndex', 'skinWeight', 'uv']) {
      expect(g.getAttribute(attribute).array.slice(0, source.getAttribute(attribute).array.length)).toEqual(source.getAttribute(attribute).array);
    }
    const shape = g.getAttribute('position');
    let belly = 0, thigh = 0;
    for (let i = 0; i < rest.count; i++) {
      const y = rest.getY(i);
      if (y > 1 && y < 1.24 && Math.abs(rest.getX(i)) < 0.18) belly = Math.max(belly, -shape.getZ(i));
      if (y > .56 && y < .8) thigh = Math.max(thigh, Math.abs(shape.getX(i)));
      if (y < .04) expect(shape.getY(i)).toBeCloseTo(y, 5);
    }
    expect(belly).toBeGreaterThan(.5);
    expect(thigh).toBeGreaterThan(.31);
    const release = vi.spyOn(g, 'dispose');
    const releaseShirt = vi.spyOn(shirt(a), 'dispose');
    bodies.dispose();
    expect(release).toHaveBeenCalledOnce();
    expect(releaseShirt).toHaveBeenCalledOnce();
  });

  it.each(['during loading', 'before culling'])('keeps the heavy body when a late Boomer role expires %s', async (when) => {
    const scan = (await loadGlb('models/characters/civilian-37.glb')).scene;
    const instantiate = vi.fn(async () => clone(scan));
    const assets = { has: () => true, instantiate, clipSet: async () => null } as unknown as AssetLibrary;
    const texture = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockReturnValue(new THREE.Texture());
    const material = new THREE.MeshBasicMaterial();
    const view = new PedestrianView(assets, material, 2, 50, 5);
    const ped = { id: 7, look: ZOMBIE_LOOK, health: 50, running: false, x: 0, y: 0, z: -5, yaw: 0, down: false };
    const role = { id: 7, strain: 'boomer', action: 'idle', until: 0, victim: 0, aim: 0 } as const;
    const camera = new THREE.PerspectiveCamera();
    const draw = () => view.update([ped], camera, 1 / 60);
    const loaded = () => vi.waitFor(() => expect(view.infectedFit(ped.id)).not.toBeNull());
    const geometry = () => (view.group.getObjectByProperty('isSkinnedMesh', true) as THREE.SkinnedMesh).geometry;
    try {
      draw();
      view.setInfectedRoles([role]);
      draw();
      if (when === 'before culling') await loaded();
      else expect(view.infectedFit(ped.id)).toBeNull();
      expect(instantiate).toHaveBeenLastCalledWith('characters/civilian-37', 0);
      view.setInfectedRoles([role]);
      draw();
      ped.health = 0;
      view.setInfectedRoles([]);
      draw();
      await loaded();
      expect(instantiate).toHaveBeenCalledTimes(2);
      const heavy = geometry();
      expect(heavy.hasAttribute('clothUV')).toBe(true);
      if (when === 'before culling') {
        camera.position.z = 100;
        draw();
        expect(view.infectedFit(ped.id)).toBeNull();
        camera.position.z = 0;
        draw();
        await loaded();
        expect(instantiate).toHaveBeenLastCalledWith('characters/civilian-37', 0);
        expect(geometry()).toBe(heavy);
      }
    } finally {
      view.dispose();
      material.dispose();
      texture.mockRestore();
    }
  });

  it('keeps the walking hands apart across both lead sides on the street rig', async () => {
    const root = (await loadGlb('models/characters/civilian-37.glb')).scene;
    const left = root.getObjectByName('Bip01_L_Hand')!;
    const right = root.getObjectByName('Bip01_R_Hand')!;
    for (const seed of [0, 1]) {
      poseInfected(root, { strain: 'boomer', time: 1, yaw: 0, running: false, seed, lunge: 0 });
      const span = left.getWorldPosition(new THREE.Vector3()).x - right.getWorldPosition(new THREE.Vector3()).x;
      // The hoodie is 96 cm across. Leave each wrist at least 4 cm beyond the side seam.
      expect(Math.abs(span)).toBeGreaterThan(1.04);
      unposeInfected(root);
    }
  });

  it('keeps both wrists visible on the simplified crowd body', () => {
    const crowd = new DistantInfected();
    const ped = { id: 1, look: ZOMBIE_LOOK, health: 50, running: false, x: 0, y: 0, z: -5, yaw: 0, down: false };
    const role = { id: 1, strain: 'boomer', action: 'idle', until: 0, victim: 0, aim: 0 } as const;
    crowd.update([ped], new Set(), new Map([[1, role]]), new THREE.Vector3(), 50, 1, 1 / 60);
    const fit = crowd.fit(1)!;
    // Check the actual world placement, including the anchor's first frame away from the origin.
    const belly = fit.belly!.localToWorld(new THREE.Vector3(0, -.33, -.5));
    expect(belly.distanceTo(new THREE.Vector3(0, .96, -5.55))).toBeLessThan(.08);
    for (const arm of [fit.leftForearm!, fit.rightForearm!]) {
      const wrist = fit.chest.worldToLocal(arm.localToWorld(new THREE.Vector3(0, .28, 0)));
      expect(Math.abs(wrist.x)).toBeGreaterThan(.65);
    }
    crowd.dispose();
  });
});

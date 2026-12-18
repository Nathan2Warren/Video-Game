import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { ZOMBIE_BRUTE_LOOK, ZOMBIE_LOOK, ZOMBIE_STOMP_RADIUS, type PedSnapshot } from '@game/shared';
import { buildForms } from './infected-forms';
import { infect } from './infected';
import { loadGlb } from './test/glb';
import { PedestrianView } from './pedestrians-view';

describe('Brute in the horde', () => {
  it('uses a double-height, wider body and its own shared material without recolouring the street or the other infected', () => {
    const source = new THREE.MeshStandardMaterial();
    const skins = new Map<THREE.Material, THREE.Material>();
    const body = () => new THREE.Mesh(new THREE.BoxGeometry(), source);
    const walker = body(), a = body(), b = body();
    infect(walker);
    infect(a, skins);
    infect(b, skins);
    expect(a.material).toBe(b.material);
    expect(a.material).not.toBe(walker.material);
    expect(a.material.color.getHex()).toBe(0xffffff);
    expect(walker.material.color.getHex()).toBe(0xffffff);
    expect(source.color.getHex()).toBe(0xffffff);
    expect(walker.scale.toArray()).toEqual([1, 1, 1]);
    expect(a.scale.y).toBe(2 * walker.scale.y);
    expect(a.scale.x).toBeGreaterThan(a.scale.y);
  });

  it.each([true, false])('replaces the hoodie with a skinned, tapered torso, wounds enabled = %s', async (wounds) => {
    const { scene } = await loadGlb('models/characters/civilian-37.glb');
    const body = scene.getObjectsByProperty('isSkinnedMesh', true)
      .find(mesh => (mesh as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>).material.name === 'm023_body') as THREE.SkinnedMesh<THREE.BufferGeometry, THREE.Material>;
    const a = body.clone(), b = body.clone();
    const skins = new Map<THREE.Material, THREE.Material>();
    infect(a, skins, wounds);
    infect(b, skins, wounds);
    expect(a.material.name).toBe('brute_body');
    expect(a.material).toBe(b.material);
    expect(a.geometry).toBe(b.geometry);
    expect(a.geometry).not.toBe(body.geometry);
    expect(body.material.name).toBe('m023_body');
    expect(a.skeleton).toBe(body.skeleton);
    expect(buildForms(wounds).some(s => s.strain === 'brute')).toBe(false);

    const g = a.geometry;
    const points = g.getAttribute('position');
    const weights = g.getAttribute('skinWeight');
    const v = new THREE.Vector3();
    let waist = 0, shoulders = 0, left = 0, right = 0;
    for (let i = 0; i < points.count; i++) {
      v.fromBufferAttribute(points, i);
      const total = weights.getX(i) + weights.getY(i) + weights.getZ(i) + weights.getW(i);
      if (Math.abs(total - 1) > .01) throw Error('Unweighted Brute vertex');
      if (g.getAttribute('bruteShade').getX(i) <= 0) continue;
      if (Math.abs(v.y - 1.01) < .01 && Math.abs(v.x) < .3) waist = Math.max(waist, Math.abs(v.x));
      if (Math.abs(v.y - 1.4) < .05) shoulders = Math.max(shoulders, Math.abs(v.x));
      if (Math.abs(v.y - 1.34) < .04 && Math.abs(v.x) < .18) {
        if (v.x < -.04) left = Math.max(left, -v.z);
        if (v.x > .04) right = Math.max(right, -v.z);
      }
    }
    expect(waist).toBeGreaterThan(.14);
    expect(shoulders).toBeGreaterThan(waist * 2);
    expect(Math.min(left, right)).toBeGreaterThan(.25);
    const release = vi.spyOn(g, 'dispose');
    body.geometry.dispose();
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps the head at double height in the simplified crowd and locates a chest hit below it', () => {
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), 0, 50);
    const camera = new THREE.PerspectiveCamera();
    const walker: PedSnapshot = { id: 4, x: 0, y: 1, z: -6, health: 50, yaw: 0, look: ZOMBIE_LOOK, running: false, down: false };
    const brute = { ...walker, id: 5, x: 2, look: ZOMBIE_BRUTE_LOOK };
    view.update([walker, brute], camera, 1 / 60);
    const head = (id: number) => view.infectedFit(id)!.head.getWorldPosition(new THREE.Vector3()).y - walker.y;
    expect(head(brute.id)).toBeCloseTo(2 * head(walker.id), 1);
    const fit = view.infectedFit(brute.id)!;
    for (const arm of [fit.leftForearm!, fit.rightForearm!]) {
      const elbow = fit.chest.worldToLocal(arm.getWorldPosition(new THREE.Vector3()));
      expect(Math.abs(elbow.x)).toBeGreaterThan(0.34);
    }
    const chest = new THREE.Vector3();
    expect(view.infectedImpact(brute.id, 'chest', 2.7, chest)).toBe(true);
    expect(chest.y - brute.y).toBeCloseTo(2.7, 1);
    view.dispose();
  });

  it('shows the whole hazard even before models load, and clears it after a knock or a lost snapshot', () => {
    const view = new PedestrianView(null, new THREE.MeshBasicMaterial(), 0, 50);
    const camera = new THREE.PerspectiveCamera();
    const p: PedSnapshot = { id: 1, x: 1, y: 0, z: -2, health: 127, yaw: 0, look: ZOMBIE_BRUTE_LOOK, running: false, down: false, bite: true };
    view.update([p], camera, 1 / 60);
    const ring = view.group.children.find((m) => m instanceof THREE.Mesh && m.geometry instanceof THREE.RingGeometry) as THREE.Mesh<THREE.RingGeometry>;
    expect(ring.visible).toBe(true);
    expect(ring.geometry.parameters.outerRadius).toBe(ZOMBIE_STOMP_RADIUS);
    expect(ring.position.x).toBe(p.x);
    expect(ring.position.z).toBe(p.z);
    for (const stopped of [{ down: true }, { crawl: true }, { health: 0 }, { bite: false }]) {
      view.update([{ ...p, ...stopped }], camera, 1 / 60);
      expect(ring.visible).toBe(false);
    }
    view.update([p], camera, 1 / 60);
    expect(ring.visible).toBe(true);
    view.update([], camera, 1 / 60);
    expect(ring.visible).toBe(false);
    view.dispose();
    expect(ring.parent).toBeNull();
  });
});

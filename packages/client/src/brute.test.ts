import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ZOMBIE_BRUTE_LOOK, ZOMBIE_LOOK, ZOMBIE_STOMP_RADIUS, type PedSnapshot } from '@game/shared';
import { buildForms } from './infected-forms';
import { infect } from './infected';
import { PedestrianView } from './pedestrians-view';

describe('Brute in the horde', () => {
  it('uses a double-height, wider body and its own shared tint without recolouring the street or the other infected', () => {
    const source = new THREE.MeshStandardMaterial();
    const skins = new Map<THREE.Material, THREE.Material>();
    const body = () => new THREE.Mesh(new THREE.BoxGeometry(), source);
    const walker = body(), a = body(), b = body();
    infect(walker);
    infect(a, skins);
    infect(b, skins);
    expect(a.material).toBe(b.material);
    expect(a.material).not.toBe(walker.material);
    expect(a.material.color.r).toBeGreaterThan(a.material.color.g);
    expect(walker.material.color.getHex()).toBe(0xffffff);
    expect(source.color.getHex()).toBe(0xffffff);
    expect(walker.scale.toArray()).toEqual([1, 1, 1]);
    expect(a.scale.y).toBe(2 * walker.scale.y);
    expect(a.scale.x).toBeGreaterThan(a.scale.y);
  });

  it.each([true, false])('tapers the broad chest to the belt with wounds enabled = %s', (wounds) => {
    const chest = buildForms(wounds).filter(s => s.strain === 'brute' && s.mount === 'chest');
    // On the vertical torso only, the fourth coordinate is the half-width in centimetres.
    const torso = chest.find(s => s.path.every(([x]) => x === 0) && s.path[0]![1] <= -35)!.path;
    const waist = torso.find(([, y]) => y >= -32)![3];
    const ribs = torso.find(([, y]) => y >= -18)![3];
    const upper = torso.find(([, y]) => y >= 0)![3];
    expect(waist).toBeLessThan(ribs);
    expect(ribs).toBeLessThan(upper);
    expect(upper).toBeGreaterThanOrEqual(2 * waist);
    for (const side of [-1, 1]) {
      // Both pecs project well beyond the rib cage and rise toward the outer shoulder.
      expect(chest.some(s => s.path.some(([x, , z, width, depth]) =>
        side * x > 5 && width >= 15 && z - (depth ?? width) <= -30)
        && s.path.some(([x, y]) => side * x >= 30 && y >= 10))).toBe(true);
    }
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

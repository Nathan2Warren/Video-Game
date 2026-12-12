import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { ZOMBIE_BRUTE_LOOK, ZOMBIE_STOMP_RADIUS, type PedSnapshot } from '@game/shared';
import { infect } from './infected';
import { PedestrianView } from './pedestrians-view';

describe('Brute in the horde', () => {
  it('uses a wider body and its own shared tint without recolouring the street or the other infected', () => {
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
    expect(a.scale.x).toBeGreaterThan(walker.scale.x);
    expect(a.scale.y).toBe(walker.scale.y);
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

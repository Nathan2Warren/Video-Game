import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { CASEMATE, CASEMATE_LANDING, FORT_CENTRE, FORT_GATE_SIDE, FORT_SIDES, FORT_WALKWAY, bastionMiddle, fortBastion, fortPoint } from '@game/shared';
import type { AssetLibrary } from './assets';
import { FortView } from './fort-view';

describe('Fort Boomer paving', () => {
  it('tiles the upper walkway and bastions in one world-space pattern, clear of the stairwells', () => {
    const fort = new FortView(false, 180);
    const deck = fort.group.getObjectByName('fort-deck') as THREE.Mesh;
    const { position, normal, uv } = deck.geometry.attributes;
    for (let i = 0; i < position!.count; i++) {
      if (normal!.getY(i) < 0.99) continue;
      expect(position!.getY(i)).toBeCloseTo(FORT_WALKWAY + 0.12);
      expect(uv!.getX(i)).toBe(position!.getX(i));
      expect(uv!.getY(i)).toBe(position!.getZ(i));
    }
    const paved = ({ x, z }: { x: number; z: number }) =>
      new THREE.Raycaster(new THREE.Vector3(x, FORT_WALKWAY + 1, z), new THREE.Vector3(0, -1, 0)).intersectObject(deck).length > 0;
    for (let side = 0; side < FORT_SIDES; side++) {
      const [x, z] = bastionMiddle(fortBastion(side));
      expect(paved({ x, z })).toBe(true);
      expect(paved(fortPoint(side, 0, CASEMATE.front))).toBe(true);
      const well = fortPoint(side, (CASEMATE_LANDING.to + CASEMATE.half) / 2, CASEMATE.back - CASEMATE.lane / 2);
      expect(paved(well)).toBe(side === FORT_GATE_SIDE);
    }
    fort.dispose();
  });

  it('loads the stone maps once on approach, leaves the trim alone and releases them on exit', async () => {
    const textures = { color: new THREE.Texture(), normal: new THREE.Texture(), orm: new THREE.Texture() };
    const material = vi.fn(() => ({ tile: 2 }));
    const releaseTexture = vi.fn();
    const assets = {
      material, releaseTexture,
      setMaps: () => ({ color: 'color', normal: 'normal', orm: 'orm' }),
      setTexture: async (file: keyof typeof textures) => textures[file],
    } as unknown as AssetLibrary;
    const fort = new FortView(true, 320, 120, assets, 1024);
    const deck = fort.group.getObjectByName('fort-deck') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
    const trim = fort.group.getObjectByName('fort-trim') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
    const camera = new THREE.Vector3(FORT_CENTRE.x, 12, FORT_CENTRE.z + 200);
    fort.update(camera);
    expect(material).not.toHaveBeenCalled();
    camera.z = FORT_CENTRE.z;
    fort.update(camera);
    fort.update(camera);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(material).toHaveBeenCalledExactlyOnceWith('court-pavers');
    expect(deck.material.map).toBe(textures.color);
    expect(deck.material.normalMap).toBe(textures.normal);
    expect(deck.material.roughnessMap).toBe(textures.orm);
    expect(trim.material.map).toBeNull();
    fort.dispose();
    for (const map of Object.values(textures)) expect(releaseTexture).toHaveBeenCalledWith(map);
  });
});

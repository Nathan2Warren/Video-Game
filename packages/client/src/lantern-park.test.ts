import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { PARK, PARK_CENTRE, PARK_STATICS } from '@game/shared';
import type { AssetLibrary } from './assets';
import { LanternParkView, parkPlanting } from './lantern-park';

/** Triangles per plant model (LOD0, from the pipeline's audit). */
const TRIS: Record<string, number> = {
  'props/park/ixora': 1206,
  'props/park/hibiscus': 1150,
  'props/park/bromeliad': 2693,
  'props/park/elephant-ear': 1514,
  'props/park/sago': 602,
  'props/park/monstera': 1400,
};

describe('Lantern Park planting', () => {
  it('reuses one draw and keeps every plant for range checks when the camera turns or zooms', async () => {
    const model = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const id = 'props/park/ixora';
    const assets = { has: (name: string) => name === id, gltf: async () => ({ scene: model }) } as unknown as AssetLibrary;
    const park = new LanternParkView(null, false, assets);
    const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 100);
    const { x, z } = PARK_CENTRE;
    camera.position.set(x, 1, z);
    park.update(camera.position);
    const bed = await vi.waitFor(() => {
      const group = park.group.getObjectByName(`instances:${id}`);
      expect(group?.children).toHaveLength(1);
      return group!;
    });
    const mesh = bed.children[0] as THREE.InstancedMesh;
    const placements = () => Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(i, matrix);
      return matrix;
    });
    const all = placements();
    const draw = (direction: number, zoom: number) => {
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      camera.lookAt(x, 1, z + direction);
      camera.updateMatrixWorld();
      const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
      const expected = all.filter((m) => frustum.intersectsBox(model.geometry.boundingBox!.clone().applyMatrix4(m)));
      mesh.onBeforeRender(null!, null!, camera, mesh.geometry, model.material, park.group);
      expect(placements()).toEqual(expected);
      mesh.onAfterRender(null!, null!, camera, mesh.geometry, model.material, park.group);
      expect(placements().map((m) => m.elements.join()).sort()).toEqual(all.map((m) => m.elements.join()).sort());
      return expected.length;
    };
    const north = draw(-1, 1);
    expect(north).toBeGreaterThan(0);
    expect(north).toBeLessThan(all.length);
    const version = mesh.instanceMatrix.version;
    draw(-1, 1);
    expect(mesh.instanceMatrix.version).toBe(version);
    expect(draw(-1, 3)).toBeLessThan(north);
    expect(draw(1, 1)).toBeGreaterThan(0);
    expect(draw(-1, 1)).toBe(north);
    park.dispose();
    model.geometry.dispose();
    model.material.dispose();
  });

  it('stays in the park or the overlook planters, and off the furniture', () => {
    for (const [, places] of parkPlanting()) {
      for (const p of places) {
        const inPark = p.x > PARK[0] && p.x < PARK[2] && p.z > PARK[1] && p.z < PARK[3];
        expect(inPark || p.x < -70, `${p.x},${p.z}`).toBe(true);
        if (p.y) continue;
        for (const b of PARK_STATICS) {
          const inside = Math.abs(p.x - b.x) < b.hx && Math.abs(p.z - b.z) < b.hz;
          expect(inside, `${p.x},${p.z} in ${JSON.stringify(b)}`).toBe(false);
        }
      }
    }
  });

  it('keeps the planting within its triangle budget: under 400k, and under 220k thinned for Low', () => {
    const total = (thin: boolean) => parkPlanting(thin).reduce((s, [id, places]) => s + TRIS[id]! * places.length, 0);
    expect(total(false)).toBeLessThan(400_000);
    expect(total(true)).toBeLessThan(220_000);
  });
});

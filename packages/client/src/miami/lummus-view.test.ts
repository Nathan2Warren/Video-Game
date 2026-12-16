import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { LUMMUS_DRESSING } from '@game/shared/miami-lummus';
import { PROFILES } from '../quality';
import { lummusMassing } from './lummus-massing';
import { LummusView } from './lummus-view';
import { MiamiBlockoutView } from './miami-blockout-view';

vi.mock('../beach-view', async (imports) => ({
  ...await imports<typeof import('../beach-view')>(),
  grassTexture: () => new THREE.Texture(),
}));

describe('Lummus Park facilities (#1446)', () => {
  it('follows each original solid through a cut, restore and tile unload, even with a stationary camera', () => {
    const root = new THREE.Group();
    const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const mat = new THREE.MeshBasicNodeMaterial();
    const mass = new MiamiBlockoutView(data, { asphalt: mat, paving: mat, sand: mat, grass: mat, massing: mat });
    const park = new LummusView(null, PROFILES.low);
    park.attachRestrooms(root);
    const camera = new THREE.Vector3();
    park.update(camera);
    lummusMassing.set(root, { data, view: mass });
    const facilities = [['sb-w255394301', 4.61], ['sb-w255402181', 3.48], ['sb-w255402110', 3.47]] as const;
    for (const [id, height] of facilities) {
      const b = data.ids.indexOf(id);
      expect(b).toBeGreaterThanOrEqual(0);
      const p = data.buildingPrism[b]!;
      // The shipped blockout quantises its surveyed heights to decimetres, then decodes into a Float32Array.
      expect(data.prismTop[p]).toBe(Math.fround(Math.round(height * 10) / 10));
      const ring = prismRings(data, p)[0]!;
      const [x, z] = ring[0]!;
      camera.set(x, 1.7, z);
      mass.update(x, z, Infinity, 160);
      park.update(camera);
      const mesh = park.group.getObjectByName('lummus-' + id) as THREE.Mesh;
      expect(mass.massingTriangles(b)).toBeGreaterThan(0);
      expect(mesh.visible).toBe(true);
      const g = mesh.geometry;
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeLessThanOrEqual(height + 0.5);
      expect(g.getAttribute('position').count / 3).toBeLessThan(6000);
      const positions = g.getAttribute('position');
      let maxDistance = 0;
      const edges = ring.map(([a, b], i) => {
        const [c, d] = ring[(i + 1) % ring.length]!;
        return new THREE.Line3(new THREE.Vector3(a, 0, b), new THREE.Vector3(c, 0, d));
      });
      const v = new THREE.Vector3();
      const q = new THREE.Vector3();
      for (let i = 0; i < positions.count; i++) {
        v.set(positions.getX(i), 0, positions.getZ(i));
        maxDistance = Math.max(maxDistance, Math.min(...edges.map((e) => e.closestPointToPoint(v, true, q).distanceTo(v))));
      }
      expect(maxDistance).toBeLessThan(0.5);
      mass.setCut(b, true);
      park.update(camera);
      expect(mesh.visible).toBe(false);
      mass.setCut(b, false);
      park.update(camera);
      expect(mesh.visible).toBe(true);
      mass.update(0, 0, Infinity, 0);
      park.update(camera);
      expect(mesh.visible).toBe(false);
    }
    const dispose = vi.fn();
    const mesh = park.group.getObjectByName('lummus-sb-w255402110') as THREE.Mesh;
    mesh.geometry.addEventListener('dispose', dispose);
    park.dispose();
    expect(park.group.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
    mass.dispose();
    mat.dispose();
  });

  it('draws nearby racks and shelters as two batches and lays every paver face up', () => {
    const park = new LummusView(null, PROFILES.low);
    const at = miamiToWorld(LUMMUS_DRESSING.racks[0]!, LUMMUS_DRESSING.racks[1]!);
    park.update(new THREE.Vector3(at.x, 2, at.z));
    for (const kind of ['racks', 'kiosks']) {
      const m = park.group.getObjectByName('lummus-' + kind) as THREE.InstancedMesh;
      expect(m.isInstancedMesh).toBe(true);
      expect(m.count).toBeGreaterThan(0);
      expect(m.count).toBeLessThan(4);
      expect(m.geometry.getAttribute('position').count / 3).toBeLessThan(600);
    }
    const border = park.group.getObjectByName('lummus-pavers') as THREE.Mesh;
    const g = border.geometry;
    expect(g.index!.count).toBeGreaterThan(0);
    const pos = g.getAttribute('position');
    for (let i = 0; i < g.index!.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i));
      const b = new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i + 1));
      const c = new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i + 2));
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    }
    park.update(new THREE.Vector3());
    expect(park.group.getObjectByName('lummus-kiosks')!.visible).toBe(false);
    park.dispose();
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { DOCK_LADDER_OUT, DOCK_LADDER_TREADS, FERRY_DOCKS, SPEEDBOAT, WATER_LEVEL, dockLadders } from '@game/shared';
import type { AssetManifest } from './assets';
import { buildFerryView } from './ferry-view';

describe('Water taxi docks (#1508)', () => {
  let model: GLTF;
  let sourceOverhead = 0;
  const labels: string[] = [];
  const assets = {
    has: (id: string) => id === 'boat-speedboat',
    gltf: vi.fn(async () => model),
  };
  beforeAll(async () => {
    // Exercise the game’s packed, quantised LOD where available. The unit job has only the larger source.
    const root = resolve(import.meta.dirname, '../../..');
    const manifestPath = join(root, 'dist-assets/manifest.json');
    const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) as AssetManifest : null;
    const lod = manifest?.models['boat-speedboat']?.lods[1];
    // The fallback GLB adds 9,067 triangles in place of LOD 1's 3,701 (dist-assets manifest).
    // Keep the same game budget in both jobs, including the full taxi awning and fittings.
    if (!lod) sourceOverhead = 9067 - 3701;
    const bytes = readFileSync(lod ? join(root, 'dist-assets', lod.file) : join(root, 'assets/models/boat-speedboat.glb'));
    model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  });
  beforeEach(() => {
    labels.length = 0;
    assets.gltf.mockClear();
    const ctx = {
      measureText: (text: string) => ({ width: text.length * 54 }),
      fillText: (text: string) => labels.push(text),
    };
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => ctx }) });
  });
  afterEach(() => vi.unstubAllGlobals());

  for (const dock of FERRY_DOCKS) {
    it(`keeps the ${dock.id} pier, lit boards and moored boat within the draw and geometry limits`, async () => {
      const view = buildFerryView(dock, assets);
      await Promise.resolve();
      expect(assets.gltf).toHaveBeenCalledWith('boat-speedboat', 1);
      expect(labels).toEqual(expect.arrayContaining(['WATER TAXI', 'EVERY 10 MIN', dock.name.toUpperCase(), 'TICKETS', 'FERRY TO']));
      for (const spot of dock.boarding) expect(labels).toContain(spot.label.replace(/^Ferry to /, '').toUpperCase());
      let triangles = 0;
      let draws = 0;
      const geometries: THREE.BufferGeometry[] = [];
      view.group.traverse((node) => {
        expect(node).not.toBeInstanceOf(THREE.Light);
        if (!(node instanceof THREE.Mesh)) return;
        const g = node.geometry;
        expect(Array.isArray(node.material)).toBe(false);
        const instances = node instanceof THREE.InstancedMesh ? node.count : 1;
        const buffers = Object.keys(g.attributes).length + (node instanceof THREE.InstancedMesh ? 1 : 0);
        expect(buffers, node.name).toBeLessThanOrEqual(8);
        triangles += (g.index?.count ?? g.getAttribute('position').count) * instances / 3;
        geometries.push(g);
        draws++;
      });
      expect(draws).toBe(6);
      expect(triangles - sourceOverhead).toBeLessThanOrEqual(20_000);
      const shelter = view.group.getObjectByName('ferry-shelter') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
      const boards = view.group.getObjectByName('signs:face') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
      expect(shelter.material.emissiveNode).toBeTruthy();
      expect(boards.material.emissiveNode).toBeTruthy();
      const lit = shelter.geometry.getAttribute('glow');
      const p = shelter.geometry.getAttribute('position');
      const bulbs = new Set<number>();
      for (let i = 0; i < lit.count; i++) if (lit.getX(i) > 1) bulbs.add(Math.round(p.getZ(i) + shelter.position.z));
      // The two pendants hang over the outer sides of the marked bays so they clear the lettering.
      expect(bulbs.size).toBe(2);
      for (const spot of dock.boarding) {
        const out = Math.sign(spot.z - dock.arrival.z);
        expect(bulbs.has(Math.round(spot.z + out * 0.95))).toBe(true);
      }

      const taxi = view.group.getObjectByName('ferry-taxi') as THREE.InstancedMesh;
      expect(taxi.isInstancedMesh).toBe(true);
      expect(taxi.count).toBe(1);
      const bounds = new THREE.Box3().setFromObject(taxi);
      const head = dock.deck[1];
      expect(bounds.min.x > head.east + 0.35 || bounds.max.x < head.west - 0.35).toBe(true);
      expect(bounds.max.z - bounds.min.z).toBeCloseTo(2 * SPEEDBOAT.halfLength, 1);
      const heights = new Set<number>();
      for (const t of [0, 1, 2, 3, 4, 5]) {
        view.update(t, t % 2);
        const surface = taxi.position.y + (WATER_LEVEL - SPEEDBOAT.keel);
        expect(Math.abs(surface - WATER_LEVEL)).toBeLessThan(0.1);
        heights.add(surface);
      }
      expect(heights.size).toBeGreaterThan(1);

      // Both treads meet the shared swim ladder. No mid-span piling blocks the swim up to them.
      const [ladder] = dockLadders(dock.deck);
      expect(ladder).toMatchObject({ z: head.north, nx: 0, nz: -1 });
      const front = head.north - DOCK_LADDER_OUT;
      const steps = new Set<number>();
      for (let i = 0; i < p.count; i++) {
        if (Math.abs(p.getZ(i) + shelter.position.z - front) > 0.1) continue;
        for (const h of DOCK_LADDER_TREADS) if (Math.abs(p.getY(i) + shelter.position.y - h) < 0.03) steps.add(h);
      }
      expect(steps.size).toBe(DOCK_LADDER_TREADS.length);
      const timber = view.group.getObjectByName('dock-timber') as THREE.Mesh;
      const pile = timber.geometry.getAttribute('position');
      for (let i = 0; i < pile.count; i++) {
        if (pile.getY(i) < WATER_LEVEL) expect(Math.hypot(pile.getX(i) - ladder!.x, pile.getZ(i) - front)).toBeGreaterThan(0.45);
      }
      const disposed = vi.fn();
      for (const g of geometries) g.addEventListener('dispose', disposed);
      view.dispose();
      view.dispose();
      expect(disposed).toHaveBeenCalledTimes(geometries.length);
      expect(view.group.children).toHaveLength(0);
    });
  }

  it('drops late hull loads and keeps the shared timber materials alive', async () => {
    const materials = { deck: new THREE.MeshStandardNodeMaterial(), timber: new THREE.MeshStandardNodeMaterial() };
    const disposed = vi.fn();
    for (const m of Object.values(materials)) m.addEventListener('dispose', disposed);
    const view = buildFerryView(FERRY_DOCKS[0]!, assets, materials);
    view.dispose();
    await Promise.resolve();
    expect(view.group.children).toHaveLength(0);
    expect(disposed).not.toHaveBeenCalled();
    for (const m of Object.values(materials)) m.dispose();
  });
});

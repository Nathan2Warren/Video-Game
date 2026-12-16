import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { AssetManifest } from '../assets';
import { miamiToWorld } from '@game/shared';
import { OCEAN_DRIVE_CAFES, odCafeStrings } from '@game/shared/miami-ocean-drive-cafes';
import { PROFILES } from '../quality';
import { OCEAN_DRIVE_CAFE_MODEL, OceanDriveCafesView } from './ocean-drive-cafes-view';

/** Triangles a mesh draws now (instances counted). */
function triangles(o: THREE.Object3D): number {
  let n = 0;
  o.traverse((c) => {
    const m = c as THREE.Mesh;
    if (!m.isMesh || !m.visible) return;
    const per = (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
    n += per * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
  });
  return n;
}

describe('Ocean Drive café terraces view (#1449)', () => {
  // Exercise the headless atlas path even when a shared worker inherited a partial DOM.
  beforeEach(() => { vi.stubGlobal('document', undefined); });
  afterEach(() => { vi.unstubAllGlobals(); });

  const at8th = (): THREE.Vector3 => {
    // On the west sidewalk near 8th Street (the `ocean-drive` place link's block): the table nearest its middle. (Since
    // the widened kerb, 7th to 8th has no terrace; the nearest stands within a block of it.)
    const t = OCEAN_DRIVE_CAFES.tables;
    let i = 0;
    for (let k = 0; k < t.length; k += 5) if (Math.abs(t[k + 1]! + 330) < Math.abs(t[i + 1]! + 330)) i = k;
    expect(Math.abs(t[i + 1]! + 330)).toBeLessThan(120);
    const w = miamiToWorld(t[i]!, t[i + 1]!);
    return new THREE.Vector3(w.x, 2, w.z);
  };

  it('draws in four meshes on Low within its triangle share, and nothing far from Ocean Drive', () => {
    const view = new OceanDriveCafesView(null, PROFILES.low);
    view.update(at8th());
    expect(view.draws).toBeLessThanOrEqual(4);
    expect(view.draws).toBeGreaterThanOrEqual(4);
    // Well inside the 6-draw allowance and a small share of Low's 800k triangles.
    expect(triangles(view.group)).toBeLessThan(80_000);
    // Far away, only the merged mesh (stands, boards, lights) stays.
    const far = miamiToWorld(-3000, 2000);
    view.update(new THREE.Vector3(far.x, 2, far.z));
    expect(view.draws).toBe(1);
    view.dispose();
    expect(view.group.children.length).toBe(0);
  });

  it('loads the fitted furniture, retains both menu faces and frees only the view’s own meshes', async () => {
    // Check the packed model, including its quantised node transforms. Unit jobs have only the source.
    const root = resolve(import.meta.dirname, '../../../..');
    const path = join(root, 'dist-assets/manifest.json');
    const manifest = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as AssetManifest : null;
    const lod = manifest?.models[OCEAN_DRIVE_CAFE_MODEL]?.lods[0];
    const bytes = readFileSync(lod ? join(root, 'dist-assets', lod.file) : join(root, 'assets/models', OCEAN_DRIVE_CAFE_MODEL + '.glb'));
    const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const shared = (model.scene.getObjectByName('Canopy') as THREE.Mesh).geometry;
    const released = vi.spyOn(shared, 'dispose');
    const assets = { has: (id: string) => id === OCEAN_DRIVE_CAFE_MODEL, gltf: vi.fn(async () => model) };
    const view = new OceanDriveCafesView(null, PROFILES.low, assets);
    view.update(at8th());
    await view.ready;
    view.update(at8th());
    expect(assets.gltf).toHaveBeenCalledWith(OCEAN_DRIVE_CAFE_MODEL);
    expect(view.draws).toBe(4);
    expect(triangles(view.group)).toBeLessThan(80_000);
    const shade = (view.group.getObjectByName('od-cafe-umbrellas') as THREE.InstancedMesh).geometry;
    shade.computeBoundingBox();
    expect(shade.boundingBox!.max.y).toBeCloseTo(2.627, 2);
    expect(shade.boundingBox!.min.y).toBeCloseTo(1.876, 2);
    const uv = (view.group.getObjectByName('od-cafe-static') as THREE.Mesh).geometry.getAttribute('uv');
    let menus = 0;
    for (let i = 0; i < uv.count; i++) if (uv.getY(i) > 0.001) menus++;
    expect(menus).toBe(12 * OCEAN_DRIVE_CAFES.boards.length / 4);
    const freed = vi.spyOn(shade, 'dispose');
    view.dispose();
    expect(freed).toHaveBeenCalledOnce();
    expect(released).not.toHaveBeenCalled();
    const late = new OceanDriveCafesView(null, PROFILES.low, assets);
    late.dispose();
    await late.ready;
    expect(late.group.children).toHaveLength(0);
  });

  it('keeps the terrace when a model fetch fails', async () => {
    const view = new OceanDriveCafesView(null, PROFILES.low, { has: () => true, gltf: async () => { throw new Error('offline'); } });
    await view.ready;
    view.update(at8th());
    expect(view.draws).toBe(4);
    view.dispose();
  });

  it('lights the string bulbs and the coves by vertex glow only (no lights)', () => {
    const view = new OceanDriveCafesView(null, PROFILES.low);
    let lights = 0;
    view.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights++;
    });
    expect(lights).toBe(0);
    const merged = view.group.children.find((c) => c.name === 'od-cafe-static') as THREE.Mesh;
    const glow = merged.geometry.getAttribute('glow');
    let lit = 0;
    for (let i = 0; i < glow.count; i++) if (glow.getX(i) > 0) lit++;
    // Every bulb (an octahedron: 24 vertices), every cove strip (a box: 36) and each stand's lamp.
    const spans = odCafeStrings(OCEAN_DRIVE_CAFES).length / 4;
    expect(lit).toBeGreaterThan(spans * 4 * 24);
    expect(lit).toBeGreaterThan((OCEAN_DRIVE_CAFES.coves.length / 5) * 36);
    view.dispose();
  });
});

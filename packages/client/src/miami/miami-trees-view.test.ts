import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MIAMI_LANDS, groundFieldOf, miamiToWorld, resolvePlace, CITY_WITH_BASE } from '@game/shared';
import { PEPPER, PEPPER_APRON_RADIUS } from '@game/shared/miami-bayfront';
import { MIAMI_TREE_SOURCES, MIAMI_TREE_SPECIES, treeRecordsOf } from '@game/shared/miami-tables';
import { PROFILES } from '../quality';
import { plan as beach } from './miami-south-beach';
import { plan as downtown } from './miami-brickell-downtown';
import { MiamiTreesView } from './miami-trees-view';

const repo = resolve(import.meta.dirname, '../../../..');
const rows = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-trees.json'), 'utf8')) as { trees: number[][] }).trees;
const records = treeRecordsOf(
  rows.map((r) => {
    const w = miamiToWorld(r[0]!, r[1]!);
    return { x: w.x, z: w.z, yaw: r[2]!, species: MIAMI_TREE_SPECIES[r[3]!]!, height: r[4]!, lean: r[5]!, leanYaw: r[6]!, source: MIAMI_TREE_SOURCES[r[7]!]!, solid: r[8] === 1 };
  }),
);
const field = groundFieldOf(MIAMI_LANDS);
/**
 * The real models' triangles, on the LOD the view asks for on Low and Medium. Read from a built dist-assets manifest
 * when there is one (local runs after `pnpm assets`); CI's unit job has no dist-assets, so it uses the counts that
 * build gave on 2026-12-12 (the same numbers; a test below checks them against the manifest when it exists).
 */
const BUILT: Record<string, [string, number, number]> = {
  'miami-palms': ['marina-palm', 0, 5318],
  'miami-palms-far': ['marina-palm-far', 0, 2428],
  'miami-palms-distant': ['marina-palm-distant', 0, 1073],
  'miami-oaks': ['glades/hammock-oak', 1, 8326],
  'miami-oaks-far': ['glades/hammock-oak-far', 0, 8],
};
const manifestPath = join(repo, 'dist-assets/manifest.json');
const manifest = existsSync(manifestPath) ? (JSON.parse(readFileSync(manifestPath, 'utf8')) as { models: Record<string, { lods: { triangles: number }[] }> }) : null;
const built = (id: string, lod: number, recorded: number) => manifest?.models[id]?.lods[lod]?.triangles ?? recorded;
const TRIS: Record<string, number> = {
  ...Object.fromEntries(Object.entries(BUILT).map(([name, [id, lod, n]]) => [name, built(id, lod, n)])),
  'miami-palm-cards': 2,
  'miami-seagrape': built('cays/scrub-cards', 0, 32) / 4,
};

/** A stand-in model: one mesh, `height` metres tall (no files in unit tests). */
function fake(height: number): GLTF {
  const scene = new THREE.Group();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, height, 1).translate(0, height / 2, 0), new THREE.MeshStandardMaterial()));
  return { scene } as unknown as GLTF;
}
const gltf = (id: string) => Promise.resolve(fake(id.includes('palm') ? 10 : id.includes('scrub') ? 1.5 : 12));

/** Flora triangles drawn now with the real models' counts (only one instanced mesh each in the fakes). */
function triangles(view: MiamiTreesView): number {
  let t = 0;
  for (const m of view.group.children) if (m instanceof THREE.InstancedMesh && m.visible) t += m.count * (TRIS[m.name] ?? 0);
  return t;
}

function cameraAt(x: number, z: number, yaw: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.5, 3000);
  c.position.set(x, 1.7, z);
  c.rotation.set(0, yaw, 0, 'YXZ');
  c.updateMatrixWorld(true);
  return c;
}

describe("real Miami's street trees view (#1445)", () => {
  it.each(['low', 'medium'] as const)('wraps only nearby Ocean Drive street palms after dark on %s', async (tier) => {
    const palm = { ...miamiToWorld(56.09, -311), yaw: 0.11, species: 'coconut', height: 12.1, lean: 0.082, leanYaw: 1.72, source: 'street', solid: true };
    const trees = treeRecordsOf([palm, { ...palm, source: 'park' }, { ...palm, x: palm.x - 12 }]);
    const view = new MiamiTreesView(trees, field, { gltf, profile: PROFILES[tier] }, beach);
    await view.ready;
    const camera = cameraAt(palm.x + 10, palm.z, Math.PI / 2);
    const lights = view.group.getObjectByName('ocean-drive-palm-lights') as THREE.InstancedMesh;
    view.update(camera);
    const day = { ...view.counts };
    expect(lights.visible).toBe(false);
    view.setNight(1);
    view.update(camera);
    expect(lights.count).toBe(1);
    expect(view.counts.draws).toBe(day.draws + 1);
    expect(view.counts.triangles).toBe(day.triangles + 16);
    const matrix = new THREE.Matrix4();
    lights.getMatrixAt(0, matrix);
    expect(matrix.elements[12]).toBeCloseTo(palm.x, 3);
    expect(matrix.elements[14]).toBeCloseTo(palm.z, 3);
    view.setNight(0);
    view.update(camera);
    expect(lights.visible).toBe(false);
    expect(view.counts).toEqual(day);
    view.dispose();
  });

  it('leaves Pepper Fountain and its three paving courses clear in the skyline view', async () => {
    const { x, z, yaw } = resolvePlace(CITY_WITH_BASE, 'bayfront-skyline')!;
    const centre = miamiToWorld(...PEPPER);
    const view = new MiamiTreesView(records, field, { gltf, profile: PROFILES.medium }, downtown);
    await view.ready;
    view.update(cameraAt(x, z, yaw));
    const matrix = new THREE.Matrix4();
    let nearest = Infinity;
    for (const mesh of view.group.children) {
      if (!(mesh instanceof THREE.InstancedMesh) || !mesh.visible) continue;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        nearest = Math.min(nearest, Math.hypot(matrix.elements[12] - centre.x, matrix.elements[14] - centre.z));
      }
    }
    expect(nearest).toBeGreaterThan(PEPPER_APRON_RADIUS);
    expect(nearest).toBeLessThan(35);
    view.dispose();
  });

  it('preserves physical and mapped trunks while clearing only decorative trees from the paving', async () => {
    const palm = { ...miamiToWorld(-5360.74, 84.7), yaw: 0, species: 'coconut', height: 10, lean: 0, leanYaw: 0, source: 'park', solid: false };
    const oak = { ...palm, ...miamiToWorld(-5283.5, -169.59), species: 'oak', source: 'yard' };
    const trees = treeRecordsOf([
      palm,
      { ...palm, source: 'mapped' },
      { ...palm, solid: true },
      { ...palm, z: palm.z + 4 },
      oak,
      { ...oak, source: 'mapped' },
    ]);
    const view = new MiamiTreesView(trees, field, { gltf, profile: PROFILES.low }, downtown);
    await view.ready;
    view.update(cameraAt(palm.x + 12, palm.z, Math.PI / 2));
    expect(view.counts.palmNear).toBe(3);
    view.update(cameraAt(oak.x + 10, oak.z, Math.PI / 2));
    expect(view.counts.oakNear).toBe(1);
    view.dispose();
  });

  it('keeps the same Low clump palms and every mapped trunk when a yard tree disappears (#1446)', async () => {
    const palm = { ...miamiToWorld(123, -500), yaw: 0, species: 'coconut', height: 10, lean: 0, leanYaw: 0, source: 'lummus', solid: false };
    const clump = [palm, { ...palm, x: palm.x + 3 }, { ...palm, source: 'mapped', x: palm.x + 5 }];
    for (const rows of [clump, [{ ...palm, source: 'yard', x: palm.x - 5 }, ...clump]]) {
      const view = new MiamiTreesView(treeRecordsOf(rows), field, { gltf, profile: PROFILES.low });
      await view.ready;
      view.update(cameraAt(palm.x + 15, palm.z, Math.PI / 2));
      const mesh = view.group.getObjectByName('miami-palms') as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      const trunks = Array.from({ length: mesh.count }, (_, i) => {
        mesh.getMatrixAt(i, m);
        return m.elements[12];
      });
      expect(trunks.filter(x => x >= palm.x)).toEqual([palm.x, palm.x + 5]);
      view.dispose();
    }
  });

  it('keeps generated sea grapes off both paved Bayfront pier approaches', async () => {
    const view = new MiamiTreesView(records, field, { gltf, profile: PROFILES.medium }, downtown);
    await view.ready;
    for (const [x, z] of [[-5331, 218.34], [-5299, -141.65]] as const) {
      const eye = miamiToWorld(x, z);
      view.update(cameraAt(eye.x, eye.z, -Math.PI / 2));
      expect(view.counts.scrub).toBe(0);
    }
    view.dispose();
  });

  it('retains mapped and solid plants and hedge fill outside the walk', async () => {
    const shrub = { ...miamiToWorld(-5324.63, 218.65), yaw: 0, species: 'seagrape', height: 2, lean: 0, leanYaw: 0, source: 'hedge', solid: false };
    const rows = treeRecordsOf([
      shrub,
      { ...shrub, source: 'mapped' },
      { ...shrub, solid: true },
      { ...shrub, ...miamiToWorld(-5334, 218.65) },
    ]);
    const view = new MiamiTreesView(rows, field, { gltf, profile: PROFILES.low }, downtown);
    await view.ready;
    const eye = miamiToWorld(-5340, 218.65);
    view.update(cameraAt(eye.x, eye.z, -Math.PI / 2));
    expect(view.counts.scrub).toBe(3);
    view.dispose();
  });

  it('draws Ocean Drive, Brickell Avenue and the islands within Low’s flora budget (8 draws, 80k triangles), one mesh per model per level', async () => {
    const view = new MiamiTreesView(records, field, { gltf, profile: PROFILES.low });
    await view.ready;
    expect(view.counts.ready).toBe(true);
    const spots = ['south-beach', 'ocean-drive', 'brickell-ave'].map((id) => resolvePlace(CITY_WITH_BASE, id)!);
    for (const p of spots) {
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        view.update(cameraAt(p.x, p.z, yaw));
        expect(view.counts.draws).toBeLessThanOrEqual(8);
        expect(triangles(view)).toBeLessThan(80_000);
        for (const m of view.group.children) if (m instanceof THREE.InstancedMesh) expect(m.castShadow).toBe(false);
      }
    }
    // Something is drawn round Brickell, and as many meshes as models and levels whatever is in view.
    const brickell = spots[2]!;
    view.update(cameraAt(brickell.x, brickell.z, 0));
    expect(view.counts.palmFar + view.counts.palmDistant + view.counts.palmNear + view.counts.palmCards).toBeGreaterThan(20);
    expect(view.group.children.length).toBeLessThanOrEqual(8);
    for (const m of view.group.children as THREE.Mesh[]) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    view.dispose();
    expect(view.group.parent).toBeNull();
  });

  it('places the same instances twice from the same camera, nothing far from every tree, and no lights', async () => {
    const view = new MiamiTreesView(records, field, { gltf, profile: PROFILES.medium });
    await view.ready;
    const p = resolvePlace(CITY_WITH_BASE, 'ocean-drive')!;
    view.update(cameraAt(p.x, p.z, Math.PI));
    const first = { ...view.counts };
    const matrices = view.group.children.filter((m) => m instanceof THREE.InstancedMesh && m.visible).map((m) => (m as THREE.InstancedMesh).instanceMatrix);
    expect(matrices.length).toBeGreaterThan(0);
    const versions = matrices.map((a) => a.version);
    for (const a of matrices) expect(a.usage).not.toBe(THREE.DynamicDrawUsage);
    view.update(cameraAt(p.x, p.z, Math.PI));
    expect(matrices.map((a) => a.version)).toEqual(versions);
    view.update(cameraAt(p.x + 100, p.z, Math.PI));
    matrices.forEach((a, i) => expect(a.version).toBeGreaterThan(versions[i]!));
    view.update(cameraAt(p.x, p.z, Math.PI));
    expect(view.counts).toEqual(first);
    view.update(cameraAt(0, 0, 0));
    expect(view.counts.draws).toBe(0);
    let lights = 0;
    view.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights++;
    });
    expect(lights).toBe(0);
    view.dispose();
  });

  it.skipIf(!manifest)('uses the triangle counts the built manifest gives (when dist-assets is built)', () => {
    for (const [id, lod, n] of Object.values(BUILT)) expect(manifest!.models[id]!.lods[lod]!.triangles).toBe(n);
    expect(manifest!.models['cays/scrub-cards']!.lods[0]!.triangles).toBe(32);
  });
});

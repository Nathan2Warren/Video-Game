import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiToLocal, polygonInside } from '@game/shared';
import { DECK_TOP, harbourLayout, hullCorners, marinaLayout, onLand, quadsOverlap, RIVER_YARDS } from '@game/shared/miami-crossings-code';
import type { AssetLibrary } from '../assets';
import { cradle, riverYard } from './river-yard';
import { provideCoast } from './coast';
import { deckGeometry, deckPolygonGeometry, fixturesGeometry, MarinaView, mergeModel, withAnchorLight } from './marina-view';

provideCoast();

describe('Miami Beach Marina view (#1510)', () => {
  it('draws the docks with their piles and the fixtures as two meshes, freed with the view', () => {
    const material = new THREE.MeshStandardNodeMaterial();
    const view = new MarinaView(null, material, 'low');
    const meshes = view.group.children.filter((o) => (o as THREE.Mesh).isMesh) as THREE.Mesh[];
    expect(meshes.map((m) => m.name).sort()).toEqual(['miami-marina-docks', 'miami-marina-fixtures']);
    // A bounded number of triangles for 500-odd slabs, 1,100-odd piles and 90-odd ladders (~12k of it; the ticket's
    // Low cap for the whole marina is 150k).
    const tris = meshes.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
    expect(tris).toBeGreaterThan(5_000);
    expect(tris).toBeLessThan(55_000);
    const geometries = meshes.map((m) => m.geometry);
    let freed = 0;
    for (const g of geometries) g.addEventListener('dispose', () => freed++);
    const textures = vi.spyOn(THREE.Texture.prototype, 'dispose');
    try {
      view.dispose();
      expect(textures).toHaveBeenCalledOnce();
    } finally {
      textures.mockRestore();
    }
    expect(freed).toBe(geometries.length);
    expect(view.group.parent).toBeNull();
    material.dispose();
  });

  it("tops every deck at the layout's slab tops, the dock decks at DECK_TOP", () => {
    const g = deckGeometry(marinaLayout());
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeLessThan(0.63);
    expect(g.boundingBox!.max.y).toBeGreaterThanOrEqual(DECK_TOP);
    g.dispose();
  });

  it('marks the lamp heads and the fuel sign to glow, nothing else', () => {
    const g = fixturesGeometry(marinaLayout());
    const glow = g.getAttribute('glow');
    let lit = 0;
    for (let i = 0; i < glow.count; i++) if (glow.getX(i) > 0) lit++;
    expect(lit).toBeGreaterThan(0);
    expect(lit).toBeLessThan(glow.count);
    // At most 8 vertex buffers a mesh (WebGPU): position, normal, uv, color, glow.
    expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(5);
    g.dispose();
  });

  it("merges a model's parts into one vertex-coloured geometry in the model's frame", () => {
    const scene = new THREE.Group();
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xff0000 }));
    const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x0000ff }));
    b.position.set(0, 0, -4);
    b.scale.setScalar(2);
    scene.add(a, b);
    const g = mergeModel(scene);
    expect(g.getAttribute('position').count).toBe(48);
    g.computeBoundingBox();
    expect(g.boundingBox!.min.z).toBeCloseTo(-5);
    const c = g.getAttribute('color');
    expect([c.getX(0), c.getZ(0)]).toEqual([1, 0]);
    expect([c.getX(47), c.getZ(47)]).toEqual([0, 1]);
    g.dispose();
  });

  it("draws Miamarina's and the river's pier polygons flat at DECK_TOP with fascias facing out", () => {
    const g = deckPolygonGeometry(harbourLayout());
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    expect(p.count).toBeGreaterThan(300);
    let tops = 0;
    for (let i = 0; i < p.count; i++) {
      expect(p.getY(i)).toBeLessThanOrEqual(DECK_TOP + 1e-5);
      if (n.getY(i) === 1) {
        tops++;
        expect(p.getY(i)).toBeCloseTo(DECK_TOP, 5);
      } else expect(n.getY(i)).toBe(0);
    }
    expect(tops).toBeGreaterThan(100);
    // Every triangle winds to face its normal (three's front face), tops up and fascias out.
    const idx = g.getIndex()!;
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let k = 0; k < idx.count; k += 3) {
      a.fromBufferAttribute(p, idx.getX(k));
      b.fromBufferAttribute(p, idx.getX(k + 1));
      c.fromBufferAttribute(p, idx.getX(k + 2));
      const face = b.sub(a).cross(c.sub(a));
      if (face.lengthSq() < 1e-8) continue;
      const want = new THREE.Vector3().fromBufferAttribute(n, idx.getX(k));
      expect(face.dot(want)).toBeGreaterThan(0);
    }
    g.dispose();
  });

  it('puts an anchor light on the highest point of every hull, the only part that glows', () => {
    const hull = new THREE.BoxGeometry(2, 1, 6).toNonIndexed();
    hull.translate(0, 0.5, 0);
    hull.setAttribute('color', new THREE.Float32BufferAttribute(new Array(hull.getAttribute('position').count * 3).fill(0.5), 3));
    hull.setIndex(Array.from({ length: hull.getAttribute('position').count }, (_, i) => i));
    const g = withAnchorLight(hull);
    const glow = g.getAttribute('glow');
    const p = g.getAttribute('position');
    let lit = 0;
    for (let i = 0; i < glow.count; i++) {
      if (glow.getX(i) !== 1) continue;
      lit++;
      // On top of the hull (its top is y 1), a 0.16 m box.
      expect(p.getY(i)).toBeGreaterThanOrEqual(1 - 1e-5);
      expect(p.getY(i)).toBeLessThanOrEqual(1.16 + 1e-5);
    }
    expect(lit).toBe(36);
    g.dispose();
  });
});

describe('Miami River working waterfront (#1511)', () => {
  it('sets two separate dry hulls on supported cradles inside the OSM yard', () => {
    const yard = RIVER_YARDS.find(([id]) => id === 'w1363671585')![1];
    const boats = riverYard(null);
    expect(boats).toHaveLength(2);
    expect(quadsOverlap(hullCorners(boats[0]!), hullCorners(boats[1]!))).toBe(false);
    for (const b of boats) {
      for (const [x, z] of hullCorners(b)) {
        const local = miamiToLocal(x, z);
        expect(onLand(x, z) && polygonInside(yard, local.x, local.z)).toBe(true);
      }
      const feet: number[] = [], bunks: number[] = [];
      cradle(b, (_w, h, _d, _x, y, _z, _yaw, _color, glow) => {
        if (y - h / 2 < 0) feet.push(y);
        if (y > b.y) bunks.push(y);
        expect(glow).toBe(0);
      });
      expect(feet).toHaveLength(4);
      expect(bunks.length).toBeGreaterThanOrEqual(4);
    }
  });

  it('fits the Low harbour in eight draws, with stationary dry instances in the small boat draws', async () => {
    const material = new THREE.MeshStandardNodeMaterial();
    const scene = new THREE.Mesh(new THREE.BoxGeometry(2, 3, 8).translate(0, 1.5, -1), material);
    const assets = { has: () => true, lods: () => 4, gltf: async () => ({ scene }) } as unknown as AssetLibrary;
    const view = new MarinaView(assets, material, 'low', harbourLayout(), 'brickell-downtown');
    await view.ready;
    const [yard] = riverYard(null);
    view.pick(yard!.x, yard!.z);
    const meshes = view.group.children as THREE.InstancedMesh[];
    expect(meshes.length + meshes.filter((m) => m.castShadow).length).toBeLessThanOrEqual(8);
    const tug = meshes.find((m) => m.name.includes('ss-minnow-iii'))!;
    expect(tug.count).toBe(1);
    // Only the hull is 38 ft long. The lamp can protrude 8 cm at the bow.
    const hull = mergeModel(scene, true);
    hull.computeBoundingBox();
    expect(hull.boundingBox!.min.z).toBeCloseTo(-5.7912);
    expect(hull.boundingBox!.max.z).toBeCloseTo(5.7912);
    hull.dispose();
    let dry = 0;
    for (const m of meshes) {
      if (!m.isInstancedMesh) continue;
      const phases = m.geometry.getAttribute('bobPhase');
      for (let i = 0; i < m.count; i++) if (phases.getX(i) < 0) dry++;
    }
    expect(dry).toBe(2);
    view.dispose();
    scene.geometry.dispose();
    material.dispose();
  });
});

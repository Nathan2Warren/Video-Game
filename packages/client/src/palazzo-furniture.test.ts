import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PalazzoFurniture } from './palazzo-furniture';
import { LOUNGER_SPOTS } from './palazzo-mare-view';

const bay = { x: 30, y: 3, z: -500 };

function add(view: PalazzoFurniture, positions: number[][], size = 0.4) {
  const group = new THREE.Group();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshBasicMaterial(), positions.length);
  mesh.castShadow = true;
  positions.forEach(([x, y, z], i) => mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x!, y!, z!)));
  group.add(mesh);
  view.add(group);
  return mesh;
}

describe('Palazzo Mare furniture on Medium', () => {
  it('keeps the view through the great window, then restores the original order up close or after damage', () => {
    const view = new PalazzoFurniture();
    // The landing wall is solid below the window. The higher copy shows through the glass.
    const model = add(view, [[30, 1.6, -468], [30, 5.5, -468]]);
    const original = model.instanceMatrix.array.slice();
    view.update(bay);
    expect(model.count).toBe(1);
    expect(model.instanceMatrix.array[13]).toBe(5.5);
    expect(model.castShadow).toBe(false);
    const version = model.instanceMatrix.version;
    view.update({ ...bay, z: -499 });
    expect(model.instanceMatrix.version).toBe(version);

    for (const intact of [true, false]) {
      view.update(bay);
      view.update(intact ? { ...bay, z: -470 } : null);
      expect(model.count).toBe(2);
      expect(model.instanceMatrix.array).toEqual(original);
      expect(model.castShadow).toBe(true);
    }
  });

  it('preserves partially exposed furniture, every pool lounger and mixed indoor/outdoor batches', () => {
    const view = new PalazzoFurniture();
    const edge = add(view, [[30, 2.5, -468]], 1);
    const chairs = add(view, LOUNGER_SPOTS.map((p) => [p.x, 0.5, p.z]));
    const mixed = add(view, [[30, 1.6, -468], [50, 1, -470]]);
    view.update(bay);
    expect(edge.count).toBe(1);
    expect(chairs.count).toBe(6);
    expect(chairs.castShadow).toBe(true);
    expect(mixed.count).toBe(2);
    expect(mixed.castShadow).toBe(true);
  });
});

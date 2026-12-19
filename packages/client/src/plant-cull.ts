import * as THREE from 'three/webgpu';

/** A park plant or a cell of sea grass, in the instanced mesh's local space. */
export interface PlantPatch {
  bounds: THREE.Box3;
  matrices: Float32Array;
}

/**
 * Keep one draw per plant mesh. Use the actual pass camera (including its final zoom, far plane and
 * shake), and only repack the matrix buffer when the ordered set in view changes. These plants
 * cast no shadows and have no per-instance attributes besides their matrices.
 */
export function cullPlantPatches(mesh: THREE.InstancedMesh, patches: readonly PlantPatch[], keepAllForRange = false): void {
  const frustum = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const shown: PlantPatch[] = [];
  const hidden: PlantPatch[] = [];
  const total = mesh.count;
  let count = 0;
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(view, camera.coordinateSystem, camera.reversedDepth);
    let n = 0, out = 0, changed = false;
    for (const patch of patches) {
      if (frustum.intersectsBox(patch.bounds)) {
        if (shown[n] !== patch) {
          shown[n] = patch;
          changed = true;
        }
        n++;
      } else if (keepAllForRange) hidden[out++] = patch;
    }
    if (changed || n !== shown.length) {
      shown.length = n;
      const attr = mesh.instanceMatrix;
      let offset = 0;
      for (const patch of shown) {
        attr.array.set(patch.matrices, offset);
        offset += patch.matrices.length;
      }
      count = offset / 16;
      if (count) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, offset);
        attr.needsUpdate = true;
      }
      // SmallFeatureCull measures the nearest plant in the entire park bed between draws, even if
      // it's behind the player. Preserve the remaining placements in the unused tail for that check.
      for (let i = 0; i < out; i++) {
        const { matrices } = hidden[i]!;
        attr.array.set(matrices, offset);
        offset += matrices.length;
      }
    }
    mesh.count = count;
  };
  if (keepAllForRange) mesh.onAfterRender = () => { mesh.count = total; };
}

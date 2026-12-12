import * as THREE from 'three/webgpu';
import { MARE_MAIN, MARE_PIECES, MARE_WING, WATER_LEVEL } from '@game/shared';

type Eye = { x: number; y: number; z: number };
const rooms = [MARE_MAIN, MARE_WING];
const FULL_DETAIL_RANGE = 15;

// The plan splits walls at each opening. No glass, arches, door leaves or decorative trim can block a view.
function panels(alongX: boolean) {
  return MARE_PIECES.filter((p) => p.alongX === alongX && p.solid && p.shape === 'box' &&
    (p.mat === 'stucco' || p.mat === 'plaster')).map((p) => {
    const x = alongX ? p.x : p.z, half = (alongX ? p.w : p.d) / 2;
    return { line: alongX ? p.z : p.x, left: x - half, right: x + half, bottom: p.bottom, top: p.top };
  });
}
const alongX = panels(true), alongZ = panels(false);

/** Both depth faces of the box must project entirely inside the same solid panel, including in the bay reflection. */
function blocked({ min, max }: THREE.Box3, eye: Eye, across: 'x' | 'z'): boolean {
  const depth = across === 'x' ? 'z' : 'x';
  const walls = across === 'x' ? alongX : alongZ;
  const x = eye[across], y = eye.y, z = eye[depth];
  const left = min[across], right = max[across], near = min[depth], far = max[depth];
  const bottom = min.y, top = max.y;
  const mirror = 2 * WATER_LEVEL - y;
  const low = Math.min(y, mirror), high = Math.max(y, mirror);
  for (const wall of walls) {
    const d = wall.line - z;
    if (d > 0 ? near <= wall.line : far >= wall.line) continue;
    if (Math.abs(d) < 0.1) continue;
    const a = d / (near - z), b = d / (far - z);
    if (x + Math.min(a * (left - x), b * (left - x)) <= wall.left ||
        x + Math.max(a * (right - x), b * (right - x)) >= wall.right) continue;
    if (low + Math.min(a * (bottom - low), b * (bottom - low)) > wall.bottom &&
        high + Math.max(a * (top - high), b * (top - high)) < wall.top) return true;
  }
  return false;
}

interface Model {
  parts: { mesh: THREE.InstancedMesh; matrices: Float32Array }[];
  bounds: THREE.Box3[];
  hidden: boolean[];
}

/** Medium only. Compact visible copies of each indoor model into its existing draw, without splitting up rooms. */
export class PalazzoFurniture {
  private readonly models: Model[] = [];
  private distant = false;

  add(group: THREE.Group): void {
    // instanceModel puts each primitive in a separate mesh, all in world coordinates and in the same placement order.
    const meshes = group.children as THREE.InstancedMesh[];
    const bounds = Array.from({ length: meshes[0]?.count ?? 0 }, () => new THREE.Box3());
    const matrix = new THREE.Matrix4(), part = new THREE.Box3();
    for (const mesh of meshes) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      bounds.forEach((box, i) => {
        mesh.getMatrixAt(i, matrix);
        box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(matrix));
      });
    }
    // Leave outdoor or mixed batches alone, including the deck loungers and the pavilion.
    if (!bounds.length || !bounds.every(({ min, max }) => rooms.some((r) =>
      min.x >= r.west && max.x <= r.east && min.z >= r.north && max.z <= r.south,
    ))) return;
    const parts = meshes.map((mesh) => ({ mesh, matrices: new Float32Array(mesh.instanceMatrix.array) }));
    this.models.push({ parts, bounds, hidden: bounds.map(() => false) });
  }

  /** A null eye restores the original instance order for the destruction system. */
  update(eye: Eye | null): void {
    const distant = eye !== null && rooms.every((r) =>
      eye.x < r.west - FULL_DETAIL_RANGE || eye.x > r.east + FULL_DETAIL_RANGE ||
      eye.z < r.north - FULL_DETAIL_RANGE || eye.z > r.south + FULL_DETAIL_RANGE,
    );
    if (!distant && !this.distant) return;
    for (const { parts, bounds, hidden } of this.models) {
      let changed = false;
      for (let i = 0; i < bounds.length; i++) {
        const box = bounds[i]!;
        const hide = distant && (blocked(box, eye, 'x') || blocked(box, eye, 'z'));
        if (hide !== hidden[i]) changed = true;
        hidden[i] = hide;
      }
      for (const { mesh, matrices } of parts) {
        // From the street the roof casts the shadow. Spare a second draw of the furniture under it.
        mesh.castShadow = !distant;
        if (!changed) continue;
        let count = 0;
        for (let i = 0; i < hidden.length; i++) {
          if (!hidden[i]) mesh.instanceMatrix.array.set(matrices.subarray(16 * i, 16 * i + 16), 16 * count++);
        }
        mesh.count = count;
        mesh.instanceMatrix.needsUpdate = true;
      }
    }
    this.distant = distant;
  }
}

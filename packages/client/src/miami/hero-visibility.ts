import * as THREE from 'three/webgpu';
import { stripRanges } from './strip-ranges';

/** Keep the original three LOD intervals intact, with the triangles within each one
 * ordered along the street. This is for opaque materials only. A tile can cover
 * several blocks, even when just one facade is in the camera or shadow pass. */
export function trimHeroDraw(mesh: THREE.Mesh, baseStart: number, baseCount: number): void {
  const g = mesh.geometry;
  const end = baseStart + baseCount;
  const ranges = [
    ...stripRanges(g, 16, 0, baseStart),
    ...stripRanges(g, 16, baseStart, end),
    ...stripRanges(g, 16, end),
  ];
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();
  // Shadow rendering can nest inside an object's main pass. Every camera clips
  // the original LOD, then restores the interval of the pass that invoked it.
  const previous: number[] = [];
  mesh.onBeforeRender = (_renderer, _scene, camera) => {
    previous.push(g.drawRange.start, g.drawRange.count);
    const start = previous[0]!, count = previous[1]!;
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(mesh.matrixWorld);
    frustum.setFromProjectionMatrix(projection, camera.coordinateSystem, camera.reversedDepth);
    let first = 0, last = ranges.length - 1;
    while (first <= last && (ranges[first]!.end <= start || !frustum.intersectsBox(ranges[first]!.bounds))) first++;
    while (last >= first && (ranges[last]!.start >= start + count || !frustum.intersectsBox(ranges[last]!.bounds))) last--;
    if (first > last) {
      g.setDrawRange(start, 0);
      return;
    }
    const from = Math.max(start, ranges[first]!.start);
    g.setDrawRange(from, Math.min(start + count, ranges[last]!.end) - from);
  };
  mesh.onAfterRender = () => {
    const count = previous.pop()!;
    g.setDrawRange(previous.pop()!, count);
  };
}

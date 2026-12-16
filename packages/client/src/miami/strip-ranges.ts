import * as THREE from 'three/webgpu';

/** Reorder just this interval of an indexed mesh, once before upload. Bounds
 * cover all vertices, even for triangles spanning more than one strip. */
export function stripRanges(g: THREE.BufferGeometry, step: number, start = 0, end = g.index!.count) {
  const index = g.index!.array;
  const pos = g.getAttribute('position');
  const strips = new Map<number, { bounds: THREE.Box3; indices: number[] }>();
  const point = new THREE.Vector3();
  for (let i = start; i < end; i += 3) {
    const key = Math.floor(pos.getZ(index[i]!) / step);
    let strip = strips.get(key);
    if (!strip) {
      strip = { bounds: new THREE.Box3(), indices: [] };
      strips.set(key, strip);
    }
    // Keep whole triangles. Even a long face spanning several strips is
    // visible whenever any part of it enters the view.
    for (let k = i; k < i + 3; k++) {
      const vertex = index[k]!;
      strip.bounds.expandByPoint(point.fromBufferAttribute(pos, vertex));
      strip.indices.push(vertex);
    }
  }
  return [...strips.keys()].sort((a, b) => a - b).map((key) => {
    const { bounds, indices } = strips.get(key)!;
    index.set(indices, start);
    const range = { bounds, start, end: start + indices.length };
    start = range.end;
    return range;
  });
}

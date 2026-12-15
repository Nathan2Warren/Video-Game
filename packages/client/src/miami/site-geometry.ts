import * as THREE from 'three/webgpu';
import type { BayfrontBatch } from '@game/shared/miami-bayfront';

export function bayfrontGeometry(batch: BayfrontBatch): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const rgb = new Float32Array(batch.xyz.length);
  const color = new THREE.Color();
  batch.colors.forEach((hex, i) => color.setHex(hex).toArray(rgb, 3 * i));
  g.setAttribute('position', new THREE.Float32BufferAttribute(batch.xyz, 3));
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(batch.glow, 1));
  g.setIndex(batch.indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

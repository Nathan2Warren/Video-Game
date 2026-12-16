import * as THREE from 'three/webgpu';

/** Geometry also builds in Node and in DOM fixtures without a 2D canvas. */
export function civicCanvas(width: number, height: number) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext?.('2d');
  return context ? { canvas, context } : null;
}

/** A neutral sample for the vertex colours. Each mesh disposes its own texture. */
export function whiteTexel(): THREE.DataTexture {
  return new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
}

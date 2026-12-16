import * as THREE from 'three/webgpu';
import { miamiToWorld, type MiamiGroundField } from '@game/shared';
import { groundPieces } from '@game/shared/miami-ground';

/** Diffuse occlusion under the palms for the shadowless Low tier. The strongest part is
 * the small irregular ring of soil where the trunk meets the lawn. The broader dappled
 * part follows the size of the canopy. It stays centred under the tree at all hours. */
export function palmShade(): THREE.DataTexture {
  const size = 128;
  const pixels = new Uint8Array(size * size * 4);
  let seed = 1446;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = (i + 0.5) * 2 / size - 1, y = (j + 0.5) * 2 / size - 1;
    const r = Math.hypot(x, y), a = Math.atan2(y, x);
    const k = (j * size + i) * 4;
    if (r >= 1) continue;
    seed = Math.imul(seed, 1664525) + 1013904223;
    const grain = (seed >>> 0) / 4294967296;
    const soil = r < 0.155 + 0.011 * Math.cos(8 * a) + 0.019 * Math.sin(5 * a) + grain * 0.035;
    const fringe = Math.cos(11 * a + 2.6 * r + 1.8 * Math.sin(3 * a));
    const leaves = 0.5 + 0.5 * Math.cos(75 * r + 3 * fringe + Math.sin(7 * a));
    const shade = (1 - r) ** 1.5 * (0.21 + 0.25 * (1 + fringe) * leaves + 0.1 * grain);
    const fade = soil ? 0.65 + grain * 0.23 : shade;
    const v = soil ? Math.floor(29 + r * 190 + 73 * grain) : 18;
    pixels.set([v, soil ? Math.floor(v * 0.78) : 39, soil ? Math.floor(v * 0.5) : 39, Math.round(255 * fade)], k);
  }
  const tex = new THREE.DataTexture(pixels, size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function shadedLawn(palms: readonly number[], field: MiamiGroundField | null): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [];
  for (let i = 0; i < palms.length; i += 3) {
    const { x, z } = miamiToWorld(palms[i]!, palms[i + 1]!);
    const radius = 1 + 0.22 * palms[i + 2]!;
    const a = (x * 13.172 + z * 1.173) % (Math.PI * 2);
    const c = Math.cos(a), s = Math.sin(a);
    const at = (u: number, v: number): [number, number] =>
      [x + (u * c - v * s) * radius, z + (u * s + v * c) * radius];
    groundPieces(field, [at(-1, -1), at(-1, 1), at(1, 1), at(1, -1)], (pts, heights) => {
      for (let k = 2; k < pts.length; k++) for (const j of [0, k - 1, k]) {
        const [px, pz] = pts[j]!;
        // Just over the 2 cm grass layer and below the paved paths.
        pos.push(px, heights[j]! + 0.028, pz);
        uv.push(0.5 + ((px - x) * c + (pz - z) * s) / (2 * radius),
          0.5 + ((pz - z) * c - (px - x) * s) / (2 * radius));
      }
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeBoundingSphere();
  return geometry;
}

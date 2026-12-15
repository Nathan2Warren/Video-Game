import * as THREE from 'three/webgpu';
import { createRng } from '@game/shared';
import { uniform } from 'three/tsl';

/** Per-draw scalar so the entire cast can share each material and mask. */
export function decayAmount() {
  return uniform(0).onObjectUpdate(({ object }) => {
    const decay = object!.userData.decay;
    return decay === 'heavy' ? 1 : decay === 'mottled' ? 0.5 : 0;
  });
}

const CELL = 256;
const SIZE = CELL * 2;
let mask: THREE.DataTexture | undefined;

/**
 * A single packed mask for all the infected. R is where cloth has soaked up blood, G is how far through a
 * tear (outer fibres, split seam, interior). Paint those in the body's bind plane, [-1, 1] in each axis.
 * B and A tile independently for the surface grain and fine, branching veins.
 */
export function infectedWear(): THREE.DataTexture {
  if (mask) return mask;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const { next } = createRng(9123);
  const jitter = () => next() * 2 - 1;
  let cell = 0;

  // A soft brush for the spreading stains, a hard one for the thin trickles and pulled threads.
  function dab(channel: number, x: number, y: number, radius: number, strength: number, hardness = 1): void {
    const cx = (x + 1) * CELL / 2 + (cell % 2) * CELL;
    const cy = (y + 1) * CELL / 2 + (cell >> 1) * CELL;
    const r = radius * CELL / 2;
    for (let j = Math.ceil(cy - r); j <= cy + r; j++) {
      for (let i = Math.ceil(cx - r); i <= cx + r; i++) {
        const coverage = 1 - ((i - cx) ** 2 + (j - cy) ** 2) / (r * r);
        if (coverage <= 0) continue;
        const k = ((j & (SIZE - 1)) * SIZE + (i & (SIZE - 1))) * 4 + channel;
        // A lifted flap shades the upper part of an opening, exposing more of the lower lip.
        const shade = channel === 1 ? 0.84 - 0.16 * (j - cy) / r : 1;
        data[k] = Math.max(data[k]!, 255 * strength * shade * Math.min(1, coverage * hardness));
      }
    }
  }

  function soak(x: number, y: number, r: number, run: number): void {
    dab(0, x, y, r * 1.4, 0.59);
    for (let i = 0; i < 24; i++) {
      dab(0, x + r * jitter() * 0.7, y + r * jitter() * 0.6, r * (0.1 + next() * 0.55), 0.55 + next() * 0.45);
    }
    for (let i = 0; i < 9; i++) {
      let dx = x + r * jitter() * 0.74;
      const len = run * (0.3 + next() * 0.7);
      for (let dy = 0; dy < len; dy += 0.005) {
        dx += jitter() * 0.002;
        dab(0, dx, y - dy, 0.005 + r * 0.081 * (1 - dy / len), 0.68 + 0.3 * next(), 2);
      }
      dab(0, dx, y - len, 0.011, 0.9, 2);
    }
    for (let i = 0; i < 60; i++) {
      dab(0, x + r * jitter() * 2, y + r * jitter() * 2, 0.006 + 0.008 * next(), 0.6 + 0.4 * next(), 2);
    }
  }

  function tear(x: number, y: number, dx: number, dy: number, width: number): void {
    const count = Math.ceil(Math.hypot(dx, dy) * CELL);
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const px = x + dx * t, py = y + dy * t + jitter() * 0.006;
      const r = width * (0.12 + 3.52 * t * (1 - t)) * (1 + jitter() * 0.32);
      dab(0, px, py, r * 3.4, 0.66);
      dab(1, px, py, r + 0.012, 0.45);
      dab(1, px, py, r, 1, 1.55);
    }
  }

  // Four different injury patterns, mirrored again by outfit. Keep the chin and knuckles recognisable
  // across the horde, then vary which of the sleeves, ribs, hem and knees has torn.
  for (cell = 0; cell < 4; cell++) {
    soak(0.044 * jitter(), 0.63, 0.083 + next() * 0.052, 0.136 + next() * 0.24);
    soak(0.673, 0.094, 0.079, 0.095);
    soak(-0.71, 0.057, 0.072, 0.072);
    if (cell === 0 || cell === 3) {
      soak(0.237, 0.542, 0.083, 0.17);
      tear(0.079, 0.594, 0.232, -0.102, 0.034);
      tear(-0.208, -0.116, 0.181, -0.076, 0.024);
    } else {
      soak(-0.458, 0.33, 0.071, 0.152);
      tear(-0.41, 0.334, -0.124, -0.047, 0.025);
      tear(0.164, 0.032, -0.14, -0.064, 0.023);
    }
    if (cell < 2) {
      tear(-0.19, 0.422, 0.244, -0.151, 0.026);
      tear(-0.166, 0.351, 0.145, -0.104, 0.015);
      tear(0.046, -0.467, 0.185, 0.057, 0.034);
      tear(0.049, -0.515, 0.118, 0.04, 0.015);
    } else {
      soak(-0.128, -0.156, 0.069, 0.29);
      tear(-0.198, -0.658, 0.129, -0.08, 0.019);
      tear(0.208, 0.401, -0.121, -0.199, 0.032);
    }
  }

  for (let i = 2; i < data.length; i += 4) data[i] = next() * 256;
  function vein(x: number, y: number, a: number, length: number): void {
    for (let i = 0; i < length; i++) {
      a += jitter() * 0.44;
      x += 0.007 * Math.cos(a);
      y += 0.007 * Math.sin(a);
      dab(3, x, y, 0.007 + length * 0.0001, 1 - i / length, 1.5);
      if (length > 30 && i % 13 === 6) vein(x, y, a + jitter() * 1.8, 25);
    }
  }
  for (cell = 0; cell < 4; cell++) {
    for (let i = 0; i < 37; i++) vein(jitter(), jitter(), next() * Math.PI * 2, 68);
  }

  mask = new THREE.DataTexture(data, SIZE, SIZE);
  mask.wrapS = mask.wrapT = THREE.RepeatWrapping;
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  mask.needsUpdate = true;
  return mask;
}

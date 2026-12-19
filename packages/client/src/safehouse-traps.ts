import type { GearKind } from '@game/shared';
import type { Box } from './field-gear-view';

const sides = [-1, 1];
const dark = 0x17202c, zinc = 0x9dafb8, steel = 0x45566a, brass = 0xc69652;
const amber = 0xffb844, cyan = 0x50e4ff, red = 0xff452e;

/** Silhouettes use the existing batched solid and unlit boxes, with local forward along -Z. */
export function drawTrap(kind: GearKind, level: number, half: number, box: Box): void {
  switch (kind) {
    case 'spikeWall': {
      const count = Math.max(2, Math.min(6, Math.floor(half * 4)));
      for (const face of sides) {
        box(0, 0.92, face * 0.32, 1.92 * half, 0.16, 0.11, steel);
        for (let i = 0; i < count; i++) {
          const x = half * ((2 * i + 1) / count - 1);
          box(x, 0.95, face * 0.48, 0.081, 0.081, 0.34, zinc, 0, false, -face * 0.22);
          box(x, 0.994, face * 0.67, 0.045, 0.045, 0.13, brass, 0, false, -face * 0.22);
        }
        box(-half * 0.83, 1.04, face * 0.32, 0.12, 0.06, 0.07, amber, 0, true);
      }
      return;
    }
    case 'shockBars':
      for (const face of sides) {
        for (let i = -2; i <= 2; i++) {
          const x = i * half * 0.37;
          box(x, 1.35, face * 0.39, 0.047, 1.53, 0.055, zinc);
          box(x, 1.96, face * 0.39, 0.09, 0.072, 0.095, dark);
        }
        for (const side of sides) {
          box(0, 1.35 + side * 0.69, face * 0.39, 1.8 * half, 0.082, 0.09, steel);
          box(side * half * 0.48, 1.35, face * 0.443, 0.99 * half, 0.033, 0.036, cyan,
            side * level * 0.17, true);
        }
      }
      return;
    case 'flameTrap':
      box(0, 0.095, 0, 0.84, 0.19, 0.77, dark);
      for (const side of sides) {
        const x = side * 0.27;
        box(x, 0.416, 0.05, 0.213, 0.48, 0.35, 0x992b22);
        box(x, 0.69, 0.05, 0.12, 0.093, 0.14, brass);
        for (const height of [0.28, 0.56]) box(x, height, 0.05, 0.236, 0.053, 0.37, steel);
        box(x / 2, 0.76, 0.05, 0.295, 0.067, 0.083, brass);
      }
      box(0, 0.51, 0, 0.21, 0.76, 0.26, steel);
      box(0, 0.85, -0.11, 0.19, 0.18, 0.58, dark);
      box(0, 0.85, -0.376, 0.226, 0.2, 0.087, zinc);
      box(0, 0.85, -0.425, 0.15, 0.115, 0.02, level < 0 ? amber : red, 0, true);
      return;
    case 'ceilingTurret':
      box(0, -0.055, 0, 0.67, 0.11, 0.67, steel);
      box(0, -0.16, 0, 0.28, 0.12, 0.28, dark);
      box(0, -0.24, 0, 0.55, 0.079, 0.55, brass);
      box(0, -0.365, 0, 0.44, 0.19, 0.44, zinc);
      box(0, -0.486, 0, 0.28, 0.12, 0.28, dark);
      box(0, -0.55, 0, 0.15, 0.035, 0.15, red, 0, true);
      for (const side of sides) {
        for (let i = 0; i < 3; i++) box((i - 1) * 0.09, -0.37, 0.224 * side,
          0.05, 0.062, 0.024, i < level ? cyan : dark, 0, i < level);
        box(0.224 * side, -0.37, 0, 0.024, 0.062, 0.26, dark);
      }
      return;
    case 'tripwire':
      for (const side of sides) {
        const x = 1.11 * side;
        box(x, 0.054, 0, 0.18, 0.108, 0.29, dark);
        box(x, 0.265, 0, 0.1, 0.34, 0.15, brass);
        box(x, 0.452, 0, 0.117, 0.082, 0.166, level === 1 ? red : cyan, 0, true);
      }
      if (level !== 1) box(0, 0.23, 0, 2.12, 0.017, 0.017, red, 0, true);
      return;
    case 'oil':
      for (let i = -3; i <= 3; i++) {
        const width = 2.13 - i * i * 0.121;
        box(0.063 * Math.sin(i * 4), 0.016, i * 0.3, width, 0.028, 0.302, 0x1c1927);
        box(i * 0.07, 0.032, i * 0.3, width * 0.53, 0.008, 0.067, i % 2 ? 0x41354d : 0x253948);
      }
      box(-0.87, 0.098, 0.66, 0.29, 0.19, 0.24, dark);
      box(-0.87, 0.21, 0.66, 0.165, 0.046, 0.12, level === 1 ? red : amber, 0, true);
      return;
    case 'climbSpikes':
      box(0, 0.061, 0, 2.4, 0.122, 0.42, dark);
      for (let i = -5; i <= 5; i++) {
        box(i * 0.212, 0.23, 0, 0.075, 0.32, 0.085, zinc, 0, false, -0.42);
        box(i * 0.212, 0.43, -0.088, 0.036, 0.16, 0.046, brass, 0, false, -0.42);
      }
      for (const side of sides) box(side * 1.165, 0.122, 0, 0.07, 0.024, 0.42, amber, 0, true);
  }
}

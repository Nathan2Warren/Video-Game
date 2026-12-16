import * as THREE from 'three/webgpu';
import { metreBox, metreCylinder } from './interior-kit';

/**
 * Emit one playground fixture in metres, centred at ground level under its tower, beam or climbing frame.
 * The slide runs towards +z. The caller places each piece and takes ownership of its geometry.
 */
export function playgroundKit(
  part: 'slide' | 'swings' | 'climber',
  add: (material: 'steel' | 'deck' | 'paint', geometry: THREE.BufferGeometry, colour: number, x: number, y: number, z: number, yaw: number) => void,
  park?: { towerHeight: number },
): void {
  if (part === 'slide') {
    const towerHeight = park?.towerHeight ?? 2.8;
    for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] as const) {
      add('steel', metreCylinder(0.06, 0.06, towerHeight, 10), 0x2f7ab8, x, towerHeight / 2, z, 0);
    }
    add('deck', metreBox(2, 0.1, 2), 0xc2ab8a, 0, 1.5, 0, 0);
    // The park deck sits on a solid plinth. Match the collision volume with painted slats.
    if (park) for (const side of [-0.94, 0.94]) {
      for (let i = 0; i < 4; i++) {
        const offset = (i - 1.5) * 0.42;
        const colour = i % 2 ? 0xf6c86c : 0xfbe4af;
        add('paint', metreBox(0.40, 1.45, 0.07), colour, offset, 0.725, side, 0);
        add('paint', metreBox(0.07, 1.45, 0.40), colour, side, 0.725, offset, 0);
      }
    }
    add('paint', new THREE.ConeGeometry(1.6, 0.7, 4, 1).rotateY(Math.PI / 4), 0xe0452f, 0, towerHeight + 0.35, 0, 0);
    // Chute and side rails from the edge of the deck.
    const run = 3.2;
    const slope = Math.atan2(1.45, run);
    const length = Math.hypot(run, 1.45);
    add('paint', metreBox(0.6, 0.05, length).rotateX(slope), 0xf2c230, 0, 0.78, 1 + run / 2, 0);
    for (const side of [-1, 1]) add('paint', metreBox(0.05, 0.25, length).rotateX(slope), 0xf2c230, side * 0.32, 0.9, 1 + run / 2, 0);
    // A ladder up the back.
    for (const side of [-1, 1]) add('steel', metreCylinder(0.03, 0.03, 1.6, 8), 0x2f7ab8, side * 0.3, 0.8, -1.25, 0);
    for (let r = 0.3; r < 1.5; r += 0.3) add('steel', metreBox(0.6, 0.04, 0.04), 0x2f7ab8, 0, r, -1.25, 0);
  } else if (part === 'swings') {
    // Two A-frames supporting the beam and two swings.
    for (const x of [-2.2, 2.2]) for (const z of [-0.9, 0.9]) {
      const leg = metreCylinder(0.05, 0.05, 2.55, 8).rotateX(-z * 0.36);
      add('steel', leg, 0x2f7ab8, x, 1.2, z / 2, 0);
    }
    add('steel', metreCylinder(0.06, 0.06, 4.5, 10).rotateZ(Math.PI / 2), 0x2f7ab8, 0, 2.4, 0, 0);
    for (const x of [-1, 1]) {
      // Retain the original Isla orientation. In the park both chains hang from the beam.
      for (const d of [-0.22, 0.22]) {
        add('steel', metreCylinder(0.01, 0.01, park ? 1.88 : 1.85, 4), 0x999999, park ? x + d : x, 1.45, park ? 0 : d, 0);
      }
      add('paint', metreBox(0.45, 0.04, 0.2), 0x222222, x, 0.5, 0, park ? 0 : Math.PI / 2);
    }
  } else {
    // The climbing frame is a cube of bars.
    for (const x of [-1.1, 0, 1.1]) for (const z of [-1.1, 0, 1.1]) add('steel', metreCylinder(0.035, 0.035, 1.8, 6), 0x4caf50, x, 0.9, z, 0);
    for (const y of [0.6, 1.2, 1.8]) for (const d of [-1.1, 0, 1.1]) {
      add('steel', metreBox(2.2, 0.05, 0.05), 0x4caf50, 0, y, d, 0);
      add('steel', metreBox(0.05, 0.05, 2.2), 0x4caf50, d, y, 0, 0);
    }
  }
}

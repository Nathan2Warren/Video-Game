import * as THREE from 'three/webgpu';
import { attribute, mix, smoothstep, texture, vec3, vec4 } from 'three/tsl';
import { createRng } from '@game/shared';
import { infectedWear } from './infected-wear';

const { smoothstep: fade } = THREE.MathUtils;

/** Height of the ripped front of the hoodie above the pelvis in centimetres. */
function hem(x: number): number {
  return 24 - .011 * x * x + 1.5 * Math.sin(.54 * x) + 4 * Math.sin(.16 * x) + .7 * Math.sin(x * 2.3)
    - 15 * Math.max(0, 1 - Math.abs(x + 21) / 4) - 11 * Math.max(0, 1 - Math.abs(x - 8) / 3)
    - 13 * Math.max(0, 1 - Math.abs(x - 27) / 3) - 6 * Math.max(0, 1 - Math.abs(x + 4) / 1.5);
}

/** A shared mask in the rest pose. Pack small tears, the torn hem, skin shading and folds into one sample. */
export function tornCloth(): THREE.DataTexture {
  const size = 512, pixels = new Uint8Array(size * size * 4);
  const { next } = createRng(2188);
  for (let i = 0; i < size; i++) {
    const x = (i / size - .5) * 160;
    const edge = hem(x);
    const crease = .005 * x * x + 1.1 * Math.sin(.2 * x);
    for (let j = 0; j < size; j++) {
      const y = (j / size - .5) * 160;
      const k = (j * size + i) * 4;
      const d = edge - y + next() * 1.6;
      const roll = y - crease - 6;
      const pit = ((x + 1) * .52) ** 2 + ((roll - 3) * 1.1) ** 2;
      const shadow = (1 - .78 / (1 + pit)) * (.24 + .76 * fade(d, 0, 10))
        * (.4 + .6 * fade(roll, -12, 5)) * (1 - .41 / (1 + ((roll + 3) * .8) ** 2));
      pixels[k + 1] = 255 * fade(d, -7, 1);
      pixels[k + 2] = 255 * shadow;
      const fold = (y - crease * .55 + 1.9 * Math.sin(x * .18)) * .94;
      const pleat = (1 + Math.sin(fold) * Math.cos(.12 * x)) * .15;
      pixels[k + 3] = 255 * (Math.abs(d) < 1.3 ? 1 : .48 + pleat);
    }
  }

  function tear(x: number, y: number, dx: number, dy: number, width: number) {
    const length = Math.hypot(dx, dy);
    for (let i = 0; i < length * 6; i++) {
      const t = i / (length * 6);
      const mid = .45 * Math.sin(14 * t) + .17 * Math.sin(31 * t) + .36 * next();
      const radius = (width + next() * .6 - .3) * Math.sin(Math.PI * t) ** .65;
      const thread = next() < .066;
      for (let j = -radius - 1; j < radius + 1; j += .25) {
        const d = (j + mid) / length;
        const u = Math.floor((x + dx * t - dy * d + 80) * size / 160);
        const v = Math.floor((y + dy * t + dx * d + 80) * size / 160);
        const edge = Math.abs(j) - radius;
        pixels[(v * size + u) * 4] = edge < 0 && !thread ? 208 + next() * 18 - 8 * j
          : edge < .54 || thread ? 63 + next() * 46 : 30 * next();
      }
    }
  }
  tear(-29, 42, 14, -13, 2.7);
  tear(-25, 43, 8, -7, 1.2);
  tear(13, 22, 16, 8, 1.6);
  tear(41, 45, 9, -13, 2.7);
  tear(-59, 28, 14, 6, 1.9);
  tear(9, -41, 16, -2, 1.65);
  tear(10, -44, 9, -1, .74);
  tear(-25, -24, 6, -9, 1.25);
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export function rippedHoodie(source: THREE.MeshStandardNodeMaterial, mask: THREE.DataTexture) {
  const material = source.clone();
  const base = source.colorNode as THREE.Node<'vec4'>;
  const cloth = attribute('clothUV', 'vec3');
  const wear = texture(mask, cloth.xy);
  const jersey = smoothstep(.45, .55, cloth.y);
  const front = smoothstep(26, 33, cloth.z);
  const grain = texture(infectedWear(), cloth.xy.mul(1.2));
  // The remains of two sun-bleached stripes across the pullover and around the sleeves.
  const stripe = smoothstep(.70, .704, cloth.y).mul(smoothstep(.724, .73, cloth.y).oneMinus())
    .add(smoothstep(.736, .74, cloth.y).mul(smoothstep(.745, .749, cloth.y).oneMinus()));
  const dye = mix(vec3(.24, .40, .46), vec3(.94, .86, .64), grain.b.mul(stripe));
  const fabric = base.rgb.mul(mix(vec3(1), dye.mul(wear.a.mul(1.54)), jersey));
  const threads = fabric.mul(1.2).add(vec3(.062, .056, .045));
  const split = mix(vec3(.008, .006, .005), vec3(.078, .05, .036), smoothstep(.74, .99, wear.r));
  const ripped = mix(mix(fabric, threads, smoothstep(.08, .32, wear.r)), split, smoothstep(.44, .65, wear.r));
  const skin = mix(vec3(.12, .095, .079), vec3(.30, .27, .208), grain.b)
    .mul(wear.b).mul(grain.a.mul(-.66).add(1));
  // Negative depth marks the loose panel. Trim it at the torn edge, leaving the skin underneath.
  const flap = cloth.z.lessThan(-80);
  const ragged = smoothstep(.84, .94, wear.g);
  const peel = smoothstep(.33, .61, wear.g).mul(front);
  material.alphaTest = .5;
  material.colorNode = vec4(mix(ripped, skin, peel), flap.select(ragged.oneMinus(), base.a));
  return material;
}

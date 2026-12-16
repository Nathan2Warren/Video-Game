import * as THREE from 'three/webgpu';
import { attribute, float, mix, positionGeometry, sin, smoothstep, time, varying, vec3 } from 'three/tsl';

// The three nozzle banks share timing and colour with the pool. Radii and heights
// are estimates from the restored fountain, in metres relative to the water.
export const PEPPER_BANKS = [
  { radius: 5.4, count: 144, height: 5.1, drift: -1.8 },
  { radius: 13.8, count: 240, height: 3.1, drift: 1.4 },
  { radius: 21.4, count: 336, height: 1.65, drift: -0.6 },
] as const;

/** A slow handoff between the centre and outer rings. Driven entirely by the
 * renderer clock, so loading and unloading the district adds no timers. */
export function pepperColours() {
  const phase = sin(time.mul(0.29)).mul(0.5).add(0.5);
  const cue = smoothstep(0.12, 0.88, phase);
  const centre = mix(vec3(0.14, 1.18, 1.65), vec3(1.5, 1.28, 0.96), cue);
  const edge = mix(vec3(1.34, 0.58, 0.13), vec3(0.72, 0.19, 1.48), cue);
  return { centre, edge };
}

/** Slim fan jets between the larger plumes. All rings share a single indexed
 * mesh. Low samples every other nozzle with a slightly wider stream. */
export function pepperFans(low: boolean, night: THREE.Node<'float'>, colours: ReturnType<typeof pepperColours>): THREE.Mesh {
  const positions: number[] = [], stream: number[] = [], indices: number[] = [];
  const sides = low ? 3 : 4;
  const width = low ? 0.05 : 0.035;
  for (const [bank, { radius, count, height, drift }] of PEPPER_BANKS.entries()) {
    for (let j = 0; j < count; j += low ? 2 : 1) {
      const a = ((j + 0.5) * Math.PI * 2) / count;
      const phase = (bank === 1 ? -3 : 3) * a + bank * 2;
      const start = positions.length / 3;
      // The fountain is widest near the top where the water begins to break up.
      for (const [t, w] of [[0, 0.65], [0.74, 1], [0.94, 1.6], [1, 0.25]] as const) {
        const r = radius + drift * (1 - Math.sqrt(1 - t));
        for (let side = 0; side < sides; side++) {
          const theta = (side * Math.PI * 2) / sides;
          positions.push(r * Math.cos(a) + w * width * Math.cos(theta), height * t, r * Math.sin(a) + w * width * Math.sin(theta));
          stream.push(t, phase, bank / 2);
        }
      }
      for (let level = 0; level < 3; level++) {
        const row = start + level * sides;
        for (let side = 0; side < sides; side++) {
          const u = row + side, v = row + ((side + 1) % sides);
          indices.push(u, u + sides, v, v, u + sides, v + sides);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('stream', new THREE.Float32BufferAttribute(stream, 3));
  g.setIndex(indices);
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  const jet = attribute('stream', 'vec3');
  const sweep = sin(time.mul(1.65).add(jet.y)).mul(0.25).add(0.75);
  const lift = sin(time.mul(0.83).sub(jet.z.mul(3.14))).mul(0.22).add(0.78);
  m.positionNode = positionGeometry.mul(vec3(1, sweep.mul(lift), 1));
  const tint = mix(colours.centre, colours.edge, jet.z);
  m.colorNode = varying(mix(vec3(0.82, 0.92, 1), tint.mul(float(1.45).sub(jet.x.mul(0.68))), night));
  m.opacityNode = varying(float(0.62).sub(jet.x.mul(0.24)).mul(sweep)).mul(float(1).sub(smoothstep(0.77, 1, jet.x)));
  return new THREE.Mesh(g, m);
}

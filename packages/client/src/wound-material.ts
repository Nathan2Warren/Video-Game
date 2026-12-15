import * as THREE from 'three/webgpu';
import { abs, float, fract, length, max, mix, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';

/** One tile of noise for cloth fibres and wicking, independent of the avatar atlas. */
export function clothNoise(): THREE.DataTexture {
  const bytes = new Uint8Array(128 * 128);
  let seed = 113;
  for (let i = 0; i < bytes.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    bytes[i] = seed >>> 24;
  }
  const tex = new THREE.DataTexture(bytes, 128, 128, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** UVs are metres on the bind surface. All characters share this material, never their state. */
export function injuryMaterial(noise: THREE.Texture | null): THREE.MeshStandardNodeMaterial {
  const mat = new THREE.MeshStandardNodeMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const read = (name: string) => uniform(new THREE.Vector4()).onObjectUpdate(
    ({ object }) => object!.userData[name] as THREE.Vector4);
  const state = read('injury');
  const style = read('fabric');
  const stage = state.x;
  const wet = state.w;
  const cloth = style.x;
  const seed = style.y;
  const p = uv().mul(10);
  const x = p.x;
  const y = p.y;
  const weave = sin(x.mul(211).add(y.mul(12))).mul(sin(y.mul(301).sub(x.mul(9))));
  const hash = fract(sin(x.mul(149).add(y.mul(531)).add(seed)).mul(354.21));
  const s = p.add(seed.mul(0.03));
  // Low folds the grain into the shader and allocates no new texture.
  const sample = (u: number, v: number) => noise ? texture(noise, s.mul(vec2(u, v))).r : hash;
  const fibre = sample(0.34, 0.6);
  const broad = sample(0.042, 0.022);
  const medium = sample(0.13, 0.11);
  const grain = broad.sub(0.5).mul(0.36).add(medium.sub(0.5).mul(0.21)).add(fibre.sub(0.5).mul(0.17)).add(weave.mul(0.027));
  const bias = sin(seed).mul(0.39);
  const u = x.add(y.mul(bias));
  const ragged = length(vec2(u.mul(0.85), y.mul(1.5))).add(grain.mul(0.44)).add(sin(u.mul(19).add(seed)).mul(0.036));
  const basic = smoothstep(0, 1, style.w);
  const radius = stage.mul(0.105).sub(0.036).add(basic.mul(0.23));
  const edge = ragged.sub(radius);
  const cut = float(1).sub(smoothstep(-0.035, 0.039, edge));
  const threads = float(1).sub(smoothstep(0.012, 0.071, abs(edge)));
  const outer = float(0.28).add(stage.mul(0.117)).mul(float(1).add(state.y.mul(cloth)));
  // Off-axis wicking, with a heavier lobe on the lower side and two independent runs.
  const d = length(vec2(x.add(y.mul(bias).mul(0.42)), y.mul(0.96).add(outer.mul(0.24))))
    .add(grain).add(sin(y.mul(8).add(seed)).mul(0.079)).add(sin(x.mul(7.3)).mul(0.052));
  const bleed = float(1).sub(smoothstep(outer.mul(0.61), outer, d));
  const run = (offset: number, width: number, depth: number) => {
    const dx = abs(x.sub(offset).add(sin(y.mul(13).add(seed)).mul(0.014)).add(y.mul(0.028)));
    return float(1).sub(smoothstep(width * 0.34, width, dx.add(grain.mul(0.14))))
      .mul(smoothstep(0, 0.11, y.negate())).mul(float(1).sub(smoothstep(depth - 0.13, depth, y.negate())));
  };
  const streaks = sample(0.16, 0.011);
  const trace = smoothstep(0.43, 0.92, streaks).mul(float(1).sub(smoothstep(0.13, 0.58, abs(x))))
    .mul(smoothstep(0, 0.41, y.negate())).mul(float(1).sub(smoothstep(0.91, 1.85, y.negate().add(grain))));
  const runs = max(max(run(-0.12, 0.043, 1.76), run(0.096, 0.051, 1.52)), run(0.26, 0.024, 1.19));
  const flecks = smoothstep(0.81, 0.94, medium.add(fibre.mul(0.075))).mul(float(1).sub(smoothstep(0.87, 1.55, d)));
  const soaked = max(max(bleed, flecks), max(runs, trace).mul(mix(1, 0.84, cloth))).mul(state.z);
  const fringe = threads.mul(cloth).mul(weave.mul(0.39).add(0.59));
  const crimson = mix(vec3(0.126, 0.004, 0.005), vec3(0.275, 0.005, 0.011), wet);
  const stain = crimson.mul(float(0.97).sub(bleed.mul(0.54)).add(grain.mul(1.5)).add(fibre.mul(0.12)));
  const interior = mix(vec3(0.009, 0.001, 0.002), crimson, smoothstep(-0.16, 0.03, edge).mul(0.88));
  const thread = mix(vec3(0.21, 0.043, 0.022), vec3(0.39, 0.21, 0.13), hash);
  // Nonresident anatomy shares the original skinned mark and adds no draw on Low.
  const furrow = sin(y.mul(32).add(sin(u.mul(11)).mul(style.w)).add(grain));
  const folds = mix(vec3(0.066, 0.002, 0.005), vec3(0.41, 0.081, 0.062), smoothstep(-0.83, 1, furrow));
  const shade = mix(interior, folds, basic.mul(float(1).sub(smoothstep(-0.18, -0.05, edge))));
  const albedo = mix(mix(stain, shade, cut), thread, fringe.mul(0.57));
  mat.colorNode = vec4(albedo.mul(float(1).sub(style.z.mul(0.28))), 1);
  mat.opacityNode = max(max(cut, fringe), soaked.mul(0.98));
  mat.roughnessNode = float(0.88).sub(wet.mul(max(threads, bleed.mul(state.z))).mul(0.62)).sub(style.z.mul(0.13));
  return mat;
}

import * as THREE from 'three/webgpu';
import { cos, float, mix, sin, smoothstep, time, uv, vec2, vec3 } from 'three/tsl';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiToWorld } from '@game/shared';
import { paint } from '../beach-view';

// The lawn (w425041205), ribbons of footways and surveyed tree placements
// are already drawn in the blockout and tree views. Flank two path entrances.
export const SOUND_SCAPE_TRELLISES = [[-43.9, -1862.6], [-38.4, -1868], [-40.8, -1907.1], [-37.5, -1900.8]] as const;

type Height = (x: number, z: number) => number;
const up = new THREE.Vector3(0, 1, 0);
const steel = new THREE.Color(0xfff8ec);

function pergolas(groundY: Height) {
  const parts: THREE.BufferGeometry[] = [];
  function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number) {
    const d = b.clone().sub(a);
    const middle = a.clone().lerp(b, 0.5);
    const g = new THREE.CylinderGeometry(radius, radius, d.length(), 4, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d.normalize()));
    const faces = g.toNonIndexed();
    g.dispose();
    parts.push(paint(faces.translate(middle.x, middle.y, middle.z), steel));
  }
  for (const [x, z] of SOUND_SCAPE_TRELLISES) {
    const p = miamiToWorld(x, z);
    const level = groundY(p.x, p.z);
    // The pale fan sits above the path, supported on a tight open ring of stems.
    const at = (i: number, r: number, h: number) => {
      const angle = i * Math.PI / 4;
      return new THREE.Vector3(p.x + Math.cos(angle) * r, level + h, p.z + Math.sin(angle) * r);
    };
    for (let i = 0; i < 8; i++) {
      const root = at(i, 0.32, -0.13);
      const neck = at(i, 0.74, 2.24);
      const elbow = at(i, 1.72, 3.38);
      const tip = at(i, 3.68, 4.06);
      rod(root, neck, 0.062);
      rod(neck, elbow, 0.056);
      rod(elbow, tip, 0.052);
      rod(neck, at(i + 1, 1.72, 3.38), 0.035);
      rod(elbow, at(i + 1, 3.68, 4.06), 0.034);
      rod(elbow, at(i + 1, 1.72, 3.38), 0.034);
      rod(tip, at(i + 1, 3.68, 4.06), 0.052);
      if (i === 3 || i === 6) continue;
      const leaves = at(i + 0.3, 2.97, 4.08);
      const g = new THREE.IcosahedronGeometry(1).scale(1.28, 0.25, 0.8).rotateY(-i * Math.PI / 4);
      parts.push(paint(g.translate(leaves.x, leaves.y, leaves.z), new THREE.Color(i % 3 ? 0x487943 : 0xa34562)));
    }
  }
  // The district mesh counters read indexed draw ranges for every hero.
  const combined = mergeGeometries(parts);
  const geometry = mergeVertices(combined);
  combined.dispose();
  for (const g of parts) g.dispose();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75 }));
  mesh.name = 'miami-heroes:soundscape-trellises';
  return mesh;
}

/** Original twelve-second study in overlapping waves. No video, new light or downloaded texture. */
function projection(night: THREE.UniformNode<'float', number>, floor: number) {
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
  const local = uv();
  const phase = time.mul(Math.PI / 6);
  const wave = sin(local.x.mul(6.283).add(phase)).mul(0.15).add(0.46);
  const swell = cos(local.x.mul(9.42).sub(phase.mul(2))).mul(0.14).add(0.55);
  const sky = mix(vec3(0.012, 0.031, 0.19), vec3(0.056, 0.31, 0.53), local.y);
  const orbit = local.sub(0.5).mul(vec2(1.42, 1.0));
  const dx = orbit.x.sub(cos(phase).mul(0.34));
  const dy = orbit.y.sub(sin(phase).mul(0.17)).sub(0.1);
  const disc = float(1).sub(smoothstep(0.014, 0.015, dx.mul(dx).add(dy.mul(dy))));
  const gilt = mix(sky, vec3(1.6, 0.81, 0.25), disc);
  const blue = mix(vec3(0.018, 0.59, 0.58), gilt, smoothstep(wave, wave.add(0.006), local.y));
  const edge = float(1).sub(smoothstep(0.005, 0.013, local.y.sub(swell).abs()));
  const film = mix(blue, vec3(1.34, 0.29, 0.17), edge);
  material.colorNode = vec3(0.91, 0.89, 0.84).mul(float(1).sub(night));
  material.emissiveNode = film.mul(night);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(30.48, 21.34), material);
  const p = miamiToWorld(-144.280881, -1913.496164);
  mesh.position.set(p.x, floor + 14.53, p.z);
  mesh.rotation.y = Math.atan2(0.9994835174, -0.0321356249);
  mesh.translateZ(0.055);
  mesh.name = 'miami-heroes:wallcast';
  return mesh;
}

export function soundScape(night: THREE.UniformNode<'float', number>, outline: readonly (readonly [number, number])[], groundY: Height) {
  const floor = Math.min(...outline.map(([x, z]) => groundY(x, z)));
  return [projection(night, floor), pergolas(groundY)];
}

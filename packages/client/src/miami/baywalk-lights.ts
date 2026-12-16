import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mix, sin, time, varying, vec3 } from 'three/tsl';
import type { BayfrontBuilder } from '@game/shared/miami-bayfront';

// Miami Waterfront Materials Index, Bayfront Park detail 131-19470-001.
// Dimensions in inches on the sheet. The shape of the bend is estimated.
const inch = 0.0254;
const height = 205 * inch, depth = 6.5 * inch, length = 37.5 * inch;
const rise = height - depth / 2 - 3, reach = 1.35;
const socket = reach + 4 * inch;
const throwDistance = socket + length / 2;

/** The warm light falls under the lens, inland of the pole on every bend. */
export function baywalkLightCentres(b: BayfrontBuilder) {
  return b.lamps.map(([x, , z, yaw]) => ({
    x: x - throwDistance * Math.cos(yaw),
    z: z + throwDistance * Math.sin(yaw),
  }));
}

/** One shared mesh. Local -x is the park side of the seawall. */
export function baywalkLightGeometry(low: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const metal = 0xb9bec1;
  function part(g: THREE.BufferGeometry, hex: number, lens = 0, strip = 0) {
    const n = g.getAttribute('position').count;
    const rgb = new Float32Array(n * 3), glow = new Float32Array(n * 2);
    const colour = new THREE.Color(hex);
    for (let i = 0; i < n; i++) {
      colour.toArray(rgb, 3 * i);
      glow[2 * i] = lens;
      glow[2 * i + 1] = strip;
    }
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    g.setAttribute('glow', new THREE.BufferAttribute(glow, 2));
    g.deleteAttribute('uv');
    parts.push(g);
  }
  // The elliptical arc joins the straight lower 3 m and the horizontal socket
  // tangentially. Both the aluminium and the diffuser use its local normal.
  const steps = low ? 6 : 9;
  const arc = Array.from({ length: steps + 1 }, (_, i) => {
    const a = i * Math.PI / (2 * steps);
    return {
      x: reach * (Math.cos(a) - 1), y: 3 + rise * Math.sin(a),
      tilt: Math.atan2(reach * Math.sin(a), rise * Math.cos(a)),
    };
  });
  const sweep = (sections: typeof arc, sides: number, led: boolean) => {
    const g = new THREE.CylinderGeometry(1, 1, 1, sides, sections.length - 1, true);
    const p = g.getAttribute('position'), normal = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      // CylinderGeometry stores the top ring first.
      const { x, y, tilt } = sections[sections.length - 1 - Math.floor(i / (sides + 1))]!;
      const radius = (2.75 - y / (3 + rise)) * inch;
      const side = led ? p.getX(i) * 0.021 - radius : p.getX(i) * radius;
      const c = Math.cos(tilt), s = Math.sin(tilt);
      p.setXYZ(i, x + c * side, y + s * side, p.getZ(i) * (led ? 0.026 : radius));
      const nx = normal.getX(i);
      normal.setXYZ(i, c * nx, s * nx, normal.getZ(i));
    }
    return g;
  };
  const headY = height - depth / 2;
  part(new THREE.BoxGeometry(8.5 * inch, 0.065, 8.5 * inch).translate(0, 0.0125, 0), 0x898f94);
  part(sweep([{ x: 0, y: 0, tilt: 0 }, ...arc, { x: -socket, y: headY, tilt: Math.PI / 2 }], low ? 6 : 8, false), metal);
  part(sweep([{ x: 0, y: 24 * inch, tilt: 0 }, ...arc.slice(0, steps / 3 + 1)], low ? 4 : 6, true), 0xe2eaed, 0, 1);
  part(new THREE.BoxGeometry(length, depth, 7.4 * inch).translate(-throwDistance, headY, 0), metal);
  part(new THREE.BoxGeometry(length - 0.09, 0.036, 0.15).translate(-throwDistance, height - depth - 0.008, 0), 0xfff3da, 1);
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return merged;
}

export function baywalkLights(b: BayfrontBuilder, night: THREE.Node<'float'>, low: boolean): THREE.InstancedMesh {
  const metal = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.56 });
  const glow = attribute('glow', 'vec2');
  const phase = sin(time.mul(0.09)).mul(0.5).add(0.5);
  const strip = mix(vec3(0.92, 0.07, 2.6), vec3(0.04, 2.1, 1.3), phase);
  metal.emissiveNode = varying(vec3(3, 2.31, 1.47).mul(glow.x).add(strip.mul(glow.y)).mul(night));
  const lights = new THREE.InstancedMesh(baywalkLightGeometry(low), metal, b.lamps.length);
  const matrix = new THREE.Matrix4();
  b.lamps.forEach(([x, y, z, yaw], i) => lights.setMatrixAt(i, matrix.makeRotationY(yaw).setPosition(x, y, z)));
  lights.name = 'bayfront-lanterns';
  return lights;
}

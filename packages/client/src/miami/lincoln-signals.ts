import * as THREE from 'three/webgpu';
import { attribute, color, float, step, time, vec3 } from 'three/tsl';
import { SIGNAL_AMBER, SIGNAL_CYCLE, SIGNAL_GREEN, miamiToWorld } from '@game/shared';
import { LINCOLN_SIGNALS } from '@game/shared/miami-lincoln';
import type { BayfrontBuilder } from '@game/shared/miami-bayfront';
import { assemble, type KitPieces } from '../kit/assemble';

/** The city's existing mast, lenses and yellow edging, merged for the two
 * east-west approaches. Visual timing only until Miami's road graph arrives. */
export function approachSignals(b: BayfrontBuilder, pieces: KitPieces): THREE.Mesh {
  const parts = assemble(pieces, LINCOLN_SIGNALS.map(({ x, z, yaw }) => ({
    piece: 'traffic-signal', ...miamiToWorld(x, z), y: b.ground(x, z), yaw,
    sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint: 0xffffff, accent: 0x2b2d2f, lit: 0,
  })));
  const xyz: number[] = [], normals: number[] = [], rgb: number[] = [], lights: number[] = [], indices: number[] = [];
  const names = ['signal-red', 'signal-amber', 'signal-green'];
  for (const [name, part] of parts) {
    const offset = xyz.length / 3;
    for (const i of part.index) indices.push(i + offset);
    const k = names.indexOf(name);
    const paint = new THREE.Color(k >= 0 ? 0x221e17 : name === 'signal-border' ? 0xebb232 : 0x363c3c);
    for (let i = 0; i < part.position.length; i += 3) {
      xyz.push(part.position[i]!, part.position[i + 1]!, part.position[i + 2]!);
      normals.push(part.normal[i]!, part.normal[i + 1]!, part.normal[i + 2]!);
      rgb.push(paint.r, paint.g, paint.b);
      lights.push(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, values] of Object.entries({ position: xyz, normal: normals, color: rgb, lamp: lights }))
    g.setAttribute(name, new THREE.Float32BufferAttribute(values, 3));
  g.setIndex(indices);
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
  const t = time.add(SIGNAL_CYCLE / 2).mod(SIGNAL_CYCLE);
  const green = float(1).sub(step(SIGNAL_GREEN, t));
  const red = step(SIGNAL_GREEN + SIGNAL_AMBER, t);
  const lit = attribute('lamp', 'vec3').mul(vec3(red, float(1).sub(green).sub(red), green));
  m.emissiveNode = color(0xff2a12).mul(lit.x).add(color(0xffa21a).mul(lit.y)).add(color(0x2bff8a).mul(lit.z)).mul(4);
  return new THREE.Mesh(g, m);
}

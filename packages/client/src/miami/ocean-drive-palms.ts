import * as THREE from 'three/webgpu';
import { cameraPosition, distance, float, positionWorld, smoothstep, texture, uniform, vec3 } from 'three/tsl';
import { miamiToLocal } from '@game/shared';
import { OdLine, OCEAN_DRIVE_STREET_INPUT as street } from '@game/shared/miami-ocean-drive-street';
import { MIAMI_TREE_SOURCES, type MiamiTreeRecords } from '@game/shared/miami-tables';

const drive = new OdLine([...street.twoWay.slice(1).reverse(), ...street.oneWay]);
const STREET = MIAMI_TREE_SOURCES.indexOf('street');
const WRAP_RANGE = 65;

/** One turn of six lamps on a wire. Mips preserve their light as the bulbs shrink below a pixel. */
function bulbMap(): THREE.DataTexture {
  const w = 192, h = 64;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w;
      const phase = (y + 0.5) / h - u;
      const dx = ((u * 6) % 1 - 0.5) * 0.16;
      const dy = (phase - Math.round(phase)) * 0.42;
      const r2 = dx * dx + dy * dy;
      const core = Math.exp(-r2 / 0.00029);
      const halo = Math.exp(-r2 / 0.004);
      data.set([255 * core, 255 * halo, 0, 255], (y * w + x) * 4);
    }
  }
  const map = new THREE.DataTexture(data, w, h);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.y = 13;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

/** Only the two rows of street palms. Use the tree's own pose and LOD selection, leaving park clumps dark. */
export function oceanDrivePalms(trees: MiamiTreeRecords) {
  const mask = new Uint8Array(trees.count);
  for (let i = 0; i < trees.count; i++) {
    if (trees.source[i] !== STREET) continue;
    const { x, z } = miamiToLocal(trees.x[i]!, trees.z[i]!);
    const [px, pz] = drive.at(drive.project(x, z).s);
    if (Math.hypot(x - px, z - pz) < 7.5) mask[i] = 1;
  }
  // The marina-palm trunk tapers and bends slightly toward the crown in model space.
  const geometry = new THREE.CylinderGeometry(0.129, 0.175, 3.94, 8, 1, true).translate(-0.064, 2.19, -0.111);
  const map = bulbMap();
  const night = uniform(0);
  const bulb = texture(map);
  const fade = float(1).sub(smoothstep(35, WRAP_RANGE - 4, distance(cameraPosition, positionWorld)));
  const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  material.colorNode = vec3(3.5, 13, 24).mul(bulb.r).add(vec3(0.008, 0.22, 1.1).mul(bulb.g)).mul(night).mul(fade);
  return { mask, range: WRAP_RANGE, geometry, material, map, night };
}

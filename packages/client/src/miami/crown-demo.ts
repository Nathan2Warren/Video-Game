import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { CROWN_KINDS, type TowerShaft } from '@game/shared/miami-towers';
import { squeezePastFar } from '../far-layers';
import { rect } from '../skyline-towers';
import { ShaftBuilder } from './shaft-kit';
import { shaftSkinGeometry, shaftSkinMaterial } from './shaft-view';
import type { CrownLight } from './crown-light';

/** Development-only swatches, 1.5 km south of bay-skyline, facing the seawall. The measured skyline
 * remains to the west. Exercise the real kit beyond the camera clip without changing the far proxy. */
export function crownRow(night: THREE.UniformNode<'float', number>, light: CrownLight) {
  const batch = new ShaftBuilder();
  CROWN_KINDS.forEach((kind, i) => {
    const { x, z } = miamiToWorld(-5346 + (3 - i) * 116, 1143 + 1500);
    const outline = rect(70, 44).map(([u, v]): [number, number] => [x + u, z + v]);
    const roofM = [192, 241, 224, 202, 194, 225, 221][i]!;
    const s: TowerShaft = {
      prisms: [[0, 0]], faces: ['PPPP'], type: 'soft-block', use: 'office', skin: 'curtain',
      fromM: 0, roofM, floors: 50, floorM: roofM / 50, floorBasis: 'floors',
      mullionM: 1.5, bandM: 0.95, depthM: 0, rail: 'none', finM: 0,
      colours: { glass: '#537787', frame: '#bec7cb', spandrel: '#526777' }, prov: 'eeeeeeeeeeeeee',
    };
    const tip = kind === 'spire' || kind === 'mast';
    batch.crowned([{ rings: [outline], from: 0, top: roofM, faces: 'PPPP', raised: false }], s, 0, kind,
      { kind, ...(tip ? { riseM: kind === 'spire' ? 58 : 34, beacon: true } : {}) },
      // Demonstrate the resident Miami Tower programme on the stepped sample only.
      kind === 'stepped');
  });
  const material = shaftSkinMaterial(night, uniform(0), light);
  squeezePastFar(material);
  const mesh = new THREE.Mesh(shaftSkinGeometry(batch.finish()!), material);
  mesh.name = 'miami-crown-demo';
  mesh.frustumCulled = false;
  return mesh;
}

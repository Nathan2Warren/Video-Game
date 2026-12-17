import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import type { AssetLibrary } from './assets';
import { crowdCamera, crowdSample, watchCrowdTab } from './crowd-sample';
import { MiamiCrowd } from './miami/crowd';
import { PedestrianView } from './pedestrians-view';
import { PROFILES } from './quality';
import { trackTextures } from './texture-ledger';

/** Optional third pass in crowd-bench. Isolate the tier to measure actual GPU
 * resources and their release, using the same 300 candidates and camera. */
export async function checkCrowdBatch(renderer: THREE.WebGPURenderer, assets: AssetLibrary, tier: 'low' | 'medium') {
  const profile = PROFILES[tier];
  const origin = miamiToWorld(141, -648);
  const camera = crowdCamera();
  camera.position.x += origin.x;
  camera.position.z += origin.z;
  camera.updateMatrixWorld();
  const people = crowdSample().map((p) => ({ ...p, x: p.x + origin.x, z: p.z + origin.z }));
  const scene = new THREE.Scene();
  const material = new THREE.MeshBasicMaterial();
  const view = new PedestrianView(null, material, 0, 50);
  view.setting = () => 'street';
  scene.add(view.group);
  const crowd = view.miamiCrowd = new MiamiCrowd(assets, profile, null);
  const ledger = trackTextures(renderer);
  const tab = watchCrowdTab(document);
  const draw = async () => {
    await new Promise(requestAnimationFrame);
    tab.check();
    renderer.info.reset();
    renderer.render(scene, camera);
    const { texturesSize, geometries } = renderer.info.memory;
    const { drawCalls, triangles } = renderer.info.render;
    return { texturesSize, geometries, drawCalls, triangles };
  };
  try {
    await draw();
    const before = await draw();
    await crowd.load(view.group);
    view.seconds = 123;
    view.update(people, camera, 1 / 60);
    await draw();
    const active = await draw();
    const textures = ledger.list(scene).filter((t) => t.label.startsWith('crowd/'));
    const bytes = textures.reduce((sum, t) => sum + t.bytes, 0);
    const instances = crowd.ids.length;
    // Both backends draw one fullscreen output triangle even with an empty scene.
    // Check that baseline too, and charge every additional draw to the batch.
    const draws = active.drawCalls - before.drawCalls;
    if (before.drawCalls > 1 || before.triangles !== before.drawCalls ||
      instances !== profile.crowd.limit || draws !== 1 || active.geometries !== before.geometries + 1 ||
      active.triangles - before.triangles !== instances * (tier === 'low' ? 800 : 1500) ||
      bytes !== active.texturesSize - before.texturesSize || bytes <= 0 || bytes > (tier === 'low' ? 8e6 : 16e6)) {
      throw new Error('Crowd batch counters: ' + JSON.stringify({ before, active, instances, bytes }));
    }
    crowd.dispose();
    view.miamiCrowd = null;
    const after = await draw();
    if (after.drawCalls !== before.drawCalls || after.triangles !== before.triangles ||
      after.texturesSize !== before.texturesSize || after.geometries !== before.geometries ||
      ledger.list(scene).some((t) => t.label.startsWith('crowd/'))) {
      throw new Error('Crowd batch retained resources: ' + JSON.stringify({ before, active, after }));
    }
    return { instances, draws, before, active, after, bytes };
  } finally {
    tab.dispose();
    view.miamiCrowd?.dispose();
    view.dispose();
    material.dispose();
  }
}

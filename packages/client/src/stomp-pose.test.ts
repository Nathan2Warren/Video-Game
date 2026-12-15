import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DogAct, STOMP_DOG_DISTANCE } from '@game/shared';
import { DOG_SCALE, DogsView } from './dogs-view';
import { avatar } from './ragdoll/test-avatar';
import { poseStomp, unposeStomp } from './stomp-pose';
import { BEATS, STOMP_CONTACT } from './stomp-view';
import { loadGlb } from './test/glb';

it.each([false, true])('plants the support foot and restores the whole rig (centimetres %s)', (centimetres) => {
  const { root, bones } = avatar(17, centimetres);
  root.position.set(8, 3, -5);
  root.rotation.y = 1.3;
  root.updateMatrixWorld(true);
  const at = (name: string) => bones.get(name)!.getWorldPosition(new THREE.Vector3());
  const planted = at('L_Foot');
  const rest = [...bones.values()].map(b => b.matrixWorld.clone());
  for (const t of [BEATS.brace, BEATS.poise, STOMP_CONTACT, BEATS.settle, BEATS.release + 0.1]) {
    poseStomp(root, root.rotation.y, t);
    expect(at('L_Foot').distanceTo(planted)).toBeLessThan(0.002);
    if (t === BEATS.brace) {
      expect(at('Pelvis').y).toBeLessThan(root.position.y + 0.68);
      expect(at('R_Hand').y).toBeLessThan(root.position.y + 0.52);
    }
    if (t === BEATS.poise) expect(at('R_Foot').y).toBeGreaterThan(root.position.y + 0.75);
    unposeStomp(root);
    root.updateMatrixWorld(true);
    expect([...bones.values()].map(b => b.matrixWorld)).toEqual(rest);
  }
});

it('lands the sole on the visible crown of the pinned dog', async () => {
  const { scene, animations } = await loadGlb('models/dog/pitbull.glb');
  // The pinned dog faces the player, so its model faces +Z.
  scene.position.z = -STOMP_DOG_DISTANCE;
  scene.scale.setScalar(DOG_SCALE);
  const { clip, rate, start } = DogsView.clipFor({ act: DogAct.Pinned, speed: 0 });
  const mixer = new THREE.AnimationMixer(scene);
  mixer.clipAction(animations.find(a => a.name === clip)!).play();
  mixer.setTime(start! + STOMP_CONTACT * rate);
  scene.updateMatrixWorld(true);

  const { root, bones } = avatar(3, true);
  poseStomp(root, 0, STOMP_CONTACT);
  const sole = bones.get('R_Foot')!.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -0.1, -0.09));
  // The head joint sits behind the visible head. Measure the skinned surface instead.
  const point = new THREE.Vector3();
  let crown = -Infinity;
  scene.traverse(obj => {
    if (!(obj instanceof THREE.SkinnedMesh)) return;
    for (let i = 0; i < obj.geometry.attributes.position.count; i++) {
      obj.getVertexPosition(i, point).applyMatrix4(obj.matrixWorld);
      if (point.z > -0.33 && Math.hypot(point.x - sole.x, point.z - sole.z) < 0.07) crown = Math.max(crown, point.y);
    }
  });
  expect(Math.abs(sole.y - crown)).toBeLessThan(0.04);
});

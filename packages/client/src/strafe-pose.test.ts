import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { RUN_SPEED, Weapon } from '@game/shared';
import { Locomotion, STRAFES, type ClipInfo, type GAITS } from './locomotion';
import { asset, loadGlb } from './test/glb';
import { Weapons } from './weapons';

async function clips<Key extends string = string>(name: string) {
  const base = `animations/rocketbox/${name}`;
  const { animations } = await loadGlb(`${base}.glb`);
  const info = JSON.parse(readFileSync(asset(`${base}.json`), 'utf8')) as Record<Key, ClipInfo>;
  return { clips: new Map(animations.map((clip) => [clip.name, clip])), info };
}

it.each([['male', 2], ['female', 1]] as const)('keeps the %s face forward when firing on the move', async (sex, body) => {
  const model = (await loadGlb(`models/characters/civilian-${body}.glb`)).scene;
  const avatar = new THREE.Group();
  avatar.add(model);
  const head = model.getObjectByName('Bip01_Head')!;
  // The face looks down model -Z at rest. The head bone has a different local frame.
  const q = new THREE.Quaternion();
  const forward = new THREE.Vector3(0, 0, -1);
  const local = forward.clone().applyQuaternion(head.getWorldQuaternion(q).invert());
  const gaze = new THREE.Vector3();
  const base = await clips<(typeof GAITS)[number]>(sex);
  const loco = new Locomotion(model, base.clips, base.info);
  const strafe = await clips('female-strafe'); // Both player rigs share the directional set.
  loco.addStrafeClips(strafe.clips, strafe.info);
  expect(Object.keys(loco.strafeWeights)).toHaveLength(STRAFES.length);
  const weapons = new Weapons({ light: false });
  const dt = 1 / 60;
  try {
    // Sweep the direction of travel around a constant facing, including the blends between clips.
    let worst = 0;
    for (let frame = 0; frame < 240; frame++) {
      const angle = frame * Math.PI / 120;
      const vx = -Math.sin(angle) * RUN_SPEED;
      const vz = -Math.cos(angle) * RUN_SPEED;
      loco.travel = { yaw: 0, vx, vz };
      avatar.position.x += vx * dt;
      avatar.position.z += vz * dt;
      loco.update(dt, avatar.position);
      if (frame % 12 === 1) weapons.fire(1);
      weapons.pose(1, avatar, Weapon.Sidearm, 0, false, dt);
      gaze.copy(local).applyQuaternion(head.getWorldQuaternion(q));
      worst = Math.max(worst, gaze.angleTo(forward));
    }
    expect(THREE.MathUtils.radToDeg(worst)).toBeLessThan(10);
  } finally {
    loco.dispose();
    weapons.dispose();
  }
});

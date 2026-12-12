import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { RUN_SPEED, SPRINT_SPEED } from '@game/shared';
import { Locomotion, type ClipInfo, type GAITS } from './locomotion';
import { asset, loadGlb } from './test/glb';
import { withSprintPosture } from './sprint-pose';

it.each([['male', 2], ['female', 1]] as const)('keeps the %s gaze forward through a run and sprint', async (sex, body) => {
  const model = (await loadGlb(`models/characters/civilian-${body}.glb`)).scene;
  const id = `rocketbox/${sex}`;
  const { animations } = await loadGlb(`animations/${id}.glb`);
  const info = JSON.parse(readFileSync(asset(`animations/${id}.json`), 'utf8')) as Record<(typeof GAITS)[number], ClipInfo>;
  const clips = new Map(animations.map((clip) => [clip.name, withSprintPosture(id, clip)]));
  for (const clip of animations) {
    if (sex !== 'male' || clip.name !== 'sprint') expect(clips.get(clip.name)).toBe(clip);
  }
  const head = model.getObjectByName('Bip01_Head')!;
  // Model forward in the head's bind frame. The bone's own Z axis points sideways.
  const q = new THREE.Quaternion();
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(head.getWorldQuaternion(q).invert());
  const loco = new Locomotion(model, clips, info);
  const position = new THREE.Vector3();
  for (const speed of [RUN_SPEED, SPRINT_SPEED, RUN_SPEED]) {
    const pitches: number[] = [];
    for (let frame = 0; frame < 90; frame++) {
      position.z -= speed / 60;
      loco.update(1 / 60, position);
      if (frame < 30) continue; // Let the speed estimator settle.
      const gaze = forward.clone().applyQuaternion(head.getWorldQuaternion(q));
      pitches.push(THREE.MathUtils.radToDeg(Math.asin(gaze.y)));
    }
    expect(Math.min(...pitches)).toBeGreaterThan(-6);
    expect(Math.max(...pitches)).toBeLessThan(6);
    expect(Math.max(...pitches) - Math.min(...pitches)).toBeGreaterThan(1);
  }
  loco.dispose();
});

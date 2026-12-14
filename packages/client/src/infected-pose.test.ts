import { PILE_BRACE, PILE_CLIMB } from '@game/shared';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { dropInfectedPose, poseInfected, unposeInfected, type InfectedFrame } from './infected';
import { loadGlb } from './test/glb';

const frame: InfectedFrame = { yaw: 0, time: 1, seed: 0, lunge: 0, running: false };

async function body(index: number) {
  const root = (await loadGlb(`models/characters/civilian-${index}.glb`)).scene;
  const bone = (name: string) => root.getObjectByName('Bip01_' + name)!;
  const at = (name: string) => bone(name).getWorldPosition(new THREE.Vector3());
  // Bind the line of sight to the actual rest head, as the face fittings do.
  root.updateMatrixWorld(true);
  const sight = new THREE.Vector3(0, 0, -1).transformDirection(bone('Head').matrixWorld.clone().invert());
  const gaze = () => sight.clone().transformDirection(bone('Head').matrixWorld);
  return { root, bone, at, gaze };
}

describe('infected posture on the street rigs', () => {
  it.each([[2, 'male'], [5, 'female']] as const)('keeps civilian %i looking ahead and the feet on the clip through a sprint', async (index, set) => {
    const { root, at, gaze } = await body(index);
    const { animations } = await loadGlb(`animations/rocketbox/${set}.glb`);
    const mixer = new THREE.AnimationMixer(root);
    const clip = animations.find(a => a.name === 'sprint')!;
    mixer.clipAction(clip).play();
    for (let i = 0; i < 12; i++) {
      const yaw = i * Math.PI / 6;
      root.rotation.y = yaw;
      mixer.update(clip.duration / 12);
      const left = at('L_Foot'), right = at('R_Foot');
      poseInfected(root, { ...frame, yaw, running: true, time: mixer.time, lunge: i / 11 });
      expect(at('L_Foot').distanceTo(left)).toBeLessThan(1e-5);
      expect(at('R_Foot').distanceTo(right)).toBeLessThan(1e-5);
      expect(gaze().dot(new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)))).toBeGreaterThan(0.9);
      unposeInfected(root);
    }
  });

  it('trails one arm, switches sides across the crowd, and restores even the small finger joints', async () => {
    const { root, bone, at } = await body(2);
    const finger = bone('R_Finger21');
    const rest = finger.quaternion.clone();
    for (const seed of [0, 1]) {
      const lead = seed ? 'L' : 'R', trailing = seed ? 'R' : 'L';
      poseInfected(root, { ...frame, seed });
      const hand = at(lead + '_Hand'), elbow = at(lead + '_Forearm'), shoulder = at(lead + '_UpperArm');
      expect(hand.y - at(trailing + '_Hand').y).toBeGreaterThan(0.2);
      expect(hand.distanceTo(shoulder)).toBeLessThan(0.97 * (hand.distanceTo(elbow) + elbow.distanceTo(shoulder)));
      expect(finger.quaternion.angleTo(rest)).toBeGreaterThan(0.3);
      unposeInfected(root);
      expect(finger.quaternion.equals(rest)).toBe(true);
    }
    poseInfected(root, frame);
    dropInfectedPose(root);
    finger.rotation.z = 0.45;
    unposeInfected(root);
    expect(finger.rotation.z).toBeCloseTo(0.45);
  });

  it('lets the Sleeper lift its gaze and lead hand smoothly as it wakes', async () => {
    const { root, at, gaze } = await body(5);
    poseInfected(root, { ...frame, strain: 'sleeper', action: 'rest' });
    const start = at('R_Hand');
    expect(gaze().y).toBeLessThan(-0.25);
    unposeInfected(root);
    const awake = { ...frame, strain: 'sleeper', action: 'rage', running: true } as const;
    poseInfected(root, { ...awake, time: frame.time + 1 / 60 });
    expect(at('R_Hand').distanceTo(start)).toBeLessThan(0.04);
    unposeInfected(root);
    poseInfected(root, { ...awake, time: frame.time + 0.25 });
    expect(at('R_Hand').y - start.y).toBeGreaterThan(0.15);
    expect(gaze().y).toBeGreaterThan(-0.2);
  });

  it('braces with both hands and alternates the high grip on the climb', async () => {
    const { root, at } = await body(2);
    poseInfected(root, { ...frame, pile: PILE_BRACE });
    for (const side of ['L', 'R']) expect(at(side + '_Hand').y).toBeGreaterThan(at(side + '_UpperArm').y);
    unposeInfected(root);
    poseInfected(root, { ...frame, pile: PILE_CLIMB, time: 1.1 }); // begin the stance crossfade
    for (const sign of [1, -1]) {
      unposeInfected(root);
      poseInfected(root, { ...frame, pile: PILE_CLIMB, time: (sign === 1 ? 4.5 : 5.5) * Math.PI / 7 });
      expect((at('R_Hand').y - at('L_Hand').y) * sign).toBeGreaterThan(0.2);
    }
  });

  it('raises both hands above the head only as the Brute winds up', async () => {
    const { root, at } = await body(37);
    root.scale.set(1.3, 1, 1.15);
    for (const lunge of [0, 1]) {
      poseInfected(root, { ...frame, strain: 'brute', stomp: true, lunge });
      for (const hand of ['L_Hand', 'R_Hand']) expect(at(hand).y > at('Head').y).toBe(lunge === 1);
      unposeInfected(root);
    }
  });
});

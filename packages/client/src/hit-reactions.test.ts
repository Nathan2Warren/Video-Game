import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { HitReactions, REACTION_TIME, response } from './hit-reactions';
import { avatar } from './ragdoll/test-avatar';
import { seatBody } from './seated-pose';

const hit = { infected: false, region: 'torso', side: 1, across: 0, back: 1 } as const;
const position = (bone: THREE.Object3D) => bone.getWorldPosition(new THREE.Vector3());

describe('local hit reactions', () => {
  it('separates the initial snap, follow-through, protective recovery and rest', () => {
    const infected = { ...hit, infected: true };
    expect(response(hit, 0.09).pitch).toBeGreaterThan(0.3);
    expect(response(infected, 0.07).pitch).toBeGreaterThan(0.45);
    expect(response(infected, 0.07).neck).toBeLessThan(0);
    expect(response(infected, 0.19).neck).toBeGreaterThan(0.3);
    expect(response(hit, 0.29).protect).toBe(1);
    expect(response(infected, 0.29).protect).toBe(0);
    expect(response(infected, 0.41).tilt).not.toBe(0);
    for (const impact of [hit, infected]) {
      expect(Object.values(response(impact, REACTION_TIME)).every(value => value === 0)).toBe(true);
    }
  });

  it('restores the exact animated pose without moving the hips or either foot', () => {
    const { root, bones } = avatar(12, true);
    root.position.set(2, 0, 5);
    root.rotation.y = 1.3;
    const original = [...bones.values()].map(position);
    const hand = position(bones.get('L_Hand')!);
    const motions = new HitReactions(true);
    motions.hit('p1', root, false, 'chest', [2, 1.3, 4.9], [1, 0, 0]);
    for (let i = 0; i < 40; i++) {
      motions.step(1 / 60);
      motions.beforeClips('p1', 'anim');
      motions.apply('p1', root);
      const pose = [...bones.values()].map(position);
      for (const index of [0, 4, 7]) expect(pose[index]!.distanceTo(original[index]!)).toBeLessThan(1e-7);
      if (i === 16) expect(position(bones.get('L_Hand')!).distanceTo(hand)).toBeGreaterThan(0.15);
    }
    expect(motions.count).toBe(0);
    expect([...bones.values()].map(position)).toEqual(original);
    expect(root.position.toArray()).toEqual([2, 0, 5]);
  });

  it('blends the most recent side instead of stacking, then hands the last pose to physics', () => {
    const { root, bones } = avatar();
    const motions = new HitReactions(true);
    const strike = (part: string) => motions.hit('n2', root, true, part, [0, 1.3, 0], [0, 0, 1]);
    const trunk = bones.get('Spine1')!;
    const idle = trunk.quaternion.clone();
    strike('Lupperarm');
    motions.step(0.07);
    motions.apply('n2', root);
    const left = trunk.quaternion.clone();
    expect(left.angleTo(idle)).toBeGreaterThan(0.4);
    for (let i = 0; i < 12; i++) strike('Rforearm');
    expect(motions.count).toBe(1);
    motions.beforeClips('n2', 'anim');
    motions.apply('n2', root);
    expect(trunk.quaternion.angleTo(left)).toBeLessThan(1e-6);
    motions.step(0.07);
    motions.beforeClips('n2', 'anim');
    motions.apply('n2', root);
    const right = trunk.quaternion.clone();
    expect(right.angleTo(left)).toBeGreaterThan(0.5);
    motions.beforeClips('n2', 'limp');
    expect(motions.count).toBe(0);
    expect(trunk.quaternion.equals(right)).toBe(true);
  });

  it('keeps a seated pose intact and cancels a blocked overlay immediately', () => {
    const { root, model, bones } = avatar();
    expect(seatBody(model)).not.toBeNull();
    const seated = [...bones.values()].map(position);
    const motions = new HitReactions(true);
    motions.hit('p3', root, false, 'Rthigh', [0, 0.6, 0], [0, 0, 1]);
    motions.step(0.1);
    motions.apply('p3', root, true);
    expect(motions.count).toBe(0);
    expect([...bones.values()].map(position)).toEqual(seated);
  });

  it('retains recoil but suppresses reaching on busy hands, Low and non-graphic settings', () => {
    for (const [gestures, low, busy] of [[true, false, true], [false, false, false], [true, true, false]] as const) {
      const { root, bones } = avatar();
      const motions = new HitReactions(gestures, low);
      const arm = bones.get('L_UpperArm')!;
      const rest = arm.quaternion.clone();
      const head = bones.get('Head')!;
      const neck = head.quaternion.clone();
      const trunk = bones.get('Spine1')!;
      const original = trunk.quaternion.clone();
      motions.hit('n3', root, false, 'chest', [0.05, 1.3, 0], [0, 0, 1]);
      motions.step(0.28);
      motions.apply('n3', root, false, busy);
      expect(trunk.quaternion.angleTo(original)).toBeGreaterThan(0.1);
      expect(arm.quaternion.equals(rest)).toBe(true);
      if (low) expect(head.quaternion.equals(neck)).toBe(true);
      motions.clear();
      expect(trunk.quaternion.equals(original)).toBe(true);
    }
  });
});

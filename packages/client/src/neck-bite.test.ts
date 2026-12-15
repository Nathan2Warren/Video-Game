import type { PedSnapshot } from '@game/shared';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { BiteMotion, poseInfected, unposeInfected } from './infected';
import { NeckBite } from './neck-bite';
import { loadGlb } from './test/glb';

const attacker: PedSnapshot = { id: 2, x: 0, y: 0, z: 0, yaw: 0, health: 50, running: false, down: false, look: 192 };
const victim: PedSnapshot = { ...attacker, id: 10, z: -1.04, yaw: Math.PI, down: true, look: 1 };

async function body(index: number, p: PedSnapshot) {
  const root = (await loadGlb(`models/characters/civilian-${index}.glb`)).scene;
  root.position.set(p.x, p.y, p.z);
  root.rotation.y = p.yaw;
  root.updateMatrixWorld(true);
  const bone = (name: string) => root.getObjectByName('Bip01_' + name)!;
  return { root, bone, at: (name: string) => bone(name).getWorldPosition(new THREE.Vector3()) };
}

describe('turning pedestrian neck bite', () => {
  it.each([[2, 5, 0], [5, 2, Math.PI / 2]] as const)('holds civilian %i against %i through both spurts, then releases', async (a, b, yaw) => {
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const source = { ...attacker, id: a, yaw };
    const target = { ...victim, x: forward.x * 1.04, z: forward.z * 1.04, yaw: yaw + Math.PI };
    const zombie = await body(a, source), ped = await body(b, target);
    const grab = NeckBite.start(source, target, zombie.root, ped.root)!;
    const bite = new BiteMotion();
    bite.land(target);
    const beats: number[] = [];
    const rest = ['Spine1', 'Head', 'L_UpperArm', 'R_Forearm'].map(name => {
      const bone = ped.bone(name);
      return { bone, rotation: bone.quaternion.clone() };
    });
    // Include a long frame and a server turn away from the victim during the catch.
    for (const dt of [0.05, 0.25, 0.03, 0.03, 0.05, 0.055, 0.04, 0.075, 0.05]) {
      expect(grab.step(dt)).toBe(true);
      grab.unpose();
      for (const { bone, rotation } of rest) expect(bone.quaternion.equals(rotation)).toBe(true);
      unposeInfected(zombie.root);
      zombie.root.position.copy(forward).multiplyScalar(-0.35);
      grab.plant(zombie.root.position);
      bite.step(grab.biting, dt);
      poseInfected(zombie.root, { yaw: grab.yaw, time: 1, seed: a, lunge: 0, running: false, neck: grab.latch, bite });
      grab.pose(zombie.root, (point, dir, strength) => {
        expect(grab.holding).toBe(true);
        expect(point.distanceTo(ped.at('Neck'))).toBeLessThan(0.13);
        expect(dir.length()).toBeCloseTo(1);
        expect(dir.y).toBeGreaterThan(0);
        if (!beats.length) {
          const mouth = zombie.at('Head').addScaledVector(forward, 0.075);
          expect(mouth.distanceTo(point)).toBeLessThan(0.08);
          expect(ped.at('L_Hand').sub(ped.at('L_UpperArm')).dot(forward)).toBeLessThan(0);
        }
        beats.push(strength);
      });
      if (grab.biting && grab.latch < 1) expect(beats).toHaveLength(0);
    }
    expect(beats).toEqual([1, 0.6]);
    expect(grab.holding).toBe(false);
    for (let i = 0; i < 3; i++) grab.step(0.08);
    expect(grab.step(0.08)).toBe(false);
    const next = new THREE.Vector3(2, 0, -3);
    grab.plant(next);
    expect(next.toArray()).toEqual([2, 0, -3]);
  });

  it('skips standing survivors, deaths, crawlers, missing rigs and out-of-reach pairs', async () => {
    const a = await body(2, attacker), b = await body(5, victim);
    const start = (source: Partial<PedSnapshot>, target: Partial<PedSnapshot>) =>
      NeckBite.start({ ...attacker, ...source }, { ...victim, ...target }, a.root, b.root);
    expect(start({}, { down: false })).toBeUndefined();
    expect(start({}, { health: 0 })).toBeUndefined();
    expect(start({ crawl: true }, {})).toBeUndefined();
    expect(start({ down: true }, {})).toBeUndefined();
    expect(start({}, { z: -3 })).toBeUndefined();
    expect(start({}, { y: 1.5 })).toBeUndefined();
    expect(NeckBite.start(attacker, victim, a.root, new THREE.Group())).toBeUndefined();
  });
});

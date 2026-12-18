import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { INFECTED_STRAINS, HORDE_CAP } from '@game/shared';
import { buildForms } from './infected-forms';
import { fitInfected, InfectedOutfits } from './infected-outfits';

describe('special infected models', () => {
  it('keeps each forearm on the wrist after the elbow moves', () => {
    const model = new THREE.Group();
    const joint = (name: string, parent: THREE.Object3D, x: number, y: number) => {
      const bone = new THREE.Bone();
      bone.name = 'Bip01_' + name;
      bone.position.set(x, y, 0);
      parent.add(bone);
      return bone;
    };
    const spine = joint('Spine2', model, 0, 1);
    joint('Head', spine, 0, .35);
    const upper = joint('R_UpperArm', spine, .2, .1);
    const elbow = joint('R_Forearm', upper, .2, -.2);
    const wrist = joint('R_Hand', elbow, .17, -.19);
    const fit = fitInfected(model, 'characters/civilian-1')!;
    expect(fit.leftForearm).toBeUndefined();
    model.position.set(7, 2, 9);
    upper.rotation.z = .85;
    elbow.rotation.y = -1.2;
    const tip = fit.rightForearm!.localToWorld(new THREE.Vector3(0, .28, 0));
    expect(tip.distanceTo(wrist.getWorldPosition(new THREE.Vector3()))).toBeLessThan(1e-6);
  });

  it('retains each specialist silhouette without wound colours or exposed cavities', () => {
    const intact = buildForms(false);
    expect(new Set(intact.map((part) => part.strain))).toEqual(new Set(buildForms().map((part) => part.strain)));
    expect(intact.some((part) => [0xa85b4c, 0x742d2f, 0x421d25, 0x280e15].includes(part.color))).toBe(false);
  });

  it.each([true, false])('keeps role accents on the head or torso across both model tiers (wounds %s)', (wounds) => {
    const sections = buildForms(wounds);
    for (const strain of INFECTED_STRAINS) {
      const parts = sections.filter(part => part.strain === strain);
      if (strain === 'ordinary' || strain === 'brute') {
        expect(parts.some(part => part.accent), strain).toBe(false);
        continue;
      }
      // The head and chest are guaranteed on both the full rig and crowd body, even without arm mounts.
      expect(parts.some(part => part.accent && (part.mount === 'head' || part.mount === 'chest')), strain).toBe(true);
      expect(parts.some(part => !part.accent), strain).toBe(true);
    }
  });

  it('distinguishes the two grasping strains by shoulder height even without color', () => {
    const sections = buildForms();
    const peak = (strain: 'vault' | 'hitch') => Math.max(...sections
      .filter(part => part.strain === strain && part.mount === 'chest')
      .flatMap(part => part.path.map(([, y]) => y)));
    expect(peak('vault') - peak('hitch')).toBeGreaterThan(15); // centimetres above the sternum
  });

  it('draws a mixed horde with arm pieces in a single shared batch', () => {
    const scene = new THREE.Group();
    const outfits = new InfectedOutfits(scene);
    const joint = new THREE.Object3D();
    const fit = { head: joint, chest: joint, belly: joint, leftArm: joint, leftForearm: joint, rightArm: joint, rightForearm: joint };
    const sections = buildForms();
    outfits.begin();
    for (const strain of INFECTED_STRAINS) outfits.dress(strain, fit);
    outfits.end();
    expect(scene.children).toHaveLength(1);
    const mesh = scene.children[0] as THREE.InstancedMesh;
    expect(mesh.count).toBe(sections.length);
    const rows = mesh.geometry.getAttribute('form');
    expect(new Set(Array.from({ length: mesh.count }, (_, i) => rows.getX(i))).size).toBe(sections.length);
    for (const strain of INFECTED_STRAINS) {
      outfits.begin();
      for (let i = 0; i < HORDE_CAP; i++) outfits.dress(strain, fit);
      outfits.end();
      expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
    }
    outfits.dispose();
    expect(scene.children).toHaveLength(0);
  });
});

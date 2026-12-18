import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { ZOMBIE_LOOK } from '@game/shared';
import { DistantInfected } from './distant-infected';
import { poseInfected, unposeInfected } from './infected';
import { buildForms } from './infected-forms';
import { loadGlb } from './test/glb';

describe('Boomer silhouette', () => {
  it.each([true, false])('keeps the broad low belly and amber warning sacs with wounds = %s', (wounds) => {
    const sections = buildForms(wounds).filter(s => s.strain === 'boomer');
    const torso = sections.filter(s => s.mount === 'chest');
    const belly = torso.find(s => s.path.some(([, y]) => y <= -75) &&
      s.path.some(([, y, z, width, depth]) => y <= -30 && width >= 63 && z - (depth ?? width) <= -74));
    expect(belly).toBeDefined();
    const sacs = torso.filter(s => s.accent);
    expect(sacs.some(s => s.path.some(([, y, z]) => y < -20 && z < -50))).toBe(true);
    expect(sacs.some(s => s.path.some(([, y, z]) => y > 0 && z > 25))).toBe(true);
    expect(sections.length).toBeLessThanOrEqual(34);
  });

  it('keeps the walking hands apart across both lead sides on the street rig', async () => {
    const root = (await loadGlb('models/characters/civilian-37.glb')).scene;
    const left = root.getObjectByName('Bip01_L_Hand')!;
    const right = root.getObjectByName('Bip01_R_Hand')!;
    for (const seed of [0, 1]) {
      poseInfected(root, { strain: 'boomer', time: 1, yaw: 0, running: false, seed, lunge: 0 });
      const span = left.getWorldPosition(new THREE.Vector3()).x - right.getWorldPosition(new THREE.Vector3()).x;
      expect(Math.abs(span)).toBeGreaterThan(1.18);
      unposeInfected(root);
    }
  });

  it('keeps both wrists visible on the simplified crowd body', () => {
    const crowd = new DistantInfected();
    const ped = { id: 1, look: ZOMBIE_LOOK, health: 50, running: false, x: 0, y: 0, z: -5, yaw: 0, down: false };
    const role = { id: 1, strain: 'boomer', action: 'idle', until: 0, victim: 0, aim: 0 } as const;
    crowd.update([ped], new Set(), new Map([[1, role]]), new THREE.Vector3(), 50, 1, 1 / 60);
    const fit = crowd.fit(1)!;
    for (const arm of [fit.leftForearm!, fit.rightForearm!]) {
      const wrist = fit.chest.worldToLocal(arm.localToWorld(new THREE.Vector3(0, .28, 0)));
      expect(Math.abs(wrist.x)).toBeGreaterThan(.65);
    }
    crowd.dispose();
  });
});

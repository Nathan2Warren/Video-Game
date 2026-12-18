import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { ZOMBIE_BRUTE_LOOK, zombieWalkSpeed } from '@game/shared';
import { DistantInfected } from './distant-infected';
import { BRUTE_SIZE } from './infected';
import { Locomotion, type ClipInfo, type GAITS } from './locomotion';
import { asset, loadGlb } from './test/glb';

it('plants both Brute feet on the ground while chasing at wave five speed', async () => {
  const { scene: model } = await loadGlb('models/characters/civilian-37.glb');
  const { animations } = await loadGlb('animations/rocketbox/male.glb');
  const clips = new Map(animations.map(clip => [clip.name, clip]));
  const info = JSON.parse(readFileSync(asset('animations/rocketbox/male.json'), 'utf8')) as Record<(typeof GAITS)[number], ClipInfo>;
  const root = new THREE.Group();
  model.scale.copy(BRUTE_SIZE);
  root.add(model);
  const loco = new Locomotion(model, clips, info, BRUTE_SIZE.z);
  const feet = ['L', 'R'].map(side => ({
    toe: model.getObjectByName(`Bip01_${side}_Toe0`)!,
    last: new THREE.Vector3(), slip: [] as number[], plants: 0,
  }));
  const speed = 0.8 * zombieWalkSpeed(5); // Brute chase multiplier in InfectedAbilities.
  const dt = 1 / 60;
  const point = new THREE.Vector3();
  // Allow a second for the speed estimator to settle, then follow three full strides.
  for (let frame = 0; frame < 420; frame++) {
    root.position.z -= speed * dt;
    loco.update(dt, root.position);
    for (const foot of feet) {
      foot.toe.getWorldPosition(point);
      if (frame >= 60 && point.y < 0.035) {
        if (foot.last.y >= 0.035) foot.plants++;
        else foot.slip.push(Math.abs(point.z - foot.last.z) / dt);
      }
      foot.last.copy(point);
    }
  }
  loco.dispose();
  for (const { toe, slip, plants } of feet) {
    expect(plants, toe.name).toBeGreaterThanOrEqual(2);
    expect(slip.length, toe.name).toBeGreaterThan(60);
    // The toe rolls at takeoff. Check typical world-space drift during contact in m/s.
    slip.sort((a, b) => a - b);
    expect(slip[Math.floor(slip.length / 2)], toe.name).toBeLessThan(0.25);
  }
});

it('keeps the simplified Brute’s planted shoe still and lifts it on the forward swing', () => {
  const group = new DistantInfected();
  const p = { id: 8, look: ZOMBIE_BRUTE_LOOK, x: 0, y: 0, z: -4, yaw: 0, running: false, health: 100, down: false };
  const dt = 1 / 60, speed = 0.8 * zombieWalkSpeed(5);
  const camera = new THREE.Vector3(), shoe = new THREE.Matrix4();
  let last = 0, planted = 0, advancing = 0;
  for (let frame = 0; frame < 240; frame++) {
    p.z -= speed * dt;
    group.update([p], new Set(), new Map(), camera, 50, frame * dt, dt);
    group.mesh.getMatrixAt(9, shoe); // Seven trunk parts, thigh, shin, shoe.
    const y = shoe.elements[13], z = shoe.elements[14];
    if (frame >= 60) {
      const travel = (last - z) / dt;
      if (y < 0.20 && Math.abs(travel) < 0.3) planted++;
      if (y > 0.32 && travel > speed) advancing++;
    }
    last = z;
  }
  group.dispose();
  expect(planted).toBeGreaterThan(35);
  expect(advancing).toBeGreaterThan(30);
});

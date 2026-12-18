import { readFileSync } from 'node:fs';
import * as THREE from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import { TICK_DT, VAULT_CROUCH_TICKS, VAULT_FLIGHT_TICKS, ZOMBIE_LOOK, type InfectedRole } from '@game/shared';
import type { AssetLibrary } from './assets';
import { DistantInfected } from './distant-infected';
import { PedestrianView } from './pedestrians-view';
import { asset, loadGlb } from './test/glb';
import { VaultPose } from './vault-pose';

const vault = { id: 1, strain: 'vault', aim: 0, victim: 2 } as const;
const takeoff = VAULT_CROUCH_TICKS;
const landing = takeoff + VAULT_FLIGHT_TICKS;

async function clips(name: string) {
  const { animations } = await loadGlb(`animations/rocketbox/${name}.glb`);
  return new Map(animations.map(clip => [clip.name, clip]));
}

it.each([['female', 3, 2], ['male', 37, 16]] as const)('coils, tucks and lands the Vault on the %s rig', async (sex, body, look) => {
  const { scene } = await loadGlb(`models/characters/civilian-${body}.glb`);
  const gait = { clips: await clips(sex), info: JSON.parse(readFileSync(asset(`animations/rocketbox/${sex}.json`), 'utf8')) };
  const assets = {
    has: () => true, instantiate: async () => scene,
    clipSet: async (id: string) => id === `rocketbox/${sex}` ? gait : null,
  } as unknown as AssetLibrary;
  const view = new PedestrianView(assets, new THREE.MeshBasicMaterial(), 1, 50);
  view.jumpClips = await clips('female-jump');
  const texture = vi.spyOn(THREE.TextureLoader.prototype, 'load').mockReturnValue(new THREE.Texture());
  const camera = new THREE.PerspectiveCamera();
  const ped = { id: vault.id, look: ZOMBIE_LOOK + look, x: 0, y: 3, z: -5, yaw: 0, health: 50, running: false, down: false, serverHeight: true };
  const height = (name: string) => scene.getObjectByName('Bip01_' + name)!.getWorldPosition(new THREE.Vector3()).y - ped.y;
  try {
    view.update([ped], camera, TICK_DT);
    await vi.waitFor(() => expect(view.drawnAs(ped.id)).not.toBeNull(), { interval: 1 });
    const { root, loco } = view.drawnAs(ped.id)!;
    const pose = (tick: number, action: InfectedRole['action'], until: number, y = 3) => {
      ped.y = y;
      view.setInfectedRoles([{ ...vault, action, until }]);
      view.update([ped], camera, TICK_DT, tick);
      expect(root.position.y).toBe(y);
      return loco.jumpPose?.clip;
    };
    pose(0, 'windup', takeoff);
    const standing = height('Pelvis');
    pose(Math.ceil(takeoff * 0.6), 'windup', takeoff);
    expect(height('Pelvis')).toBeLessThan(standing - 0.25);
    pose(takeoff + VAULT_FLIGHT_TICKS / 2, 'leap', landing, 5);
    for (const side of ['L', 'R']) {
      expect(height(side + '_Toe0')).toBeGreaterThan(0.25);
      expect(height(side + '_Calf')).toBeGreaterThan(0.6);
    }
    // The pin event can precede the interpolated landing by three ticks.
    expect(pose(landing - 3, 'pin', landing + 34, 3.875)).toBe('start');
    expect(pose(landing, 'pin', landing + 34)).toBe('land');
    expect(pose(landing + 34, 'idle', 0)).toBeUndefined();
    expect(height('Pelvis')).toBeCloseTo(standing, 1);
  } finally {
    view.dispose();
    texture.mockRestore();
  }
});

it('drops a blocked leap immediately', () => {
  const pose = new VaultPose();
  pose.sample({ ...vault, action: 'leap', until: landing }, takeoff);
  expect(pose.sample({ ...vault, action: 'idle', until: 0 }, takeoff + 1)).toBeUndefined();
});

it('tucks both feet on the simplified body without adding a second arc', () => {
  const group = new DistantInfected();
  const ped = { id: vault.id, look: ZOMBIE_LOOK + 2, x: 0, y: 2, z: -6, yaw: 0, health: 80, running: true, down: false };
  const leap = { ...vault, action: 'leap', until: landing } as const;
  const shoe = new THREE.Matrix4();
  const height = (index: number) => {
    group.mesh.getMatrixAt(index, shoe);
    return shoe.elements[13] - ped.y;
  };
  group.update([ped], new Set(), new Map([[vault.id, leap]]), new THREE.Vector3(), 50, 1, TICK_DT);
  expect(group.mesh.count).toBe(21);
  for (const i of [9, 16]) {
    expect(height(i)).toBeGreaterThan(0.3);
    expect(height(i)).toBeLessThan(0.5);
  }
  group.dispose();
});

import * as THREE from 'three/webgpu';
import { PED_HEALTH, type PedSnapshot } from '@game/shared';
import type { AssetLibrary } from './assets';
import { CAST_ORDER, IDLE_CLIPS, tierCast } from './pedestrians-view';

// Fixed street baselines from main.ts (#1180). Only the benchmark changes the limit in its second pass.
export const CROWD_BASELINES = {
  low: { limit: 6, target: 50, range: 50, cast: 5, lod: 2 },
  medium: { limit: 12, target: 120, range: 70, cast: 10, lod: 1 },
};

/** PedestrianView adds optional idles after the locomotion controller exists. Cache both
 * skeletons' animation files before the baseline so neither pass changes clips mid-sample. */
export async function prepareCrowdIdles(assets: Pick<AssetLibrary, 'clipSet'>, cast: number): Promise<void> {
  const sets = new Set(tierCast(cast).map(({ clips }) => clips + '-idles'));
  await Promise.all(Array.from(sets, async (id) => {
    const set = await assets.clipSet(id);
    if (!set || IDLE_CLIPS.some((name) => !set.clips.has(name))) {
      throw new Error(`Missing crowd animations in ${id}. Run pnpm assets and reload.`);
    }
  }));
}

/** Animation frames can pause while hidden, then resume after the tab is visible again. */
export function watchCrowdTab(tab: EventTarget & { readonly hidden: boolean }) {
  let interrupted = tab.hidden;
  const onChange = () => { interrupted = true; };
  tab.addEventListener('visibilitychange', onChange);
  return {
    check() {
      if (interrupted || tab.hidden) throw new Error('Tab hidden during measurement. Reload in the foreground.');
    },
    dispose() { tab.removeEventListener('visibilitychange', onChange); },
  };
}

export function crowdCamera(): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(58, 16 / 9, 0.1, 60);
  camera.position.set(0, 6, 0);
  camera.lookAt(0, 1, -17);
  camera.updateMatrixWorld();
  return camera;
}

/** The same 300 idle pedestrians in both passes. Keep the entire formation inside the camera and Low range. */
export function crowdSample(): PedSnapshot[] {
  return Array.from({ length: 300 }, (_, i) => {
    const row = Math.floor(i / 15);
    return {
      id: i + 1, look: CAST_ORDER[i % CAST_ORDER.length]!,
      x: (i % 15 - 7) * 1.15 + (row % 2 ? 0.25 : -0.25), y: 0, z: -11 - row * 1.8,
      yaw: Math.PI, health: PED_HEALTH, running: false, down: false,
    };
  });
}

export function p95(samples: readonly number[]): number {
  if (!samples.length) throw new Error('No frame times collected');
  return [...samples].sort((a, b) => a - b)[Math.ceil(samples.length * 0.95) - 1]!;
}

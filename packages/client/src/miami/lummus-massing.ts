import type { Group } from 'three/webgpu';
import type { MiamiBlockout } from '@game/shared';
import type { MiamiBlockoutView } from './miami-blockout-view';

/** The district and the massing can come up in either order. Keep a view-local, weak link to the actual
 * blockout so the park's applied trim follows cuts, restores and tile eviction without another data import. */
export const lummusMassing = new WeakMap<Group, {
  data: MiamiBlockout;
  view: Pick<MiamiBlockoutView, 'massingRun' | 'isCut'>;
}>();

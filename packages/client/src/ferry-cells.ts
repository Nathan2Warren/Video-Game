import type * as THREE from 'three/webgpu';
import { cellDistance, cellOf, FERRY_DOCKS, type Land } from '@game/shared';
import type { AssetLibrary } from './assets';
import type { buildFerryView } from './ferry-view';

type View = ReturnType<typeof buildFerryView>;

/**
 * Four sparse 64 m cells, owned by the centres of the boarding platforms. Check those four directly
 * instead of enumerating every empty cell in view again. Only the two Miami cells need the lazy zone.
 */
export function ferryCells(
  lands: readonly Land[], scene: THREE.Object3D, assets: AssetLibrary | null,
  materials: { deck: THREE.Material; timber: THREE.Material }, drawDistance: number,
) {
  const cells = FERRY_DOCKS.filter((d) => lands.includes(d.deck[1])).map((dock) => {
    const { cx, cz } = cellOf(dock.boarding[0].x, dock.arrival.z);
    let view: View | null = null;
    let owner: THREE.Object3D | null = null;
    let loading = false;
    let failed = false;
    const dispose = () => {
      owner = null;
      failed = false;
      view?.dispose();
      view = null;
    };
    return {
      dispose,
      update(x: number, z: number, time: number, night: number, miami: THREE.Object3D | null) {
        const parent = dock.zone ? miami : scene;
        if (owner && parent !== owner) dispose();
        const distance = cellDistance(cx, cz, x, z);
        if (!parent || distance > Math.min(drawDistance, 300) + (owner ? 32 : 0)) {
          if (owner) dispose();
          return;
        }
        owner = parent;
        if (view) {
          view.update(time, night);
        } else if (!loading && !failed) {
          loading = true;
          void import('./ferry-view').then(({ buildFerryView }) => {
            // The player may have gone elsewhere or unloaded Miami during the import.
            if (!owner) return;
            view = buildFerryView(dock, assets, materials);
            view.update(time, night);
            owner.add(view.group);
          }).catch((e: unknown) => {
            // A failed resource can be retried on re-entry, never every animation frame.
            failed = !!owner;
            console.warn('Water taxi dock failed to load', e);
          }).finally(() => { loading = false; });
        }
      },
    };
  });
  return {
    update(x: number, z: number, time: number, night: number, miami: THREE.Object3D | null) {
      for (const cell of cells) cell.update(x, z, time, night, miami);
    },
    dispose() {
      for (const cell of cells) cell.dispose();
    },
  };
}

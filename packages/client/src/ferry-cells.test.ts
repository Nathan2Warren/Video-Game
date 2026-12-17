import { Group, MeshBasicMaterial } from 'three/webgpu';
import { afterEach, expect, it, vi } from 'vitest';
import { CITY_WITH_BASE, FERRY_DOCKS, liveGroundField, withMiamiGround } from '@game/shared';
import { ferryCells } from './ferry-cells';

const calls = vi.hoisted(() => ({ build: vi.fn(), dispose: vi.fn(), update: vi.fn() }));
vi.mock('./ferry-view', () => ({
  buildFerryView(dock: { id: string }) {
    calls.build(dock.id);
    const group = new Group();
    return { group, update: calls.update, dispose() { group.removeFromParent(); calls.dispose(dock.id); } };
  },
}));

afterEach(() => vi.clearAllMocks());

it('loads only the nearby stop, with a live Miami owner for the two distant cells', async () => {
  const scene = new Group();
  const miami = new Group();
  const timber = new MeshBasicMaterial();
  const layout = withMiamiGround(CITY_WITH_BASE, liveGroundField());
  const cells = ferryCells(layout.lands, scene, null, { deck: timber, timber }, 500);
  cells.update(0, 0, 0, 0, null);
  for (const d of FERRY_DOCKS.filter((d) => d.zone)) cells.update(d.arrival.x, d.arrival.z, 0, 0, null);
  await vi.dynamicImportSettled();
  expect(calls.build).not.toHaveBeenCalled();

  for (const d of FERRY_DOCKS) {
    const { x, z } = d.arrival;
    cells.update(x, z, 10, 0, miami);
    await vi.dynamicImportSettled();
    expect(calls.build).toHaveBeenLastCalledWith(d.id);
    expect(scene.children.length).toBe(d.zone ? 0 : 1);
    expect(miami.children.length).toBe(d.zone ? 1 : 0);
    cells.update(x, z, 12, 1, miami);
    expect(calls.update).toHaveBeenLastCalledWith(12, 1);
    if (d.zone) cells.update(x, z, 13, 1, null);
    else cells.update(0, 0, 13, 1, null);
    expect(calls.dispose).toHaveBeenLastCalledWith(d.id);
    expect(scene.children.length + miami.children.length).toBe(0);
  }

  // Leaving a cell while the kit imports must not attach an orphan to the world.
  const { x, z } = FERRY_DOCKS[0]!.arrival;
  cells.update(x, z, 14, 0, null);
  cells.dispose();
  await vi.dynamicImportSettled();
  expect(calls.build).toHaveBeenCalledTimes(4);
  expect(calls.dispose).toHaveBeenCalledTimes(4);
  timber.dispose();
});

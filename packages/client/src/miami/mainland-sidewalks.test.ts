import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { MiamiBlockoutView } from './miami-blockout-view';

it('curbs both sides of Biscayne, leaves crossings flush and releases the near paving (#1221)', () => {
  const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
  const m = () => new THREE.MeshBasicNodeMaterial();
  const view = new MiamiBlockoutView(decodeBlockout(MIAMI_BLOCKOUT_DATA), {
    asphalt: m(), paving: m(), grass: m(), sand: m(), massing: m(),
  }, field);
  // OSM w1021038688 northbound, from NE 9th to NE 10th.
  const a = miamiToWorld(-5757.84, -883.82);
  const b = miamiToWorld(-5758.07, -998.27);
  const nx = new THREE.Vector2(a.z - b.z, b.x - a.x).normalize();
  const batch = () => view.group.children.filter((o): o is THREE.Mesh =>
    o instanceof THREE.Mesh && o.name === 'miami-paths' && o.geometry.hasAttribute('color'));
  for (let i = 0; i < 120 && !batch().length; i++) view.update(a.x, a.z, Infinity, 320);
  expect(batch()).toHaveLength(1);
  const mesh = batch()[0]!;
  expect(Object.keys(mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
  const lifts = (t: number, offset: number) => {
    const x = a.x + (b.x - a.x) * t + nx.x * offset;
    const z = a.z + (b.z - a.z) * t + nx.y * offset;
    const h = miamiGroundY(x, z, field);
    const ray = new THREE.Raycaster(new THREE.Vector3(x, h + 1, z), new THREE.Vector3(0, -1, 0));
    return ray.intersectObject(mesh, false).map((hit) => hit.point.y - h);
  };
  // w1021038688 widens from 9.9 to 13.2 m at fraction 0.3968.
  for (const [t, half] of [[0.2, 4.95], [0.5, 6.6]] as const) {
    for (const side of [-1, 1]) {
      expect(lifts(t, side * (half + 0.15))[0]).toBeCloseTo(0.1, 3);
      expect(lifts(t, side * (half + 1.55)).some((h) => Math.abs(h - 0.029) < 0.001)).toBe(true);
    }
  }
  // Only the west side intersects the median crossover at this T.
  expect(lifts(0.01, -5.1)[0]).toBeCloseTo(0.029, 3);
  expect(lifts(0.01, 5.1)[0]).toBeCloseTo(0.1, 3);
  let disposed = false;
  mesh.geometry.addEventListener('dispose', () => { disposed = true; });
  view.dispose();
  expect(disposed).toBe(true);
});

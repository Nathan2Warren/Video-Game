import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { OdLine, OCEAN_DRIVE_STREET_INPUT } from '@game/shared/miami-ocean-drive-street';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { MiamiBlockoutView } from './miami-blockout-view';

it('curbs the west parking and east cycle edges, keeping both clear and releasing the batch (#1220)', () => {
  const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
  const m = () => new THREE.MeshBasicNodeMaterial();
  const view = new MiamiBlockoutView(decodeBlockout(MIAMI_BLOCKOUT_DATA), {
    asphalt: m(), paving: m(), grass: m(), sand: m(), massing: m(),
  }, field);
  const line = new OdLine(OCEAN_DRIVE_STREET_INPUT.oneWay);
  const centre = line.project(145, -745).s;
  const pos = miamiToWorld(...line.at(centre));
  const batch = () => view.group.children.filter((o): o is THREE.Mesh =>
    o instanceof THREE.Mesh && o.name === 'miami-paths' && o.geometry.hasAttribute('color'));
  for (let i = 0; i < 160 && !batch().length; i++) view.update(pos.x, pos.z, Infinity, 320);
  expect(batch()).toHaveLength(1);
  const mesh = batch()[0]!;
  expect(Object.keys(mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
  const lift = (s: number, u: number) => {
    const { x, z } = miamiToWorld(...line.at(s, u));
    const h = miamiGroundY(x, z, field);
    const ray = new THREE.Raycaster(new THREE.Vector3(x, h + 1, z), new THREE.Vector3(0, -1, 0));
    return ray.intersectObject(mesh, false).map(hit => hit.point.y - h);
  };
  let east = 0, west = 0;
  for (let s = centre; s < centre + 65; s += 2) {
    if (lift(s, -6.55).some(y => y > 0.09)) east++;
    if (lift(s, 5.05).some(y => y > 0.09)) west++;
    for (const u of [-6, -5, -4, 2.6, 3.7, 4.8]) {
      expect(lift(s, u).every(y => y < 0.04), [s, u].join(',')).toBe(true);
    }
    for (const u of [-9.4, 9.1]) expect(lift(s, u).some(y => Math.abs(y - 0.029) < 0.001)).toBe(true);
  }
  expect(east).toBeGreaterThan(10);
  expect(west).toBeGreaterThan(10);
  let disposed = false;
  mesh.geometry.addEventListener('dispose', () => { disposed = true; });
  view.dispose();
  expect(disposed).toBe(true);
});

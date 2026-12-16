import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { miamiToWorld } from '@game/shared';
import { PROFILES } from '../quality';
import { SouthBeachCafesView } from './espanola-view';

it('shows the paseo and display near their block, adds no lights and disposes both batches', () => {
  const view = new SouthBeachCafesView(null, PROFILES.low, null);
  const move = (x: number, z: number) => {
    const p = miamiToWorld(x, z);
    view.update(new THREE.Vector3(p.x, 2, p.z));
  };
  const street = view.group.getObjectByName('espanola-paseo')!;
  const shop = view.group.getObjectByName('lost-weakend-window')!;
  move(-65, -1357);
  expect(street.visible).toBe(true);
  expect(shop.visible).toBe(false);
  move(80, -1358);
  expect(shop.visible).toBe(true);
  view.setNight(1);
  view.group.traverse((o) => {
    expect(o).not.toBeInstanceOf(THREE.Light);
    if (o instanceof THREE.Mesh) expect(Object.keys(o.geometry.attributes).length).toBeLessThanOrEqual(8);
  });
  move(120, -550);
  expect(street.visible || shop.visible).toBe(false);
  view.dispose();
  expect(view.group.children).toHaveLength(0);
});

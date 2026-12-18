import { expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_EVENT_KINDS, CITY_EVENT_RADIUS, CITY_EVENT_SITES } from '@game/shared';
import { CityEventView } from './city-event-view';

const offer = { kind: 'cache', site: 1, expiresAt: 80 } as const;

it('keeps the world clear until a valid, open incident and hides it at the deadline or claim', () => {
  const view = new CityEventView();
  view.update(undefined, 1);
  view.update({ ...offer, site: 0 }, 1);
  view.update(offer, offer.expiresAt);
  expect(view.group.visible).toBe(false);
  expect(view.group.children).toHaveLength(0);
  view.update(offer, 79);
  expect(view.group.visible).toBe(true);
  expect(view.group.rotation.y).toBe(CITY_EVENT_SITES[0].yaw);
  view.update(offer, 80);
  expect(view.group.visible).toBe(false);
  view.update(offer, 1);
  view.update({ ...offer, claimedBy: 0 }, 2);
  expect(view.group.visible).toBe(false);
  view.dispose();
});

it('reuses two draws, marks the interaction radius and releases the prop when the incident changes', () => {
  const view = new CityEventView();
  for (const kind of CITY_EVENT_KINDS) {
    view.update({ ...offer, kind }, 1);
    expect(view.group.children).toHaveLength(2);
    const [prop, ring] = view.group.children as [THREE.Mesh, THREE.Mesh];
    const geometry = prop.geometry;
    const disposed = vi.fn();
    geometry.addEventListener('dispose', disposed);
    expect(geometry.getAttribute('color').count).toBe(geometry.getAttribute('position').count);
    expect(new THREE.Box3().setFromObject(ring).getSize(new THREE.Vector3()).x).toBeCloseTo(2 * CITY_EVENT_RADIUS);
    view.update({ ...offer, kind, site: 2 }, 2);
    const { x, y, z, yaw } = CITY_EVENT_SITES[1];
    expect(view.group.position.toArray()).toEqual([x, y, z]);
    expect(view.group.rotation.y).toBe(yaw);
    expect(prop.geometry).toBe(geometry);
    expect(disposed).not.toHaveBeenCalled();
    view.reset();
    expect(view.group.visible).toBe(false);
    view.update({ ...offer, kind: kind === 'power' ? 'cache' : 'power' }, 3);
    expect(disposed).toHaveBeenCalledOnce();
  }
  view.dispose();
  expect(view.group.children).toHaveLength(0);
});

import { expect, it, vi } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { allyNames, projectAlly } from './ally-labels';
import { loadAllyNames, saveAllyNames } from './settings';

it('only labels fellow participants while the local player is in the survival run', () => {
  const self = { id: 1, name: 'Me', kills: 0, deaths: 0, points: 0, survivor: true };
  const rows = [self, { ...self, id: 2, name: 'Guest2846' }, { ...self, id: 3, survivor: false }];
  expect([...allyNames(rows, 1)]).toEqual([[2, 'Guest2846']]);
  expect(allyNames(rows, 3).size).toBe(0);
  expect(allyNames(rows, 4).size).toBe(0);
});

it('projects a nearby avatar unless a wall blocks the line of sight', () => {
  const camera = new PerspectiveCamera(70, 1, 0.1, 1000);
  camera.position.y = 1.5;
  camera.updateMatrixWorld();
  const peer = { health: 100, down: false, vehicle: 0 };
  const body = { position: new Vector3(0, 0, -6), visible: true };
  const out = new Vector3();
  const clear = { raycast: vi.fn(() => null) };
  expect(projectAlly(out, peer, body, camera, clear)).toBe(true);
  expect(out.y).toBeGreaterThan(0);
  expect(projectAlly(out, peer, body, camera, { raycast: () => ({ t: 2 }) })).toBe(false);
  for (const change of [{ health: 0 }, { down: true }, { vehicle: 2 }]) {
    expect(projectAlly(out, { ...peer, ...change }, body, camera, clear)).toBe(false);
  }
  expect(projectAlly(out, peer, { ...body, visible: false }, camera, clear)).toBe(false);
  for (const [x, z] of [[0, -40], [0, 6], [12, -6]] as const) {
    body.position.set(x, 0, z);
    expect(projectAlly(out, peer, body, camera, clear)).toBe(false);
  }
  expect(clear.raycast).toHaveBeenCalledTimes(1);
});

it('defaults to off, remembers the setting and tolerates unavailable storage', () => {
  const saved = new Map<string, string>();
  try {
    vi.stubGlobal('localStorage', { getItem: saved.get.bind(saved), setItem: saved.set.bind(saved) });
    expect(loadAllyNames()).toBe(false);
    saveAllyNames(true);
    expect(loadAllyNames()).toBe(true);
    saveAllyNames(false);
    expect(loadAllyNames()).toBe(false);
    vi.stubGlobal('localStorage', undefined);
    saveAllyNames(true);
    expect(loadAllyNames()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CROWD_BASELINES, crowdCamera, crowdSample, p95 } from './crowd-sample';
import { PED_CAST, PedestrianView } from './pedestrians-view';

describe('street crowd benchmark', () => {
  it('keeps 300 distinct pedestrians in range and in frame on both tiers', () => {
    const camera = crowdCamera();
    const people = crowdSample();
    expect(people).toEqual(crowdSample());
    expect(people).toHaveLength(300);
    expect(new Set(people.map((p) => p.id)).size).toBe(300);
    expect(new Set(people.map((p) => p.look)).size).toBe(PED_CAST.length);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse));
    for (const p of people) {
      expect(PED_CAST[p.look]).toBeDefined();
      expect(Math.hypot(p.x, p.z)).toBeLessThan(CROWD_BASELINES.low.range);
      for (const y of [0, 2]) expect(frustum.containsPoint(new THREE.Vector3(p.x, y, p.z))).toBe(true);
    }
  });

  it.each(['low', 'medium'] as const)('keeps the same nearest people when expanding %s', (tier) => {
    const { limit, target, range, cast, lod } = CROWD_BASELINES[tier];
    const placeholder = new THREE.MeshBasicMaterial();
    const select = (cap: number) => {
      const view = new PedestrianView(null, placeholder, cap, range, cast, lod);
      view.update(crowdSample(), crowdCamera(), 1 / 60);
      const ids = view.drawnIds();
      expect(ids).toHaveLength(cap);
      expect(ids.every((id) => !view.drawnAs(id))).toBe(true);
      view.dispose();
      return ids;
    };
    expect(select(target).slice(0, limit)).toEqual(select(limit));
    placeholder.dispose();
  });

  it('uses nearest rank for p95 and excludes empty samples', () => {
    expect(p95(Array.from({ length: 120 }, (_, i) => 120 - i))).toBe(114);
    expect(() => p95([])).toThrow();
  });
});

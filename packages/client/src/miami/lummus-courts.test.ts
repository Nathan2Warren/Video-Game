import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiGroundY, netTop, VOLLEY_COURT } from '@game/shared';
import { BEACH_VOLLEYBALL, courtPoint, LUMMUS_COURTS, LUMMUS_COURT_POSTS } from '@game/shared/miami-lummus-courts';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { PROFILES } from '../quality';
import { LummusCourts } from './lummus-courts';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));

describe('Beach volleyball on shipped Miami ground (#1533)', () => {
  it.each(['low', 'medium'] as const)('grounds the actual poles and lines and keeps each bank in one draw (%s)', tier => {
    const view = new LummusCourts(field, PROFILES[tier]);
    let draws = 0, triangles = 0;
    for (const c of LUMMUS_COURTS) {
      for (let step = 0; step < 3; step++) view.update(c.x, c.z);
      let calls = 0, tris = 0;
      view.group.traverseVisible(o => {
        if (!(o instanceof THREE.Mesh)) return;
        expect(Array.isArray(o.material)).toBe(false);
        calls++;
        tris += o.geometry.index!.count / 3;
      });
      expect(calls).toBeGreaterThan(0);
      draws = Math.max(draws, calls);
      triangles = Math.max(triangles, tris);
    }
    expect(view.group.children).toHaveLength(5);
    expect(draws).toBeLessThanOrEqual(3);
    expect(triangles).toBeLessThan(tier === 'low' ? 10_000 : 13_000);
    // Measure the finished buffers at each shoe, tape corner and net centre.
    const points: THREE.Vector3[] = [];
    for (const m of view.group.children as THREE.Mesh[]) {
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(pos, i).add(m.position));
    }
    const ground = (p: { x: number; z: number }) => miamiGroundY(p.x, p.z, field);
    const below = points.map(p => p.y - ground(p));
    expect(Math.min(...below)).toBeGreaterThan(-0.005);
    for (const post of LUMMUS_COURT_POSTS) {
      const base = ground(post);
      const pole = points.filter(p => Math.hypot(p.x - post.x, p.z - post.z) < 0.12);
      expect(Math.min(...pole.map(p => p.y))).toBeCloseTo(base, 4);
      expect(Math.max(...pole.map(p => p.y))).toBeCloseTo(base + 2.5, 4);
    }
    for (const c of LUMMUS_COURTS) {
      for (const side of [-1, 1]) for (const end of [-1, 1]) {
        const corner = courtPoint(c, side * c.halfWidth, end * c.halfLength);
        expect(points.some(p => Math.hypot(p.x - corner.x, p.y - ground(corner) - 0.035, p.z - corner.z) < 0.001), c.osm).toBe(true);
      }
      const mid = (ground(courtPoint(c, -4.5, 0)) + ground(courtPoint(c, 4.5, 0))) / 2;
      const top = mid + netTop(VOLLEY_COURT.x) - VOLLEY_COURT.y;
      expect(points.some(p => Math.hypot(p.x - c.x, p.y - top, p.z - c.z) < 0.001), c.osm).toBe(true);
    }
    view.update(0, 0);
    expect(view.group.children.every(o => !o.visible)).toBe(true);
    view.dispose();
  });

  it('waits for streamed ground, reuses batches and releases the shared net texture once', () => {
    let pending = true;
    const view = new LummusCourts({ ...field, pending: () => pending }, PROFILES.low);
    const { x, z } = BEACH_VOLLEYBALL;
    view.update(x, z);
    expect(view.group.children).toHaveLength(0);
    pending = false;
    for (let count = 1; count <= 3; count++) {
      view.update(x, z);
      expect(view.group.children).toHaveLength(count);
    }
    expect(view.group.children[0]!.name).toBe('lummus-courts-5');
    const original = [...view.group.children] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>[];
    expect(original).toHaveLength(3);
    const material = original[0]!.material;
    const texture = material.map!;
    const released = vi.spyOn(texture, 'dispose');
    const geometries = original.map(o => vi.spyOn(o.geometry, 'dispose'));
    view.update(0, 0);
    view.update(x, z);
    expect(view.group.children).toEqual(original);
    expect(original.every(o => o.material === material)).toBe(true);
    view.dispose();
    expect(view.group.children).toHaveLength(0);
    expect(released).toHaveBeenCalledTimes(1);
    for (const dispose of geometries) expect(dispose).toHaveBeenCalledTimes(1);
  });
});

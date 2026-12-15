import { describe, expect, it } from 'vitest';
import { Camera, DynamicDrawUsage, type Mesh, MeshBasicMaterial, Object3D, Plane, SkinnedMesh, Vector3, Vector4 } from 'three/webgpu';
import { SpillMotion, type Socket } from './spill-motion';
import type { Wound } from './wounds';
import { Interior } from './spill-interior';
import { Viscera } from './viscera';
import { openingAt } from './wound-surface';

const floor = new Plane(new Vector3(0, 1, 0), 0);
const torso = (): Socket => ({
  at: new Vector3(0, 0.29, 0), right: new Vector3(1, 0, 0), up: new Vector3(0, 0, -1), out: new Vector3(0, 1, 0),
});

describe('anatomical selection', () => {
  it('requires a front opening on the matching validated panel', () => {
    const p = new Vector3(0.02, 0.22, 0);
    expect(openingAt('m023_body', 'abdomen', p, -1)).toBe('abdomen');
    expect(openingAt('unknown_body', 'abdomen', p, -1)).toBeUndefined();
    expect(openingAt('m023_body', 'abdomen', p, 1)).toBeUndefined();
    expect(openingAt('m023_body', 'chest', p, -1)).toBeUndefined();
    expect(openingAt('m023_body', 'abdomen', p.setX(0.17), -1)).toBeUndefined();
  });

  it('locks to the first eligible spill, never advances a chest on death and preserves the life budget', () => {
    const v = new Viscera('high', true);
    const visit = (id: number, region: 'chest' | 'abdomen', stage: number, dead = false) =>
      v.consider('p1', id, region, stage, dead);
    visit(1, 'chest', 1);
    expect(v.status('p1')).toBeUndefined();
    visit(1, 'chest', 3, true);
    expect(v.status('p1')).toMatchObject({ id: 1, state: 'exposed' });
    visit(2, 'abdomen', 2, true);
    visit(3, 'abdomen', 3, true);
    expect(v.status('p1')).toMatchObject({ id: 2, state: 'attached' });
    v.contact('p1', true);
    expect(v.contact('p1', true)).toBe(false);
    v.retire('p1', 2);
    visit(3, 'abdomen', 3, true);
    expect(v.contact('p1', true)).toBe(false);
    v.forget('p1');
    expect(v.status('p1')).toBeUndefined();
    visit(4, 'abdomen', 3, true);
    expect(v.contact('p1', true)).toBe(true);
  });
});

describe('connected motion', () => {
  it('matches Three normals and a fresh mesh across motion, a release, compact poses and reuse', () => {
    const material = new MeshBasicMaterial();
    const surface = new Interior(material);
    const frame = torso();
    const motion = new SpillMotion(true);
    const geometry = surface.mesh.geometry;
    const index = geometry.getIndex()!;
    // The initial anchor jump resets to compact. Compare two subsequent moving frames.
    motion.update(frame, floor, [], 1 / 30);
    for (let i = 0; i < 6; i++) {
      const compact = i === 3;
      const infected = i < 4;
      const seed = i < 5 ? -19 : 8;
      motion.update(frame, compact ? null : floor, [], 1 / 30);
      const draw = (target: Interior) => target.draw(frame, infected, seed, floor, motion, [], i === 2);
      const version = index.version;
      draw(surface);
      if (i === 1) {
        expect(index.version).toBe(version);
        const color = geometry.getAttribute('color');
        expect('version' in color && color.version).toBe(version);
      }
      const fresh = new Interior(material);
      draw(fresh);
      const reference = fresh.mesh.geometry;
      reference.computeVertexNormals();
      const count = geometry.drawRange.count;
      expect(count).toBe(reference.drawRange.count);
      expect(index.array.slice(0, count)).toEqual(reference.getIndex()!.array.slice(0, count));
      const used = (1 + Math.max(...index.array.slice(0, count))) * 3;
      // A sleeping pose must not ask Three to resend unchanged buffers. Every
      // moving pose replaces the last pending range, including after compaction.
      expect(index.usage).not.toBe(DynamicDrawUsage);
      expect(index.updateRanges).toEqual([{ start: 0, count }]);
      for (const name of ['normal', 'position', 'color']) {
        const attribute = geometry.getAttribute(name);
        if ('isBufferAttribute' in attribute) {
          expect(attribute.usage).not.toBe(DynamicDrawUsage);
          expect(attribute.updateRanges).toEqual([{ start: 0, count: used }]);
        }
        const actual = geometry.getAttribute(name).array;
        const expected = reference.getAttribute(name).array;
        expect(actual.subarray(0, used).every((value, j) => value === expected[j])).toBe(true);
      }
      reference.dispose();
    }
    geometry.dispose();
    material.dispose();
  });

  for (const hz of [30, 60]) it('constrains each segment, rests and wakes at ' + hz + ' Hz', () => {
    const frame = torso();
    const motion = new SpillMotion(true);
    for (let i = 0; i < hz * 5; i++) {
      motion.update(frame, floor, [], 1 / hz);
      for (const chain of motion.chains) {
        expect(chain[0]!.distanceTo(frame.at)).toBeLessThan(0.001);
        for (let k = 1; k < chain.length; k++) {
          expect(chain[k]!.y).toBeGreaterThanOrEqual(0);
          expect(Math.abs(chain[k]!.distanceTo(chain[k - 1]!) / motion.length - 1)).toBeLessThan(0.101);
        }
      }
    }
    expect(motion.touching).toBe(true);
    expect(motion.asleep).toBe(true);
    frame.at.x += 0.05;
    motion.update(frame, floor, [], 1 / hz);
    expect(motion.asleep).toBe(false);
    motion.update(frame, floor, [], 0.3);
    expect(motion.compact).toBe(true);
    motion.update(frame, null, [], 1 / hz);
    expect(motion.touching).toBe(false);
  });
});

/** Minimal sewn patch with a horizontal opening. Exercise the real buffers and contact state. */
function patch(id: number): Wound {
  const rim = new SkinnedMesh();
  rim.getVertexPosition = (i, out) => out.set(i === 43 ? 1 : i === 65 ? -1 : 0, 0.09, i === 54 ? -1 : i === 75 ? 1 : 0);
  return {
    id, key: 'p' + id, seed: 3, site: { stage: 3 }, rim,
    patch: { opening: 'abdomen', mesh: { userData: { fabric: new Vector4() } }, rig: { model: new Object3D(), parts: [] } },
  } as unknown as Wound;
}

describe('detail and release budgets', () => {
  it('changes subdivision at rest without popping back and forth or replaying a release', () => {
    const camera = new Camera();
    const v = new Viscera('high', true, { ground: () => ({ y: 0, nx: 0, ny: 1, nz: 0 }) }, camera);
    const w = patch(1);
    const tick = (z: number) => {
      camera.position.z = z;
      v.prepare([w], new Set([1]), () => false, undefined);
      v.update(w, 1 / 60, true, false);
    };
    for (let i = 0; i < 240; i++) tick(2);
    const geometry = (v.group.children[0] as Mesh).geometry;
    const index = geometry.getIndex()!;
    const near = index.array.slice(0, geometry.drawRange.count);
    const verify = () => {
      expect(v.status(w.key)).toMatchObject({ points: 12, asleep: true, loose: true, releases: 1 });
      const pos = geometry.getAttribute('position');
      const used = index.array.subarray(0, geometry.drawRange.count);
      expect(used.every(id => id < pos.count && pos.getY(id) >= 0.00199)).toBe(true);
    };
    verify();
    tick(4.5);
    verify();
    expect(geometry.drawRange.count).toBeLessThan(near.length);
    const version = index.version;
    tick(3.5);
    expect(index.version).toBe(version);
    tick(2);
    verify();
    expect(index.array.slice(0, geometry.drawRange.count)).toEqual(near);
    expect(index.version).toBe(version + 1);
    v.dispose();
  });

  for (const [tier, count, loose, queries] of [
    ['low', 0, 0, 0], ['medium', 2, 1, 12], ['high', 4, 3, 24],
  ] as const) it('bounds ' + tier + ' detail and skips missed releases', () => {
    const v = new Viscera(tier, true, { ground: () => ({ y: 0, nx: 0, ny: 1, nz: 0 }) });
    const wounds = Array.from({ length: 7 }, (_, i) => patch(i));
    const settled = new Set(wounds.map(w => w.key));
    const tick = (selected: Wound[]) => {
      v.prepare(wounds, new Set(selected.map(w => w.id)), () => false, settled);
      for (const w of wounds) v.update(w, 1 / 30, true, false);
      expect(v.counts.queries).toBeLessThanOrEqual(queries);
    };
    for (let i = 0; i < 20; i++) tick(wounds);
    expect(v.counts).toMatchObject({ assemblies: count, loose });
    expect(v.group.children).toHaveLength(count);
    expect(wounds.filter(w => v.status(w.key)?.skipped)).toHaveLength(7 - loose);
    tick([]);
    expect(v.group.children).toHaveLength(0);
    for (let i = 0; i < 12; i++) tick(wounds.slice().reverse());
    expect(v.counts.loose).toBe(0);
    v.dispose();
    expect(v.status('p0')).toBeUndefined();
    expect(v.group.children).toHaveLength(0);
  });

  it('keeps a seated or submerged spill compact, then retires a release on immersion without replay', () => {
    let seated = true, immersed = false;
    const v = new Viscera('high', true, { blocked: () => seated, ground: () => ({ y: 0, nx: 0, ny: 1, nz: 0 }) });
    const w = patch(1);
    const advance = () => {
      for (let i = 0; i < 15; i++) {
        v.prepare([w], new Set([1]), () => false, undefined);
        v.update(w, 1 / 30, true, immersed);
      }
      return v.status(w.key);
    };
    expect(advance()).toMatchObject({ points: 0, releases: 0 });
    seated = false;
    immersed = true;
    expect(advance()).toMatchObject({ points: 0, releases: 0 });
    immersed = false;
    expect(advance()).toMatchObject({ points: 12, loose: true, releases: 1 });
    immersed = true;
    expect(advance()).toMatchObject({ points: 0, loose: false });
    immersed = false;
    expect(advance()).toMatchObject({ points: 12, loose: false, releases: 1 });
    v.dispose();
  });

  it('removes a loose lobe on support loss or expiry without replacing it', () => {
    for (const expire of [false, true]) {
      let supported = true;
      const v = new Viscera('high', true, { ground: () => supported ? { y: 0, nx: 0, ny: 1, nz: 0 } : null });
      const w = patch(1);
      const tick = (dt: number) => {
        v.prepare([w], new Set([1]), () => false, undefined);
        v.update(w, dt, true, false);
      };
      for (let i = 0; i < 12; i++) tick(1 / 30);
      expect(v.counts.loose).toBe(1);
      supported = expire;
      tick(expire ? 20 : 0.02);
      expect(v.counts.loose).toBe(0);
      supported = true;
      for (let i = 0; i < 12; i++) tick(1 / 30);
      expect(v.status(w.key)).toMatchObject({ loose: false, releases: 1 });
      v.dispose();
    }
  });

  it('consumes a rejected chunk slot and allows Full to spill without release', () => {
    let slots = 0;
    for (const extreme of [true, false]) {
      const v = new Viscera('high', extreme, { ground: () => null, chunkSlots: () => slots });
      v.consider('n2', 3, 'abdomen', 2, false);
      expect(v.status('n2')?.state).toBe('exposed');
      v.consider('n2', 3, 'abdomen', 3, false);
      expect(v.status('n2')?.state).toBe('attached');
      expect(v.contact('n2', true)).toBe(false);
      slots = 1;
      expect(v.contact('n2', true)).toBe(false);
    }
  });
});

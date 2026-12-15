import * as THREE from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';
import { avatar } from './ragdoll/test-avatar';
import { buildRig } from './ragdoll/rig';
import { WoundArt } from './wound-art';
import { WOUNDS, Wounds } from './wounds';
import { advance, nearestSite, selectDetail, soak, type Site } from './wound-site';

const site = (x = 0): Site => ({
  part: 'chest', point: new THREE.Vector3(x, 0, 0), normal: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0),
  stage: 0, spread: 0, stain: 1, detailed: false,
});
const mark = (id: number, x = 0, key = 'n1', distance = 1) => ({ id, key, age: id, distance, site: site(x) });

describe('progressive injuries', () => {
  it('uses local metres, strict normal agreement, nearest point then oldest ID', () => {
    const a = mark(1, 6);
    const b = mark(2, -6);
    const c = mark(3, 6.01);
    const other = mark(4, 0, 'p1');
    const back = mark(5);
    back.site.normal.negate();
    const neck = mark(6);
    neck.site.part = 'head';
    const grazing = mark(7);
    grazing.site.normal.set(0.8, 0, 0.6);
    const candidates = [other, neck, grazing, c, back];
    expect(nearestSite(candidates, 'n1', site(), 0.01)).toBeUndefined();
    expect(nearestSite([...candidates, b, a], 'n1', site(), 0.01)).toBe(a);
    expect(nearestSite([a, b], 'n1', site(-0.5), 0.01)).toBe(b);
    expect(nearestSite([a], 'n1', site(), 1)).toBeUndefined();
  });

  it('honors grouped starts, fixed stage ceiling and new wetness without stacking', () => {
    const s = site();
    advance(s, true);
    expect(s.stage).toBe(2);
    advance(s, true);
    expect(s.stage).toBe(3);
    soak(s, 5, true);
    advance(s, false);
    expect(s).toMatchObject({ stage: 3, stain: 1 });
    const second = site();
    advance(second, false);
    advance(second, true);
    expect(second.stage).toBe(2);
  });

  it('pauses spread while immersed, dries without replacing pigment, and ignores negative deltas', () => {
    const s = site();
    soak(s, 4, false);
    soak(s, -3, false);
    soak(s, 2, true);
    expect(s).toMatchObject({ spread: 0.5, stain: 0.6 });
    soak(s, 4, false);
    expect(s).toMatchObject({ spread: 1, stain: 0.6 });
    for (let i = 0; i < 300; i++) soak(s, 1 / 60, true);
    soak(s, 40, false);
    expect(s.stain).toBe(0);
  });

  it('limits nearby detail per actor and per tier with separate leave distances', () => {
    const marks = Array.from({ length: 21 }, (_, i) => mark(i, 0, 'n' + Math.floor(i / 3)));
    expect(selectDetail('low', marks).size).toBe(0);
    expect([...selectDetail('medium', marks)]).toEqual([0, 1, 3, 4, 6, 7]);
    expect(selectDetail('high', marks).size).toBe(12);
    const a = mark(0, 0, 'n2', 8);
    expect(selectDetail('medium', [a]).size).toBe(0);
    a.site.detailed = true;
    expect(selectDetail('medium', [a]).has(0)).toBe(true);
    a.distance = 11;
    expect(selectDetail('medium', [a]).size).toBe(0);
    expect(selectDetail('high', [a]).size).toBe(1);
    a.distance = 13.01;
    expect(selectDetail('high', [a]).size).toBe(0);
  });

  it('keeps a single fallback through a model change, stops submerged drops, and retires on burn', () => {
    let rig = buildRig(avatar().model)!;
    const bodies = { rigOf: () => rig, severed: () => [] };
    const sinks = { drip: vi.fn(), retire: vi.fn() };
    let water = false, burned = false;
    const art = new WoundArt('medium', new THREE.PerspectiveCamera(), () => water, () => 0, () => burned);
    const wounds = new Wounds(WOUNDS.medium, sinks, undefined, art);
    const hit = () => wounds.hit(bodies, 'p7', [0, 1.3, -3], [0, 1.3, 0], false, { source: 'p7@9' });
    for (const stage of [1, 2, 3, 3]) {
      expect(hit()).toBe(true);
      expect(wounds.sites).toMatchObject([{ stage, id: 0, fitted: false }]);
    }
    water = true;
    wounds.update(5, () => true);
    expect(sinks.drip).not.toHaveBeenCalled();
    wounds.detach('p7');
    rig = buildRig(avatar(1).model)!;
    wounds.rebind(bodies);
    water = false;
    wounds.update(31, () => true);
    expect(wounds.sites).toMatchObject([{ stage: 3, id: 0, stain: 0 }]);
    expect(sinks.drip).not.toHaveBeenCalled();
    burned = true;
    wounds.update(0.1, () => false);
    expect(wounds.count).toBe(0);
    expect(sinks.retire).toHaveBeenCalledExactlyOnceWith('p7@9~0');
    wounds.dispose();
  });
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { TICK_DT, Weapon, WEAPONS } from '@game/shared';
import { READY, swingPose } from './swing';
import { batGeometry, rifleGeometry, swordGeometry } from './weapon-models';

const bat = WEAPONS[Weapon.Bat]!;
const sword = WEAPONS[Weapon.Sword]!;

describe('swingPose', () => {
  it('rests at the ready before and after a swing', () => {
    expect(swingPose(bat, Infinity)).toEqual(READY);
    expect(swingPose(bat, bat.interval * TICK_DT)).toEqual(READY);
    expect(swingPose(bat, 0)).toEqual(READY);
  });

  it('winds back to the right, then is level and straight ahead exactly when the server lands the hit', () => {
    for (const w of [bat, sword]) {
      const windup = w.windup! * TICK_DT;
      expect(swingPose(w, windup * 0.6).yaw).toBeLessThan(READY.yaw - 0.8);
      const strike = swingPose(w, windup - 1e-6);
      expect(Math.abs(strike.yaw)).toBeLessThan(0.02);
      expect(strike.pitch).toBeLessThan(0.2);
      // Carried through to the left, then back to the ready pose without a jump.
      expect(swingPose(w, windup + 0.13).yaw).toBeGreaterThan(1);
      const end = swingPose(w, w.interval * TICK_DT - 1e-4);
      expect(end.yaw).toBeCloseTo(READY.yaw, 2);
    }
  });

  it('keeps the hands at the right shoulder at rest and out in front at contact, with the hips leading', () => {
    expect(READY.at[0]).toBeGreaterThan(0.1);
    expect(READY.pitch).toBeGreaterThan(Math.PI / 2);
    const windup = bat.windup! * TICK_DT;
    const strike = swingPose(bat, windup - 1e-6);
    expect(strike.at[2]).toBeLessThan(READY.at[2] - 0.15);
    expect(swingPose(bat, windup * 0.6).twist).toBeLessThan(-0.5);
    expect(swingPose(bat, windup + 0.15).twist).toBeGreaterThan(0.5);
  });

  it('moves smoothly: no jump between frames at 60 Hz bigger than the whip itself', () => {
    let prev = swingPose(bat, 0);
    for (let t = 1 / 60; t < bat.interval * TICK_DT; t += 1 / 60) {
      const p = swingPose(bat, t);
      expect(Math.abs(p.yaw - prev.yaw)).toBeLessThan(1.2);
      prev = p;
    }
  });

  it('opens the hips before the chest and keeps angular velocity continuous through contact', () => {
    const strike = bat.windup! * TICK_DT;
    const drive = swingPose(bat, strike * 0.7);
    expect(drive.waist!).toBeGreaterThan(drive.twist);
    expect(drive.yaw).toBeLessThan(-1);
    const yaw = (age: number) => swingPose(bat, age).yaw;
    const dt = 1 / 240;
    const incoming = (yaw(strike) - yaw(strike - dt)) / dt;
    const outgoing = (yaw(strike + dt) - yaw(strike)) / dt;
    expect(incoming).toBeCloseTo(outgoing, 5);
    expect(incoming).toBeGreaterThan((yaw(strike - 0.08) - yaw(strike - 0.08 - dt)) / dt);
    expect(outgoing).toBeGreaterThan((yaw(strike + 0.08 + dt) - yaw(strike + 0.08)) / dt);
    const before = swingPose(bat, strike - dt);
    const after = swingPose(bat, strike + dt);
    expect(before.at[0]).toBeGreaterThan(after.at[0]);
    expect(swingPose(bat, strike + 0.25).pitch).toBeGreaterThan(Math.PI / 2);
  });

  it('resists only confirmed contacts, without rewinding on latency or disturbing the next swing', () => {
    const strike = bat.windup! * TICK_DT;
    const age = strike + 0.06;
    const soft = { age, kind: 'person' } as const;
    const hard = { age, kind: 'vehicle' } as const;
    expect(swingPose(bat, age, hard)).toEqual(swingPose(bat, age));
    expect(swingPose(bat, strike, { ...soft, age: 0 })).toEqual(swingPose(bat, strike));
    const t = age + 0.05;
    const free = swingPose(bat, t);
    const yielding = swingPose(bat, t, soft);
    const solid = swingPose(bat, t, hard);
    expect(free.yaw).toBeGreaterThan(yielding.yaw + 0.2);
    expect(yielding.yaw).toBeGreaterThan(solid.yaw + 0.2);
    expect(solid.at[2]).toBeGreaterThan(free.at[2]);
    expect(swingPose(bat, age + 0.25, { ...hard, age: age + 0.2 })).toEqual(swingPose(bat, age + 0.25));
    const end = bat.interval * TICK_DT - 0.001;
    expect(swingPose(bat, end, hard).yaw).toBeCloseTo(READY.yaw, 3);
    expect(swingPose(sword, t, hard)).toEqual(swingPose(sword, t));
  });
});

describe('weapon models', () => {
  const size = (g: THREE.BufferGeometry): THREE.Vector3 => {
    g.computeBoundingBox();
    return g.boundingBox!.getSize(new THREE.Vector3());
  };
  const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.attributes.position!.count) / 3;

  it('are real-world sized and cheap', () => {
    const rifle = rifleGeometry();
    rifle.stock.computeBoundingBox();
    rifle.metal.computeBoundingBox();
    const length = rifle.stock.boundingBox!.union(rifle.metal.boundingBox!).getSize(new THREE.Vector3()).z;
    expect(length).toBeGreaterThan(1.05);
    expect(length).toBeLessThan(1.2);
    expect(tris(rifle.stock) + tris(rifle.metal)).toBeLessThan(2500);
    const b = batGeometry();
    expect(size(b).z).toBeCloseTo(0.84, 2);
    expect(size(b).x).toBeCloseTo(0.066, 2);
    expect(tris(b)).toBeLessThan(800);
    const s = swordGeometry();
    expect(size(s.blade).z).toBeCloseTo(0.76, 2);
    expect(size(s.hilt).x).toBeCloseTo(0.224, 2);
    expect(tris(s.blade) + tris(s.hilt) + tris(s.grip)).toBeLessThan(1000);
    // Every vertex normal is finite (the hand-built blade computes its own).
    for (const g of [rifle.stock, rifle.metal, b, s.blade, s.hilt, s.grip]) expect([...(g.attributes.normal!.array as Float32Array)].every(Number.isFinite)).toBe(true);
  });
});

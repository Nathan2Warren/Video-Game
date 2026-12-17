import { describe, expect, it } from 'vitest';
import { Matrix4, Vector3 } from 'three/webgpu';
import { roundMatrix, roundSpan } from './gun-rounds';

describe('aircraft gun rounds', () => {
  it('keeps a visible tip on the firing line, including directly along the camera axis', () => {
    const from = new Vector3();
    for (const dir of [new Vector3(0, 0, -1), new Vector3(0, 1, 0)]) {
      for (const offset of [0, 0.001, 0.9]) {
        const eye = new Vector3(offset, 0, 0);
        const m = roundMatrix(new Matrix4(), eye, from, dir, 200, 180);
        const tip = new Vector3(0, 0.5, 0).applyMatrix4(m);
        const trail = new Vector3(0, -0.5, 0).applyMatrix4(m);
        expect(tip.distanceTo(dir.clone().multiplyScalar(200))).toBeLessThan(1e-6);
        const view = tip.clone().sub(eye).normalize();
        const projected = trail.sub(eye).normalize().cross(view).length();
        expect(projected).toBeGreaterThan(0.005);
        expect(projected).toBeLessThan(0.03);
      }
    }
  });

  it('keeps a close launch ahead of the pilot and narrows the streak as it lands', () => {
    const eye = new Vector3(0, 2.82, -4.4);
    const from = new Vector3(-0.9, 2.7, -3.6);
    const dir = new Vector3(0, 0, -1);
    const launch = roundMatrix(new Matrix4(), eye, from, dir, 10, 0);
    const tail = new Vector3(0, -0.5, 0).applyMatrix4(launch);
    expect(tail.z).toBeLessThan(eye.z - 2);
    const width = (tail: number) => new Vector3().setFromMatrixColumn(roundMatrix(new Matrix4(), eye, from, dir, 80, tail), 0).length();
    expect(width(79.9)).toBeLessThan(width(60) / 10);
  });

  it('gives a jet a longer trail without delaying the hit or keeping the streak alive', () => {
    const hit = 520 / 650;
    const jet = roundSpan(hit, 520, true);
    const normal = roundSpan(hit, 520);
    expect(jet.head).toBe(normal.head);
    expect(jet.tail).toBeLessThan(normal.tail);
    expect(roundSpan(hit + 0.05, 520, true)).toEqual({ head: 520, tail: 520, done: true });
  });

  // Regression: the head stopped at the impact and the tail stayed a streak's length behind it, so no round ever
  // finished: every streak froze on screen where it hit (the Apache's gun at the runway) until 64 more rounds pushed it out.
  it('a round finishes once its whole streak has reached where it landed', () => {
    for (const dist of [2.6, 20, 450]) {
      let age = 0;
      while (!roundSpan(age, dist).done) {
        age += 1 / 60;
        expect(age, `a ${dist} m round never finishes`).toBeLessThan(2);
      }
      const end = roundSpan(age, dist);
      expect(end.tail).toBe(dist);
      expect(end.head).toBe(dist);
    }
  });

  it('the streak flies out, stops at the impact and shrinks into it', () => {
    expect(roundSpan(-0.1, 100)).toEqual({ head: 0, tail: 0, done: false });
    const early = roundSpan(0.01, 100);
    expect(early.head).toBeGreaterThan(0);
    expect(early.tail).toBe(0);
    const landed = roundSpan(100 / 650 + 0.01, 100);
    expect(landed.head).toBe(100);
    expect(landed.tail).toBeGreaterThan(80);
    expect(landed.tail).toBeLessThan(100);
    expect(landed.done).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { crossingBarricade, facingBarricade, slideBarricades, type Barricade } from './barricades';

describe('Finite barricade intersections', () => {
  const front: Barricade = { id: 1, x: 5, y: 0, z: -1, yaw: 0, hp: 45 };
  const panels = [{ ...front, id: 2, z: -2 }, front];
  const p = { x: 5, y: 0, z: 0 };

  it('slides along the face, stops at the end and permits a detour around it', () => {
    const slide = (x: number, z: number, tx: number, tz: number, y = 0) => slideBarricades([front], x, y, z, tx, tz, 0.3, 1.8);
    const [x, z] = slide(5, 0, 6, -3);
    expect(x).toBe(6);
    expect(z).toBeCloseTo(-0.43);
    expect(slide(x, Math.fround(z), 5, Math.fround(z))[0]).toBe(5);
    expect(slide(7, -1, 5, -1)[0]).toBeCloseTo(6.85);
    expect(slide(7, 0, 7, -3)).toEqual([7, -3]);
    expect(slide(5, 0, 5, -3, 2)).toEqual([5, -3]);
  });

  it('selects the nearest crossing from either side without reaching through the far edge or another floor', () => {
    expect(facingBarricade(panels, p, 0)).toBe(front);
    expect(facingBarricade(panels, p, Math.PI)).toBeUndefined();
    expect(facingBarricade(panels, { ...p, z: -3 }, Math.PI)).toBe(panels[0]);
    expect(facingBarricade(panels, { ...p, z: 2.1 }, 0)).toBeUndefined();
    expect(facingBarricade(panels, { ...p, x: 6.9 }, 0)).toBeUndefined();
    expect(facingBarricade(panels, { ...p, y: 2.5 }, 0)).toBeUndefined();
    expect(crossingBarricade(panels, p, 5, 0, -4, 0.9)).toBeUndefined();
    expect(crossingBarricade(panels, p, 5, 0, -0.8, 3)).toBeUndefined();
  });

  it('uses the game camera convention at oblique angles and interpolates leap height', () => {
    const yaw = -Math.PI / 4;
    const rotated = { ...front, x: 6, yaw };
    expect(facingBarricade([rotated], p, yaw)).toBe(rotated);
    expect(crossingBarricade([rotated], { ...p, y: 2.25 }, 7, 0, -2, 2)).toBe(rotated);
    expect(crossingBarricade([rotated], p, 7, 0, 2, 5)).toBeUndefined();
  });
});

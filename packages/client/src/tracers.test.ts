import { expect, it } from 'vitest';
import { Tracers } from './tracers';

it('draws the full path between infected even at short range, then fades it in the existing pool', () => {
  const tracers = new Tracers();
  try {
    const geometry = tracers.mesh.geometry;
    const positions = geometry.getAttribute('position');
    const colors = geometry.getAttribute('color');
    tracers.add([0, 1, 0], [2, 1, 0]);
    expect(positions.getX(0)).toBe(1); // ordinary muzzle offset
    tracers.add([2, 1, 0], [2.5, 1, 0], 'pierce');
    expect([positions.getX(2), positions.getX(3)]).toEqual([2, 2.5]);
    tracers.add([3, 1, 0], [5, 1, 0], 'arc');
    tracers.update(0);
    expect(positions.getX(4)).toBe(3);
    expect(positions.getZ(5)).not.toBe(0);
    expect(colors.getZ(4)).toBeGreaterThan(colors.getX(4));
    tracers.update(1);
    expect(colors.getZ(4)).toBe(0);
  } finally {
    tracers.dispose();
  }
});

import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { lummusLocker } from './lummus-locker';

// Merge the projected horizontal spans of the painted triangles. Each letter
// occupies a continuous interval, separated from the next by clear space.
function lettering(g: THREE.BufferGeometry, side: number, ink: number, bottom: number, top: number) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal'), c = g.getAttribute('color');
  const target = new THREE.Color(ink), spans: number[][] = [];
  for (let i = 0; i < p.count; i += 3) {
    if (p.getY(i) < bottom || p.getY(i) > top || p.getZ(i) * side < 1.2) continue;
    if (Math.abs(c.getX(i) - target.r) + Math.abs(c.getY(i) - target.g) + Math.abs(c.getZ(i) - target.b) > 1e-5) continue;
    expect(n.getZ(i) * side).toBeGreaterThan(0.99);
    const x = [0, 1, 2].map(j => p.getX(i + j) * side);
    spans.push([Math.min(...x), Math.max(...x)]);
  }
  const letters: [number, number][] = [];
  for (const span of spans.sort((a, b) => a[0]! - b[0]!)) {
    const last = letters.at(-1);
    if (last && last[1] >= span[0]!) last[1] = Math.max(last[1], span[1]!);
    else letters.push([span[0]!, span[1]!]);
  }
  return letters;
}

describe.each(['low', 'medium'] as const)('9th Street equipment locker (%s)', tier => {
  const locker = lummusLocker(tier === 'low');

  it('fits a single 20-foot shell with only the overhead rig outside its footprint', () => {
    expect(locker.index).toBeNull();
    expect(locker.groups).toHaveLength(0);
    expect(Object.keys(locker.attributes).sort()).toEqual(['color', 'normal', 'position']);
    const p = locker.getAttribute('position'), n = locker.getAttribute('normal');
    expect(p.count / 3).toBeLessThanOrEqual(tier === 'low' ? 3000 : 5000);
    expect(locker.getAttribute('color').count).toBe(p.count);
    expect(n.count).toBe(p.count);
    const { min, max } = locker.boundingBox!;
    expect(min.x).toBeCloseTo(-3.03, 3);
    expect(max.x).toBeCloseTo(3.03, 3);
    expect(min.y).toBeCloseTo(-0.14, 3);
    expect(min.z).toBeGreaterThanOrEqual(-1.221);
    expect(max.z).toBeGreaterThan(1.8);
    expect(max.z).toBeLessThanOrEqual(2.02);
    expect(max.y).toBeLessThanOrEqual(3.4);
    let clearance = Infinity, normal = Infinity;
    for (let i = 0; i < p.count; i++) {
      normal = Math.min(normal, Math.hypot(n.getX(i), n.getY(i), n.getZ(i)));
      if (p.getZ(i) > 1.221) clearance = Math.min(clearance, p.getY(i));
    }
    expect(normal).toBeGreaterThan(0.99);
    expect(clearance).toBeGreaterThanOrEqual(2.35);
  });

  it('reads MIAMI BEACH and RE-RACK from outside both corrugated walls', () => {
    const name = (side: number) => lettering(locker, side, 0x132b39, 1.22, 1.86);
    const notice = (side: number) => lettering(locker, side, 0xfffdf5, 0.59, 0.82);
    const words = name(1);
    expect(words).toHaveLength(10);
    expect(words).toEqual(name(-1));
    expect(words[5]![0] - words[4]![1]).toBeGreaterThan(0.2);
    expect(words[9]![1] - words[0]![0]).toBeGreaterThan(4.5);
    expect(notice(1)).toHaveLength(7);
    expect(notice(-1)).toEqual(notice(1));
  });
});

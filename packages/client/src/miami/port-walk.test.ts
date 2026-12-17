import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { expect, it } from 'vitest';
import { CITY_WITH_BASE, hasBarrier, miamiGroundY, miamiToWorld, ViaductIndex, viaductPose, VIADUCT_BARRIER_WIDTH } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { provideCoast } from './coast';
import { CrossingsView } from './crossings-view';
import { curvedRows } from './smooth-outline';

it('takes the Port Boulevard walk onto the north deck before the bank drops away (#2061)', () => {
  const m = provideCoast().find((road) => road.data.id === 'port-blvd-wb')!;
  const v = m.viaduct;
  const index = new ViaductIndex([v]);
  const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
  const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  // Locate the west end shared with the arena sidewalk, independent of street order.
  const west = miamiToWorld(-5556.7, -591.8);
  const path = d.streetKind.findIndex((kind, i) => {
    const j = 2 * d.streetStart[i + 1]! - 2;
    return kind === 1 && Math.hypot(d.streetXz[j]! - west.x, d.streetXz[j + 1]! - west.z) < 0.05;
  });
  expect(path).toBeGreaterThanOrEqual(0);
  const first = d.streetStart[path]!, last = d.streetStart[path + 1]! - 1;
  const join = index.surfaceAt(d.streetXz[2 * first]!, d.streetXz[2 * first + 1]!)!;
  expect(join).toBeDefined();
  expect(hasBarrier(v, 1, join.along)).toBe(false);
  const kerb = viaductPose(v, join.along, v.width / 2);
  expect(Math.abs(kerb.h - miamiGroundY(kerb.x, kerb.z, field))).toBeLessThan(0.1);
  expect(join.lateral).toBeCloseTo(5, 1);

  // The old cut at the abutment reached 49% crossfall over 2.5 m.
  const width = d.streetWidth[path]!;
  const height = (a: readonly [number, number], b: readonly [number, number], t: number) =>
    miamiGroundY(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, field);
  for (let i = first; i < last; i++) {
    const rows = curvedRows(d.streetXz, i, first, last, width / 2);
    for (let j = 1; j < rows.length; j++) {
      const [a, b] = rows[j - 1]!, [c, e] = rows[j]!;
      const run = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const steps = Math.ceil(run);
      let previous = height(a, c, 0);
      for (let k = 0; k <= steps; k++) {
        const left = height(a, c, k / steps);
        expect(Math.abs(left - height(b, e, k / steps)) / width).toBeLessThan(0.04);
        expect(Math.abs(left - previous) / (run / steps)).toBeLessThan(0.05);
        previous = left;
      }
    }
  }

  const kit = new THREE.MeshStandardNodeMaterial();
  const view = new CrossingsView([m], CITY_WITH_BASE.lands, { asphalt: kit, grass: kit, concrete: kit }, false).buildAll();
  try {
    const paint = view.group.children.filter((o) => o.name.startsWith('miami-crossings-paint'));
    // Follow the merged paving through the opening and past the first parapet.
    const edge = v.width / 2 - VIADUCT_BARRIER_WIDTH;
    for (let s = 1501; s <= 1634; s++) {
      for (const u of [edge - 0.35, edge - 1.15, edge - 1.95]) {
        const { x, z, h } = viaductPose(v, s, u);
        const ray = new THREE.Raycaster(new THREE.Vector3(x, h + 1, z), new THREE.Vector3(0, -1, 0), 0, 2);
        const hit = ray.intersectObjects(paint, false)[0];
        expect(hit, `walk at ${s}, ${u}`).toBeDefined();
        expect(Math.abs(hit!.point.y - index.surfaceAt(x, z)!.h)).toBeLessThan(0.055);
      }
    }
    // A walker on the ground under the same deck must stay below.
    const under = viaductPose(v, 1525, 0);
    expect(index.surfaceAt(under.x, under.z, miamiGroundY(under.x, under.z, field))).toBeUndefined();
  } finally {
    view.dispose();
    kit.dispose();
  }
});

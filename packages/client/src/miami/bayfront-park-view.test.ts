import { describe, expect, it } from 'vitest';
import { uniform } from 'three/tsl';
import { PerspectiveCamera, Vector3 } from 'three/webgpu';
import { inflateRawSync } from 'node:zlib';
import { resolve } from 'node:path';
import { CITY_WITH_BASE, miamiToWorld, resolvePlace, SHOULDER_OFFSET } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_MAP_USES, readMiamiMap, readMiamiTable } from '@game/shared/miami-tables';
import { BayfrontBuilder, buildPark } from '@game/shared/miami-bayfront';
import { MIAMI_TABLES } from '../../../../tools/assets/src/miami/registry';
import { writeMiamiTable } from '../../../../tools/assets/src/miami/container';
import { bayfrontGeometry, parkPaving } from './bayfront-park-view';
import { pepperColours, pepperFans } from './pepper-fountain';
import { ZOOM_RANGES } from '../camera-zoom';
import { orbitPosition } from '../orbit-camera';

describe('Bayfront drawing', () => {
  it('frames the fountain and all five rooftops from the waterfront plaza', () => {
    const { x, z, yaw, pitch } = resolvePlace(CITY_WITH_BASE, 'bayfront-skyline')!;
    const target = { x: x + Math.cos(yaw) * SHOULDER_OFFSET, y: 3, z: z - Math.sin(yaw) * SHOULDER_OFFSET };
    const eye = orbitPosition(target, yaw, pitch!, ZOOM_RANGES.foot.base, 0.3);
    const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.rotation.set(pitch!, yaw, 0, 'YXZ');
    camera.updateMatrixWorld();
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const screen = (u: number, y: number, v: number) => new Vector3(u, y, v).project(camera);
    const fountain = miamiToWorld(-5369.86, 62.1);
    expect(Math.abs(screen(fountain.x, 1.6, fountain.z).x)).toBeLessThan(0.03);
    for (const id of ['dt-w375937493', 'dt-w587693106', 'dt-w463472254', 'dt-w1105389913']) {
      const b = d.ids.indexOf(id);
      expect(b).toBeGreaterThanOrEqual(0);
      for (let k = d.buildingPrism[b]!; k < d.buildingPrism[b + 1]!; k++) {
        for (const [u, v] of prismRings(d, k)[0]!) {
          const roof = screen(u, d.prismTop[k]! + 3, v);
          expect(Math.abs(roof.x), id).toBeLessThan(0.95);
          expect(Math.abs(roof.y), id).toBeLessThan(0.95);
          expect(roof.z, id).toBeLessThan(1);
        }
      }
    }
  });

  it.each([true, false])('keeps all three banks of fan jets over the pool in one mesh (low=%s)', (low) => {
    const mesh = pepperFans(low, uniform(1), pepperColours());
    const g = mesh.geometry;
    expect(g.groups).toHaveLength(0);
    expect(g.index!.count / 3).toBeLessThanOrEqual(low ? 6500 : 17500);
    expect(Object.keys(g.attributes)).toHaveLength(2);
    const p = g.getAttribute('position'), stream = g.getAttribute('stream');
    let maxRadius = 0;
    const bases = [0, 0, 0];
    for (let i = 0; i < p.count; i++) {
      maxRadius = Math.max(maxRadius, Math.hypot(p.getX(i), p.getZ(i)));
      if (p.getY(i) === 0) bases[stream.getZ(i) * 2]!++;
    }
    expect(maxRadius).toBeLessThan(23.44);
    expect(bases.map((vertices) => vertices / (low ? 3 : 4))).toEqual(low ? [72, 120, 168] : [144, 240, 336]);
    g.dispose();
    if (!Array.isArray(mesh.material)) mesh.material.dispose();
  });
  it('draws the three mapped plazas and leaves all lawn islands open', async () => {
    const map = MIAMI_TABLES.find((s) => s.id === 'miami/brickell-downtown-map')!;
    const file = readMiamiTable(writeMiamiTable(map.build(resolve(import.meta.dirname, '../../../..'))));
    const { landuse } = await readMiamiMap(file, async (bytes) => inflateRawSync(bytes));
    expect([...landuse.kind].filter((i) => MIAMI_MAP_USES[i] === 'pedestrian')).toHaveLength(3);
    const g = parkPaving(landuse, null);
    const p = g.getAttribute('position'),
      index = g.index!;
    let area = 0;
    const west = miamiToWorld(-5680, -547),
      east = miamiToWorld(-5190, 258);
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i),
        b = index.getX(i + 1),
        c = index.getX(i + 2);
      const x = p.getX(a),
        z = p.getZ(a);
      expect(x >= west.x && x <= east.x && z >= west.z && z <= east.z).toBe(true);
      const twice = (p.getZ(b) - z) * (p.getX(c) - x) - (p.getX(b) - x) * (p.getZ(c) - z);
      expect(twice).toBeGreaterThanOrEqual(0);
      area += twice / 2;
    }
    // r10091151 exterior less 18 holes, plus w730272244 and w730272243.
    expect(Math.abs(area - (67662.885 - 41473.044 + 141.518 + 60.214))).toBeLessThan(1);
    g.dispose();
  });

  it('keeps the tile batches within WebGPU and phone geometry limits', () => {
    const builder = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), null, true);
    buildPark(builder);
    let total = 0;
    for (const batch of builder.batches.values()) {
      const g = bayfrontGeometry(batch);
      expect(Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
      total += g.index!.count / 3;
      g.dispose();
    }
    expect(total).toBeLessThan(60000);
  });
});

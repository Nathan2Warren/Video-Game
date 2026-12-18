import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { brickellAvenuePaint } from './brickell-avenue';
import { ASPHALT_Y, MiamiBlockoutView } from './miami-blockout-view';

describe('Brickell Avenue from the bridge to SE 14th Street', () => {
  it('marks the way across the side streets and leaves the median unpainted', () => {
    const mesh = brickellAvenuePaint(null);
    const painted = (x: number, z: number) => {
      const p = miamiToWorld(x, z);
      const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 10, p.z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(mesh).length > 0;
    };
    expect(painted(-5817.23, 725.32)).toBe(true); // East walk at SE 5th
    expect(painted(-5848.14, 721.89)).toBe(true); // West walk
    expect(painted(-5859.5, 775.18)).toBe(true); // SE 6th
    expect(painted(-5884.77, 873.01)).toBe(true); // SE 7th
    expect(painted(-5905.34, 973.81)).toBe(true); // SE 8th
    expect(painted(-5877.25, 967.45)).toBe(true);
    expect(painted(-5885.6, 965.86)).toBe(false);
    expect(painted(-5893.95, 964.28)).toBe(true);
    expect(painted(-5895.55, 970.09)).toBe(true); // SE 8th scramble, both diagonals
    expect(painted(-5879.56, 974.13)).toBe(true);
    expect(painted(-5898.61, 989)).toBe(true); // south edge
    expect(painted(-5890.89, 991.65)).toBe(false);
    expect(painted(-5882.02, 994.68)).toBe(true);
    expect(painted(-5921.73, 1089.55)).toBe(true); // lane dashes past the two obstructions
    expect(painted(-5903.89, 1083.16)).toBe(true);
    expect(painted(-5942.12, 1179.69)).toBe(true); // SE 10th north
    expect(painted(-5935.33, 1181.3)).toBe(false);
    expect(painted(-5927.38, 1183.18)).toBe(true);
    expect(painted(-5952.55, 1193)).toBe(true); // west
    expect(painted(-5932.72, 1205.68)).toBe(true); // south
    expect(painted(-5973.86, 1310.79)).toBe(true); // SE 11th
    expect(painted(-5974.38, 1414.1)).toBe(true); // SE 12th, only on the east
    expect(painted(-5993.15, 1411.32)).toBe(true); // west yellow line continues
    expect(painted(-5985.16, 1461.7)).toBe(true); // slip lane
    expect(painted(-5987.94, 1474.36)).toBe(true); // SE 12th Terrace
    expect(painted(-6022.54, 1477.9)).toBe(true); // SE 13th west
    expect(painted(-6004.72, 1540.82)).toBe(true); // SE 13th east, a block later
    expect(painted(-6042.66, 1613.58)).toBe(true); // SE 14th north
    expect(painted(-6034.34, 1612.88)).toBe(false);
    expect(painted(-6029.94, 1629.35)).toBe(true); // SE 14th south
    mesh.geometry.dispose();
    mesh.material.dispose();
  });

  it('fits the bars and lane stripes inside the shipped asphalt ribbons', () => {
    const material = new THREE.MeshBasicNodeMaterial();
    const view = new MiamiBlockoutView(decodeBlockout(MIAMI_BLOCKOUT_DATA), {
      asphalt: material, paving: material, grass: material, sand: material, massing: material,
    });
    const middle = miamiToWorld(-5936, 1175);
    view.update(middle.x, middle.z, Infinity, 520);
    const roads = view.group.children.filter(m => m.name === 'miami-streets');
    const { trees } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/street-trees.json'), 'utf8')) as { trees: [number, number][] };
    const points = trees.map(([x, z]) => miamiToWorld(x, z));
    const mesh = brickellAvenuePaint(null, {
      count: points.length, x: Float32Array.from(points, q => q.x), z: Float32Array.from(points, q => q.z),
    });
    const p = mesh.geometry.getAttribute('position');
    const colour = mesh.geometry.getAttribute('color');
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    const misses = [];
    let beds = 0;
    for (let i = 0; i < p.count; i++) {
      ray.ray.origin.set(p.getX(i), 10, p.getZ(i));
      // White and yellow paint must be on asphalt. The darker stone
      // courses and planting must stay outside it, even at the drives.
      if (colour.getY(i) > colour.getX(i)) beds++;
      const onRoad = ray.intersectObjects(roads).length > 0;
      if (onRoad !== (colour.getX(i) > 0.7)) misses.push([p.getX(i), p.getZ(i)]);
    }
    mesh.geometry.dispose();
    mesh.material.dispose();
    view.dispose();
    material.dispose();
    expect(misses).toEqual([]);
    expect(beds).toBeGreaterThan(100);
  });

  it('keeps the paint on the sloping asphalt and facing up on the shipped terrain', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const mesh = brickellAvenuePaint(field);
    const p = mesh.geometry.getAttribute('position'), index = mesh.geometry.index!;
    let worst = 0, area = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(j => new THREE.Vector3().fromBufferAttribute(p, index.getX(i + j))) as [THREE.Vector3, THREE.Vector3, THREE.Vector3];
      const mid = a.clone().add(b).add(c).divideScalar(3);
      const up = b.sub(a).cross(c.sub(a)).y;
      expect(up).toBeGreaterThanOrEqual(-0.001);
      area += up / 2;
      worst = Math.max(worst, Math.abs(mid.y - miamiGroundY(mid.x, mid.z, field) - ASPHALT_Y - 0.01));
    }
    expect(area).toBeGreaterThan(240);
    expect(worst).toBeLessThan(0.001);
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});

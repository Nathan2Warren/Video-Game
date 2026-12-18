import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { TowerEntry } from '@game/shared/miami-towers';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_LANDS, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MiamiFar, minAreaRect } from './miami-far';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);

describe("real Miami past the far plane (miami-far.ts)", () => {
  it('takes the smallest rectangle round a footprint, turned with it', () => {
    // A 20 x 10 m rectangle turned 30 degrees, with an extra vertex on one side and a notch.
    const [c, s] = [Math.cos(Math.PI / 6), Math.sin(Math.PI / 6)];
    const turn = ([x, z]: [number, number]): [number, number] => [100 + x * c - z * s, 50 + x * s + z * c];
    const ring = ([[0, 0], [10, 0], [20, 0], [20, 10], [12, 10], [12, 6], [8, 6], [8, 10], [0, 10]] as [number, number][]).map(turn);
    const rect = minAreaRect(ring);
    expect(rect).toHaveLength(4);
    const side = (a: [number, number], b: [number, number]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
    const sides = [side(rect[0]!, rect[1]!), side(rect[1]!, rect[2]!)].sort((a, b) => a - b);
    expect(sides[0]).toBeCloseTo(10, 5);
    expect(sides[1]).toBeCloseTo(20, 5);
  });

  it('draws the ground and every building as a box, in a few squares, each one draw within the vertex-buffer limit', () => {
    const far = new MiamiFar(d, MIAMI_LANDS);
    far.buildAll();
    expect(far.counts.tiles).toBeGreaterThan(5);
    expect(far.counts.tiles).toBeLessThan(80);
    // About ten triangles a prism (80k) and the ground in 128 m cells (25k); only the squares past the far plane draw.
    expect(far.counts.triangles).toBeLessThan(120_000);
    for (const m of far.group.children as THREE.Mesh[]) {
      expect(m.frustumCulled).toBe(false);
      expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    }
    far.dispose();
    expect(far.group.parent).toBeNull();
  });

  it('keeps Paramoon’s glass colour and floor pitch past the far plane', () => {
    const far = new MiamiFar(d, [], null);
    far.buildAll();
    const { towers } = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../../assets/miami/tower-table.json'), 'utf8')) as { towers: TowerEntry[] };
    const id = 'dt-w992535952';
    const shaft = towers.find((t) => t.id === id)!.shafts![0]!;
    const first = d.buildingPrism[d.ids.indexOf(id)]!;
    // Penthouse, full lower outline and both stepped wings. The podium
    // and the two shallow caps above the penthouse have no window rows.
    const residential = [1, 4, 5, 6];
    const corners = Array.from({ length: 7 }, (_, k) => {
      const p = first + k, [x, z] = prismRings(d, p)[0]![0]!;
      return { x: Math.fround(x), z: Math.fround(z), top: d.prismTop[p]! };
    });
    const found = new Set<number>();
    for (const mesh of far.group.children as THREE.Mesh[]) {
      const ao = mesh.geometry.getAttribute('ao');
      const pos = mesh.geometry.getAttribute('position');
      const col = mesh.geometry.getAttribute('color');
      for (let i = 0; i < ao.count; i++) {
        if (ao.getX(i) >= 0) continue;
        const k = corners.findIndex(({ x, z, top }) => pos.getX(i) === x && pos.getZ(i) === z && pos.getY(i) === top);
        if (k < 0) continue;
        expect(new THREE.Color(col.getX(i), col.getY(i), col.getZ(i)).getHexString()).toBe(shaft.colours.glass.slice(1));
        expect(Math.abs(pos.getY(i) / (-ao.getX(i) - 1) - shaft.floorM)).toBeLessThan(0.01);
        found.add(k);
      }
    }
    expect(found).toEqual(new Set(residential));
    far.dispose();
  });

  it('shows only the squares ahead of the camera that reach past its far plane', () => {
    const far = new MiamiFar(d, MIAMI_LANDS);
    far.buildAll();
    // On Ocean Drive looking north up the beach, Low's far plane.
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 720);
    const at = miamiToWorld(80, -335);
    camera.position.set(at.x, 2, at.z);
    camera.lookAt(at.x + 20, 2, at.z - 1765);
    camera.updateMatrixWorld();
    far.update(camera);
    const shown = (far.group.children as THREE.Mesh[]).filter((m) => m.visible);
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.length).toBeLessThan(far.counts.tiles);
    for (const m of shown) {
      const s = m.geometry.boundingSphere!;
      // Ahead (north), never the squares behind the camera.
      expect(s.center.z - s.radius).toBeLessThan(at.z);
    }
    // Nothing reaches past a far plane 20 km out.
    camera.far = 20_000;
    camera.updateProjectionMatrix();
    far.update(camera);
    expect((far.group.children as THREE.Mesh[]).some((m) => m.visible)).toBe(false);
    far.dispose();
  });
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { GATE_7, KASAYA_BOWL, KASAYA_CANOPY, KASAYA_NE, KASAYA_SE, PV_CIRCLES } from '@game/shared/miami-kasaya';
import type { MassingSink } from './freedom-tower';
import { kasayaView } from './kasaya-view';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const base = 3.25;

function build(id: string) {
  const b = d.ids.indexOf(id);
  const out: MassingSink = { pos: [], nrm: [], idx: [], col: [] };
  const details = kasayaView(out, d, b, base, float(1), null);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  geometry.setIndex(out.idx);
  const stone = new THREE.Mesh(geometry, material);
  const dispose = () => {
    for (const m of [stone, ...details]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  };
  return { b, stone, details, out, dispose };
}

function surface(mesh: THREE.Mesh, x: number, z: number, direction = -1, from = 60): number {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, base + from, z), new THREE.Vector3(0, direction, 0));
  return (ray.intersectObject(mesh, false)[0]?.point.y ?? -Infinity) - base;
}

describe('Kasaya Center (#1474)', () => {
  it('holds all four LiDAR roofs, uses one emissive batch per building and bounds the entire site', () => {
    let triangles = 0;
    for (const [id, roof] of [[KASAYA_BOWL, 38.36], [KASAYA_NE, 19.81], [KASAYA_SE, 13.12], [KASAYA_CANOPY, 14.56]] as const) {
      const { out, details, dispose } = build(id);
      expect(out.pos.every(Number.isFinite)).toBe(true);
      expect(out.pos.length).toBe(out.nrm.length);
      expect(out.pos.length).toBe(out.col.length);
      expect(out.idx.every((n) => n >= 0 && n < out.pos.length / 3)).toBe(true);
      expect(Math.abs(Math.max(...out.pos.filter((_, i) => i % 3 === 1)) - base - roof)).toBeLessThan(0.1);
      expect(details).toHaveLength(1);
      const glass = details[0]!;
      const material = glass.material as THREE.MeshStandardNodeMaterial;
      expect(material.emissiveNode).toBeTruthy();
      const released = { map: 0 };
      material.map!.addEventListener('dispose', () => { released.map++; });
      triangles += (out.idx.length + glass.geometry.index!.count) / 3;
      dispose();
      expect(released.map).toBe(1);
    }
    expect(triangles).toBeLessThan(12000);
  });

  it('cuts fourteen through openings in the canopy, each closed at the roof by a luminous PV panel', () => {
    const { stone, details, b, dispose } = build(KASAYA_CANOPY);
    const roof = d.prismTop[d.buildingPrism[b]!]!;
    expect(PV_CIRCLES).toHaveLength(14);
    for (const [u, v] of PV_CIRCLES) {
      const { x, z } = miamiToWorld(u, v);
      // Look up inside the hole and down from above. No opaque ceiling or dangling lid.
      expect(surface(stone, x, z, 1, 6)).toBe(-Infinity);
      expect(surface(details[0]!, x, z, 1, 6)).toBeCloseTo(roof, 3);
      expect(surface(stone, x, z)).toBeCloseTo(d.prismTop[d.buildingPrism[b]! + 1]!, 3);
      expect(surface(details[0]!, x, z)).toBeCloseTo(roof, 3);
      for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) {
        expect(surface(stone, x + dx, z + dz), [u, v, dx, dz].join(',')).toBeCloseTo(roof, 2);
      }
    }
    dispose();
  });

  it('draws both stair flights at their actual shared collider heights, including quantised risers', () => {
    for (const [id, count, first] of [[KASAYA_BOWL, GATE_7.steps, 3], [KASAYA_CANOPY, 15, 12]] as const) {
      const { stone, b, dispose } = build(id);
      let last: number | null = null;
      for (let i = 0; i < count; i++) {
        const p = d.buildingPrism[b]! + first + i;
        const corners = prismRings(d, p)[0]!;
        const x = corners.reduce((s, q) => s + q[0], 0) / corners.length;
        const z = corners.reduce((s, q) => s + q[1], 0) / corners.length;
        const y = d.prismTop[p]!;
        expect(surface(stone, x, z)).toBeCloseTo(y, 3);
        if (last !== null) {
          expect(Math.abs(y - last)).toBeLessThanOrEqual(0.30001);
          expect(Math.abs(y - last)).toBeGreaterThan(0.09);
        }
        last = y;
      }
      dispose();
    }
  });
});

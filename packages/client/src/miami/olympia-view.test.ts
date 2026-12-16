import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { BLADE, BOARD, LAMPS } from './olympia-glass';
import { olympiaView } from './olympia-view';
import type { MassingSink } from './freedom-tower';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const base = 3.1;
const office = d.ids.indexOf('dt-w467892172');
const canopy = d.ids.indexOf('dt-w484573208');
const hall = d.ids.indexOf('dt-w467892175');
function build(b: number) {
  const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
  const meshes = olympiaView(out, d, b, base, float(1), null);
  return { out, meshes };
}

describe('Olympia Theater (#1477)', () => {
  it('retains both LiDAR roof levels, the solid booth and overhead parts in two additional draws', () => {
    let triangles = 0, draws = 0;
    for (const [b, roof] of [[office, 41.77], [hall, 23.07], [canopy, 5.53]] as const) {
      expect(b).toBeGreaterThanOrEqual(0);
      const { meshes, out } = build(b);
      expect(out.pos.every(Number.isFinite)).toBe(true);
      expect(out.nrm.length).toBe(out.pos.length);
      expect(out.col.length).toBe(out.pos.length);
      expect(out.idx.every(i => i >= 0 && i < out.pos.length / 3)).toBe(true);
      expect(Math.abs(Math.max(...out.pos.filter((_, i) => i % 3 === 1)) - base - roof)).toBeLessThan(0.5);
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        for (const [x, z] of prismRings(d, p)[0]!) {
          const y = base + d.prismTop[p]!;
          expect(out.pos.some((n, i) => i % 3 === 0 && n === x && out.pos[i + 1] === y && out.pos[i + 2] === z)).toBe(true);
        }
      }
      triangles += out.idx.length / 3;
      draws += meshes.length;
      for (const m of meshes) {
        triangles += m.geometry.index!.count / 3;
        expect((m.material as THREE.MeshStandardNodeMaterial).emissiveNode).toBeTruthy();
        m.geometry.dispose();
        m.material.dispose();
      }
    }
    expect(triangles).toBeLessThan(11000);
    expect(draws).toBe(2);
  });

  it('illuminates both faces of the six-metre blade, all three readerboards and the 24 soffit coffers', () => {
    const mesh = build(office).meshes[0]!;
    const header = build(canopy).meshes[0]!;
    const panels = (g: THREE.BufferGeometry, [u, v, , h]: readonly number[]) => {
      const uv = g.getAttribute('uv');
      const glow = g.getAttribute('glow');
      const pos = g.getAttribute('position');
      const result: number[] = [];
      for (let i = 0; i < uv.count; i += 4) {
        if (uv.getX(i) * 1024 === u! + 1 && (1 - uv.getY(i)) * 1024 === v! + h! - 1) {
          expect(glow.getX(i)).toBeGreaterThan(1);
          result.push(pos.getY(i + 2) - pos.getY(i));
        }
      }
      return result;
    };
    expect(panels(header.geometry, BOARD)).toHaveLength(3);
    expect(panels(header.geometry, LAMPS)).toHaveLength(24);
    const blade = panels(mesh.geometry, BLADE);
    expect(blade).toHaveLength(2);
    for (const h of blade) expect(h).toBeCloseTo(5.82, 2);
    header.geometry.dispose();
    header.material.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
});

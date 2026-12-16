import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { LUMMUS_WALL_HALF, LUMMUS_WALL_HEIGHT, LUMMUS_WALLS, lummusWallPieces } from '@game/shared/miami-lummus-wall';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { segDistance } from '../../../shared/src/world/miami/street-lights';
import { PROFILES } from '../quality';
import { curvedRows } from './smooth-outline';
import { LummusWall } from './lummus-wall';

const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));

describe('coral limestone seating at the Lummus courts', () => {
  it('leaves the full Beachwalk clear including the rounded bend by the game court', () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    // Main and connecting paths share one paving kind. Check every nearby rendered walk.
    const start = miamiToWorld(60, -460), end = miamiToWorld(180, -120);
    const spans = Array.from(d.streetKind.keys()).filter(i => d.streetKind[i] !== 0).flatMap(i => {
      const a = d.streetStart[i]!, b = d.streetStart[i + 1]! - 1, half = d.streetWidth[i]! / 2;
      const spans: number[][] = [];
      for (let k = a; k < b; k++) {
        const x = d.streetXz[2 * k]!, z = d.streetXz[2 * k + 1]!;
        const u = d.streetXz[2 * k + 2]!, v = d.streetXz[2 * k + 3]!;
        if (Math.max(x, u) < start.x || Math.min(x, u) > end.x || Math.max(z, v) < start.z || Math.min(z, v) > end.z) continue;
        const rows = curvedRows(d.streetXz, k, a, b, half);
        const centre = rows.map(([l, r]) => [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2]);
        for (let j = 1; j < centre.length; j++) spans.push([...centre[j - 1]!, ...centre[j]!, half]);
      }
      return spans;
    });
    for (const wall of LUMMUS_WALLS) {
      let least = Infinity;
      for (const [i, b] of wall.slice(1).entries()) {
        const a = wall[i]!;
        for (let j = 0; j <= 20; j++) {
          const p = miamiToWorld(a.x + (b.x - a.x) * j / 20, a.z + (b.z - a.z) * j / 20);
          for (const [x, z, u, v, half] of spans) least = Math.min(least, segDistance(p.x, p.z, x!, z!, u!, v!) - half!);
        }
      }
      expect(least, JSON.stringify(wall[0])).toBeGreaterThan(LUMMUS_WALL_HALF + 0.06);
      expect(least).toBeLessThan(1);
    }
  });

  it.each(['low', 'medium'] as const)('grounds the coping and collision boxes, culls one draw and disposes it (%s)', tier => {
    let pending = true;
    const view = new LummusWall({ ...field, pending: () => pending }, PROFILES[tier]);
    const p = miamiToWorld(95, -246);
    for (let i = 0; i < 12; i++) view.update(p.x, p.z);
    expect(view.group.children).toHaveLength(0);
    pending = false;
    for (let i = 0; i < 12; i++) view.update(p.x, p.z);
    const mesh = view.group.getObjectByName('lummus-coral-wall') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardNodeMaterial>;
    const pos = mesh.geometry.getAttribute('position'), n = mesh.geometry.getAttribute('normal');
    expect(view.group.children).toHaveLength(1);
    expect(pos.count / 3).toBeLessThan(1900);
    let tops = 0, worst = 0;
    for (let i = 0; i < pos.count; i++) {
      const rise = pos.getY(i) - miamiGroundY(pos.getX(i), pos.getZ(i), field);
      if (n.getY(i) > 0.95) {
        tops++;
        worst = Math.max(worst, Math.abs(rise - LUMMUS_WALL_HEIGHT));
      }
    }
    expect(tops).toBeGreaterThan(400);
    for (const piece of lummusWallPieces()) {
      const b = piece.boxes!, centre = piece.lift!;
      const top = miamiGroundY(centre.x, centre.z, field) + b[1]! + b[4]!;
      const yaw = 2 * Math.atan2(b[7]!, b[9]!);
      for (const u of [-b[3]!, b[3]!]) for (const v of [-b[5]!, b[5]!]) {
        const x = b[0]! + u * Math.cos(yaw) + v * Math.sin(yaw);
        const z = b[2]! + v * Math.cos(yaw) - u * Math.sin(yaw);
        worst = Math.max(worst, Math.abs(top - miamiGroundY(x, z, field) - LUMMUS_WALL_HEIGHT));
      }
    }
    expect(worst).toBeLessThan(0.05);
    view.update(p.x, p.z);
    expect(mesh.visible).toBe(true);
    expect(mesh.geometry.drawRange.count).toBeGreaterThan(0);
    if (tier === 'low') expect(mesh.geometry.drawRange.count).toBeLessThan(pos.count);
    view.update(p.x + 500, p.z);
    expect(mesh.visible).toBe(false);
    let releases = 0;
    for (const item of [mesh.geometry, mesh.material, mesh.material.map!]) item.addEventListener('dispose', () => releases++);
    view.dispose();
    expect(view.group.children).toHaveLength(0);
    expect(releases).toBe(3);
  });
});

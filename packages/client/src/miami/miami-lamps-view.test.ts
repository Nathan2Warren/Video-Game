import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { MIAMI_LANDS, groundFieldOf, miamiToWorld } from '@game/shared';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, lampRecordsOf } from '@game/shared/miami-tables';
import { MiamiLampsView, lampGeometry, lampTriangles } from './miami-lamps-view';

const repo = resolve(import.meta.dirname, '../../../..');
const rows = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-lights.json'), 'utf8')) as { lamps: number[][] }).lamps;
const records = lampRecordsOf(
  rows.map((r) => {
    const w = miamiToWorld(r[0]!, r[1]!);
    return { x: w.x, z: w.z, yaw: r[2]!, type: MIAMI_LAMP_TYPES[r[3]!]!, tint: MIAMI_LAMP_TINTS[r[4]!]!, span: r[5]!, mapped: r[6] === 1 };
  }),
);
const field = groundFieldOf(MIAMI_LANDS);

/** Triangles drawn by the posts now (each type mesh's instances times its triangles). */
function postTriangles(view: MiamiLampsView): number {
  let t = 0;
  for (const m of view.group.children) {
    if (!(m instanceof THREE.InstancedMesh) || !m.visible || !m.name.startsWith('miami-lamps-')) continue;
    t += m.count * lampTriangles(m.name.slice('miami-lamps-'.length) as never);
  }
  return t;
}

describe("real Miami's street lights view (#1440)", () => {
  // Ocean Drive at 8th Street, and Washington Avenue at Española Way, where five or six lamp types meet.
  const spots = [miamiToWorld(80, -335), miamiToWorld(-108, -1357)];

  it('draws within the Low budget (6 draws, 40k post triangles) and the Medium one (8 draws), by day and night', () => {
    for (const [near, maxDraws] of [[150, 6], [300, 8]] as const) {
      const view = new MiamiLampsView(records, field, { near });
      for (const at of spots) {
        for (const night of [0, 1]) {
          view.setNight(night);
          view.update(at.x, at.z);
          expect(view.counts.near).toBeGreaterThan(20);
          expect(view.counts.draws).toBeLessThanOrEqual(maxDraws);
          if (near === 150) expect(postTriangles(view)).toBeLessThan(40_000);
          // Pools and far heads only at night.
          if (night === 0) expect(view.counts.draws).toBeLessThanOrEqual(maxDraws - 2);
          else expect(view.counts.far).toBeGreaterThan(500);
        }
      }
      for (const m of view.group.children as THREE.Mesh[]) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
      view.dispose();
      expect(view.group.parent).toBeNull();
    }
  });

  it('draws nothing near far from every lamp, and adds no real lights', () => {
    const view = new MiamiLampsView(records, field, { near: 150 });
    view.setNight(1);
    view.update(0, 0);
    expect(view.counts.near).toBe(0);
    let lights = 0;
    view.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights++;
    });
    expect(lights).toBe(0);
    view.dispose();
  });

  // The owner's report of 2026-12-13: the cobra and mast heads hung in the air half a metre off the ends of their arms (the
  // arm sloped down, the head was placed as if it rose), and the globe was a 20-sided ball.
  it("builds every lamp as one piece: no head floats off its arm, no lens off its head", () => {
    const CELL = 0.08;
    for (const type of MIAMI_LAMP_TYPES) {
      const g = lampGeometry(type);
      const pos = g.attributes.position!;
      // The cells its surface passes through (each triangle sampled finer than a cell).
      const cells = new Set<string>();
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      const c = new THREE.Vector3();
      for (let i = 0; i < pos.count; i += 3) {
        a.fromBufferAttribute(pos, i);
        b.fromBufferAttribute(pos, i + 1);
        c.fromBufferAttribute(pos, i + 2);
        const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL / 2)));
        for (let u = 0; u <= n; u++) {
          for (let v = 0; v <= n - u; v++) {
            const w = n - u - v;
            const x = (a.x * u + b.x * v + c.x * w) / n;
            const y = (a.y * u + b.y * v + c.y * w) / n;
            const z = (a.z * u + b.z * v + c.z * w) / n;
            cells.add(`${Math.floor(x / CELL)},${Math.floor(y / CELL)},${Math.floor(z / CELL)}`);
          }
        }
      }
      g.dispose();
      // Flood from one cell through touching cells: all of the lamp must be reached.
      const first = cells.values().next().value as string;
      const seen = new Set([first]);
      const queue = [first];
      while (queue.length) {
        const [x, y, z] = queue.pop()!.split(',').map(Number) as [number, number, number];
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dz = -1; dz <= 1; dz++) {
              const k = `${x + dx},${y + dy},${z + dz}`;
              if (cells.has(k) && !seen.has(k)) {
                seen.add(k);
                queue.push(k);
              }
            }
          }
        }
      }
      expect(seen.size, `${type} is in ${seen.size === cells.size ? 'one piece' : 'pieces'}`).toBe(cells.size);
    }
  });

  it('gives the globe lamp a round globe', () => {
    // A sphere of at least a dozen sides, not an icosahedron's twenty flat faces.
    expect(lampTriangles('ped-pole')).toBeGreaterThan(200);
    expect(lampTriangles('ped-pole')).toBeLessThan(400);
    for (const type of ['cobra', 'highway', 'mast-twin'] as const) expect(lampTriangles(type)).toBeLessThan(260);
  });
});

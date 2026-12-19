import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiGroundY, miamiToWorld } from '@game/shared';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, lampRecordsOf } from '@game/shared/miami-tables';
import { BEACH_PROP } from '@game/shared/miami-furniture-physics';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { MiamiLampsView, lampGeometry, lampTriangles } from './miami-lamps-view';

const repo = resolve(import.meta.dirname, '../../../..');
const rows = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-lights.json'), 'utf8')) as { lamps: number[][] }).lamps;
const records = lampRecordsOf(
  rows.map((r) => {
    const w = miamiToWorld(r[0]!, r[1]!);
    return { x: w.x, z: w.z, yaw: r[2]!, type: MIAMI_LAMP_TYPES[r[3]!]!, tint: MIAMI_LAMP_TINTS[r[4]!]!, span: r[5]!, mapped: r[6] === 1 };
  }),
);
const field = shippedGround(join(repo, 'assets/miami/ground'));
const tenth = miamiToWorld(132.01, -659.8);

/** Include the indexed pools and far heads in the same budget as the posts. */
function visibleTriangles(view: MiamiLampsView): number {
  let t = 0;
  for (const m of view.group.children) {
    if (!(m instanceof THREE.InstancedMesh) || !m.visible) continue;
    t += m.count * (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
  }
  return t;
}

describe("real Miami's street lights view (#1440)", () => {
  // Ocean Drive at 8th and 10th, and Washington Avenue at Española Way, where five or six lamp types meet.
  const spots = [miamiToWorld(80, -335), tenth, miamiToWorld(-108, -1357)];

  it('reuses lamp, light pool and distant head buffers until the camera moves', () => {
    const view = new MiamiLampsView(records, field, { near: 150 });
    view.setNight(1);
    view.update(tenth.x, tenth.z);
    const matrices = view.group.children.filter((m) => m instanceof THREE.InstancedMesh).map((m) => m.instanceMatrix);
    expect(matrices.length).toBeGreaterThan(2);
    const versions = matrices.map((a) => a.version);
    for (const a of matrices) expect(a.usage).not.toBe(THREE.DynamicDrawUsage);
    view.update(tenth.x, tenth.z);
    expect(matrices.map((a) => a.version)).toEqual(versions);
    view.update(tenth.x + 100, tenth.z);
    matrices.forEach((a, i) => expect(a.version).toBeGreaterThan(versions[i]!));
    view.dispose();
  });

  it('animates a fallen park light without moving the camera and removes both near and far light', () => {
    const r = lampRecordsOf([{ ...tenth, type: 'park-lantern', yaw: 0, span: 0, tint: 'warm', mapped: false }]);
    const view = new MiamiLampsView(r, field, { near: 150 });
    const mesh = view.group.getObjectByName('miami-lamps-park-lantern') as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4();
    const y = miamiGroundY(tenth.x, tenth.z, field);
    const pose = { ...tenth, y, qx: 0, qy: 0, qz: 0, qw: 1, settled: false };
    const street = { poses: new Map([[BEACH_PROP.lamp, pose]]), revision: 1 };
    view.setNight(1);
    view.update(tenth.x, tenth.z);
    expect(view.counts.pools).toBe(1);
    const standing = mesh.instanceMatrix.version;
    view.update(tenth.x, tenth.z, street);
    expect(mesh.instanceMatrix.version).toBeGreaterThan(standing);
    expect(view.counts.pools).toBe(0);
    pose.qx = pose.qw = Math.SQRT1_2;
    pose.settled = true;
    view.update(tenth.x, tenth.z, street);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[5]).toBeCloseTo(0);
    expect(matrix.elements[13]).toBeCloseTo(y);
    view.update(tenth.x + 200, tenth.z, street);
    expect(view.counts.far).toBe(0);
    street.poses.clear();
    street.revision++;
    view.update(tenth.x + 200, tenth.z, street);
    expect(view.counts.far).toBe(1);
    view.update(tenth.x, tenth.z, street);
    mesh.getMatrixAt(0, matrix);
    expect(matrix.elements[5]).toBe(1);
    expect(view.counts.pools).toBe(1);
    view.dispose();
  });

  it('draws within the Low budget (6 draws, 40k triangles) and the Medium one (8 draws), by day and night', () => {
    for (const [near, maxDraws] of [[150, 6], [300, 8]] as const) {
      const view = new MiamiLampsView(records, field, { near });
      for (const at of spots) {
        for (const night of [0, 1]) {
          view.setNight(night);
          view.update(at.x, at.z);
          expect(view.counts.near).toBeGreaterThan(20);
          expect(view.counts.draws).toBeLessThanOrEqual(maxDraws);
          if (near === 150) expect(visibleTriangles(view)).toBeLessThan(40_000);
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

  it('drapes one night pool batch over the sloping pavement at Ocean Drive and 10th', () => {
    const view = new MiamiLampsView(records, field, { near: 150 });
    view.update(tenth.x, tenth.z);
    const batches = view.group.children.filter((m): m is THREE.InstancedMesh => m instanceof THREE.InstancedMesh && m.name === 'miami-lamp-pools');
    expect(batches).toHaveLength(1);
    const pools = batches[0]!;
    expect(pools.visible).toBe(false);
    view.setNight(1);
    expect(pools.visible).toBe(true);
    expect((pools.material as THREE.MeshBasicNodeMaterial).positionNode).toBeTruthy();

    // Find the separator lantern by its bulb, slightly offset from the foot of the post.
    const matrix = new THREE.Matrix4();
    let row = 0;
    for (; row < pools.count; row++) {
      pools.getMatrixAt(row, matrix);
      if (Math.hypot(matrix.elements[12] - tenth.x, matrix.elements[14] - tenth.z) < 0.5) break;
    }
    expect(row).toBeLessThan(pools.count);
    const pos = pools.geometry.getAttribute('position');
    const index = pools.geometry.index!;
    const { width, data } = view['poolHeights'].image;
    expect(width).toBe(pos.count);
    expect(index.count).toBe(4 * 4 * 6);
    const clearance = (p: THREE.Vector3) => p.y - miamiGroundY(p.x, p.z, field);
    const vertices = Array.from({ length: pos.count }, (_, i) => {
      const p = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(matrix);
      p.y += data![row * width + i]!;
      expect(clearance(p)).toBeCloseTo(0.13, 4);
      return p;
    });
    // A flat pool cut diagonally into the cycle lane. Check the surface between samples
    // too, including the shared diagonals. The highest road paint sits 0.068 m above ground.
    for (let i = 0; i < index.count; i += 3) {
      const a = vertices[index.getX(i)]!, b = vertices[index.getX(i + 1)]!, c = vertices[index.getX(i + 2)]!;
      const centre = a.clone().add(b).add(c).divideScalar(3);
      for (const p of [centre, a.clone().lerp(b, 0.5), b.clone().lerp(c, 0.5), c.clone().lerp(a, 0.5)]) {
        expect(clearance(p)).toBeGreaterThan(0.068);
      }
    }
    view.setNight(0);
    expect(pools.visible).toBe(false);
    view.dispose();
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

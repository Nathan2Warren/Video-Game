import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { miamiBaseY, miamiToWorld } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { blockoutTiles, decodeBlockout } from '@game/shared/miami-blockout-code';
import { blockoutTileMesh } from '@game/shared/miami-blockout-physics';
import { dupontView } from './dupont-view';
import type { MassingSink } from './freedom-tower';

const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const b = data.ids.indexOf('dt-w467891295');
const base = miamiBaseY(data, b, null);

function build() {
  const out: MassingSink = { idx: [], pos: [], nrm: [], col: [] };
  const glass = dupontView(out, data, b, base, float(1), null);
  expect(glass).toHaveLength(1);
  return { out, detail: glass[0]! };
}

it('matches the four roof parts and the street walls to duPont’s blockout collider', () => {
  const { out, detail } = build();
  const key = [...blockoutTiles(data)].find(([, buildings]) => buildings.includes(b))![0];
  const physics = blockoutTileMesh(data, key, [b], undefined, null);
  const material = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const drawn = new THREE.Mesh(new THREE.BufferGeometry(), material);
  drawn.geometry.setAttribute('position', new THREE.Float32BufferAttribute(out.pos, 3));
  drawn.geometry.setIndex(out.idx);
  const solid = new THREE.Mesh(new THREE.BufferGeometry(), material);
  solid.geometry.setAttribute('position', new THREE.BufferAttribute(physics.vertices, 3));
  solid.geometry.setIndex(new THREE.BufferAttribute(physics.indices, 1));
  solid.geometry.translate(physics.x, 0, physics.z);
  for (const [x, z, height] of [[-5910, 45, 75.52], [-5892, 64, 78.58], [-5876, 49, 80.65], [-5869, 49, 78.63]] as const) {
    const p = miamiToWorld(x, z);
    const ray = new THREE.Raycaster(new THREE.Vector3(p.x, base + 90, p.z), new THREE.Vector3(0, -1, 0));
    const deck = (mesh: THREE.Mesh) => ray.intersectObject(mesh, false)[0]!.point.y;
    expect(deck(drawn)).toBeCloseTo(deck(solid), 2);
    expect(Math.abs(deck(drawn) - base - height)).toBeLessThan(0.5);
  }
  for (const [x, z, dx, dz] of [[-5850, 49.6, -1, 0], [-5887, 83, 0, -1], [-5922, 47, 1, 0], [-5889, 17, 0, 1]] as const) {
    const p = miamiToWorld(x, z);
    const ray = new THREE.Raycaster(new THREE.Vector3(p.x, base + 1.6, p.z), new THREE.Vector3(dx, 0, dz));
    const wall = (mesh: THREE.Mesh) => ray.intersectObject(mesh, false)[0]!.distance;
    expect(Math.abs(wall(drawn) - wall(solid))).toBeLessThan(0.5);
  }
  solid.geometry.dispose();
  drawn.geometry.dispose();
  material.dispose();
  detail.geometry.dispose();
  detail.material.dispose();
});

it('keeps stone and one emissive window batch under 10k triangles, with thirteen warm hall windows', () => {
  const { out, detail } = build();
  const g = detail.geometry;
  expect((out.idx.length + g.index!.count) / 3).toBeLessThan(10000);
  expect(out.pos.length).toBe(out.nrm.length);
  expect(out.pos.length).toBe(out.col.length);
  expect(out.pos.every(Number.isFinite)).toBe(true);
  const p = new THREE.Vector3(), q = new THREE.Vector3(), r = new THREE.Vector3(), normal = new THREE.Vector3();
  let worst = 1;
  for (let i = 0; i < out.idx.length; i += 3) {
    const offset = out.idx[i]! * 3;
    p.fromArray(out.pos, offset);
    q.fromArray(out.pos, out.idx[i + 1]! * 3);
    r.fromArray(out.pos, out.idx[i + 2]! * 3);
    worst = Math.min(worst, q.sub(p).cross(r.sub(p)).normalize().dot(normal.fromArray(out.nrm, offset)));
  }
  expect(worst).toBeGreaterThan(0.99);
  const glow = g.getAttribute('afterDark'), pos = g.getAttribute('position');
  let halls = 0, grilles = 0;
  for (let i = 0; i < pos.count; i += 4) {
    const height = pos.getY(i + 2) - pos.getY(i);
    if (height > 8) {
      halls++;
      expect(glow.getX(i)).toBeGreaterThan(glow.getY(i));
      expect(glow.getY(i)).toBeGreaterThan(glow.getZ(i));
      expect(glow.getZ(i)).toBeGreaterThan(0);
    }
    if (pos.getY(i) < base + 0.1 && height > 3.7 && glow.getX(i) > 0) grilles++;
  }
  expect(halls).toBe(13);
  expect(grilles).toBe(2);
  const mat = detail.material as THREE.MeshStandardNodeMaterial;
  expect(mat.emissiveNode).toBeTruthy();
  let freed = false;
  mat.map!.addEventListener('dispose', () => { freed = true; });
  mat.dispose();
  expect(freed).toBe(true);
  g.dispose();
});

import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { BARRICADE_HP, BARRICADE_LIMIT } from '@game/shared';
import { BarricadeView } from './barricade-view';

it('batches all panels into one mesh, tracks their aim and damage and hides the last one on reset', () => {
  const view = new BarricadeView();
  const panel = { id: 1, x: 3, y: 1, z: 10, yaw: Math.PI / 2, hp: BARRICADE_HP };
  view.update([]);
  expect(view.group.children).toHaveLength(0);
  view.update([panel]);
  const mesh = view.group.children[0] as THREE.InstancedMesh;
  const single = mesh.count;
  const pose = new THREE.Matrix4();
  const meter = () => {
    mesh.getMatrixAt(mesh.count - 1, pose);
    return new THREE.Vector3().setFromMatrixColumn(pose, 0);
  };
  const full = meter();
  expect(full.x).toBeCloseTo(0);
  expect(full.z).toBeLessThan(0);
  view.update([{ ...panel, hp: BARRICADE_HP / 2 }]);
  expect(meter().length()).toBeCloseTo(full.length() / 2);
  view.update(Array.from({ length: BARRICADE_LIMIT }, (_, i) => ({ ...panel, id: i + 1, x: i * 10 })));
  expect(view.group.children).toHaveLength(1);
  expect(mesh.count).toBe(single * BARRICADE_LIMIT);
  expect(mesh.boundingSphere!.radius).toBeGreaterThan(50);
  view.update([]);
  expect(view.group.visible).toBe(false);
  view.update([panel]);
  expect(mesh.count).toBe(single);
  expect(view.group.visible).toBe(true);
});

it('opens a new gap at each damage stage, shows the gauge and warnings on either side, and restores a repair', () => {
  const view = new BarricadeView();
  const panel = { id: 1, x: 0, y: 0, z: 0, yaw: 0, hp: BARRICADE_HP };
  view.update([panel]);
  const mesh = view.group.children[0] as THREE.InstancedMesh;
  // Probe the actual surface facing a player. A fill behind the backing would be invisible.
  const surface = (side: number, x: number, y: number) => {
    const ray = new THREE.Raycaster(new THREE.Vector3(side * x, y, side * 2), new THREE.Vector3(0, 0, -side));
    const id = ray.intersectObject(mesh)[0]?.instanceId;
    if (id === undefined) return;
    const color = new THREE.Color();
    mesh.getColorAt(id, color);
    return color.getHex();
  };
  // Sample each broken slat between the braces, clear of the splintered ends.
  const slats = [[0, 0.265], [0.025, 0.481], [-0.145, 0.697], [0, 0.913]] as const;
  const gaps = () => slats.filter(([x, y]) => surface(1, x, y) === undefined).length;
  for (const [hp, broken] of [[300, 0], [285, 1], [225, 2], [150, 3], [75, 4]] as const) {
    view.update([{ ...panel, hp }]);
    expect(gaps()).toBe(broken);
  }
  for (const side of [-1, 1]) {
    expect(surface(side, -0.9, 1.32)).toBe(0xff4526);
    expect(surface(side, -0.3, 1.32)).toBe(0x11181c);
    expect(surface(side, 1.31, 1.39)).toBe(0xfff8dd);
  }
  const critical = mesh.count;
  view.update(Array.from({ length: BARRICADE_LIMIT }, (_, i) => ({ ...panel, id: i + 1, hp: 1, x: i * 5 })));
  expect(mesh.count).toBe(critical * BARRICADE_LIMIT);
  expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
  view.update([panel]);
  expect(gaps()).toBe(0);
  expect(surface(1, 0.9, 1.32)).toBe(0xa6ed6b);
  expect(surface(1, 1.31, 1.39)).toBe(0xe39b2d);
});

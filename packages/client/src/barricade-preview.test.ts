import { beforeAll, expect, it, onTestFinished, vi } from 'vitest';
import type { BoxGeometry, InstancedMesh, MeshBasicMaterial } from 'three/webgpu';
import {
  BARRICADE_COST, BARRICADE_DISTANCE, BARRICADE_LIMIT, CITY, Simulation, ZOMBIE_ZONE,
  barricadeSite, createVehicle, initPhysics, type FieldGear,
} from '@game/shared';
import { BarricadePreview } from './barricade-preview';

beforeAll(() => initPhysics());

function setup() {
  const sim = new Simulation(CITY);
  const preview = new BarricadePreview();
  const p = { x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z, vehicle: 0, vx: 0, vz: 0, yaw: Math.PI };
  onTestFinished(() => {
    preview.dispose();
    sim.dispose();
  });
  return { sim, p, preview };
}

it('follows the camera independently of the body, reuses the ghost and releases both batches', () => {
  const { sim, preview, p } = setup();
  const panels = sim.physics.barricades;
  const { group } = preview;
  const ray = vi.spyOn(sim.physics, 'raycast');
  preview.update(sim, undefined, 0, panels, 100);
  expect(ray).not.toHaveBeenCalled();
  expect(group.children).toHaveLength(0);
  expect(preview.update(sim, p, 0, panels, 100)).toBe(true);
  expect(group.position.z).toBe(p.z - BARRICADE_DISTANCE);
  expect(group.children).toHaveLength(2);
  const wall = group.children[0] as InstancedMesh<BoxGeometry, MeshBasicMaterial>;
  const tint = wall.material.color.getHex();
  const dispose = vi.spyOn(wall.geometry, 'dispose');
  const now = vi.spyOn(performance, 'now').mockReturnValue(100);
  try {
    preview.update(sim, p, 0, panels, 100);
    ray.mockClear();
    preview.update(sim, p, 0, panels, 100);
    expect(ray).not.toHaveBeenCalled();
    expect(preview.update(sim, p, -Math.PI / 2, panels, 100)).toBe(true);
    expect(group.position.x).toBe(p.x + BARRICADE_DISTANCE);
    expect(group.rotation.y).toBe(Math.fround(-Math.PI / 2));
    expect(ray).toHaveBeenCalled();
    expect(preview.update(sim, p, -Math.PI / 2, panels, BARRICADE_COST - 1)).toBe(false);
    expect(wall.material.color.getHex()).not.toBe(tint);
    preview.reset();
    expect(group.visible).toBe(false);
    expect(preview.update(sim, p, 0, panels, 100)).toBe(true);
    expect(group.children[0]).toBe(wall);
    expect(wall.material.color.getHex()).toBe(tint);
    preview.dispose();
    expect(group.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
  } finally {
    now.mockRestore();
  }
});

it('rejects a blocked, occupied or unaffordable footprint and clears again as gear is packed', () => {
  const { sim, preview, p } = setup();
  const site = barricadeSite(p, 0, 1);
  const gear: FieldGear = { ...site, kind: 'turret', owner: 1, panel: 0, packed: false, remaining: 20 };
  expect(preview.update(sim, p, 0, [], BARRICADE_COST)).toBe(true);
  expect(preview.update(sim, p, 0, [], BARRICADE_COST, [gear])).toBe(false);
  expect(preview.update(sim, p, 0, [], BARRICADE_COST, [{ ...gear, packed: true }])).toBe(true);
  expect(preview.update(sim, p, 0, [site], 100)).toBe(false);
  expect(preview.update(sim, p, 0, Array.from({ length: BARRICADE_LIMIT }, (_, id) => ({ ...site, id, x: id - 200 })), 100)).toBe(false);
  expect(preview.update(sim, { ...p, airborne: true }, 0, [], 100)).toBe(false);
  expect(preview.update(sim, { ...p, y: 6 }, 0, [], 100)).toBe(false);
  sim.setVehicle(createVehicle(1567, site.x, site.z, 0));
  expect(preview.update(sim, p, 0, [], 100)).toBe(false);
});

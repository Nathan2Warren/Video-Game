import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, miamiGroundY, miamiToWorld, withMiamiGround } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MiamiBlockoutView } from './miami-blockout-view';
import { crossingBoxes } from '@game/shared/miami-crossings-code';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { stationAt, stationsOf } from './crossings-geometry';
import { laneLines } from './crossings-dress';
import { CrossingsView } from './crossings-view';
import { provideCoast, provideCoastZone } from './coast';

const pair = provideCoast().filter((m) => m.crossing.id === 'south-miami-ave-bridge');
const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));

it.each([false, true])('matches the prediction zone at the painted wedge, raised island and both fenders, fine=%s (#1228)', (fine) => {
  const kit = new THREE.MeshStandardNodeMaterial();
  const view = new CrossingsView(pair, withMiamiGround(CITY_WITH_BASE, field).lands, { asphalt: kit, concrete: kit, grass: kit, seawall: kit }, fine).buildAll();
  const street = new MiamiBlockoutView(decodeBlockout(MIAMI_BLOCKOUT_DATA), {
    asphalt: kit, paving: kit, grass: kit, sand: kit, massing: kit,
  }, field);
  try {
    const meshes = (name: string) => view.group.children.filter((o) => o.name.startsWith('miami-crossings-' + name + '-'));
    const down = (x: number, z: number, name: string) => {
      const p = miamiToWorld(x, z);
      const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 10, p.z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObjects(meshes(name), false)[0]?.point.y;
    };
    const before = down(-6175.02, 709, 'road')!;
    expect(before).toBeGreaterThan(3);
    expect(down(-6175.02, 709, 'paint')! - before).toBeCloseTo(0.06, 1);
    expect(down(-6174.6, 715, 'concrete')).toBeUndefined();
    expect(down(-6174.6, 715.6, 'concrete')! - down(-6174.6, 715.6, 'road')!).toBeCloseTo(0.2, 1);
    for (const x of [-6182, -6178, -6172]) {
      expect(down(x, 720, 'concrete')).toBeUndefined();
      expect(down(x, 720, 'road')).toBeGreaterThan(3);
    }
    // Follow the painted outer edge across the end of the west ramp.
    // The bank's paving sits 5 cm over the same terrain the wheels use.
    for (const [x, z] of [[-6190.06, 734.5], [-6190.185, 734.75]] as const) {
      const p = miamiToWorld(x, z);
      const y = Math.max(down(x, z, 'road') ?? -Infinity, miamiGroundY(p.x, p.z, field) + 0.05);
      const lift = down(x, z, 'paint')! - y;
      expect(lift).toBeGreaterThan(0);
      expect(lift).toBeLessThan(0.07);
    }
    // At the curb return the near sidewalk used to hide 11 cm of a
    // 15 cm stripe. Sample across its width on the actual near meshes.
    const corner = miamiToWorld(-6189.0616, 732.81);
    const near = () => street.group.children.filter((o) => o.name === 'miami-paths' &&
      o instanceof THREE.Mesh && o.geometry.hasAttribute('color'));
    for (let i = 0; i < 120 && !near().length; i++) street.update(corner.x, corner.z, Infinity, 320);
    expect(near()).toHaveLength(1);
    const paving = [...near(), ...street.group.children.filter((o) => o.name === 'miami-streets')];
    for (let cm = -7; cm <= 7; cm++) {
      const ray = new THREE.Raycaster(new THREE.Vector3(corner.x + cm / 100, 8, corner.z), new THREE.Vector3(0, -1, 0));
      const paint = ray.intersectObjects(meshes('paint'), false)[0]!.point.y;
      const ground = ray.intersectObjects([...meshes('road'), ...paving], false)[0]!.point.y;
      expect(paint - ground).toBeGreaterThan(0);
      expect(paint - ground).toBeLessThan(0.07);
    }
    const boxes = pair.flatMap(crossingBoxes).filter((b) => b.kind === 'fender');
    expect(boxes).toHaveLength(26);
    for (const m of pair) {
      expect(provideCoastZone().viaducts).toContain(m.viaduct);
      const s = Math.floor(m.viaduct.passage!.centre / 12) * 12 + 1.5;
      const p = stationAt(stationsOf(m, 0.05), s);
      const { dashed, edges } = laneLines(m, s);
      expect(dashed).toHaveLength(2);
      // Both edges and both centre stripes stand above the steel plate.
      for (const u of [...edges, ...dashed]) {
        const origin = new THREE.Vector3(p.x + p.rx * u, p.h + 1, p.z + p.rz * u);
        const ray = new THREE.Raycaster(origin, new THREE.Vector3(0, -1, 0));
        expect(ray.intersectObjects(meshes('paint'), false)[0]?.distance).toBeCloseTo(0.975, 2);
      }
    }
    for (const b of boxes) {
      const normal = new THREE.Vector3(-Math.sin(b.yaw), 0, Math.cos(b.yaw));
      const centre = new THREE.Vector3(b.x, b.y + b.sy / 2 - 0.35, b.z);
      const ray = new THREE.Raycaster(centre.addScaledVector(normal, -1), normal, 0, 1);
      expect(ray.intersectObjects(meshes('wet'), false)[0]?.distance).toBeCloseTo(1 - b.sz / 2, 2);
    }
    const lenses = view.group.getObjectByName('miami-crossings-lamp-lenses')!;
    expect(lenses.visible).toBe(false);
    view.setNight(1);
    expect(lenses.visible).toBe(true);
    expect(view.group.children.some((o) => o instanceof THREE.Light)).toBe(false);
  } finally {
    street.dispose();
    view.dispose();
    kit.dispose();
  }
});

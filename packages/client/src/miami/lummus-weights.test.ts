import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { gymPoint, WEIGHT_STATIONS } from '@game/shared/miami-lummus-gym';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { PROFILES } from '../quality';
import { LummusWeights, WEIGHT_MODEL } from './lummus-weights';

const assets = resolve(import.meta.dirname, '../../../../assets');
const field = shippedGround(resolve(assets, 'miami/ground'));
const bytes = readFileSync(resolve(assets, 'models', WEIGHT_MODEL + '.glb'));
const load = () => new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, '');

describe('Muscle Beach strength equipment', () => {
  it.each(['low', 'medium'] as const)('streams one grounded, disposable kit on %s', async tier => {
    const gltf = await load();
    const model = vi.fn(async () => gltf);
    const keep = vi.spyOn((gltf.scene.getObjectByName('rack') as THREE.Mesh).geometry, 'dispose');
    let pending = true;
    const view = new LummusWeights({ has: () => true, gltf: model }, { ...field, pending: () => pending }, PROFILES[tier]);
    const p = gymPoint(-12.85, -8.25);
    view.update(0, 0);
    expect(model).not.toHaveBeenCalled();
    view.update(p.x, p.z);
    await Promise.resolve();
    expect(model).toHaveBeenCalledWith(WEIGHT_MODEL, tier === 'low' ? 1 : 0);
    for (let i = 0; i < 32; i++) view.update(p.x, p.z);
    expect(view.group.children).toHaveLength(0);
    pending = false;
    view.update(p.x, p.z);
    expect(view.group.children).toHaveLength(0);
    for (let i = 0; i < 32; i++) view.update(p.x, p.z);
    expect(model).toHaveBeenCalledTimes(1);
    expect(view.group.visible).toBe(true);
    const m = view.group.getObjectByName('lummus-weights') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    expect(m.castShadow).toBe(PROFILES[tier].propShadows);
    expect(m.geometry.index!.count / 3).toBeLessThan(82_000);
    expect(m.geometry.groups).toHaveLength(0);
    expect(m.geometry.boundingSphere!.radius).toBeLessThan(16);
    const center = gymPoint(0, 0);
    expect(view.group.position.x).toBeCloseTo(center.x, 4);
    view.group.updateMatrixWorld(true);
    function top(u: number, v: number): number {
      const p = gymPoint(u, v);
      const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 8, p.z), new THREE.Vector3(0, -1, 0));
      return ray.intersectObject(m, false)[0]!.point.y;
    }
    expect(top(-5.75, -16)).toBeGreaterThan(3.4);
    expect(top(-8.15, -11.53)).toBeCloseTo(1.86, 1);
    const shade = view.group.getObjectByName('lummus-weights-contact') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicNodeMaterial>;
    const map = vi.spyOn(shade.material.map!, 'dispose');
    const dispose = vi.spyOn(m.geometry, 'dispose');
    const material = vi.spyOn(m.material, 'dispose');
    view.update(0, 0);
    expect(view.group.visible).toBe(false);
    view.dispose();
    expect(dispose).toHaveBeenCalledOnce();
    expect(material).toHaveBeenCalledOnce();
    expect(map).toHaveBeenCalledOnce();
    expect(keep).not.toHaveBeenCalled();
    expect(view.group.children).toHaveLength(0);
  });

  it('isolates an incomplete equipment file from the rest of the park', async () => {
    const gltf = await load();
    gltf.scene.getObjectByName('rack')!.removeFromParent();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = new LummusWeights({ has: () => true, gltf: async () => gltf }, field, PROFILES.low);
    const { x, z } = gymPoint(0, 0);
    try {
      view.update(x, z);
      await Promise.resolve();
      for (let frame = 0; frame < 32; frame++) view.update(x, z);
      expect(warn).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledWith('Muscle Beach weights failed to assemble', new Error('Missing Muscle Beach part rack'));
      expect(view.group.children).toHaveLength(0);
    } finally {
      warn.mockRestore();
      view.dispose();
    }
  });

  it('retains squat height and lowers both the bar and the hooks for the press', async () => {
    const { scene } = await load();
    const barHeight = (name: string) => {
      const pos = (scene.getObjectByName(name) as THREE.Mesh).geometry.getAttribute('position');
      const bar: number[] = [];
      for (let i = 0; i < pos.count; i++) {
        if (Math.abs(pos.getX(i)) > 0.94) bar.push(pos.getY(i));
      }
      return (Math.min(...bar) + Math.max(...bar)) / 2;
    };
    expect(barHeight('rack')).toBeCloseTo(1.44, 2);
    expect(barHeight('press')).toBeCloseTo(1.05, 2);
    const presses = WEIGHT_STATIONS.filter(([part]) => part === 'press');
    expect(presses).toHaveLength(2);
    for (const [, u, v] of presses) {
      expect(WEIGHT_STATIONS.some(([part, x, z]) => part === 'bench' && x === u && Math.abs(z - v - 0.82) < 0.001)).toBe(true);
    }
    const stack = (scene.getObjectByName('plates') as THREE.Mesh).geometry;
    stack.computeBoundingBox();
    expect(stack.boundingBox!.min.y).toBeCloseTo(0, 3);
    expect(stack.boundingBox!.max.y).toBeLessThan(0.35);
  });
});

import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { BEACH_UMBRELLA, LOUNGER, miamiGroundY, miamiToWorld } from '@game/shared';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';
import { decodeBlockout, prismRings } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { LUMMUS_DRESSING } from '@game/shared/miami-lummus';
import { PROFILES } from '../quality';
import * as beach from '../beach-view';
import { lummusMassing } from './lummus-massing';
import { LummusView } from './lummus-view';
import { MiamiBlockoutView } from './miami-blockout-view';

// Other Miami suites can load the view before this file in a shared worker. Stub the live export
// for each test so the node renderer never tries to create a DOM canvas.
beforeEach(() => {
  // The restroom atlas also branches on document. A DOM stub from another suite may lack a canvas.
  vi.stubGlobal('document', undefined);
  vi.spyOn(beach, 'grassTexture').mockReturnValue(new THREE.CanvasTexture());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Lummus Park facilities (#1446)', () => {
  it.each(['low', 'medium'] as const)('keeps alternating canopy panels separate from the rental tint and attached to the pole (%s)', (tier) => {
    const park = new LummusView(null, PROFILES[tier]);
    const frame = park.group.getObjectByName('lummus-set-frames') as THREE.InstancedMesh;
    const fabric = park.group.getObjectByName('lummus-set-fabric') as THREE.InstancedMesh;
    expect(frame.instanceColor).toBeNull();
    expect(fabric.instanceColor).not.toBeNull();
    const panels = (mesh: THREE.InstancedMesh) => {
      const pos = mesh.geometry.getAttribute('position');
      const angles: number[] = [];
      let poleTop = 0;
      for (let i = 0; i < pos.count; i++) {
        const radius = Math.hypot(pos.getX(i), pos.getZ(i));
        if (radius > 0.01 && radius < 0.04) poleTop = Math.max(poleTop, pos.getY(i));
        if (radius < 0.001 && pos.getY(i) > 2) {
          angles.push(Math.atan2(pos.getZ(i + 1), pos.getX(i + 1)));
        }
      }
      return { angles, poleTop };
    };
    const fixed = panels(frame), tinted = panels(fabric);
    expect(fixed.poleTop).toBeCloseTo(BEACH_UMBRELLA.height, 4);
    expect(fixed.angles).toHaveLength(4);
    expect(tinted.angles).toHaveLength(4);
    const clockwise = [...fixed.angles, ...tinted.angles].sort((a, b) => a - b);
    for (let i = 1; i < clockwise.length; i++) {
      expect(clockwise[i]! - clockwise[i - 1]!).toBeCloseTo(Math.PI / 4, 4);
      expect(fixed.angles.includes(clockwise[i]!)).not.toBe(fixed.angles.includes(clockwise[i - 1]!));
    }
    park.dispose();
  });

  it('seats both chairs on the shipped beach slope without detaching the cushions', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const park = new LummusView(field, PROFILES.low);
    const frame = park.group.getObjectByName('lummus-set-frames') as THREE.InstancedMesh;
    const fabric = park.group.getObjectByName('lummus-set-fabric') as THREE.InstancedMesh;
    const matrix = new THREE.Matrix4(), cover = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const checked = new Set<string>();
    let highest = -Infinity, lowest = Infinity;
    const sets = LUMMUS_DRESSING.sets;
    for (let i = 0; i < sets.length; i += 4) {
      const at = miamiToWorld(sets[i]!, sets[i + 1]!);
      if (checked.has(at.x.toFixed(2) + ',' + at.z.toFixed(2))) continue;
      park.update(p.set(at.x, 2, at.z));
      expect(fabric.count).toBe(frame.count);
      for (let j = 0; j < frame.count; j++) {
        frame.getMatrixAt(j, matrix);
        fabric.getMatrixAt(j, cover);
        expect(matrix.equals(cover)).toBe(true);
        p.setFromMatrixPosition(matrix);
        checked.add(p.x.toFixed(2) + ',' + p.z.toFixed(2));
        // Front feet and rear wheels of the actual lounger frame, measured at their lowest points.
        for (const z of [-0.9, 0.9]) for (const side of [-1, 1]) {
          for (const [u, v] of [[LOUNGER.length / 2 - 0.1, LOUNGER.width / 2 - 0.03], [-LOUNGER.length / 2 + 0.12, LOUNGER.width / 2 + 0.005]] as const) {
            p.set(u, 0, z + v * side).applyMatrix4(matrix);
            const gap = p.y - miamiGroundY(p.x, p.z, field);
            highest = Math.max(highest, gap);
            lowest = Math.min(lowest, gap);
          }
        }
      }
    }
    expect(checked.size).toBe(sets.length / 4);
    expect(highest).toBeLessThan(0.015);
    expect(lowest).toBeGreaterThan(-0.04);
    park.dispose();
  });

  it('batches the play area on shipped ground and releases it when the park unloads', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const park = new LummusView(field, PROFILES.low);
    const slide = miamiToWorld(236, -980);
    park.update(new THREE.Vector3(slide.x, 2, slide.z));
    const mesh = park.group.getObjectByName('lummus-playground') as THREE.Mesh;
    expect(mesh.visible).toBe(true);
    expect(Array.isArray(mesh.material)).toBe(false);
    const g = mesh.geometry;
    expect(g.index).toBeNull();
    expect(g.getAttribute('position').count / 3).toBeLessThan(3200);
    g.computeBoundingBox();
    expect(g.boundingBox!.max.y).toBeCloseTo(miamiGroundY(slide.x, slide.z, field) + 4.35, 3);
    park.update(new THREE.Vector3());
    expect(mesh.visible).toBe(false);
    const disposed = vi.fn();
    g.addEventListener('dispose', disposed);
    park.dispose();
    expect(disposed).toHaveBeenCalledOnce();
  });

  it('follows each original solid through a cut, restore and tile unload, even with a stationary camera', () => {
    const root = new THREE.Group();
    const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const mat = new THREE.MeshBasicNodeMaterial();
    const mass = new MiamiBlockoutView(data, { asphalt: mat, paving: mat, sand: mat, grass: mat, massing: mat });
    const park = new LummusView(null, PROFILES.low);
    park.attachRestrooms(root);
    const camera = new THREE.Vector3();
    park.update(camera);
    lummusMassing.set(root, { data, view: mass });
    const facilities = [['sb-w255394301', 4.61], ['sb-w255402181', 3.48], ['sb-w255402110', 3.47]] as const;
    for (const [id, height] of facilities) {
      const b = data.ids.indexOf(id);
      expect(b).toBeGreaterThanOrEqual(0);
      const p = data.buildingPrism[b]!;
      // The shipped blockout quantises its surveyed heights to decimetres, then decodes into a Float32Array.
      expect(data.prismTop[p]).toBe(Math.fround(Math.round(height * 10) / 10));
      const ring = prismRings(data, p)[0]!;
      const [x, z] = ring[0]!;
      camera.set(x, 1.7, z);
      mass.update(x, z, Infinity, 160);
      park.update(camera);
      const mesh = park.group.getObjectByName('lummus-' + id) as THREE.Mesh;
      expect(mass.massingTriangles(b)).toBeGreaterThan(0);
      expect(mesh.visible).toBe(true);
      const g = mesh.geometry;
      g.computeBoundingBox();
      expect(g.boundingBox!.max.y).toBeLessThanOrEqual(height + 0.5);
      expect(g.getAttribute('position').count / 3).toBeLessThan(6000);
      const positions = g.getAttribute('position');
      let maxDistance = 0;
      const edges = ring.map(([a, b], i) => {
        const [c, d] = ring[(i + 1) % ring.length]!;
        return new THREE.Line3(new THREE.Vector3(a, 0, b), new THREE.Vector3(c, 0, d));
      });
      const v = new THREE.Vector3();
      const q = new THREE.Vector3();
      for (let i = 0; i < positions.count; i++) {
        v.set(positions.getX(i), 0, positions.getZ(i));
        maxDistance = Math.max(maxDistance, Math.min(...edges.map((e) => e.closestPointToPoint(v, true, q).distanceTo(v))));
      }
      expect(maxDistance).toBeLessThan(0.5);
      mass.setCut(b, true);
      park.update(camera);
      expect(mesh.visible).toBe(false);
      mass.setCut(b, false);
      park.update(camera);
      expect(mesh.visible).toBe(true);
      mass.update(0, 0, Infinity, 0);
      park.update(camera);
      expect(mesh.visible).toBe(false);
    }
    const dispose = vi.fn();
    const mesh = park.group.getObjectByName('lummus-sb-w255402110') as THREE.Mesh;
    mesh.geometry.addEventListener('dispose', dispose);
    park.dispose();
    expect(park.group.children).toHaveLength(0);
    expect(dispose).toHaveBeenCalledOnce();
    mass.dispose();
    mat.dispose();
  });

  it.each(['low', 'medium'] as const)('draws the facilities at the 15th Street junction and sand exit on shipped ground (%s)', (tier) => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const park = new LummusView(field, PROFILES[tier]);
    // Walkway w267785167 meets the promenade here. The shower is at the far end of w100348836.
    const junction = miamiToWorld(351.75, -1446.46);
    const exit = miamiToWorld(383.59, -1446.95);
    park.update(new THREE.Vector3(junction.x, 4, junction.z));
    const matrix = new THREE.Matrix4();
    const position = new THREE.Vector3();
    for (const [name, near, min] of [['racks', junction, 1], ['kiosks', junction, 1], ['bollards', junction, 2], ['showers', exit, 1]] as const) {
      const mesh = park.group.getObjectByName('lummus-' + name) as THREE.InstancedMesh;
      expect(mesh.visible, name).toBe(true);
      let count = 0;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, matrix);
        position.setFromMatrixPosition(matrix);
        const { x, y, z } = position;
        if (Math.hypot(x - near.x, z - near.z) >= 12) continue;
        expect(y, name).toBeCloseTo(miamiGroundY(x, z, field), 2);
        count++;
      }
      expect(count, name).toBeGreaterThanOrEqual(min);
    }
    park.dispose();
  });

  it('draws nearby racks and shelters as two batches and lays every paver face up', () => {
    const park = new LummusView(null, PROFILES.low);
    const at = miamiToWorld(LUMMUS_DRESSING.racks[0]!, LUMMUS_DRESSING.racks[1]!);
    park.update(new THREE.Vector3(at.x, 2, at.z));
    for (const kind of ['racks', 'kiosks']) {
      const m = park.group.getObjectByName('lummus-' + kind) as THREE.InstancedMesh;
      expect(m.isInstancedMesh).toBe(true);
      expect(m.count).toBeGreaterThan(0);
      expect(m.count).toBeLessThan(4);
      expect(m.geometry.getAttribute('position').count / 3).toBeLessThan(600);
    }
    const border = park.group.getObjectByName('lummus-pavers') as THREE.Mesh;
    const g = border.geometry;
    expect(g.index!.count).toBeGreaterThan(0);
    const pos = g.getAttribute('position');
    for (let i = 0; i < g.index!.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i));
      const b = new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i + 1));
      const c = new THREE.Vector3().fromBufferAttribute(pos, g.index!.getX(i + 2));
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThan(0);
    }
    park.update(new THREE.Vector3());
    expect(park.group.getObjectByName('lummus-kiosks')!.visible).toBe(false);
    park.dispose();
  });
});

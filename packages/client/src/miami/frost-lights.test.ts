import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiToWorld } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { FROST_COVER, FROST_LENS, FROST_SPHERE, FROST_TANK, MUSEUM_PARK_BUILDING, frostConePoint, frostPrisms } from '@game/shared/miami-museum-park';
import { frostAtlas } from './frost-atlas';
import { frost, FROST_PRISM_COUNT } from './frost';
import { MiamiBlockoutView } from './miami-blockout-view';
import type { MassingSink } from './massing-builder';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const base = 1.4;

describe('Frost Science drawing (#1475)', () => {
  it('uses flat colours when a headless document has no canvas context', () => {
    vi.stubGlobal('document', { createElement: () => ({}) });
    try {
      expect(frostAtlas()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws each walking surface and wing on its collider and keeps the round features to scale', () => {
    const out: MassingSink = { pos: [], nrm: [], col: [], idx: [] };
    const { g, m } = frost(out, base).mesh();
    const pos = g.getAttribute('position');
    expect(out.idx.length / 3 + g.index!.count / 3).toBeLessThan(20000);
    expect(out.pos.every(Number.isFinite)).toBe(true);
    expect(out.nrm).toHaveLength(out.pos.length);
    expect(out.col).toHaveLength(out.pos.length);
    for (const attr of Object.values(g.attributes)) expect(attr.count).toBe(pos.count);
    const vertex = (x: number, y: number, z: number) => [x, y, z].map(n => n.toFixed(2)).join('/');
    const seen = new Set<string>();
    for (let i = 0; i < out.pos.length; i += 3) seen.add(vertex(out.pos[i]!, out.pos[i + 1]!, out.pos[i + 2]!));
    const design = frostPrisms();
    expect(design.length).toBe(FROST_PRISM_COUNT);
    for (const p of design) {
      if (!['frost-step', 'frost-deep', 'frost-bow', 'frost-vista', 'frost-bridge'].includes(p.role)) continue;
      for (const [x, z] of p.ring) {
        const w = miamiToWorld(x, z);
        expect(seen.has(vertex(w.x, p.top + base, w.z)), p.role).toBe(true);
      }
    }
    const s = FROST_SPHERE, c = miamiToWorld(s.x, s.z);
    const glow = g.getAttribute('emission');
    let points = 0, foot = 0, crown = 0;
    for (let i = 0; i < pos.count; i++) {
      const dx = pos.getX(i) - c.x, dz = pos.getZ(i) - c.z;
      if (Math.hypot(dx, dz) > s.r + 0.01 || pos.getY(i) < base + 3.7) continue;
      const dy = pos.getY(i) - base - s.y;
      expect(Math.hypot(dx, dy, dz)).toBeCloseTo(s.r, 2);
      if (dy < -4.5) foot = glow.getZ(i);
      if (dy > 13) crown = glow.getZ(i);
      points++;
    }
    expect(points).toBeGreaterThan(900);
    expect(foot).toBeGreaterThan(crown * 5);
    expect(m.emissiveNode).toBeTruthy();
    const span = (v: number) => new THREE.Vector3(...frostConePoint(0, v)).distanceTo(new THREE.Vector3(...frostConePoint(Math.PI, v)));
    expect(span(0)).toBeCloseTo(9.45);
    expect(span(1)).toBeCloseTo(30.48);
    expect(frostConePoint(0, 0)[1]).toBeCloseTo(FROST_TANK.top - 8.23);
    expect(frostConePoint(0, 0)[0]).toBeCloseTo(FROST_LENS.x + 4.725);
    expect(FROST_COVER.crown - FROST_TANK.top).toBeGreaterThan(2.5);
    g.dispose();
  });

  it('cuts and restores the luminous surfaces with their building and frees them on rebuild and unload', () => {
    const material = new THREE.MeshBasicNodeMaterial();
    const view = new MiamiBlockoutView(d, { asphalt: material, grass: material, paving: material, sand: material, massing: material });
    const b = d.ids.indexOf(MUSEUM_PARK_BUILDING);
    const w = miamiToWorld(FROST_SPHERE.x, FROST_SPHERE.z);
    view.update(w.x, w.z, Infinity);
    const glass = () => view.group.getObjectByName('miami-frost-glass') as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const first = glass();
    const freed = vi.fn();
    first.material.addEventListener('dispose', freed);
    expect(first.visible).toBe(true);
    view.setCut(b, true);
    expect(first.visible).toBe(false);
    view.rebuild(d.buildingTile[b]!);
    expect(freed).toHaveBeenCalledOnce();
    expect(glass()).not.toBe(first);
    expect(glass().visible).toBe(false);
    view.setCut(b, false);
    expect(glass().visible).toBe(true);
    glass().material.addEventListener('dispose', freed);
    view.dispose();
    expect(freed).toHaveBeenCalledTimes(2);
    material.dispose();
  });
});

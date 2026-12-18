import { describe, expect, it, vi } from 'vitest';
import { resolve } from 'node:path';
import * as THREE from 'three/webgpu';
import { blockoutColliderParts, MIAMI_SITE_BUILDINGS } from '@game/shared/miami-blockout-physics';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { districtOfTile, tileOf, CITY_CENTRE, MIAMI_HERO_IDS, MIAMI_LANDS, CITY_WITH_BASE, miamiGroundY, miamiToWorld, tileCentre } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { MUSEUM_PARK_BUILDING } from '@game/shared/miami-museum-park';
import { curvedRows } from './smooth-outline';
import { MiamiBlockoutView } from './miami-blockout-view';
import { miamiGround } from './miami-ground';
import { shippedGround } from '../../../shared/src/world/miami/shipped-ground.fixture';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });

describe("real Miami's blockout view (docs/MIAMI-ISLAND.md, MI3)", () => {

  it('joins the footways to the south Baywalk without drawing through the deck at either detail level', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    const at = miamiToWorld(-5325.8, 244.35);
    for (const terrain of [null, field]) {
      const view = new MiamiBlockoutView(d, materials(), terrain);
      const probe = (x: number, z: number) => {
        const p = miamiToWorld(x, z);
        const ray = new THREE.Raycaster(new THREE.Vector3(p.x, 5, p.z), new THREE.Vector3(0, -1, 0));
        return ray.intersectObjects(view.group.children.filter((m) => m.name === 'miami-paths')).length;
      };
      // Look from up the walk, then from the landing. The two footpaths
      // intersect here and drew over the stripe in the south-facing view.
      for (const distance of [200, 0]) {
        // updateNear has its own frame budget. Drain the whole job before
        // probing so a slow runner cannot test the far mesh twice.
        const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
        try {
          view.update(at.x, at.z - distance, Infinity, 512);
        } finally {
          clock.mockRestore();
        }
        expect(probe(-5325.8, 244.35)).toBe(0);
        expect(probe(-5324.8, 247.56)).toBe(0);
        expect(probe(-5324.3, 250)).toBeGreaterThan(0);
        expect(probe(-5332.3, 248.8)).toBeGreaterThan(0);
      }
      view.dispose();
    }
  });

  it('builds tiles nearest the camera first, a few a frame, then everything, each mesh one draw within the vertex-buffer limit', () => {
    const view = new MiamiBlockoutView(d, materials());
    expect(view.gardens.parent).toBeNull();
    const total = view.size;
    expect(view.pending).toBe(0);
    // Ocean Drive at 8th Street (packet-local 80, -335).
    const at = miamiToWorld(80, -335);
    view.update(at.x, at.z, 0);
    expect(view.pending).toBe(total - 1);
    // The first tile built is the one under the camera (Ocean Drive).
    const first = view.group.children[0] as THREE.Mesh;
    first.geometry.computeBoundingBox();
    const box = first.geometry.boundingBox!;
    expect(box.min.x - 600 < at.x && box.max.x + 600 > at.x && box.min.z - 600 < at.z && box.max.z + 600 > at.z).toBe(true);
    view.buildAll();
    expect(view.pending).toBe(0);
    // Every building but the lifeguard stands (the stations draw those: stations-view.ts, #1447): massing or a skipped hero.
    expect(view.counts.buildings + view.counts.heroesSkipped).toBe(d.ids.length - MIAMI_SITE_BUILDINGS.size);
    expect(view.counts.streets).toBe(d.streetKind.length);
    for (const m of view.group.children as THREE.Mesh[]) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    // Under 300k triangles for every building, street and park in Miami.
    expect(view.counts.triangles).toBeLessThan(400_000);
    view.dispose();
    expect(view.group.parent).toBeNull();
  });

  it('attaches the hanging gardens when configured and hides them with the museum', () => {
    const view = new MiamiBlockoutView(d, { ...materials(), gardens: { material: material(), tier: 'low' } });
    const at = miamiToWorld(-5456, -1224);
    view.update(at.x, at.z, Infinity, 1000);
    expect(view.gardens.parent).toBe(view.group);
    expect(view.gardens.children).toHaveLength(1);
    const leaves = view.gardens.children[0]!;
    expect(leaves.visible).toBe(true);
    const museum = d.ids.indexOf(MUSEUM_PARK_BUILDING);
    expect(museum).toBeGreaterThanOrEqual(0);
    view.setCut(museum, true);
    expect(leaves.visible).toBe(false);
    view.setCut(museum, false);
    expect(leaves.visible).toBe(true);
    view.dispose();
  });

  it('keeps only the units within its reach of the camera, frees the rest a tile past it, and builds them again on return (F4 #1572)', () => {
    const view = new MiamiBlockoutView(d, materials());
    const ocean = miamiToWorld(80, -335);
    const brickell = miamiToWorld(-5800, 800);
    const near = (x: number, z: number) => {
      view.update(x, z, Infinity, 1000);
      while (view.pending) view.update(x, z, Infinity, 1000);
    };
    near(ocean.x, ocean.z);
    const atOcean = { units: view.loaded, buildings: view.counts.buildings, triangles: view.counts.triangles };
    expect(atOcean.units).toBeGreaterThan(10);
    expect(atOcean.units).toBeLessThan(view.size / 2);
    const meshes = view.group.children.length;
    // At Brickell, 6 km off: Ocean Drive's units are freed (their meshes gone and their geometry disposed).
    near(brickell.x, brickell.z);
    const oceanTile = [...view.massingTiles.keys()].find((k) => {
      const c = tileCentre(k);
      return Math.hypot(c.x - ocean.x, c.z - ocean.z) < 200;
    })!;
    expect(view.has(oceanTile)).toBe(false);
    expect(view.counts.buildings).not.toBe(atOcean.buildings);
    // Back: the same units, meshes and counts as the first time.
    near(ocean.x, ocean.z);
    expect(view.loaded).toBe(atOcean.units);
    expect(view.counts.buildings).toBe(atOcean.buildings);
    expect(view.counts.triangles).toBe(atOcean.triangles);
    expect(view.group.children.length).toBe(meshes);
    view.dispose();
  });

  it('masses each building in its shipped tile, the one its collider and its district go by (F1 #1569)', () => {
    const view = new MiamiBlockoutView(d, materials());
    const massed = new Map<number, number>();
    for (const [key, buildings] of view.massingTiles) for (const b of buildings) massed.set(b, key);
    expect(massed.size).toBe(d.ids.length);
    for (const part of blockoutColliderParts(d)) {
      for (const b of part.buildings) {
        expect(massed.get(b)).toBe(part.tile);
        const { tx, tz } = tileOf(part.tile);
        expect(districtOfTile(d, tx, tz)).not.toBeNull();
      }
    }
    view.dispose();
  });

  it('leaves facade heroes to their own view and retains City Centre until the tower kit takes over', () => {
    const view = new MiamiBlockoutView(d, materials());
    view.buildAll();
    expect(MIAMI_HERO_IDS.size).toBeGreaterThanOrEqual(4);
    const facades = [...MIAMI_HERO_IDS].filter(id => id !== CITY_CENTRE);
    expect(view.counts.heroesSkipped).toBe(facades.length);
    expect(view.counts.buildings).toBe(d.ids.length - facades.length - MIAMI_SITE_BUILDINGS.size);
    view.dispose();
  });

  it('draws the ground as each land polygon, the beach with its slope, and seawalls only where the land meets the water', () => {
    const parts = miamiGround(MIAMI_LANDS, CITY_WITH_BASE.lands);
    const paving = parts.paving.reduce((s, g) => s + g.index!.count / 3, 0);
    const outlined = MIAMI_LANDS.filter((l) => l.kind === 'land');
    expect(paving).toBeGreaterThanOrEqual(outlined.reduce((s, l) => s + l.outline!.length - 2, 0) - 10);
    expect(parts.sand.length).toBeGreaterThanOrEqual(2);
    expect(parts.seawall.reduce((s, g) => s + g.getAttribute('position').count, 0)).toBeGreaterThan(1000);
    // Paving and seawalls come in tiles of their own, so frustum culling leaves out what's off screen (and the
    // mainland shore, inside MIAMI_RANGE, draws only the near edge).
    expect(parts.paving.length).toBeGreaterThan(4);
    expect(parts.seawall.length).toBeGreaterThan(4);
    for (const g of [...parts.paving, ...parts.seawall]) {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      expect(b.max.x - b.min.x).toBeLessThan(512 + 60);
      expect(b.max.z - b.min.z).toBeLessThan(512 + 60);
      expect(g.attributes && Object.keys(g.attributes).length).toBeLessThanOrEqual(8);
    }
    for (const g of [...parts.paving, ...parts.seawall, ...parts.sand]) g.dispose();
  });

  it('limits crossfall without flattening the climb on the Lummus dune crossing (#2025)', () => {
    const field = shippedGround(resolve(import.meta.dirname, '../../../../assets/miami/ground'));
    // Follow w313194254's curved ribbon through the fork and dune. The blockout rounds to decimetres.
    const bend = miamiToWorld(291, -942.7);
    const s = d.streetStart.findIndex((first) => d.streetXz[2 * (first + 2)] === bend.x && d.streetXz[2 * (first + 2) + 1] === bend.z);
    expect(s).toBeGreaterThanOrEqual(0);
    const first = d.streetStart[s]!, last = d.streetStart[s + 1]! - 1;
    expect(last - first).toBe(4);
    expect(d.streetWidth[s]).toBe(2);
    const view = new MiamiBlockoutView(d, materials(), field);
    const clock = vi.spyOn(performance, 'now').mockReturnValue(0);
    try {
      view.update(bend.x, bend.z, Infinity, 512);
    } finally {
      clock.mockRestore();
    }
    const paths = view.group.children.filter((m) => m.name === 'miami-paths');
    const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
    let maxCrossfall = 0, crest = -Infinity;
    for (let p = first; p < last; p++) {
      const rows = curvedRows(d.streetXz, p, first, last, 1);
      for (let i = 1; i < rows.length; i++) {
        const [l0, r0] = rows[i - 1]!, [l1, r1] = rows[i]!;
        const count = Math.ceil(Math.hypot(l1[0] - l0[0], l1[1] - l0[1]) * 2);
        for (let k = 0; k < count; k++) {
          const t = (k + 0.5) / count;
          const left = new THREE.Vector2(...l0).lerp(new THREE.Vector2(...l1), t);
          const right = new THREE.Vector2(...r0).lerp(new THREE.Vector2(...r1), t);
          const heightAt = (u: number) => {
            const { x, y: z } = left.clone().lerp(right, u);
            ray.ray.origin.set(x, 10, z);
            const hit = ray.intersectObjects(paths)[0]!;
            const y = miamiGroundY(x, z, field);
            expect(Math.abs(hit.point.y - y - 0.035)).toBeLessThan(0.002);
            return y;
          };
          // One centimetre inside each edge keeps ray tests clear of float32 rounding.
          maxCrossfall = Math.max(maxCrossfall, Math.abs(heightAt(0.005) - heightAt(0.995)));
          crest = Math.max(crest, heightAt(0.5));
        }
      }
    }
    view.dispose();
    expect(maxCrossfall).toBeLessThan(0.06);
    expect(crest).toBeCloseTo(3.85, 1); // Keep the climb over the dune.
  });

  it("draws Lummus Park's lawn, sand and serpentine walk without hard polygon corners (owner report 2026-12-15)", () => {
    const view = new MiamiBlockoutView(d, materials(), null);
    const at = miamiToWorld(110, -300);
    view.update(at.x, at.z, Infinity, 1000);
    while (view.pending) view.update(at.x, at.z, Infinity, 1000);
    const meshes = view.group.children as THREE.Mesh[];
    // The sand reaches over the lawn round it in a ragged fringe: reach 1 on its outline, 0 a couple of metres out.
    const sand = meshes.filter((m) => m.name === 'miami-sand').map((m) => m.geometry.getAttribute('reach'));
    expect(sand.length).toBeGreaterThan(0);
    const reach = sand.flatMap((a) => Array.from(a.array as Float32Array));
    expect(reach.some((r) => r === 0)).toBe(true);
    expect(reach.some((r) => r === 1)).toBe(true);
    for (const m of meshes) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    // The walks are drawn (their bends as arcs: smooth-outline.test.ts).
    const paths = meshes.filter((m) => m.name === 'miami-paths');
    expect(paths.length).toBeGreaterThan(0);
    view.dispose();
  });
});

import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { uniform } from 'three/tsl';
import { MIAMI_LANDS, groundFieldOf, miamiGroundY, miamiToWorld } from '@game/shared';
import { HERO_DISTRICTS } from '@game/shared/miami-hero-records';
import { checkFacade, faceFrames, heroColliders, HERO_CAR, MOTIF_SHAPES, placeFacade, placeFootprint, recordRoofM, villaPlan, type Bay, type FacadeRecord, type Feature, type MotifShape, type WindowKind } from '@game/shared/miami-heroes';
import { buildDeco, DecoBuilder, DECO_SLOTS, defaultDayPaint, FACE_GLOW, frontFace, PLAIN_ATLAS, pointIn, SHOP_LIT, washOf, type DecoAtlas, type DecoPart, type DecoSignArt } from './deco-kit';
import { DecoHeroesView, HERO_CAR_MODEL, HERO_CAR_PAINT, layoutAtlas, loadFacadeRecords, loadHeroFootprints, partGeometry, SignAtlas, type HeroFootprint } from './deco-heroes-view';
import sample from './__fixtures__/deco-sample.json';

/**
 * The Cardozo's footprint (assets/miami/hero-footprints.json sb-w380861903), which the fixture is written for: as
 * shipped, in packet-local metres. The kit's tests read it placed (FOOTPRINT, world metres), as the view does.
 */
const SHIPPED_FOOTPRINT: HeroFootprint = {
  id: 'sb-w380861903',
  outline: [
    [183.64, -1064.55],
    [145.61, -1069.76],
    [142.25, -1045.54],
    [154.61, -1043.85],
    [156.26, -1055.75],
    [166.43, -1054.36],
    [164.34, -1039.24],
    [179.83, -1037.1],
  ],
  roofM: 11.57,
};
const FOOTPRINT = placeFootprint(SHIPPED_FOOTPRINT);
/** The fixture as shipped (its site in packet-local metres) and placed in the world (what the kit reads). */
const shipped = sample as unknown as FacadeRecord;
const record = placeFacade(shipped);
/** A packet-local point in the world (x, z), and as a pair. */
const at = (x: number, z: number) => miamiToWorld(x, z);
const pt = (x: number, z: number): [number, number] => [at(x, z).x, at(x, z).z];
const footprints = async () => new Map([[SHIPPED_FOOTPRINT.id, SHIPPED_FOOTPRINT]]);

const finite = (a: Float32Array) => a.every((v) => Number.isFinite(v));

function bounds(p: DecoPart): { min: number[]; max: number[] } {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.position.length; i += 3)
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, p.position[i + k]!);
      max[k] = Math.max(max[k]!, p.position[i + k]!);
    }
  return { min, max };
}

describe('the Deco kit (deco-kit.ts)', () => {
  it('has a fixture that uses every feature type and window kind, and passes checkFacade', () => {
    const features = new Set<Feature['type']>();
    const windows = new Set<WindowKind>();
    for (const f of record.faces ?? []) {
      for (const ft of f.features ?? []) features.add(ft.type);
      const add = (w: WindowKind | WindowKind[] | undefined) => (Array.isArray(w) ? w : w ? [w] : []).forEach((k) => windows.add(k));
      add(f.windows);
      for (const b of f.bays ?? []) add(b.windows);
    }
    const allFeatures: Feature['type'][] = ['eyebrow', 'band', 'fin', 'pylon', 'sign', 'canopy', 'awning', 'porch', 'porthole', 'glassblock', 'neonLine', 'crown', 'rail', 'stripe', 'motif', 'flagpole'];
    const allWindows: WindowKind[] = ['none', 'single', 'pair', 'triple', 'wide', 'ribbon', 'corner', 'porthole', 'glassblock', 'door', 'shopfront', 'arch'];
    expect([...features].sort()).toEqual([...allFeatures].sort());
    expect([...windows].sort()).toEqual([...allWindows].sort());
    expect(new Set(record.site?.map((s) => s.type))).toEqual(new Set(['pool', 'deck', 'bar', 'wall', 'palm', 'umbrella', 'canopy', 'car', 'flagpole']));
    // Every motif shape is in it too.
    const shapes = new Set((record.faces ?? []).flatMap((f) => f.features ?? []).flatMap((ft) => (ft.type === 'motif' ? ft.shape : [])));
    expect([...shapes].sort()).toEqual([...MOTIF_SHAPES].sort());
    expect(checkFacade(record, FOOTPRINT.outline, FOOTPRINT.roofM)).toEqual([]);
  });

  it('builds every slot as finite, non-empty, indexed geometry on the footprint, up to the record roof', () => {
    const parts = buildDeco(record, FOOTPRINT.outline, { halos: true });
    for (const slot of DECO_SLOTS) {
      const p = parts.get(slot);
      expect(p, slot).toBeDefined();
      expect(p!.index.length, slot).toBeGreaterThan(0);
      expect(p!.index.length % 3).toBe(0);
      expect(finite(p!.position) && finite(p!.normal) && finite(p!.uv) && finite(p!.color), slot).toBe(true);
      const verts = p!.position.length / 3;
      expect(Math.max(...p!.index)).toBeLessThan(verts);
      expect(p!.baseCount).toBeLessThanOrEqual(p!.index.length);
      // Normals are unit length.
      for (let i = 0; i < p!.normal.length; i += 3) expect(Math.hypot(p!.normal[i]!, p!.normal[i + 1]!, p!.normal[i + 2]!)).toBeCloseTo(1, 3);
    }
    // The walls stand on the footprint, from just under the ground to the record's roof (plus the tower bay and fin).
    const wall = bounds(parts.get('wall')!);
    const xs = FOOTPRINT.outline.map((p) => p[0]);
    expect(wall.min[1]).toBeCloseTo(-0.3, 3);
    expect(wall.max[1]).toBeGreaterThan(recordRoofM(record));
    expect(wall.min[0]).toBeGreaterThan(Math.min(...xs) - 4);
    expect(wall.max[0]).toBeLessThan(Math.max(...xs) + 4);
    // Glass is set into the wall: every pane vertex lies inside the outline's box, none floats in front of a face.
    const glass = bounds(parts.get('glass')!);
    expect(glass.min[0]).toBeGreaterThan(Math.min(...xs) - 0.05);
    expect(glass.max[0]).toBeLessThan(Math.max(...xs) + 0.05);
    // Detail (frames, rails, furniture, rooftop units) is split off for the far view.
    expect(parts.get('metal')!.baseCount).toBeLessThan(parts.get('metal')!.index.length);
    // Some windows are lit at night, some dark; the café's shopfronts are lit.
    const lit = new Set<number>();
    const col = parts.get('glass')!.color;
    for (let i = 0; i < col.length; i += 3) lit.add(Math.round(col[i]! * 100));
    expect(lit.has(0)).toBe(true);
    expect(lit.has(100 * (SHOP_LIT + 1))).toBe(true);
  });

  it('is deterministic for a building id', () => {
    const a = buildDeco(record, FOOTPRINT.outline);
    const b = buildDeco(record, FOOTPRINT.outline);
    for (const slot of a.keys()) expect(b.get(slot)!.position).toEqual(a.get(slot)!.position);
    expect(a.has('halo')).toBe(true); // light pools are drawn on every tier
  });

  it('builds plain walls and punched windows for a bare record on either winding', () => {
    const bare: FacadeRecord = { ...record, faces: [], corners: [], site: [], defaultFace: undefined, windowPattern: 'punched' } as unknown as FacadeRecord;
    for (const ring of [FOOTPRINT.outline, [...FOOTPRINT.outline].reverse()]) {
      const parts = buildDeco(bare, ring);
      expect(parts.get('wall')!.index.length).toBeGreaterThan(0);
      expect(parts.get('glass')!.index.length).toBeGreaterThan(0);
      expect(parts.has('neon')).toBe(false);
    }
  });

  it("frames the hero's front as the face looking nearest east", () => {
    const f = frontFace(FOOTPRINT.outline);
    expect(f.edge).toBe(7);
    expect(f.facing).toBeGreaterThan(80);
    expect(f.facing).toBeLessThan(110);
    expect(faceFrames(FOOTPRINT.outline)[7]!.length).toBeCloseTo(27.71, 1);
  });

  it('keeps each slot mesh within WebGPU’s 8 vertex buffers', () => {
    const parts = buildDeco(record, FOOTPRINT.outline, { halos: true });
    for (const [slot, p] of parts) {
      const g = partGeometry(slot, p);
      expect(Object.keys(g.attributes).length, slot).toBeLessThanOrEqual(8);
      g.dispose();
    }
  });
});

describe('stacked massing in the Deco kit (volumes)', () => {
  // The fixture's footprint, bare: a wing over its east leg (edges 5 to 7) two storeys taller than the main roof, and a
  // block on the main roof over the west leg one storey up.
  const block: [number, number][] = [pt(148, -1064), pt(152, -1064), pt(152, -1060), pt(148, -1060)];
  const stacked = {
    ...record,
    faces: [],
    corners: [],
    site: [],
    defaultFace: undefined,
    rooftop: { units: 0, bulkhead: false },
    volumes: [
      { from: 5, to: 0, floors: 5 },
      { outline: block, floors: 4 },
    ],
  } as unknown as FacadeRecord;
  const mainRoof = recordRoofM(record);
  const wingRoof = mainRoof + 2 * record.floorToFloorM;
  /** The highest vertex of a slot within `r` metres (in plan) of (x, z). */
  const topNear = (p: DecoPart, x: number, z: number, r: number) => {
    let top = -Infinity;
    for (let i = 0; i < p.position.length; i += 3) if (Math.hypot(p.position[i]! - x, p.position[i + 2]! - z) < r) top = Math.max(top, p.position[i + 1]!);
    return top;
  };
  const mid = (e: number): [number, number] => {
    const o = FOOTPRINT.outline;
    const [a, b] = [o[e]!, o[(e + 1) % o.length]!];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };

  it('passes checkFacade on the tallest roof, the wing', () => {
    expect(checkFacade(stacked, FOOTPRINT.outline, wingRoof)).toEqual([]);
    expect(checkFacade(stacked, FOOTPRINT.outline, mainRoof).join()).toMatch(/roof/);
  });

  it("raises the wing's faces to its own roof, keeps the main faces at the main roof, and walls the chord with windows", () => {
    const parts = buildDeco(stacked, FOOTPRINT.outline);
    const wall = parts.get('wall')!;
    const glass = parts.get('glass')!;
    // A wall's top is its roof, give or take the coping (7 cm proud).
    const atRoof = (y: number, roof: number) => expect(Math.abs(y - roof)).toBeLessThan(0.08);
    atRoof(bounds(wall).max[1]!, wingRoof);
    atRoof(topNear(wall, ...mid(6), 0.4), wingRoof);
    atRoof(topNear(wall, ...mid(1), 0.4), mainRoof);
    // The chord (vertex 0 to 5) carries the wing's wall over the main roof, with the top storey's windows in it.
    const [c0, c5] = [FOOTPRINT.outline[0]!, FOOTPRINT.outline[5]!];
    const chordMid: [number, number] = [(c0[0] + c5[0]) / 2, (c0[1] + c5[1]) / 2];
    atRoof(topNear(wall, ...chordMid, 0.4), wingRoof);
    expect(topNear(glass, ...chordMid, 3)).toBeGreaterThan(mainRoof);
    // The block stands on the main roof with windows above it.
    const bc = pt(150, -1062);
    atRoof(topNear(wall, ...bc, 3), mainRoof + record.floorToFloorM);
    expect(topNear(glass, ...bc, 3)).toBeGreaterThan(mainRoof);
    for (const p of parts.values()) expect(finite(p.position) && finite(p.normal)).toBe(true);
  });
});

describe('the hero view (deco-heroes-view.ts)', () => {
  it('batches M3 and Twirl into the existing Washington Avenue tile materials within their LOD0 budget', async () => {
    const district = await HERO_DISTRICTS.find(d => d.id === 'south-beach')!.load();
    const clubs = district.filter(({ record }) => record.key === 'm2' || record.key === 'twist');
    expect(clubs).toHaveLength(2);
    const build = ({ record, footprint }: (typeof district)[number]) =>
      buildDeco(placeFacade(record), placeFootprint(footprint).outline, { halos: true });
    const existing = new Map<number, Set<string>>();
    const tiles = new Set(clubs.map(club => club.tile));
    for (const entry of district) {
      if (!tiles.has(entry.tile) || clubs.includes(entry)) continue;
      const slots = existing.get(entry.tile) ?? new Set<string>();
      for (const slot of build(entry).keys()) slots.add(slot);
      existing.set(entry.tile, slots);
    }
    let triangles = 0;
    let extraDraws = 0;
    for (const entry of clubs) {
      const parts = build(entry);
      const slots = existing.get(entry.tile) ?? new Set<string>();
      expect(parts.has('neon')).toBe(true);
      expect(parts.has('glass')).toBe(true);
      for (const [slot, part] of parts) {
        triangles += part.index.length / 3;
        if (!slots.has(slot)) extraDraws++;
        slots.add(slot);
      }
      existing.set(entry.tile, slots);
    }
    expect(triangles).toBeLessThan(40_000);
    expect(extraDraws).toBeLessThanOrEqual(6);
  });

  const kit = () => {
    const made: THREE.Material[] = [];
    const mat = (name: string) => {
      const m = new THREE.MeshStandardNodeMaterial();
      m.name = name;
      made.push(m);
      return m;
    };
    return { made, source: { material: mat, night: uniform(0) } };
  };

  it('merges every hero into one mesh per slot and frees all it made on dispose', async () => {
    const { made, source } = kit();
    const view = new DecoHeroesView({ kit: source, tier: 'low', bloom: false }, { records: [shipped], footprints, canvas: false, pause: async () => {} });
    await view.ready;
    expect(view.problems).toEqual([]);
    expect(view.heroes).toBe(1);
    // One draw per material on Low, halos included; nothing over the budget the plan set (about 8 for all four heroes).
    expect(view.drawCalls).toBeLessThanOrEqual(8);
    expect(view.triangles).toBeGreaterThan(1000);
    const meshes: THREE.Mesh[] = [];
    view.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
    });
    expect(meshes.length).toBe(view.drawCalls);
    // Far away, only the base geometry draws.
    view.update(FOOTPRINT.outline[0]![0] + 1000, FOOTPRINT.outline[0]![1]);
    expect(meshes.some((m) => m.geometry.drawRange.count < m.geometry.index!.count)).toBe(true);
    view.update(FOOTPRINT.outline[0]![0] + 20, FOOTPRINT.outline[0]![1]);
    expect(meshes.every((m) => m.geometry.drawRange.count >= m.geometry.index!.count)).toBe(true);
    // Dispose frees every geometry and every material and texture the view made itself; the kit's are left alone.
    const freed = new Set<object>();
    const kitMats = new Set<THREE.Material>(made);
    const ownMats = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    for (const m of meshes) {
      m.geometry.addEventListener('dispose', () => freed.add(m.geometry));
      const mat = m.material as THREE.MeshStandardNodeMaterial;
      if (!kitMats.has(mat)) {
        ownMats.add(mat);
        mat.addEventListener('dispose', () => freed.add(mat));
      }
    }
    for (const m of ownMats) {
      const t = (m as unknown as { colorNode?: { value?: THREE.Texture } }).colorNode;
      if (t?.value instanceof THREE.Texture) textures.add(t.value);
    }
    // Glass is a dielectric whose image light is cut where it mirrors the street (it read as flat sky-blue paint with
    // a 0.2 metalness and the sky's full light); stucco takes its own warm fill (white read grey in shade).
    const glass = [...ownMats].find((m) => m.name === 'deco-glass') as THREE.MeshStandardNodeMaterial;
    expect(glass.metalness).toBe(0);
    expect(glass.aoNode).toBeTruthy();
    let kitDisposed = 0;
    for (const m of kitMats) m.addEventListener('dispose', () => kitDisposed++);
    view.dispose();
    for (const m of meshes) expect(freed.has(m.geometry)).toBe(true);
    for (const m of ownMats) expect(freed.has(m)).toBe(true);
    expect(ownMats.size).toBeGreaterThanOrEqual(3); // glass, neon, halo, water
    expect(kitDisposed).toBe(0);
    expect(view.group.children.length).toBe(0);
    expect(view.group.parent).toBeNull();
  });

  it('builds nothing (and fails nothing) with no records, and stops if disposed mid-build', async () => {
    const { source } = kit();
    const empty = new DecoHeroesView({ kit: source, tier: 'medium', bloom: true }, { records: [], canvas: false });
    await empty.ready;
    expect(empty.drawCalls).toBe(0);
    empty.dispose();
    const early = new DecoHeroesView({ kit: source, tier: 'medium', bloom: true }, { records: [shipped], footprints, canvas: false });
    early.dispose();
    await early.ready;
    expect(early.drawCalls).toBe(0);
  });

  it('switches site palms together on Medium, keeps two parts on Low and all on High, and frees only the instances', async () => {
    const { source } = kit();
    // A stand-in palm model: four parts, as the real one (fronds, trunk, and two small ones), 10 m tall.
    const scene = new THREE.Group();
    const materials: THREE.Material[] = [];
    // Fronds (most triangles), a trunk (the tallest of the rest), leaf bases, coconuts.
    const geos = [[400, 8], [60, 10], [300, 6], [30, 2]].map(([tris, tall], i) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris! * 9).map((_, k) => (k % 3 === 1 ? (k / (tris! * 9 - 2)) * tall! : 0)), 3));
      g.setIndex(Array.from({ length: tris! * 3 }, (_, k) => k));
      const m = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial());
      materials.push(m.material);
      m.name = `part${i}`;
      scene.add(m);
      return g;
    });
    const distant = new THREE.Mesh(new THREE.BoxGeometry(1, 4, 1).translate(0, 2, 0), new THREE.MeshStandardNodeMaterial());
    distant.name = 'silhouette';
    const asked: string[] = [];
    const models = {
      has: () => true,
      gltf: async (id: string) => (asked.push(id), { scene: id === 'marina-palm-distant' ? distant : scene }),
    };
    const withPalms = { ...shipped, site: [...(shipped.site ?? []), { type: 'palm', x: 170, z: -1030, h: 12 }] } as FacadeRecord;
    for (const [tier, parts] of [['low', 2], ['medium', 4], ['high', 4]] as const) {
      const view = new DecoHeroesView({ kit: source, tier, bloom: tier !== 'low', models }, { records: [withPalms], footprints, canvas: false, pause: async () => {} });
      await view.ready;
      expect(view.problems).toEqual([]);
      const palms: THREE.InstancedMesh[] = [];
      const silhouettes: THREE.InstancedMesh[] = [];
      view.group.traverse((o) => {
        if (!(o instanceof THREE.InstancedMesh) || !o.name.startsWith('miami-heroes:palm-')) return;
        if (o.name.startsWith('miami-heroes:palm-distant-')) silhouettes.push(o);
        else palms.push(o);
      });
      expect(palms).toHaveLength(parts);
      expect(silhouettes).toHaveLength(tier === 'medium' ? 1 : 0);
      // The fixture's palm and this one; the 12 m palm is scaled from the 10 m model.
      expect(palms[0]!.count).toBe(2);
      const m = new THREE.Matrix4();
      palms[0]!.getMatrixAt(1, m);
      expect(new THREE.Vector3().setFromMatrixScale(m).y).toBeCloseTo(1.2, 3);
      // Low draws the fronds and the trunk.
      if (tier === 'low') expect(palms.map((p) => p.geometry)).toEqual([geos[0], geos[1]]);
      if (tier === 'medium') {
        const far = silhouettes[0]!;
        expect(far.geometry).toBe(distant.geometry);
        expect(far.material).toBe(distant.material);
        expect(far.count).toBe(2);
        const f = new THREE.Matrix4();
        for (let i = 0; i < far.count; i++) {
          far.getMatrixAt(i, f);
          palms[0]!.getMatrixAt(i, m);
          expect(new THREE.Vector3().setFromMatrixPosition(f)).toEqual(new THREE.Vector3().setFromMatrixPosition(m));
          expect(new THREE.Vector3().setFromMatrixScale(f).y).toBeCloseTo(i === 0 ? 8 / 4 : 12 / 4, 3);
        }
      }
      expect(view.drawCalls).toBe(view.group.children.length);
      const expectVisible = (far: boolean) => {
        for (const p of palms) expect(p.visible).toBe(!far);
        for (const p of silhouettes) expect(p.visible).toBe(far);
      };
      expectVisible(false);
      // Approach from each end so only one palm is ever close. Either keeps the whole tile detailed,
      // retaining the previous model between 150 and 165 m.
      for (const [{ x, z }, direction] of [[at(164.6, -1050.5), -1], [at(170, -1030), 1]] as const) {
        for (const [distance, far] of [[148, false], [158, false], [170, true], [158, true], [148, false]] as const) {
          view.update(x, z + direction * distance);
          expectVisible(tier === 'medium' && far);
        }
      }
      let freedInstances = 0;
      for (const p of [...palms, ...silhouettes]) p.addEventListener('dispose', () => freedInstances++);
      let freedModel = 0;
      for (const g of [...geos, distant.geometry]) g.addEventListener('dispose', () => freedModel++);
      for (const mat of [...materials, distant.material]) mat.addEventListener('dispose', () => freedModel++);
      view.dispose();
      expect(freedInstances).toBe(parts + silhouettes.length);
      expect(freedModel).toBe(0);
    }
    // The fixture also parks a car, asked for after the palms.
    expect(asked).toEqual(['marina-palm-far', HERO_CAR_MODEL, 'marina-palm', 'marina-palm-distant', HERO_CAR_MODEL, 'marina-palm', HERO_CAR_MODEL]);
  });

  it('keeps the full site palm visible at range on Medium when the distant model is missing', async () => {
    const scene = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardNodeMaterial());
    scene.name = 'trunk';
    const models = { has: (id: string) => id === 'marina-palm', gltf: async () => ({ scene }) };
    const view = new DecoHeroesView({ kit: kit().source, tier: 'medium', bloom: true, models }, { records: [shipped], footprints, canvas: false, pause: async () => {} });
    await view.ready;
    expect(view.problems).toEqual([]);
    const { x, z } = at(164.6, -1050.5);
    view.update(x + 1000, z);
    expect(view.group.getObjectByName('miami-heroes:palm-trunk')?.visible).toBe(true);
    view.dispose();
  });

  it("parks the site's cars from the game's sedan: its parts merged by material, the paint in each car's colour, and frees only its own", async () => {
    const { source } = kit();
    // A stand-in car: three meshes on two materials (two body panels and the glass), nose to -z.
    const scene = new THREE.Group();
    const body = new THREE.MeshStandardNodeMaterial();
    body.name = HERO_CAR_PAINT;
    const glass = new THREE.MeshStandardNodeMaterial();
    glass.name = 'Sedan_Glass';
    glass.transparent = true;
    const tri = (z: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, z, 1, 0, z, 0, 1.4, z]), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(6), 2));
      g.setIndex([0, 1, 2]);
      return g;
    };
    const geos = [tri(-2.4), tri(2.4), tri(0)];
    const nose = new THREE.Mesh(geos[0], body);
    // A part under a moved node, as the pipeline's scaled nodes: the merge bakes the node in.
    const tail = new THREE.Mesh(geos[1], body);
    tail.position.y = 0.1;
    scene.add(nose, tail, new THREE.Mesh(geos[2], glass));
    const asked: [string, number | undefined][] = [];
    const models = {
      has: (id: string) => id === HERO_CAR_MODEL,
      gltf: async (id: string, lod?: number) => (asked.push([id, lod]), { scene }),
    };
    const spot = { x: 189.6, z: -1050, yaw: 1.433 };
    const second = { type: 'car', x: 185, z: -1040, yaw: 0, colour: '#ff0000' };
    const withCars = { ...shipped, site: [...(shipped.site ?? []), second] } as FacadeRecord;
    for (const tier of ['low', 'medium'] as const) {
      const view = new DecoHeroesView({ kit: source, tier, bloom: tier !== 'low', models }, { records: [withCars], footprints, canvas: false, pause: async () => {} });
      await view.ready;
      const cars: THREE.InstancedMesh[] = [];
      view.group.traverse((o) => {
        if ((o as THREE.InstancedMesh).isInstancedMesh) cars.push(o as THREE.InstancedMesh);
      });
      // One draw per material, however many cars and parts: no palms here (the stand-in has no palm model).
      expect(cars.map((c) => c.name)).toEqual([`miami-heroes:car-${HERO_CAR_PAINT}`, 'miami-heroes:car-Sedan_Glass']);
      expect(cars.map((c) => c.count)).toEqual([2, 2]);
      expect(cars[0]!.material).toBe(body);
      // The two body parts are one geometry, the moved node baked in.
      const pos = cars[0]!.geometry.getAttribute('position');
      expect(pos.count).toBe(6);
      expect(pos.getY(3)).toBeCloseTo(0.1, 5);
      // Parked where the record says, on the ground, nose turned from +x by the yaw (the model's is to -z).
      const m = new THREE.Matrix4();
      cars[0]!.getMatrixAt(0, m);
      const where = new THREE.Vector3().setFromMatrixPosition(m);
      const w = miamiToWorld(spot.x, spot.z);
      expect(where.x).toBeCloseTo(w.x, 3);
      expect(where.z).toBeCloseTo(w.z, 3);
      expect(where.y).toBeCloseTo(0, 3);
      const noseTo = new THREE.Vector3(0, 0, -1).transformDirection(m);
      expect(noseTo.x).toBeCloseTo(Math.cos(spot.yaw), 4);
      expect(noseTo.z).toBeCloseTo(-Math.sin(spot.yaw), 4);
      // Only the paint takes the car's colour.
      const paint = new THREE.Color();
      cars[0]!.getColorAt(1, paint);
      expect(paint.r).toBeGreaterThan(paint.g + 0.5);
      expect(cars[1]!.instanceColor).toBeNull();
      // Nothing shiny casts a second shadow pass on Low; glass never does.
      expect(cars.map((c) => c.castShadow)).toEqual([tier !== 'low', false]);
      let freed = 0;
      for (const c of cars) {
        c.addEventListener('dispose', () => freed++);
        c.geometry.addEventListener('dispose', () => freed++);
      }
      let freedModel = 0;
      for (const g of geos) g.addEventListener('dispose', () => freedModel++);
      for (const mat of [body, glass]) mat.addEventListener('dispose', () => freedModel++);
      view.dispose();
      expect(freed).toBe(4);
      expect(freedModel).toBe(0);
    }
    // Low takes the model's far cut, the others its middle one.
    expect(asked).toEqual([[HERO_CAR_MODEL, 2], [HERO_CAR_MODEL, 1]]);
  });

  it.each(['low', 'medium'] as const)('keeps Ocean Drive night gains local inside one shared %s batch', async (tier) => {
    // Identical features isolate the address from the paint, signs and window layout.
    const keys = ['delano', 'colony', 'od-w1178292583', 'deco-welcome-center'];
    const records = keys.map((key) => ({ ...shipped, key, wash: { strength: 1 } }));
    const view = new DecoHeroesView({ kit: kit().source, tier, bloom: tier === 'medium' }, { records, footprints, canvas: false, pause: async () => {} });
    await view.ready;
    expect(view.problems).toEqual([]);
    const geometry = (slot: string) => (view.group.getObjectByName(`miami-heroes:${slot}`) as THREE.Mesh).geometry;
    const glow = geometry('neon').getAttribute('glow');
    const wash = geometry('wall').getAttribute('wash');
    const glass = geometry('glass').getAttribute('color');
    const lit = Array.from({ length: glow.count / keys.length }, (_, i) => i).find((i) => glow.getX(i) > 0)!;
    expect(glow.getX(lit)).toBeGreaterThan(0);
    for (const [i, boosted] of [false, true, true, false].entries()) {
      const j = i * glow.count / keys.length + lit;
      expect(glow.getX(j)).toBe(glow.getX(lit) * (boosted ? -1 : 1));
      expect(glow.getY(j)).toBe(glow.getY(lit));
      const peak = (a: typeof wash, channel: number) => {
        let value = 0;
        const n = a.count / keys.length;
        for (let k = i * n; k < (i + 1) * n; k++) value = Math.max(value, a.getComponent(k, channel));
        return value;
      };
      expect(peak(wash, 3) * 255 > 100).toBe(boosted);
      expect(peak(glass, 0) > 3).toBe(boosted);
    }
    view.dispose();
  });

  it('puts a soft patch of the hotel colour on the terrain only for lit Ocean Drive fronts', () => {
    const groundField = groundFieldOf(MIAMI_LANDS);
    const groundY = (x: number, z: number) => miamiGroundY(x, z, groundField);
    const hotel = (key: string, strength: number, oceanDrive = true) =>
      buildDeco({ ...record, key, wash: { strength } }, FOOTPRINT.outline, { oceanDrive, halos: true, groundField, groundY });
    const ordinary = hotel('colony', 1, false).get('halo')!;
    const dark = hotel('colony', 0).get('halo')!;
    expect(dark.position).toEqual(ordinary.position);
    expect(dark.color[0]).toBeCloseTo(ordinary.color[0]! * 2.25);
    for (const [key, channel] of [['colony', 2], ['od-w380861902', 0]] as const) {
      const halo = hotel(key, 1).get('halo')!;
      expect(halo.position.length).toBeGreaterThan(dark.position.length);
      const last = halo.position.length / 3 - 1;
      const [x, y, z] = vtx(halo, last);
      expect(y - groundY(x, z)).toBeCloseTo(0.085, 3);
      expect(nrm(halo, last)).toEqual([0, 1, 0]);
      expect(col(halo, last)[channel]).toBeGreaterThan(0.1);
      expect(col(halo, last)[2 - channel]).toBeLessThan(0.01);
    }
  });

  it('loads only hero records from assets/miami/facades', async () => {
    for (const r of await loadFacadeRecords()) expect(r.key).not.toBe('deco-sample');
  });
});

/** Vertex i of a part as [x, y, z]. */
const vtx = (p: DecoPart, i: number): [number, number, number] => [p.position[i * 3]!, p.position[i * 3 + 1]!, p.position[i * 3 + 2]!];
const nrm = (p: DecoPart, i: number): [number, number, number] => [p.normal[i * 3]!, p.normal[i * 3 + 1]!, p.normal[i * 3 + 2]!];
const col = (p: DecoPart, i: number): [number, number, number] => [p.color[i * 3]!, p.color[i * 3 + 1]!, p.color[i * 3 + 2]!];
const count = (p: DecoPart) => p.position.length / 3;

describe('the Deco kit, MI5 review 2 (day look, neon, dressing)', () => {
  // A bare record on the fixture's footprint: the front (edge 7) plain, with only what a test adds.
  const bare = (over: Partial<FacadeRecord>): FacadeRecord =>
    ({ ...record, faces: [], corners: [], site: [], defaultFace: undefined, rooftop: { units: 0, bulkhead: false }, ...over }) as unknown as FacadeRecord;
  const front = faceFrames(FOOTPRINT.outline)[7]!;
  /** A point on the front face's plane at (u, y), out o. */
  const onFront = (u: number, o: number): [number, number] => [front.x + front.ux * u + front.nx * o, front.z + front.uz * u + front.nz * o];
  /** The wall colour's brightness (sum) at the front face's plane, nearest (u, y). */
  const wallAt = (p: DecoPart, u: number, y: number): number => {
    const [x, z] = onFront(u, 0);
    let best = Infinity;
    let k = 0;
    for (let i = 0; i < count(p); i++) {
      const [px, py, pz] = vtx(p, i);
      const n = nrm(p, i);
      if (Math.abs(n[0] - front.nx) > 1e-3 || Math.abs(n[2] - front.nz) > 1e-3) continue;
      // On the wall plane (not a slab's front edge, which also faces out).
      if (Math.abs((px - front.x) * front.nx + (pz - front.z) * front.nz) > 0.01) continue;
      const d = Math.hypot(px - x, pz - z) + Math.abs(py - y) * 4;
      if (d < best) {
        best = d;
        const c = col(p, i);
        k = c[0] + c[1] + c[2];
      }
    }
    return k;
  };

  it('bakes shading into the stucco: grime at the foot, a shadow under an eyebrow, undersides darker', () => {
    const r = bare({ faces: [{ edge: 7, windows: 'none', features: [{ type: 'eyebrow', y: [7.5], out: 0.8, thick: 0.12 }] }] });
    const wall = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    const u = 6;
    const clear = wallAt(wall, u, 5.0);
    expect(wallAt(wall, u, 7.5)).toBeLessThan(clear * 0.85); // just under the eyebrow
    expect(wallAt(wall, u, 0)).toBeLessThan(clear * 0.9); // the grime at the ground
    expect(wallAt(wall, u, 7.5 - 1.3)).toBeCloseTo(clear, 2); // the eyebrow's shadow is gone 1.2 m down
    // The eyebrow's underside (facing down) is darker than its top.
    let top = 0;
    let under = 0;
    for (let i = 0; i < count(wall); i++) {
      const [, y] = vtx(wall, i);
      if (Math.abs(y - 7.5) < 1e-3 && nrm(wall, i)[1] < -0.99) under = Math.max(under, col(wall, i)[0]);
      if (Math.abs(y - 7.62) < 1e-3 && nrm(wall, i)[1] > 0.99) top = Math.max(top, col(wall, i)[0]);
    }
    expect(under).toBeGreaterThan(0);
    expect(under).toBeLessThan(top * 0.7);
  });

  it('jitters each face a little, the same way every time', () => {
    const r = bare({});
    const a = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    const b = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    expect(b.color).toEqual(a.color);
    // Two faces of one wall colour differ by a few percent at mid-height, never more than the jitter allows.
    const mid = (e: number) => {
      const f = faceFrames(FOOTPRINT.outline)[e]!;
      for (let i = 0; i < count(a); i++) {
        const n = nrm(a, i);
        const [x, y, z] = vtx(a, i);
        if (Math.abs(n[0] - f.nx) < 1e-3 && Math.abs(n[2] - f.nz) < 1e-3 && y > 3 && y < 4 && Math.abs((x - f.x) * f.nx + (z - f.z) * f.nz) < 0.01) return col(a, i);
      }
      throw new Error(`no wall on edge ${e}`);
    };
    const [c7, c1] = [mid(7), mid(1)];
    expect(c7).not.toEqual(c1);
    for (let k = 0; k < 3; k++) expect(Math.abs(c7[k]! / c1[k]! - 1)).toBeLessThan(0.12);
  });

  it('puts fin letters on the flanks, the front edge or both', () => {
    const fin = (signFace?: 'flanks' | 'front' | 'both') =>
      bare({ faces: [{ edge: 7, features: [{ type: 'fin', u: 10, w: 1, out: 1.2, y0: 5, y1: 11, sign: { text: 'AB', colour: 'neon' }, ...(signFace ? { signFace } : {}) }] }] });
    /** Sign-art quads (glow attribute's second channel 1) by the way they face: [toward the street, sideways]. */
    const faces = (r: FacadeRecord): [number, number] => {
      const neon = buildDeco(r, FOOTPRINT.outline).get('neon')!;
      let street = 0;
      let side = 0;
      for (let i = 0; i < count(neon); i += 4) {
        if (neon.extra![i * 2 + 1] !== 1) continue;
        const n = nrm(neon, i);
        if (Math.abs(n[0] - front.nx) < 1e-3 && Math.abs(n[2] - front.nz) < 1e-3) street++;
        else side++;
      }
      return [street, side];
    };
    expect(faces(fin())).toEqual([0, 2]);
    expect(faces(fin('flanks'))).toEqual([0, 2]);
    expect(faces(fin('front'))).toEqual([1, 0]);
    expect(faces(fin('both'))).toEqual([1, 2]);
  });

  it("gives sign letters a day paint apart from the tube's glow, and keeps the neon's colour in the vertex", () => {
    expect(defaultDayPaint('#35e4ff', 'letters', 3)).not.toBe('#35e4ff');
    // Channel letters by day are a deep shade of the neon; on a panel, a pale tint; unlit lettering is its colour.
    const lum = (hex: string) => [16, 8, 0].reduce((s, k) => s + ((parseInt(hex.slice(1), 16) >> k) & 255), 0);
    expect(lum(defaultDayPaint('#35e4ff', 'letters', 3))).toBeLessThan(lum('#35e4ff') * 0.6);
    expect(lum(defaultDayPaint('#1f4f9e', 'panel', 3))).toBeGreaterThan(lum('#1f4f9e'));
    expect(defaultDayPaint('#1d3b57', 'letters', 0)).toBe('#1d3b57');
    const r = bare({ faces: [{ edge: 7, features: [{ type: 'sign', u: 10, y: 6, w: 4, h: 1, sign: { text: 'AB', colour: '#ff0000' } }] }] });
    const neon = buildDeco(r, FOOTPRINT.outline).get('neon')!;
    // The sign quad's vertex colour is the neon's (what glows), flagged as sign art.
    expect(col(neon, 0)[0]).toBeCloseTo(1, 3);
    expect(col(neon, 0)[1]).toBeCloseTo(0, 3);
    expect(neon.extra![1]).toBe(1);
  });

  it('wraps a porch round a rounded corner and onto the next face, with café umbrellas over its tables', () => {
    const r = bare({
      corners: [{ at: 7, radius: 3 }],
      faces: [{ edge: 7, features: [{ type: 'porch', out: 3, h: 0.45, cafe: 6, umbrellas: 3, wrap: 9 }] }],
    });
    const parts = buildDeco(r, FOOTPRINT.outline);
    const tile = parts.get('tile')!;
    // The terrace's floor runs round the corner (an arc 3 to 6 m from its centre) and on along edge 6.
    const [vx, vz] = FOOTPRINT.outline[7]!;
    let onArc = 0;
    let onLeg = 0;
    const side = faceFrames(FOOTPRINT.outline)[6]!;
    for (let i = 0; i < count(tile); i++) {
      const [x, y, z] = vtx(tile, i);
      if (Math.abs(y - 0.45) > 1e-3) continue;
      const dv = Math.hypot(x - vx, z - vz);
      const out = (x - side.x) * side.nx + (z - side.z) * side.nz;
      if (dv < 4.5 && out > 0.5) onArc++;
      // Along edge 6, 4 to 9 m from the corner, out from its wall.
      if (dv > 4 && dv < 9 && out > 0.5 && out < 3.2) onLeg++;
    }
    expect(onArc).toBeGreaterThan(8);
    expect(onLeg).toBeGreaterThan(0);
    // Three umbrellas: their apexes stand over the porch, under the ground floor's top.
    const paint = parts.get('paint')!;
    const apexes = new Set<string>();
    for (let i = 0; i < count(paint); i++) {
      const [x, y, z] = vtx(paint, i);
      if (y > 3 && y < r.groundM) apexes.add(`${x.toFixed(2)},${y.toFixed(2)},${z.toFixed(2)}`);
    }
    expect(apexes.size).toBeGreaterThanOrEqual(3);
  });

  it('glazes the ground floor round a rounded corner, and builds unlit portholes as metal discs', () => {
    const r = bare({
      corners: [{ at: 7, radius: 3 }],
      faces: [
        {
          edge: 7,
          bays: [{ w: 5, windows: ['corner', 'none'] }, { w: 0, windows: 'none' }],
          features: [
            { type: 'porthole', u: 12, y: 6, r: 0.4, lit: false },
            { type: 'porthole', u: 16, y: 6, r: 0.4 },
          ],
        },
      ],
    });
    const parts = buildDeco(r, FOOTPRINT.outline);
    const glass = parts.get('glass')!;
    const [vx, vz] = FOOTPRINT.outline[7]!;
    let curved = 0;
    for (let i = 0; i < count(glass); i++) {
      const [x, y, z] = vtx(glass, i);
      if (Math.hypot(x - vx, z - vz) < 2 && y > 0.4 && y < r.groundM) curved++;
    }
    expect(curved).toBeGreaterThan(8);
    const near = (p: DecoPart, u: number) => {
      const [x, z] = onFront(u, 0);
      let n = 0;
      for (let i = 0; i < count(p); i++) {
        const [px, py, pz] = vtx(p, i);
        if (Math.hypot(px - x, pz - z) < 0.6 && Math.abs(py - 6) < 0.6) n++;
      }
      return n;
    };
    expect(near(glass, 12)).toBe(0);
    expect(near(parts.get('metal')!, 12)).toBeGreaterThan(16);
    expect(near(glass, 16)).toBeGreaterThan(0);
  });

  it('stands palms, umbrellas, bar canopies and glass-block bars on the deck', () => {
    const deck: [number, number][] = [pt(156.6, -1055), pt(165.9, -1053.7), pt(164, -1040), pt(155, -1041.5)];
    const [c0, c1, bar] = [at(157, -1048), at(160, -1045), at(162, -1043)];
    const r = bare({
      site: [
        { type: 'deck', outline: deck, h: 0.45 },
        { type: 'palm', ...at(160, -1050), h: 10 },
        { type: 'palm', ...at(170, -1030) },
        { type: 'umbrella', ...at(161, -1045), colour: 'accent', table: true },
        { type: 'canopy', outline: [pt(157, -1048), pt(160, -1048), pt(160, -1045), pt(157, -1045)], h: 3 },
        { type: 'bar', ...bar, w: 3, d: 0.8, yaw: 0, front: 'glassblock' },
      ],
    });
    const b = new DecoBuilder();
    b.add(r, FOOTPRINT.outline);
    // Palms are placed (the view instances the game's palm), on the deck or the ground, at their height.
    expect(b.palms).toHaveLength(2);
    expect(b.palms[0]).toMatchObject({ ...at(160, -1050), h: 10 });
    expect(b.palms[0]!.y).toBeCloseTo(0.45, 5);
    expect(b.palms[1]!.y).toBeCloseTo(0, 5);
    expect(b.palms[1]!.h).toBe(9);
    const parts = b.finish();
    // The canopy's roof stands 3 m over the deck.
    const paint = parts.get('paint')!;
    let roof = 0;
    for (let i = 0; i < count(paint); i++) {
      const [x, y, z] = vtx(paint, i);
      if (x > c0.x - 0.1 && x < c1.x + 0.1 && z > c0.z - 0.1 && z < c1.z + 0.1 && Math.abs(y - 3.45) < 1e-3) roof++;
    }
    expect(roof).toBeGreaterThan(0);
    // The glass-block bar's sides are lit glass round its box.
    const glass = parts.get('glass')!;
    let block = 0, glassTop = -Infinity;
    for (let i = 0; i < count(glass); i++) {
      const [x, y, z] = vtx(glass, i);
      if (Math.abs(x - bar.x) < 1.6 && Math.abs(z - bar.z) < 0.5) {
        block++;
        glassTop = Math.max(glassTop, y);
        expect(col(glass, i)[0]).toBeCloseTo(0.8, 5);
      }
    }
    expect(block).toBe(16);
    expect(glassTop).toBeCloseTo(0.45 + 1.1, 4);
    expect(checkFacade(r, FOOTPRINT.outline, FOOTPRINT.roofM)).toEqual([]);
  });

  it('runs a pylon back by its depth and stacks its stepped top', () => {
    const r = bare({ faces: [{ edge: 7, features: [{ type: 'pylon', u0: 10, u1: 14, y1: 14, out: 0.3, depth: 2, steps: [{ inset: 0.5, h: 0.8 }, { inset: 0.5, h: 0.6 }] }] }] });
    const wall = buildDeco(r, FOOTPRINT.outline).get('wall')!;
    let top = -Infinity;
    let back = Infinity;
    for (let i = 0; i < count(wall); i++) {
      const [x, y, z] = vtx(wall, i);
      const o = (x - front.x) * front.nx + (z - front.z) * front.nz;
      const u = (x - front.x) * front.ux + (z - front.z) * front.uz;
      if (u < 9.9 || u > 14.1) continue;
      top = Math.max(top, y);
      if (y > 13) back = Math.min(back, o);
    }
    // 14 m, its 0.12 m coping, two steps and their 0.08 m copings.
    expect(top).toBeCloseTo(14 + 0.12 + 0.8 + 0.08 + 0.6 + 0.08, 3);
    expect(back).toBeLessThan(-2);
  });
});

describe('the shipped hero records (assets/miami/facades) through the kit', () => {
  it('builds each on its footprint: finite, wound to its normals, inside the triangle budget, its signs packed', async () => {
    const original = ['colony', 'breakwater', 'clevelander', 'cardozo'];
    const records = (await loadFacadeRecords()).filter(r => original.includes(r.key));
    expect(records.map(r => r.key).sort()).toEqual(original.sort());
    const shippedFootprints = await loadHeroFootprints(records.map((r) => r.buildingId));
    const atlas = new SignAtlas();
    const b = new DecoBuilder();
    for (const shippedRecord of records) {
      // Placed in the world as the view places them (both are packet-local as shipped).
      const r = placeFacade(shippedRecord);
      const local = shippedFootprints.get(r.buildingId);
      expect(local, `${r.key}: no footprint ${r.buildingId} in hero-footprints.json`).toBeDefined();
      const fp = placeFootprint(local!);
      expect(checkFacade(r, fp.outline, fp.roofM)).toEqual([]);
      b.add(r, fp.outline, { atlas, halos: true });
    }
    const parts = b.finish();
    let tris = 0;
    for (const [slot, p] of parts) {
      for (const a of [p.position, p.normal, p.uv, p.color, ...(p.extra ? [p.extra] : [])]) expect(finite(a), `${slot}: a value is not finite`).toBe(true);
      tris += p.index.length / 3;
      // Every triangle faces the way its vertex normals do (degenerate ones, a pane fan's doubled corner, aside).
      let against = 0;
      for (let t = 0; t < p.index.length; t += 3) {
        const [ia, ib, ic] = [p.index[t]!, p.index[t + 1]!, p.index[t + 2]!];
        const v = (i: number) => new THREE.Vector3(p.position[i * 3]!, p.position[i * 3 + 1]!, p.position[i * 3 + 2]!);
        const n = (i: number) => new THREE.Vector3(p.normal[i * 3]!, p.normal[i * 3 + 1]!, p.normal[i * 3 + 2]!);
        const face = v(ib).sub(v(ia)).cross(v(ic).sub(v(ia)));
        if (face.length() < 1e-6) continue;
        if (face.dot(n(ia).add(n(ib)).add(n(ic))) < 0) against++;
      }
      expect(against, `${slot}: ${against} triangles wound against their normals`).toBe(0);
    }
    // All four heroes, detail included (what Low draws within 150 m): under 80k triangles.
    expect(tris).toBeLessThan(80_000);
    // The palms stand on the site, a sane number at a palm's height.
    expect(b.palms.length).toBeLessThanOrEqual(24);
    for (const p of b.palms) {
      expect(Number.isFinite(p.x + p.y + p.z + p.yaw)).toBe(true);
      expect(p.h).toBeGreaterThan(3);
      expect(p.h).toBeLessThan(20);
    }
    // Every sign fits the one atlas at full size: none shrunk, none left out.
    expect(atlas.signs).toBeGreaterThan(4);
    const layout = atlas.layout();
    expect(layout.dropped).toEqual([]);

    expect(layout.scale).toBe(1);
  });

  it('packs every shipped sign at full size in its own district atlas', async () => {
    for (const district of HERO_DISTRICTS) {
      const atlas = new SignAtlas();
      const builder = new DecoBuilder();
      for (const { record, footprint, tile } of await district.load()) {
        expect(district.tiles).toContain(tile);
        expect(record.buildingId).toBe(footprint.id);
        const r = placeFacade(record);
        const fp = placeFootprint(footprint);
        expect(checkFacade(r, fp.outline, fp.roofM)).toEqual([]);
        builder.add(r, fp.outline, { atlas, halos: true });
      }
      const layout = atlas.layout();
      expect(layout.dropped, district.id).toEqual([]);
      expect(layout.scale, district.id).toBe(1);
      // At most 2048 x 1024 today (8 MB): a 2048 px square means per-tile atlases are due.
      expect(atlas.width * atlas.height, district.id).toBeLessThanOrEqual(2048 * 1024);
      const { width, height } = atlas;
      expect(atlas.layout(), district.id).toEqual(layout);
      expect([atlas.width, atlas.height], district.id).toEqual([width, height]);

      // Use the packed dimensions, including fins turned sideways and the four fixed patches.
      // Two pixels around each item leave four pixels between neighbours.
      expect(layout.rects, district.id).toHaveLength(atlas.signs + 4);
      expect(layout.rects, district.id).not.toContain(null);
      const padded = layout.rects.map((rect) => {
        const [x, y, w, h] = rect!;
        return { left: x - 2, top: y - 2, right: x + w + 2, bottom: y + h + 2 };
      });
      const overlaps: [number, number][] = [];
      for (const [i, a] of padded.entries()) {
        expect(a.left >= 0 && a.top >= 0 && a.right <= width && a.bottom <= height, `${district.id} item ${i}`).toBe(true);
        for (let j = 0; j < i; j++) {
          const b = padded[j]!;
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) overlaps.push([j, i]);
        }
      }
      expect(overlaps, district.id).toEqual([]);
    }
  });

  it('grows the sign atlas to 2048 x 1024 before it shrinks a sign, and lays out inside it', () => {
    const atlas = new SignAtlas();
    const art = (text: string): DecoSignArt => ({ text, colour: '#ff3366', style: 'letters', glow: 1, vertical: false, panel: '', day: '#ffffff', tube: true });
    // Seven 9 x 1.1 m signs (810 x 99 px each) and two 960 px fins: about 1.2 x 1024 px squared, so not 1024 px.
    for (let i = 0; i < 7; i++) atlas.sign(art(`SIGN ${i}`), 9, 1.1);
    for (let i = 0; i < 2; i++) atlas.sign({ ...art(`FIN ${i}`), vertical: true }, 1.2, 12);
    for (let i = 0; i < 6; i++) atlas.sign(art(`WIDE ${i}`), 10.6, 1.4);
    const layout = atlas.layout();
    expect(layout.scale).toBe(1);
    expect(layout.dropped).toEqual([]);
    expect([atlas.width, atlas.height]).toEqual([2048, 1024]);
    for (const r of layout.rects) {
      const [x, y, w, h] = r!;
      expect(x + w).toBeLessThanOrEqual(2048);
      expect(y + h).toBeLessThanOrEqual(1024);
    }
    // A few signs stay in 1024 px.
    const small = new SignAtlas();
    small.sign(art('ONE'), 4, 1);
    small.layout();
    expect([small.width, small.height]).toEqual([1024, 1024]);
  });

  it('uses the space across two adjacent gaps before shrinking lettering', () => {
    // With gutters the last row needs 32 + 24 px. A cut after the 44 px second row
    // splits the free space below it and strands the final sign.
    const layout = layoutAtlas([[52, 24], [40, 16], [28, 12], [20, 8]], 0, 64);
    expect(layout.scale).toBe(1);
    expect(layout.dropped).toEqual([]);
    expect(layout.rects.map(r => r?.slice(2))).toEqual([[52, 24], [40, 16], [28, 12], [20, 8]]);
  });

  it('shrinks the signs to fit the atlas, and past that leaves out only the signs that still do not fit', () => {
    const fixed: [number, number][] = [[32, 32], [256, 64], [128, 128], [8, 8]];
    // Shrinks: eight 500 px signs don't fit 1024 px at full size.
    const shrunk = layoutAtlas([...fixed, ...Array.from({ length: 8 }, (): [number, number] => [500, 300])], 4);
    expect(shrunk.scale).toBeLessThan(1);
    expect(shrunk.dropped).toEqual([]);
    // Far too many: the fixed items and most signs stay, the rest are dropped (never a throw).
    const many = layoutAtlas([...fixed, [900, 900], ...Array.from({ length: 300 }, (): [number, number] => [400, 200])], 4);
    expect(many.dropped.length).toBeGreaterThan(0);
    expect(many.dropped.every((i) => i >= 4)).toBe(true);
    expect(many.rects.slice(0, 4).every((r) => r !== null)).toBe(true);
    expect(many.rects.filter((r) => r !== null).length).toBeGreaterThan(20);
    // Placed rects stay inside the atlas and never overlap.
    const placed = many.rects.filter((r): r is [number, number, number, number] => r !== null);
    for (const [x, y, w, h] of placed) expect(x >= 0 && y >= 0 && x + w <= 1024 && y + h <= 1024).toBe(true);
    for (let i = 0; i < placed.length; i++)
      for (let j = i + 1; j < placed.length; j++) {
        const [a, c] = [placed[i]!, placed[j]!];
        expect(a[0] < c[0] + c[2] && c[0] < a[0] + a[2] && a[1] < c[1] + c[3] && c[1] < a[1] + a[3]).toBe(false);
      }
    // A sign left out maps to the blank cell, so its quads draw nothing (a 512 px atlas grows to 1024 px at most).
    const atlas = new SignAtlas(512);
    const art = (text: string) => ({ text, colour: '#ff0000', style: 'letters' as const, glow: 3, vertical: false, panel: '#ffffff', day: '#800000', tube: true });
    const letters = 'ABCDEFGHIJKLMNOP';
    const uvs = [...letters].map((t) => new Float32Array(atlas.sign(art(t), 10, 10).slice(0, 2)));
    const laid = atlas.layout();
    expect([atlas.width, atlas.height]).toEqual([1024, 1024]);
    expect(atlas.dropped.length).toBeGreaterThan(0);
    expect(atlas.dropped.length).toBeLessThan(letters.length);
    const blank = laid.rects[3]!;
    for (const [k, uv] of uvs.entries()) {
      atlas.remap(uv);
      const [x, y] = [uv[0]! * atlas.width, (1 - uv[1]!) * atlas.height];
      const inBlank = x >= blank[0] && x <= blank[0] + blank[2] && y >= blank[1] && y <= blank[1] + blank[3];
      expect(inBlank, `sign ${k}`).toBe(atlas.dropped.includes(letters[k]!));
    }
  });
});

describe('the Deco kit, MI6 extensions (stripes, lettering, motifs, glazed corners, raised bays, flagpoles, cars)', () => {
  // A bare record on the fixture's footprint: blank walls all round, and only what a test adds.
  const bare = (over: Partial<FacadeRecord>): FacadeRecord =>
    ({ ...record, faces: [], corners: [], site: [], defaultFace: { windows: 'none' }, wash: undefined, rooftop: { units: 0, bulkhead: false }, ...over }) as unknown as FacadeRecord;
  const frames = faceFrames(FOOTPRINT.outline);
  const LEN = frames[7]!.length;
  const build = (r: FacadeRecord, opts = {}) => buildDeco(r, FOOTPRINT.outline, opts);
  const errors = (r: FacadeRecord) => checkFacade(r, FOOTPRINT.outline, FOOTPRINT.roofM);
  const tris = (p: DecoPart | undefined) => (p ? p.index.length / 3 : 0);
  /** Vertex i in face e's frame: [u along the wall, y, out of its plane]. */
  const inFace = (e: number, p: DecoPart, i: number): [number, number, number] => {
    const f = frames[e]!;
    const [x, y, z] = vtx(p, i);
    return [(x - f.x) * f.ux + (z - f.z) * f.uz, y, (x - f.x) * f.nx + (z - f.z) * f.nz];
  };
  /** The vertices painted pure red (what the tests colour their feature), in face e's frame. */
  const reds = (e: number, p: DecoPart | undefined): [number, number, number][] => {
    const out: [number, number, number][] = [];
    if (p) for (let i = 0; i < count(p); i++) if (col(p, i)[0] > 0.2 && col(p, i)[1] < 0.02 && col(p, i)[2] < 0.02) out.push(inFace(e, p, i));
    return out;
  };
  const span = (v: number[]): [number, number] => [Math.min(...v), Math.max(...v)];
  const RED = '#ff0000';
  const plainFront = bare({ faces: [{ edge: 7, windows: 'none' }] });
  const withFront = (features: Feature[], face: Record<string, unknown> = { windows: 'none' }) => bare({ faces: [{ edge: 7, ...face, features }] as NonNullable<FacadeRecord['faces']> });

  it('carries neon from the sidewalk into the parking lane and stops the added spill at the wall', () => {
    // A plain front isolates the two ground spots from the separate glow under signs and ledges.
    const hotel = bare({ key: 'colony', wash: { strength: 1 } });
    const halo = build(hotel, { oceanDrive: true, halos: true }).get('halo')!;
    expect(count(halo)).toBe(8); // One quad per pool on flat ground.
    const depth = (i: number) => inFace(7, halo, i)[2];
    const lane = span([0, 1, 2, 3].map(depth));
    const sidewalk = span([4, 5, 6, 7].map(depth));
    expect(lane[1]).toBeCloseTo(19.5, 2);
    expect(sidewalk[0]).toBeCloseTo(0, 2);
    expect(sidewalk[1]).toBeCloseTo(18.2, 2);
    expect(col(halo, 0)[2]).toBeCloseTo(0.17);
    expect(col(halo, 4)[2]).toBeCloseTo(0.26);
  });

  it('paints a vertical stripe a few millimetres proud of the surface it is on, or runs it as a neon tube with a day colour', () => {
    const stripe: Feature = { type: 'stripe', u: 10, y0: 5, y1: 10, w: 0.2, colour: RED };
    const r = withFront([stripe]);
    expect(errors(r)).toEqual([]);
    const parts = build(r);
    const paint = reds(7, parts.get('wall'));
    expect(paint.length).toBeGreaterThanOrEqual(4);
    expect(span(paint.map((v) => v[0]))).toEqual([expect.closeTo(9.9, 2), expect.closeTo(10.1, 2)]);
    expect(span(paint.map((v) => v[1]))).toEqual([expect.closeTo(5, 2), expect.closeTo(10, 2)]);
    // Flat, 15 mm proud: no z-fight with the stucco, no rib.
    expect(span(paint.map((v) => v[2]))).toEqual([expect.closeTo(0.015, 2), expect.closeTo(0.015, 2)]);
    // A few quads (cut where the wall's baked shading bends), nothing in the neon or halo slots.
    const added = tris(parts.get('wall')) - tris(build(plainFront).get('wall'));
    expect(added).toBeGreaterThanOrEqual(2);
    expect(added).toBeLessThanOrEqual(12);
    expect(parts.get('neon')).toBeUndefined();
    // On a proud bay it sits on the bay's surface, not the face plane behind it.
    const proud = withFront([stripe], { bays: [{ w: 0, windows: 'none', out: 0.3 }] });
    expect(span(reds(7, build(proud).get('wall')).map((v) => v[2]))).toEqual([expect.closeTo(0.315, 2), expect.closeTo(0.315, 2)]);
    // Deeper than 3 cm it is a rib with flanks.
    const rib = reds(7, build(withFront([{ ...stripe, out: 0.1 }])).get('wall'));
    expect(span(rib.map((v) => v[2]))).toEqual([expect.closeTo(-0.02, 2), expect.closeTo(0.1, 2)]);

    // Neon: a tube in the neon slot (with its halo card where the tier has no bloom), the wall untouched.
    const asked: string[] = [];
    const atlas: DecoAtlas = { ...PLAIN_ATLAS, swatch: (hex) => (asked.push(hex), [0.25, 0.75]) };
    const tube = (day?: string) => build(withFront([{ type: 'stripe', u: 10, y0: 5, y1: 10, colour: RED, neon: true, glow: 1.5, ...(day ? { day } : {}) }]), { atlas, halos: true });
    const lit = tube();
    expect(tris(lit.get('wall'))).toBe(tris(build(plainFront).get('wall')));
    const neon = lit.get('neon')!;
    expect(span(Array.from({ length: count(neon) }, (_, i) => inFace(7, neon, i)[1]))).toEqual([expect.closeTo(5, 2), expect.closeTo(10, 2)]);
    for (let i = 0; i < count(neon); i++) {
      expect(Math.abs(inFace(7, neon, i)[0] - 10)).toBeLessThan(0.05);
      expect(inFace(7, neon, i)[2]).toBeGreaterThan(0.03);
      // A plain tube: the white texel, its glow, not sign art.
      expect([neon.uv[i * 2], neon.uv[i * 2 + 1], neon.extra![i * 2], neon.extra![i * 2 + 1]]).toEqual([0.5, 0.5, 0.5, 0]);
    }
    expect(count(lit.get('halo')!)).toBe(4);
    expect(asked).toEqual([]);
    // With a day colour: mapped to that colour's swatch and lit as a sign's letter face (unlit by day, its glow at night).
    const day = tube('#e0e0e0').get('neon')!;
    expect(asked).toEqual(['#e0e0e0']);
    for (let i = 0; i < count(day); i++) {
      expect([day.uv[i * 2], day.uv[i * 2 + 1], day.extra![i * 2 + 1]]).toEqual([0.25, 0.75, 1]);
      expect(day.extra![i * 2]).toBeCloseTo(0.5 / FACE_GLOW, 5);
    }
    // A neon line takes a day colour the same way; without one it is as it always was.
    const line = (dayOf?: string) => build(withFront([{ type: 'neonLine', u0: 3, u1: 9, y: 3.5, colour: RED, ...(dayOf ? { day: dayOf } : {}) }]), { atlas }).get('neon')!;
    expect([line().uv[0], line().extra![0], line().extra![1]]).toEqual([0.5, 1, 0]);
    expect([line('#e0e0e0').uv[0], line('#e0e0e0').extra![1]]).toEqual([0.25, 1]);
    // So do the edge tubes of a fin and a canopy (`neonDay`).
    for (const ft of [{ type: 'fin', u: 10, w: 0.4, out: 1, y0: 5, y1: 11, neon: RED }, { type: 'canopy', u0: 8, u1: 14, y: 3, out: 2, neon: RED }] as Feature[]) {
      const edge = (dayOf?: string) => build(withFront([{ ...ft, ...(dayOf ? { neonDay: dayOf } : {}) } as Feature]), { atlas }).get('neon')!;
      expect([edge().uv[0], edge().extra![0], edge().extra![1]], ft.type).toEqual([0.5, 1, 0]);
      const pale = edge('#e0e0e0');
      for (let i = 0; i < count(pale); i++) expect([pale.uv[i * 2], pale.extra![i * 2 + 1]], ft.type).toEqual([0.25, 1]);
    }

    expect(errors(withFront([{ ...stripe, y1: 4 }])).join()).toMatch(/y1 must be above y0/);
    expect(errors(withFront([{ ...stripe, day: '#ffffff' }])).join()).toMatch(/not neon/);
    expect(errors(withFront([{ type: 'stripe', u: 10, y0: 5, y1: 10, w: 0.6, colour: RED, neon: true }])).join()).toMatch(/tube up to 0.2/);
  });

  it('letters a wall in flat paint, stacked down it: no tube, no glow, no halo', () => {
    const sign = (glow: number | undefined, size: { w: number; h: number } = { w: 0.9, h: 5 }) =>
      withFront([{ type: 'sign', u: 6, y: 4, ...size, sign: { text: 'AB', colour: '#1f7a6c', vertical: true, ...(glow === undefined ? {} : { glow }) } }]);
    const asked: [DecoSignArt, number, number][] = [];
    const atlas: DecoAtlas = { ...PLAIN_ATLAS, sign: (art, w, h) => (asked.push([art, w, h]), [0, 0, 1, 1]) };
    expect(errors(sign(0))).toEqual([]);
    const parts = build(sign(0), { atlas, halos: true });
    const neon = parts.get('neon')!;
    // One quad on the wall, as tall and narrow as the record says, flagged as sign art with no glow at all.
    expect(count(neon)).toBe(4);
    const at = [0, 1, 2, 3].map((i) => inFace(7, neon, i));
    expect(span(at.map((v) => v[0]))).toEqual([expect.closeTo(5.55, 2), expect.closeTo(6.45, 2)]);
    expect(span(at.map((v) => v[1]))).toEqual([expect.closeTo(4, 2), expect.closeTo(9, 2)]);
    expect(Math.max(...at.map((v) => v[2]))).toBeLessThan(0.1);
    expect([neon.extra![0], neon.extra![1]]).toEqual([0, 1]);
    expect(parts.get('halo')).toBeUndefined();
    // The atlas paints it stacked, in its own colour by day (paint is what it is), with no tube round the letters.
    expect(asked).toHaveLength(1);
    expect(asked[0]![0]).toMatchObject({ text: 'AB', vertical: true, glow: 0, day: '#1f7a6c', colour: '#1f7a6c' });
    expect(asked[0]!.slice(1)).toEqual([0.9, 5]);
    // The same sign lit has its halo.
    expect(count(build(sign(3), { atlas, halos: true }).get('halo')!)).toBe(4);
    // Stacked letters need a tall sign.
    expect(errors(sign(0, { w: 5, h: 0.9 })).join()).toMatch(/vertical sign "AB" is wider/);
  });

  it('runs motifs between two points: few triangles each, slightly proud of the surface they are on, lit only when asked', () => {
    const run = (shape: MotifShape | MotifShape[], extra: Record<string, unknown> = {}) =>
      withFront([{ type: 'motif', shape, u0: 4, y0: 6, u1: 12, y1: 8, count: 5, size: 0.5, colour: RED, ...extra } as Feature]);
    const base = tris(build(plainFront).get('wall'));
    const each: Record<MotifShape, number> = { disc: 8, octagon: 6, diamond: 2, square: 2, chevron: 4, scallop: 16 };
    expect(Object.keys(each).sort()).toEqual([...MOTIF_SHAPES].sort());
    for (const shape of MOTIF_SHAPES) {
      const r = run(shape);
      expect(errors(r), shape).toEqual([]);
      const wall = build(r).get('wall')!;
      expect(tris(wall) - base, shape).toBe(each[shape] * 5);
      const at = reds(7, wall);
      // Evenly from the first point to the last, each within its size of its centre, 2 cm proud.
      const [u0, u1] = span(at.map((v) => v[0]));
      const [y0, y1] = span(at.map((v) => v[1]));
      expect(u0, shape).toBeGreaterThanOrEqual(4 - 0.28);
      expect(u0, shape).toBeLessThan(4 - 0.2);
      expect(u1, shape).toBeGreaterThan(12 + 0.2);
      expect(u1, shape).toBeLessThanOrEqual(12 + 0.28);
      expect(y0, shape).toBeGreaterThanOrEqual(6 - 0.28);
      expect(y1, shape).toBeLessThanOrEqual(8 + 0.28);
      expect(span(at.map((v) => v[2])), shape).toEqual([expect.closeTo(0.02, 2), expect.closeTo(0.02, 2)]);
    }
    // Shapes alternate along the run.
    expect(tris(build(run(['disc', 'diamond'])).get('wall')) - base).toBe(3 * 8 + 2 * 2);
    // Well proud, a convex shape gets a rim (a disc: ten more quads).
    const rim = build(run('disc', { out: 0.05 })).get('wall')!;
    expect(tris(rim) - base).toBe(5 * (8 + 20));
    expect(span(reds(7, rim).map((v) => v[2]))).toEqual([expect.closeTo(0, 2), expect.closeTo(0.05, 2)]);
    // A chevron points down unless turned.
    const tip = (point?: string) => {
      const at = reds(7, build(withFront([{ type: 'motif', shape: 'chevron', u0: 10, y0: 8, size: 1, h: 0.6, colour: RED, ...(point ? { point } : {}) } as Feature])).get('wall'));
      const low = at.reduce((a, b) => (b[1] < a[1] ? b : a));
      const high = at.reduce((a, b) => (b[1] > a[1] ? b : a));
      return [low, high] as const;
    };
    expect(tip()[0][0]).toBeCloseTo(10, 2);
    expect(tip()[0][1]).toBeCloseTo(7.7, 2);
    expect(tip('up')[1][0]).toBeCloseTo(10, 2);
    expect(tip('up')[1][1]).toBeCloseTo(8.3, 2);
    // On a pylon they sit on the pylon's face; an unlit porthole disc does too.
    const pylon: Feature = { type: 'pylon', u0: 9, u1: 11, y1: 13, out: 0.25, depth: 1 };
    const on = build(withFront([pylon, { type: 'motif', shape: 'diamond', u0: 10, y0: 8, size: 0.6, colour: RED }, { type: 'porthole', u: 10, y: 10, r: 0.3, lit: false, colour: RED }]));
    expect(span(reds(7, on.get('wall')).map((v) => v[2]))).toEqual([expect.closeTo(0.27, 2), expect.closeTo(0.27, 2)]);
    expect(span(reds(7, on.get('metal')).map((v) => v[2]))).toEqual([expect.closeTo(0.25, 2), expect.closeTo(0.31, 2)]);
    // Lit: the same shapes in the neon slot (emissive, the white texel), nothing added to the stucco.
    const lit = build(run('scallop', { glow: 2 }));
    expect(tris(lit.get('wall'))).toBe(base);
    const neon = lit.get('neon')!;
    expect(tris(neon)).toBe(16 * 5);
    expect([neon.uv[0], neon.uv[1], neon.extra![1]]).toEqual([0.5, 0.5, 0]);
    expect(neon.extra![0]).toBeCloseTo(2 / 3, 5);
    // With a day colour they are painted that by day and lit only at night, as a sign's letter faces are.
    const swatch: DecoAtlas = { ...PLAIN_ATLAS, swatch: () => [0.25, 0.75] };
    const dayLit = build(run('scallop', { glow: 2, day: '#40c0c0' }), { atlas: swatch }).get('neon')!;
    expect([dayLit.uv[0], dayLit.uv[1], dayLit.extra![1]]).toEqual([0.25, 0.75, 1]);
    expect(dayLit.extra![0]).toBeCloseTo(2 / 3 / FACE_GLOW, 5);
    expect(errors(run('scallop', { glow: 2, day: '#40c0c0' }))).toEqual([]);
    expect(errors(run('scallop', { day: '#40c0c0' })).join()).toMatch(/has a day colour but no glow/);

    expect(errors(run('star' as MotifShape)).join()).toMatch(/motif shape "star" is not one of/);
    expect(errors(run('disc', { u1: undefined })).join()).toMatch(/needs its far end/);
    expect(errors(run('disc', { count: 500 })).join()).toMatch(/count 500/);
    expect(errors(run('disc', { size: 19 })).join()).toMatch(/motif size 19/);
    // Untyped JSON: an unknown direction or a negative size is reported, not drawn some default way.
    expect(errors(run('chevron', { point: 'sideways' })).join()).toMatch(/points 'sideways'/);
    expect(errors(run('chevron', { thick: -0.1 })).join()).toMatch(/negative out, glow or thick/);
    expect(errors(withFront([{ type: 'stripe', u: 10, y0: 5, y1: 10, colour: RED, out: -0.2 }])).join()).toMatch(/stripe at u 10 has a negative out/);
    expect(errors(withFront([{ type: 'fin', u: 10, y0: 5, y1: 10, out: 0.5, from: 'roof' } as unknown as Feature])).join()).toMatch(/stands from 'roof'/);
  });

  // The south-west corner (vertex 2): edge 1's right end meets edge 2's left end, square and sharp.
  const [n1, n2] = [frames[1]!, frames[2]!];
  const V2 = FOOTPRINT.outline[2]!;
  const cornerRecord = (a: Partial<Bay>, b: Partial<Bay>, over: Partial<FacadeRecord> = {}) =>
    bare({
      litShare: 1,
      faces: [
        { edge: 1, bays: [{ w: 0, windows: 'none' }, { w: 3, windows: 'corner', ...a }] },
        { edge: 2, bays: [{ w: 3, windows: 'corner', ...b }, { w: 0, windows: 'none' }] },
      ],
      ...over,
    });
  /** How near a part comes (in plan) to the corner pushed out by `out` on both faces. */
  const nearCorner = (p: DecoPart, out: number, above = 0): number => {
    const [cx, cz] = [V2[0] + (n1.nx + n2.nx) * out, V2[1] + (n1.nz + n2.nz) * out];
    let best = Infinity;
    for (let i = 0; i < count(p); i++) if (vtx(p, i)[1] >= above) best = Math.min(best, Math.hypot(vtx(p, i)[0] - cx, vtx(p, i)[2] - cz));
    return best;
  };

  /** How far along face e the glass above the ground storey runs, from its first pane's start to its last pane's end. */
  const glassRun = (e: number, p: DecoPart): [number, number] => {
    const us: number[] = [];
    for (let i = 0; i < count(p); i++) {
      const v = inFace(e, p, i);
      if (v[1] > 4.5 && Math.abs(v[2]) < 0.3 && v[0] > 0.01 && v[0] < frames[e]!.length - 0.01) us.push(v[0]);
    }
    return span(us);
  };

  it('wraps corner windows round a sharp square corner: glass to the corner on both faces, lit as one room', () => {
    const r = cornerRecord({}, {});
    expect(errors(r)).toEqual([]);
    const glass = build(r).get('glass')!;
    // Glass meets at the corner (a slim post between the two panes, no stucco pier).
    // Each face's pane runs on into the other's glass plane (17 cm in from the wall): they meet, with a slim post
    // between them and no stucco pier.
    const [run1, run2] = [glassRun(1, glass), glassRun(2, glass)];
    expect(frames[1]!.length - run1[1]).toBeCloseTo(0.17, 2);
    expect(run2[0]).toBeCloseTo(0.17, 2);
    expect(nearCorner(glass, 0, 4.5)).toBeLessThan(0.25);
    // A corner window whose neighbour round the corner is not one stops short at a pier, as before.
    const pier = build(cornerRecord({}, { windows: 'single' })).get('glass')!;
    expect(frames[1]!.length - glassRun(1, pier)[1]).toBeGreaterThan(0.28);
    expect(nearCorner(pier, 0, 4.5)).toBeGreaterThan(0.3);
    // One room behind both faces: each storey's panes share one lit value (every room is lit here, each at its own brightness).
    for (const s of [1, 2]) {
      const y0 = record.groundM + (s - 1) * record.floorToFloorM;
      const lit = new Set<number>();
      for (let i = 0; i < count(glass); i++) if (vtx(glass, i)[1] > y0 && vtx(glass, i)[1] < y0 + record.floorToFloorM) lit.add(col(glass, i)[0]);
      expect([...lit], `storey ${s}`).toHaveLength(1);
      expect([...lit][0]).toBeGreaterThanOrEqual(0.55);
    }
    // The mismatched pair rolls each face's room apart.
    const apart = new Set<number>();
    for (let i = 0; i < count(pier); i++) if (vtx(pier, i)[1] > record.groundM && vtx(pier, i)[1] < record.groundM + record.floorToFloorM) apart.add(col(pier, i)[0]);
    expect(apart.size).toBe(2);
  });

  it('runs two equally proud end bays on to meet at the corner (a projecting corner bay), drawn and solid', () => {
    const r = cornerRecord({ out: 0.3 }, { out: 0.3 });
    expect(errors(r)).toEqual([]);
    const parts = build(r);
    // The stucco and the glass reach the proud corner; nothing is left open behind it.
    expect(nearCorner(parts.get('wall')!, 0.3)).toBeLessThan(1e-3);
    expect(nearCorner(parts.get('glass')!, 0.3, 4.5)).toBeLessThan(0.25);
    // The collider fills the corner too: a point inside the projection, beyond both faces' planes.
    const probe: [number, number] = [V2[0] + (n1.nx + n2.nx) * 0.2, V2[1] + (n1.nz + n2.nz) * 0.2];
    const holds = (rec: FacadeRecord) => heroColliders(rec, FOOTPRINT).filter((s) => s.kind === 'bay' && pointIn(s.rings[0]!, probe[0], probe[1])).length;
    expect(holds(r)).toBeGreaterThan(0);
    // Unequal bays (or one flush) keep to their own faces, as they always did: no fill, drawn or solid.
    const uneven = cornerRecord({ out: 0.3, windows: 'none' }, { windows: 'none' });
    expect(errors(uneven)).toEqual([]);
    expect(holds(uneven)).toBe(0);
    expect(nearCorner(build(uneven).get('wall')!, 0.3)).toBeGreaterThan(0.25);
    // What the kit cannot wrap, checkFacade names.
    expect(errors(cornerRecord({ out: 0.3 }, { out: 0.1 })).join()).toMatch(/corner windows at vertex 2: the end bays of edges 1 and 2 are out by 0.3 and 0.1 m \(they must match/);
    expect(errors(cornerRecord({ out: -0.2 }, { out: -0.2 })).join()).toMatch(/recessed end bays cannot wrap a corner/);
    // A corner that is not square (here a skewed pentagon) cannot be wrapped either.
    const skew: [number, number][] = [[0, 0], [20, 0], [26, 10], [20, 20], [0, 20]];
    const onSkew = { ...cornerRecord({}, {}), faces: [{ edge: 0, bays: [{ w: 0, windows: 'none' }, { w: 3, windows: 'corner' }] }, { edge: 1, bays: [{ w: 3, windows: 'corner' }, { w: 0, windows: 'none' }] }] } as unknown as FacadeRecord;
    const skewErrs = [...checkFacade(onSkew, skew, FOOTPRINT.roofM), ...checkFacade(onSkew, [...skew].reverse(), FOOTPRINT.roofM)].join();
    expect(skewErrs).toMatch(/not a square convex corner of one volume/);
  });

  it('builds the storeys a raised bay lists above the main roof, and says why when they do not fit', () => {
    const raised = (windows: WindowKind[], top?: number) =>
      bare({ faces: [{ edge: 7, bays: [{ w: 0, windows: 'none' }, { w: 4, out: 0.35, ...(top ? { top } : {}), windows }, { w: 0, windows: 'none' }] }] });
    const r = raised(['door', 'pair', 'pair', 'pair'], 15.2);
    expect(errors(r)).toEqual([]);
    const glass = build(r).get('glass')!;
    const over: [number, number, number][] = [];
    for (let i = 0; i < count(glass); i++) if (vtx(glass, i)[1] > FOOTPRINT.roofM + 0.4) over.push(inFace(7, glass, i));
    // A window above the roof, in the bay (its glass set back in the bay's proud wall).
    expect(over.length).toBeGreaterThanOrEqual(4);
    expect(Math.max(...over.map((v) => v[1]))).toBeLessThan(15.2);
    for (const v of over) {
      expect(Math.abs(v[0] - LEN / 2)).toBeLessThan(2);
      expect(v[2]).toBeGreaterThan(0.1);
      expect(v[2]).toBeLessThanOrEqual(0.35);
    }
    // The same bay listing only the face's storeys has none.
    const same = build(raised(['door', 'pair', 'pair'], 15.2)).get('glass')!;
    expect(Math.max(...Array.from({ length: count(same) }, (_, i) => vtx(same, i)[1]))).toBeLessThan(FOOTPRINT.roofM);
    // Not built: the reason.
    expect(errors(raised(['door', 'pair', 'pair', 'pair'])).join()).toMatch(/edge 7 bay 1 lists windows for 4 storeys but builds 3: the face has 3 and the bay has no raised top/);
    expect(errors(raised(['door', 'pair', 'pair', 'pair'], 13)).join()).toMatch(/lists windows for 4 storeys but builds 3: storey 3 tops out at [\d.]+ m, over the bay's top \(13 m\)/);
    // An unlit porthole disc on a proud bay sits on the bay's surface.
    const disc = build(bare({ faces: [{ edge: 7, bays: [{ w: 0, windows: 'none' }, { w: 4, out: 0.4, windows: 'none' }, { w: 0, windows: 'none' }], features: [{ type: 'porthole', u: LEN / 2, y: 9, r: 0.3, lit: false, colour: RED }] }] }));
    expect(span(reds(7, disc.get('metal')).map((v) => v[2]))).toEqual([expect.closeTo(0.4, 2), expect.closeTo(0.46, 2)]);
  });

  it('stands a flagpole on the roof or the site: a slim pole and a small flag, detail only, no collider', () => {
    const onRoof = withFront([{ type: 'flagpole', u: 10, out: -1.2, h: 4.5, colour: RED, flag: RED }]);
    const w = at(171, -1033.5);
    const onSite = bare({ faces: [{ edge: 7, windows: 'none' }], site: [{ type: 'flagpole', x: w.x, z: w.z, h: 6, colour: RED, flag: RED }] });
    expect(errors(onRoof)).toEqual([]);
    expect(errors(onSite)).toEqual([]);
    const plain = build(plainFront);
    for (const [r, foot, h, where] of [[onRoof, FOOTPRINT.roofM - record.parapetM, 4.5, null], [onSite, 0, 6, w]] as const) {
      const parts = build(r);
      const pole = parts.get('metal')!;
      const ys = Array.from({ length: count(pole) }, (_, i) => vtx(pole, i)[1]);
      expect(Math.max(...ys)).toBeCloseTo(foot + h, 1);
      expect(Math.min(...ys)).toBeCloseTo(foot, 1);
      // Slim: every pole vertex within 5 cm of its axis.
      const axis = where ? [where.x, where.z] : [frames[7]!.x + frames[7]!.ux * 10 - frames[7]!.nx * 1.2, frames[7]!.z + frames[7]!.uz * 10 - frames[7]!.nz * 1.2];
      for (let i = 0; i < count(pole); i++) expect(Math.hypot(vtx(pole, i)[0] - axis[0]!, vtx(pole, i)[2] - axis[1]!)).toBeLessThan(0.051);
      // The flag: three panels drawn both sides, under the pole's head, no wider than 1.8 m.
      const flag = parts.get('paint')!;
      expect(tris(flag)).toBe(12);
      for (let i = 0; i < count(flag); i++) {
        expect(vtx(flag, i)[1]).toBeGreaterThan(foot + h - 1.3);
        expect(Math.hypot(vtx(flag, i)[0] - axis[0]!, vtx(flag, i)[2] - axis[1]!)).toBeLessThan(1.9);
      }
      // All of it is detail (dropped from far views), and none of it is solid.
      expect(pole.baseCount).toBe(plain.get('metal')?.baseCount ?? 0);
      expect(flag.baseCount).toBe(0);
      expect(heroColliders(r, FOOTPRINT)).toEqual(heroColliders(plainFront, FOOTPRINT));
    }
    expect(errors(withFront([{ type: 'flagpole', u: 10, h: 30 }])).join()).toMatch(/flagpole 30 m tall/);
    expect(errors(bare({ site: [{ type: 'flagpole', x: w.x, z: w.z, h: 0.2 }] })).join()).toMatch(/a flagpole 0.2 m tall/);
  });

  it('hangs an umbrella\'s cloth between straight ribs, not as flat facets, with a scalloped valance in its trim (the Deacon)', () => {
    const w = at(190, -1057);
    const BLUE = '#0000ff';
    const make = (square: boolean) =>
      bare({ faces: [{ edge: 7, windows: 'none' }], site: [{ type: 'umbrella', x: w.x, z: w.z, r: 2, h: 2.5, colour: RED, trim: BLUE, square, yaw: 0 }] as NonNullable<FacadeRecord['site']> });
    for (const square of [true, false]) {
      const r = make(square);
      expect(errors(r)).toEqual([]);
      const cloth = build(r).get('paint')!;
      const red: [number, number, number][] = [];
      const blue: [number, number, number][] = [];
      for (let i = 0; i < count(cloth); i++) {
        const c = col(cloth, i);
        if (c[0] > 0.9 && c[2] < 0.1) red.push(vtx(cloth, i));
        if (c[2] > 0.9 && c[0] < 0.1) blue.push(vtx(cloth, i));
      }
      // The canopy's top (red): the apex at the pole, the hem's rib tips r out at the rim (2.5 m).
      const out = (v: [number, number, number]) => Math.hypot(v[0] - w.x, v[2] - w.z);
      expect(Math.max(...red.map((v) => v[1]))).toBeCloseTo(2.5 + 2 * (square ? 0.26 : 0.32), 2);
      const tips = red.filter((v) => Math.abs(out(v) - 2) < 1e-3);
      expect(tips.length).toBeGreaterThan(0);
      for (const v of tips) expect(v[1]).toBeCloseTo(2.5, 3);
      // Between two ribs at the hem the cloth hangs lower than the ribs' tips (a flat facet would sit at the rim).
      const mid = red.filter((v) => out(v) > 0.3 && out(v) < 1.99);
      expect(Math.min(...mid.map((v) => v[1]))).toBeLessThan(2.5 - 0.05);
      // Square: four ribs, so a hem point midway between two tips lies r cos 45 deg out.
      if (square) expect(red.some((v) => Math.abs(out(v) - 2 * Math.SQRT1_2) < 1e-3)).toBe(true);
      // The valance in the trim colour, hanging under the hem, its lower edge scalloped (two depths).
      expect(blue.length).toBeGreaterThan(0);
      // Each hem point's skirt: how far it hangs (top to bottom at the same spot) takes two depths, so it is cut in
      // scallops rather than a straight band.
      const spots = new Map<string, number[]>();
      for (const v of blue) {
        const k = `${v[0].toFixed(3)},${v[2].toFixed(3)}`;
        spots.set(k, [...(spots.get(k) ?? []), v[1]]);
      }
      const hangs = new Set([...spots.values()].map((ys) => (Math.max(...ys) - Math.min(...ys)).toFixed(3)));
      expect(hangs.size).toBeGreaterThan(1);
      expect(Math.min(...blue.map((v) => v[1]))).toBeGreaterThan(2.5 - 0.6);
    }
  });

  it("parks a car on the site: the view's to draw (no kit geometry), solid as a box its size", () => {
    const w = at(190, -1057);
    const car = (over: Record<string, unknown> = {}) => bare({ faces: [{ edge: 7, windows: 'none' }], site: [{ type: 'car', x: w.x, z: w.z, yaw: 0.5, ...over }] as NonNullable<FacadeRecord['site']> });
    expect(errors(car())).toEqual([]);
    const b = new DecoBuilder();
    b.add(car({ colour: RED }), FOOTPRINT.outline);
    b.add(car(), FOOTPRINT.outline);
    expect(b.cars).toHaveLength(2);
    expect(b.cars[0]).toMatchObject({ x: w.x, y: 0, z: w.z, yaw: 0.5, colour: [1, 0, 0] });
    // Unpainted: a dark grey.
    expect(Math.max(...b.cars[1]!.colour)).toBeLessThan(0.05);
    const alone = new DecoBuilder();
    alone.add(car(), FOOTPRINT.outline);
    const [withCar, without] = [alone.finish(), build(plainFront)];
    for (const slot of DECO_SLOTS) expect(tris(withCar.get(slot)), slot).toBe(tris(without.get(slot)));
    // The collider: one box, the sedan's length along its nose (yaw from +x, as a bar's), its width across, to its roof.
    const solids = heroColliders(car(), FOOTPRINT);
    const boxes = solids.filter((s) => s.kind === 'car');
    expect(boxes).toHaveLength(1);
    expect(solids.length).toBe(heroColliders(plainFront, FOOTPRINT).length + 1);
    const ring = boxes[0]!.rings[0]!;
    expect(ring).toHaveLength(4);
    const along = ring.map(([x, z]) => (x - w.x) * Math.cos(0.5) - (z - w.z) * Math.sin(0.5));
    const across = ring.map(([x, z]) => (x - w.x) * Math.sin(0.5) + (z - w.z) * Math.cos(0.5));
    expect(span(along)).toEqual([expect.closeTo(-HERO_CAR.length / 2, 2), expect.closeTo(HERO_CAR.length / 2, 2)]);
    expect(span(across)).toEqual([expect.closeTo(-HERO_CAR.width / 2, 2), expect.closeTo(HERO_CAR.width / 2, 2)]);
    expect(boxes[0]!.y0).toBeLessThan(0);
    expect(boxes[0]!.y1).toBeCloseTo(HERO_CAR.height, 5);
    expect(errors(car({ yaw: undefined })).join()).toMatch(/a car needs x, z and yaw/);
  });

  it('uses one flat glass quad behind the bars and preserves the full curtain and room coordinates', () => {
    const window = (kind: WindowKind) => build(bare({
      groundUse: 'cafe',
      faces: [{ edge: 7, bays: [{ w: 0, windows: [kind, 'none', 'none'] }] }],
    }));
    for (const kind of ['triple', 'glassblock', 'shopfront'] as const) {
      const parts = window(kind);
      const glass = parts.get('glass')!;
      expect(tris(glass), kind).toBe(2);
      expect(glass.baseCount).toBe(6);
      const corners = Array.from({ length: count(glass) }, (_, i) => col(glass, i));
      expect(corners.map(([, y, x]) => [x, y])).toEqual([[0, 0], [1, 0], [1, 1], [0, 1]]);
      expect(new Set(corners.map(([lit]) => lit)).size).toBe(1);
      if (kind === 'shopfront') expect(corners[0]![0]).toBe(SHOP_LIT + 1);
      // The metal grid still sits in front of the glass at close range.
      const metal = parts.get('metal')!;
      const detailTriangles = (metal.index.length - metal.baseCount) / 3;
      expect(detailTriangles).toBeGreaterThan(12);
      // Four frame rails with two exposed sides each, plus three bars with three sides.
      if (kind === 'triple') expect(detailTriangles).toBe(4 * 4 + 3 * 6);
      const depth = inFace(7, glass, 0)[2];
      expect(Array.from({ length: count(metal) }, (_, i) => inFace(7, metal, i)[2]).some((d) => d > depth + 0.03)).toBe(true);
    }
  });

  it('dims a service door at night: a door on a face with no shopfront or porch, or one marked so', () => {
    /** The lit values (glass red) of the ground storey's panes on the front. */
    const ground = (face: Record<string, unknown>) => {
      const glass = build(bare({ groundUse: 'cafe', faces: [{ edge: 7, ...face }] as NonNullable<FacadeRecord['faces']> })).get('glass')!;
      const lit = new Set<number>();
      for (let i = 0; i < count(glass); i++) if (vtx(glass, i)[1] < record.groundM - 0.3) lit.add(Math.round(col(glass, i)[0] * 100) / 100);
      return [...lit].sort();
    };
    const door = { w: 0, windows: ['door', 'none', 'none'] };
    // A lone door in a blank wall is a back door: a dim room, not the café.
    expect(ground({ bays: [door] })).toEqual([0.3]);
    // Beside a shopfront, or opening on a porch, it is the front door.
    expect(ground({ bays: [door, { w: 0, windows: ['shopfront', 'none', 'none'] }] })).toEqual([SHOP_LIT + 1]);
    expect(ground({ bays: [door], features: [{ type: 'porch', out: 2.5, h: 0.4 }] })).toEqual([SHOP_LIT + 1]);
    // Either way round by hand: the whole face, or one bay.
    expect(ground({ bays: [door], service: false })).toEqual([SHOP_LIT + 1]);
    expect(ground({ bays: [{ ...door, service: true }, { w: 0, windows: ['shopfront', 'none', 'none'] }] })).toEqual([0.3, SHOP_LIT + 1]);
  });

  it('lights a rounded corner window as one room with the flat panes beside it', () => {
    const r = bare({
      litShare: 1,
      corners: [{ at: 7, radius: 3 }],
      faces: [
        { edge: 6, bays: [{ w: 0, windows: 'none' }, { w: 4.5, windows: 'corner' }] },
        { edge: 7, bays: [{ w: 4.5, windows: 'corner' }, { w: 0, windows: 'none' }] },
      ],
    });
    expect(errors(r)).toEqual([]);
    const glass = build(r).get('glass')!;
    for (const s of [1, 2]) {
      const y0 = record.groundM + (s - 1) * record.floorToFloorM;
      const lit = new Set<number>();
      let curved = 0;
      for (let i = 0; i < count(glass); i++) {
        if (vtx(glass, i)[1] <= y0 || vtx(glass, i)[1] >= y0 + record.floorToFloorM) continue;
        lit.add(col(glass, i)[0]);
        // On the curve: off both faces' planes.
        if (inFace(6, glass, i)[2] < -0.2 && inFace(7, glass, i)[2] < -0.2) curved++;
      }
      expect(curved, `storey ${s}`).toBeGreaterThan(0);
      expect([...lit], `storey ${s}`).toHaveLength(1);
    }
  });

  it('takes the small options: a canopy with no rods, a closed fin from its bay, open roof letters, a wash colour, a placed bulkhead, a pierced wall', () => {
    // A canopy hung with no tie rods has less metal.
    const canopy = (rods?: boolean) => tris(build(withFront([{ type: 'canopy', u0: 8, u1: 14, y: 3, out: 2.6, thick: 0.3, ...(rods === undefined ? {} : { rods }) }])).get('metal'));
    expect(canopy()).toBe(canopy(true));
    expect(canopy(false)).toBeLessThan(canopy());

    // A fin on a proud bay: `from: 'bay'` measures its `out` from the bay's surface, drawn and solid; `closed` gives it a back.
    const fin = (over: Record<string, unknown>) =>
      bare({ faces: [{ edge: 7, bays: [{ w: 0, windows: 'none' }, { w: 4, out: 0.35, windows: 'none' }, { w: 0, windows: 'none' }], features: [{ type: 'fin', u: LEN / 2, w: 0.4, out: 1.2, y0: 5, y1: 14, colour: RED, ...over } as Feature] }] });
    const reach = (r: FacadeRecord) => Math.max(...reds(7, build(r).get('wall')).map((v) => v[2]));
    const solid = (r: FacadeRecord) => {
      const f = frames[7]!;
      return Math.max(...heroColliders(r, FOOTPRINT).filter((s) => s.kind === 'fin').flatMap((s) => s.rings[0]!.map(([x, z]) => (x - f.x) * f.nx + (z - f.z) * f.nz)));
    };
    expect(reach(fin({}))).toBeCloseTo(1.2, 2);
    expect(solid(fin({}))).toBeCloseTo(1.2, 2);
    expect(reach(fin({ from: 'bay' }))).toBeCloseTo(1.55, 2);
    expect(solid(fin({ from: 'bay' }))).toBeCloseTo(1.55, 2);
    const backs = (r: FacadeRecord) => {
      const wall = build(r).get('wall')!;
      const f = frames[7]!;
      let n = 0;
      for (let i = 0; i < count(wall); i++) if (col(wall, i)[0] > 0.2 && col(wall, i)[1] < 0.02 && nrm(wall, i)[0] * f.nx + nrm(wall, i)[2] * f.nz < -0.99) n++;
      return n;
    };
    expect(backs(fin({}))).toBe(0);
    expect(backs(fin({ closed: true }))).toBe(4);

    // Open roof letters: no board, the lettering facing both ways.
    const asked: DecoSignArt[] = [];
    const atlas: DecoAtlas = { ...PLAIN_ATLAS, sign: (art) => (asked.push(art), [0, 0, 1, 1]) };
    const roofSign = (over: Record<string, unknown>) => withFront([{ type: 'sign', u: 8, y: 12, w: 6, h: 1.4, mount: 'roof', sign: { text: 'AB', colour: RED, tube: false }, ...over } as Feature]);
    const [boarded, open] = [build(roofSign({}), { atlas }), build(roofSign({ board: false }), { atlas })];
    expect(asked.every((a) => a.tube === false)).toBe(true);
    expect(count(boarded.get('neon')!)).toBe(4);
    expect(count(open.get('neon')!)).toBe(8);
    const facing = [0, 4].map((i) => nrm(open.get('neon')!, i)[0] * frames[7]!.nx + nrm(open.get('neon')!, i)[2] * frames[7]!.nz);
    expect(facing).toEqual([expect.closeTo(1, 5), expect.closeTo(-1, 5)]);
    expect(tris(boarded.get('paint'))).toBeGreaterThan(0);
    expect(open.get('paint')).toBeUndefined();
    // Letters with no tube are lit across their faces (the neon material scales a face by FACE_GLOW).
    expect(open.get('neon')!.extra![0]).toBeCloseTo(1 / FACE_GLOW, 5);
    expect(errors(roofSign({ board: false }))).toEqual([]);
    expect(errors(roofSign({ board: false, mount: 'face' })).join()).toMatch(/board: false but is not roof-mounted/);

    // The night wash: its colour and strength are the record's when given.
    const washed = washOf(bare({ wash: { colour: '#0000ff', strength: 0.5 } }));
    expect(washed[2]).toBeGreaterThan(washed[0] * 5);
    expect(washed[3]).toBeCloseTo(0.5 * washOf(bare({ wash: { strength: 1 } }))[3], 5);
    expect(errors(bare({ wash: { strength: 2 } })).join()).toMatch(/wash strength 2 is not 0..1/);

    // The stair bulkhead stands where the record puts it (drawn and solid), or checkFacade says it is off the roof.
    const spot = at(150, -1058);
    const placed = bare({ rooftop: { units: 0, bulkhead: [spot.x, spot.z] } });
    expect(errors(placed)).toEqual([]);
    const boxes = heroColliders(placed, FOOTPRINT).filter((s) => s.kind === 'roofbox');
    expect(boxes).toHaveLength(1);
    expect(pointIn(boxes[0]!.rings[0]!, spot.x, spot.z)).toBe(true);
    const wall = build(placed).get('wall')!;
    let high = 0;
    for (let i = 0; i < count(wall); i++) {
      if (vtx(wall, i)[1] < FOOTPRINT.roofM + 0.5) continue;
      high++;
      expect(Math.hypot(vtx(wall, i)[0] - spot.x, vtx(wall, i)[2] - spot.z)).toBeLessThan(2.4);
    }
    expect(high).toBeGreaterThan(0);
    const off = at(100, -1000);
    expect(errors(bare({ rooftop: { units: 0, bulkhead: [off.x, off.z] } })).join()).toMatch(/stands its bulkhead at .* off the footprint/);

    // A clay-tile roof (Casa Casualina): slopes above the walls' top out past the footprint, a flat tiled top that is
    // solid at its own height, and checkFacade refuses roof furniture under it or a pitch out of range.
    const tiled = bare({ rooftop: { units: 0, bulkhead: false, tile: { rise: 1.2, run: 2.5, overhang: 0.5, colour: '#a44a32' } } });
    expect(errors(tiled)).toEqual([]);
    const flat = build(bare({ rooftop: { units: 0, bulkhead: false } })).get('wall')!;
    const pitched = build(tiled).get('wall')!;
    const roofTop = recordRoofM(tiled);
    let [crest, eaves] = [0, 0];
    for (let i = 0; i < count(pitched); i++) {
      const v = vtx(pitched, i);
      crest = Math.max(crest, v[1]);
      if (v[1] > roofTop - 0.3 && !pointIn(FOOTPRINT.outline, v[0], v[2])) eaves++;
    }
    expect(crest).toBeCloseTo(roofTop + 1.2, 1);
    expect(eaves).toBeGreaterThan(0);
    expect(count(pitched)).toBeGreaterThan(count(flat));
    const lifted = heroColliders(tiled, FOOTPRINT).filter((s) => s.kind === 'mass');
    // The slopes are terraces a walker climbs (risers up to 0.17 m), under the flat top.
    expect(lifted.length).toBe(heroColliders(bare({ rooftop: { units: 0, bulkhead: false } }), FOOTPRINT).filter((s) => s.kind === 'mass').length + Math.ceil(1.2 / 0.17) + 1);
    expect(Math.max(...lifted.map((s) => s.y1))).toBeCloseTo(roofTop + 1.2, 2);
    expect(errors(bare({ rooftop: { units: 2, bulkhead: false, tile: {} } })).join()).toMatch(/tile roof, which covers the deck/);
    expect(errors(bare({ rooftop: { units: 0, bulkhead: false, tile: { rise: 5 } } })).join()).toMatch(/tile roof rises 5 m/);

    // A site wall with a row of square openings: dark insets on both sides, the wall still one solid.
    const [a, c] = [at(154.6, -1041.4), at(154.2, -1038)];
    const pierced = (holes?: Record<string, unknown>) => bare({ site: [{ type: 'wall', points: [[a.x, a.z], [c.x, c.z]], h: 1.6, coping: RED, ...(holes ? { holes } : {}) }] as NonNullable<FacadeRecord['site']> });
    expect(errors(pierced({ size: 0.4, spacing: 0.9 }))).toEqual([]);
    const [solidWall, holed] = [build(pierced()), build(pierced({ size: 0.4, spacing: 0.9, colour: '#00ff00' }))];
    const green = (p: DecoPart | undefined) => {
      let n = 0;
      if (p) for (let i = 0; i < count(p); i++) if (col(p, i)[1] > 0.2 && col(p, i)[0] < 0.02) n++;
      return n;
    };
    const holes = DECO_SLOTS.reduce((n, slot) => n + green(holed.get(slot)), 0);
    // 3.4 m of wall holds four 0.4 m openings 0.9 m apart: a quad each side.
    expect(holes).toBe(4 * 2 * 4);
    expect(DECO_SLOTS.reduce((n, slot) => n + green(solidWall.get(slot)), 0)).toBe(0);
    expect(reds(7, holed.get('wall')).length).toBeGreaterThan(0);
    expect(heroColliders(pierced({ size: 0.4, spacing: 0.9 }), FOOTPRINT)).toEqual(heroColliders(pierced(), FOOTPRINT));
    expect(errors(pierced({ size: 2, spacing: 0.9 })).join()).toMatch(/a wall's holes need a size under its height/);
  });
});

describe('Casa Casualina courtyard villa', () => {
  it('exposes both twin-palm planters beyond the lattice and keeps the bell gable at the street eaves', async () => {
    const casa = (await loadFacadeRecords()).find((r) => r.key === 'casa-casuarina')!;
    const fp = (await loadHeroFootprints([casa.buildingId])).get(casa.buildingId)!;
    const v = casa.villa!, f = faceFrames(fp.outline)[v.edge]!;
    const plan = villaPlan(v, f, fp.outline, recordRoofM(casa), casa.site);
    const pots = plan.boxes.filter((p) => p.finish === 'planter');
    const hedges = plan.boxes.filter((p) => p.finish === 'hedge');
    const b = new DecoBuilder();
    b.add(casa, fp.outline, { atlas: PLAIN_ATLAS });
    const depth = (x: number, z: number) => (x - f.x) * f.nx + (z - f.z) * f.nz;
    expect(pots).toHaveLength(2);
    expect(hedges).toHaveLength(2);
    for (const p of pots) {
      expect(b.palms.filter(({ x, z }) => {
        const u = (x - f.x) * f.ux + (z - f.z) * f.uz;
        return u > p.u0 && u < p.u1 && depth(x, z) > p.o0 && depth(x, z) < p.o1;
      })).toHaveLength(2);
      expect(hedges.every((h) => h.u1 <= p.u0 || h.u0 >= p.u1)).toBe(true);
      expect(plan.boxes.some((s) => s.finish === 'screen' && s.u0 < p.u0 && s.u1 > p.u1 && s.o1 < p.o0)).toBe(true);
      expect(p.u1 <= plan.a || p.u0 >= plan.b).toBe(true);
    }
    const wall = b.finish().get('wall')!.position;
    let front = -Infinity;
    for (let i = 0; i < wall.length; i += 3) {
      if (wall[i + 1]! > fp.roofM + 0.5) front = Math.max(front, depth(wall[i]!, wall[i + 2]!));
    }
    expect(front).toBeGreaterThan(-1);
    expect(front).toBeLessThan(0);
  });

  it('keeps the court open, hips below the survey ridge and stepped eaves 80 cm apart', async () => {
    const casa = (await loadFacadeRecords()).find((r) => r.key === 'casa-casuarina')!;
    const fp = (await loadHeroFootprints([casa.buildingId])).get(casa.buildingId)!;
    const v = casa.villa!;
    const f = faceFrames(fp.outline)[v.edge]!;
    expect(checkFacade(casa, fp.outline, fp.roofM)).toEqual([]);
    for (const bad of [{ from: 0 }, { edge: 9 }, { to: 33 }, { w: 0 }, { h: 10 }, { rise: -1 }]) {
      expect(checkFacade({ ...casa, villa: { ...v, ...bad } }, fp.outline, fp.roofM)).not.toEqual([]);
    }
    const atlas = new SignAtlas();
    const b = new DecoBuilder();
    b.add(casa, fp.outline, { atlas, halos: true });
    const parts = b.finish();
    const clay = parts.get('clay')!;
    const eaves = new Set<number>();
    for (let i = 0; i < clay.position.length; i += 3) {
      const x = clay.position[i]! - f.x, z = clay.position[i + 2]! - f.z;
      if (x * f.nx + z * f.nz > 0.25) eaves.add(Math.round(clay.position[i + 1]! * 100));
    }
    expect([...eaves].sort()).toEqual([1128, 1208]);
    expect(bounds(clay).max[1]).toBeCloseTo(fp.roofM, 3);
    expect(bounds(parts.get('wall')!).max[1]).toBeCloseTo(v.h, 3);
    const pool = casa.site!.find((it) => it.type === 'pool')!;
    const x = pool.outline.reduce((sum, p) => sum + p[0] / pool.outline.length, 0);
    const z = pool.outline.reduce((sum, p) => sum + p[1] / pool.outline.length, 0);
    const solids = heroColliders(casa, fp);
    expect(solids.some((s) => s.y1 > 1 && pointIn(s.rings[0]!, x, z))).toBe(false);
    expect(parts.get('water')!.index.length).toBe(6);
    expect(parts.get('tile')!.index.length).toBeGreaterThan(1500);
    const underlight = parts.get('tile')!.extra!;
    expect(underlight.filter((x) => x > 0).length).toBeGreaterThan(1500);
    expect(underlight).toContain(0);
    expect(Math.max(...parts.get('water')!.color)).toBeLessThan(0.5);
    expect(b.palms).toHaveLength(6);
    expect(new Set(b.ornaments.map((o) => o.id)).size).toBe(3);
    expect(atlas.signs).toBe(0);
    let triangles = 0, maxOut = 0;
    for (const p of parts.values()) {
      expect(finite(p.position) && finite(p.normal) && finite(p.uv) && finite(p.color)).toBe(true);
      triangles += p.index.length / 3;
      for (let i = 0; i < p.position.length; i += 3)
        maxOut = Math.max(maxOut, (p.position[i]! - f.x) * f.nx + (p.position[i + 2]! - f.z) * f.nz);
    }
    expect(maxOut).toBeLessThan(4.9);
    expect(triangles).toBeLessThan(30_000);
  });

  it('instances each ornament model together and releases the four borrowed maps on departure', async () => {
    const casa = (await loadFacadeRecords()).find((r) => r.key === 'casa-casuarina')!;
    const released = new Set<THREE.Texture>();
    const scene = new THREE.Group();
    const material = new THREE.MeshStandardNodeMaterial();
    const geometry = new THREE.BoxGeometry();
    scene.add(new THREE.Mesh(geometry, material));
    const tex = new THREE.Texture();
    const view = new DecoHeroesView({
      kit: { material: () => material, night: uniform(0) }, tier: 'low', bloom: false,
      models: {
        has: (id) => id.startsWith('props/'),
        gltf: async () => ({ scene }),
        material: () => ({ tile: 1, sizes: { 512: { color: 'map', normal: 'normal', orm: 'orm' }, 1024: { color: 'map', normal: 'normal', orm: 'orm' } } }),
        setMaps: (m) => ({ ...m.sizes[512], normal: 'normal' }),
        setTexture: async () => tex.clone(),
        releaseTexture: (t) => { released.add(t); },
      },
    }, { records: [casa], canvas: false, pause: async () => {} });
    await view.ready;
    expect(view.problems).toEqual([]);
    const meshes = view.group.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh);
    expect(meshes.map((m) => m.count).sort()).toEqual([2, 3, 4]);
    view.update(0, 0);
    expect(meshes.every((m) => !m.visible)).toBe(true);
    const street = at(170, -808);
    view.update(street.x, street.z);
    expect(meshes.every((m) => m.visible)).toBe(true);
    let freed = 0;
    for (const mesh of meshes) mesh.addEventListener('dispose', () => freed++);
    view.dispose();
    expect(released.size).toBe(4);
    expect(freed).toBe(3);
    expect(view.group.children).toHaveLength(0);
    geometry.dispose();
    material.dispose();
    tex.dispose();
  });
});

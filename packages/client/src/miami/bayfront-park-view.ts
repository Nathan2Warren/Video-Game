import * as THREE from 'three/webgpu';
import {
  attribute,
  cos,
  dot,
  float,
  length,
  mix,
  mx_noise_float,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  uv,
  varying,
  vec2,
  vec3,
} from 'three/tsl';
import { miamiToWorld, WATER_LEVEL, type MiamiGroundField } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { baywalkAt, parkSteps, BASIN_RADIUS, BayfrontBuilder, PEPPER, PEPPER_APRON_RADIUS, pepperLevels, TORCH, TORCH_FLAME_HEIGHT } from '@game/shared/miami-bayfront';
import { groundPieces } from '@game/shared/miami-ground';
import { wellFoot } from './tree-wells';
import { paveOutsideRamp } from './baywalk-paving';
import { districtMapId, MIAMI_LAMP_SPECS, MIAMI_MAP_USES, readMiamiMap, type MiamiTreeRecords, type MiamiMapLayer } from '@game/shared/miami-tables';
import { litPoolMaterial } from '../lit-pool';
import { arcMesh, geyserMesh, GRAVITY, mirrorWaterMaterial, type Arc, type Geyser } from '../fountain-water';
import { MarineGrowth } from '../water/marine-growth';
import { baywalkLightCentres, baywalkLights } from './baywalk-lights';
import { marketView } from './bayside-market-view';
import { pepperColours, pepperFans } from './pepper-fountain';
import { browserInflate, MiamiTablesClient } from './miami-tables';
import type { District } from './district';

import { bayfrontGeometry } from './site-geometry';
export { bayfrontGeometry };

/** Triangulate the full pedestrian relation (including all 18 lawn holes)
 * before cutting its triangles to the ground field. The district map is MIAT,
 * fetched only while downtown is resident. */
export function parkPaving(layer: MiamiMapLayer, field: MiamiGroundField | null): THREE.BufferGeometry {
  const xyz: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
  const pave = (plan: readonly (readonly [number, number])[]) => {
    groundPieces(field, plan, (points, ys) => {
      const first = xyz.length / 3;
      points.forEach(([x, z], j) => {
        xyz.push(x, ys[j]! + 0.044, z);
        uv.push((x + z) * 0.18, (z - x) * 0.18);
      });
      for (let j = 1; j + 1 < points.length; j++) idx.push(first, first + j + 1, first + j);
    });
  };
  for (let i = 0; i < layer.count; i++) {
    if (MIAMI_MAP_USES[layer.kind[i]!] !== 'pedestrian') continue;
    const rings: THREE.Vector2[][] = [];
    for (let r = layer.ring[i]!; r < layer.ring[i + 1]!; r++) {
      const ring: THREE.Vector2[] = [];
      for (let k = layer.start[r]!; k < layer.start[r + 1]!; k++) ring.push(new THREE.Vector2(layer.xz[k * 2]!, layer.xz[k * 2 + 1]!));
      rings.push(ring);
    }
    const tris = THREE.ShapeUtils.triangulateShape(rings[0]!, rings.slice(1));
    const pts = rings.flat();
    for (const tri of tris) {
      const plan = tri.map((k) => [pts[k]!.x, pts[k]!.y] as const);
      paveOutsideRamp(plan, pave);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Project each lantern onto the walk's own triangles. Flat discs would float over the seawall and cut into the slope. */
export function baywalkPools(b: BayfrontBuilder): THREE.BufferGeometry {
  return onPanels(b, baywalkLightCentres(b), MIAMI_LAMP_SPECS['park-lantern'].pool);
}

/** A mapped row on the raised promenade needs its own panel height, even
 * where the ground underneath is considerably below the seawall. */
export function baywalkWells(b: BayfrontBuilder, trees: MiamiTreeRecords) {
  const centres = [];
  for (const i of trees.wells ?? []) {
    const x = trees.x[i]!, z = trees.z[i]!;
    if (baywalkAt(x, z)) centres.push(wellFoot(trees, i));
  }
  if (!centres.length) return;
  const material = new THREE.MeshStandardNodeMaterial({
    side: THREE.DoubleSide, roughness: 0.94, alphaTest: 0.5,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  });
  const r = length(uv().sub(0.5));
  material.colorNode = mix(vec3(0.067, 0.038, 0.019), vec3(0.223, 0.175, 0.125), step(0.415, r));
  material.opacityNode = float(1).sub(step(0.5, r));
  const g = onPanels(b, centres, 0.65);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'baywalk-wells';
  mesh.receiveShadow = true;
  return mesh;
}

function onPanels(b: BayfrontBuilder, centres: readonly { x: number; z: number; radius?: number }[], fallback: number) {
  const positions: number[] = [], uv: number[] = [], indices: number[] = [];
  for (const panel of b.walkPanels) {
    const corners = panel.map(([u, y, v]) => ({ ...miamiToWorld(u, v), y }));
    const xs = corners.map((p) => p.x);
    const west = Math.min(...xs), east = Math.max(...xs);
    const north = corners[0]!.z, south = corners[1]!.z;
    for (const { x, z, radius = fallback } of centres) {
      if (z < north - radius || z > south + radius || x < west - radius || x > east + radius) continue;
      const i = positions.length / 3;
      for (const p of corners) {
        positions.push(p.x, p.y, p.z);
        uv.push(0.5 + (p.x - x) / (2 * radius), 0.5 + (p.z - z) / (2 * radius));
      }
      indices.push(i, i + 1, i + 2, i, i + 2, i + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(indices);
  return g;
}

export class BayfrontParkView {
  private readonly night = uniform(0);
  private pools?: THREE.Mesh;
  private readonly growth: MarineGrowth;
  private readonly group = new THREE.Group();
  private readonly range: { mesh: THREE.Mesh; distance: number }[] = [];
  private disposed = false;
  private lettering?: THREE.Texture;
  /**
   * The paving's map table, read through a client of the park's own: the district's shared tables (DistrictStreets)
   * outlive the view while the player stands there, and hold only the collision tables the prediction needs.
   */
  private tables: MiamiTablesClient | null = null;

  constructor(d: District) {
    this.growth = new MarineGrowth(d.options.assets);
    this.group.name = 'bayfront-park';
    d.group.add(this.group);
  }

  *build(d: District): Generator<void> {
    const { field, trees, kit } = d.options;
    const low = trees.profile.tier === 'low';
    const b = new BayfrontBuilder(decodeBlockout(MIAMI_BLOCKOUT_DATA), field, true);
    yield* parkSteps(b);
    yield;
    const stone = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.84 });
    const rgb = attribute('color', 'vec3');
    const weather = mx_noise_float(positionWorld.mul(1.34)).mul(0.048).add(0.992);
    stone.colorNode = vec3(1, 0.98, 0.93).mul(weather);
    // Only the coping and three paving courses catch the cycling jet colours.
    // Evaluate per vertex so the rest of the park keeps its original light
    // without another draw, vertex attribute or per-pixel distance test.
    const centre = miamiToWorld(...PEPPER);
    const delta = positionGeometry.xz.sub(vec2(centre.x, centre.z));
    const radius2 = dot(delta, delta);
    const rim = step((BASIN_RADIUS - 1) ** 2, radius2).mul(step(radius2, PEPPER_APRON_RADIUS ** 2));
    const tint = mix(vec3(1), pepperColours().edge, rim);
    stone.emissiveNode = varying(rgb.mul(attribute('glow', 'float')).mul(tint).mul(this.night));
    const concrete = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
    const timber = concrete.clone();
    this.growth.apply(concrete, 'concrete');
    this.growth.apply(timber, 'timber');
    for (const batch of b.batches.values()) {
      const mesh = new THREE.Mesh(bayfrontGeometry(batch), { stone, concrete, timber }[batch.finish]);
      mesh.name = 'bayfront-' + batch.finish + '-' + batch.tile;
      mesh.receiveShadow = true;
      this.add(mesh, batch.finish === 'stone' ? 450 : 280);
      yield;
    }
    d.track(d.streets.ready.then(() => {
      if (this.disposed || !d.streets.trees) return;
      const wells = baywalkWells(b, d.streets.trees);
      if (wells) this.add(wells, 90);
    }));
    this.add(baywalkLights(b, this.night, low), 260);
    const pool = litPoolMaterial({ name: 'baywalk-lantern-light', strength: this.night.mul(0.22) });
    this.pools = new THREE.Mesh(baywalkPools(b), pool);
    this.pools.name = 'baywalk-lanterns';
    this.pools.renderOrder = 1;
    this.pools.visible = false;
    this.add(this.pools, 120);
    yield;
    this.water(b, low);
    yield;
    this.flame(b);
    yield;
    this.lettering = yield* marketView(d, this.night, this.growth, bayfrontGeometry, (mesh, range) => this.add(mesh, range));
    yield;
    if (this.disposed) return;
    d.track(
      (this.tables = new MiamiTablesClient(d.options.lookup))
        .districtData(districtMapId('brickell-downtown'), (f) => readMiamiMap(f, browserInflate))
        .then((map) => {
          if (!map || this.disposed) return;
          const paving = kit.sidewalk.clone() as THREE.MeshStandardNodeMaterial;
          paving.color.multiply(new THREE.Color(1, 0.84, 0.69));
          paving.side = THREE.DoubleSide;
          paving.colorNode = mix(vec3(0.85, 0.63, 0.43), vec3(0.66, 0.44, 0.32), mx_noise_float(positionWorld.xz.mul(0.51)).mul(0.5).add(0.5));
          paving.polygonOffset = true;
          paving.polygonOffsetFactor = -3;
          paving.polygonOffsetUnits = -3;
          const mesh = new THREE.Mesh(parkPaving(map.landuse, field), paving);
          mesh.name = 'bayfront-plazas';
          mesh.receiveShadow = true;
          this.add(mesh, 510);
        })
    );
  }

  private add(mesh: THREE.Mesh, distance: number): void {
    this.group.add(mesh);
    this.range.push({ mesh, distance });
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  }

  private water(b: BayfrontBuilder, low: boolean): void {
    const center = miamiToWorld(...PEPPER),
      y = pepperLevels(b).water;
    const jet = (r: number, i: number, n: number) => {
      const a = (i * Math.PI * 2) / n;
      return { x: r * Math.cos(a), z: r * Math.sin(a) };
    };
    const jets: Geyser[] = [{ x: 0, y: 0, z: 0, h: 12.4, r: 0.66, phase: 0, breathe: 0.19 }];
    const arcs: Arc[] = [];
    for (const [r, n, h] of [
      [2.2, 8, 8],
      [5.4, 16, 5.6],
      [13.8, 24, 2.6],
    ] as const) {
      for (let i = 0; i < n; i++) jets.push({ ...jet(r, i, n), y: 0, h, r: r > 10 ? 0.14 : 0.23, phase: i / n, breathe: 0.27 });
    }
    for (let i = 0; i < 40; i++) {
      const p = jet(21.4, i, 40);
      const flight = 1.56;
      arcs.push({
        x0: p.x,
        y0: 0,
        z0: p.z,
        vx: (-p.x * 0.34) / flight,
        vy: (GRAVITY * flight) / 2,
        vz: (-p.z * 0.34) / flight,
        flight,
        phase: i / 40,
      });
    }
    const p = positionGeometry.xz;
    const r = length(p);
    const t = time.mul(2.4);
    const colours = pepperColours();
    const band = (radius: number) => float(1).sub(smoothstep(0.05, 0.85, r.sub(radius).abs()));
    const wall = band(5.4).add(band(13.8)).add(band(21.4));
    const water = mirrorWaterMaterial({
      slope: vec2(sin(p.x.mul(4).add(t)), cos(p.y.mul(3.9).sub(t)))
        .mul(0.045)
        .add(p.div(r.max(0.1)).mul(sin(r.mul(6).sub(t.mul(2))).mul(0.057))),
      foam: band(2).mul(0.45).add(band(14.12).mul(0.25)).add(wall.mul(0.12)),
      uplight: mix(float(1), float(0.06), smoothstep(0, 8, r)),
      uplightTint: colours.centre,
      wall: wall.mul(2.3),
      wallTint: mix(colours.centre, colours.edge, smoothstep(5.4, 21.4, r)),
      night: this.night,
      deep: [0.025, 0.195, 0.22],
    });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(23.44, 96).rotateX(-Math.PI / 2), water);
    const plumes = geyserMesh(jets, low, this.night, colours.centre);
    const arches = arcMesh(arcs, low, this.night, colours.edge);
    const fans = pepperFans(low, this.night, colours);
    for (const [i, mesh] of [pool, plumes, arches, fans].entries()) {
      mesh.name = ['pepper-water', 'pepper-jets', 'pepper-arcs', 'pepper-fans'][i]!;
      mesh.position.set(center.x, y, center.z);
      mesh.frustumCulled = true;
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundingSphere!.radius += 3;
      mesh.renderOrder = i + 1;
      if (mesh.material instanceof THREE.Material) mesh.material.forceSinglePass = true;
      this.add(mesh, mesh === fans ? 150 : mesh === arches ? 210 : 370);
    }
  }

  private flame(b: BayfrontBuilder): void {
    const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
    const h = positionGeometry.y;
    const f = sin(time.mul(8).add(h.mul(5)));
    m.positionNode = positionGeometry.add(vec3(f.mul(0.13), sin(time.mul(10)).mul(0.18), cos(h.mul(6).add(time.mul(7))).mul(0.09)).mul(h));
    m.colorNode = mix(vec3(3.5, 1.35, 0.15), vec3(1.9, 0.13, 0.008), smoothstep(0, 1.3, h));
    const profile = [
      [0.06, 0],
      [0.31, 0.18],
      [0.34, 0.39],
      [0.17, 0.71],
      [0.06, 1.02],
      [0, 1.38],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const flame = new THREE.Mesh(new THREE.LatheGeometry(profile, 12), m);
    const p = miamiToWorld(...TORCH);
    flame.position.set(p.x, b.ground(...TORCH) + TORCH_FLAME_HEIGHT, p.z);
    flame.name = 'torch-of-friendship';
    this.add(flame, 215);
  }

  update(camera: THREE.PerspectiveCamera): void {
    if (camera.position.y < WATER_LEVEL) this.growth.wake();
    for (const { mesh, distance } of this.range) {
      const sphere = mesh.geometry.boundingSphere!;
      const p = camera.position;
      mesh.visible =
        mesh instanceof THREE.InstancedMesh
          ? Math.hypot(p.x - miamiToWorld(...PEPPER).x, p.z - miamiToWorld(...PEPPER).z) < 410
          : Math.hypot(p.x - mesh.position.x - sphere.center.x, p.z - mesh.position.z - sphere.center.z) < distance + sphere.radius;
      if (mesh === this.pools && this.night.value <= 0.001) mesh.visible = false;
    }
  }

  /** Debug capture only. The market's distance cutoff still applies when drawAll disables frustum culling. */
  warmTextures(renderer: THREE.WebGPURenderer): void {
    if (this.lettering && !this.disposed) renderer.initTexture(this.lettering);
  }

  setNight(value: number): void {
    this.night.value = value;
  }

  dispose(): void {
    this.disposed = true;
    this.tables?.dispose();
    this.tables = null;
    this.group.removeFromParent();
    const materials = new Set<THREE.Material>();
    for (const { mesh } of this.range) {
      mesh.geometry.dispose();
      if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) materials.add(m);
    }
    for (const m of materials) m.dispose();
    this.range.length = 0;
    this.group.clear();
    this.lettering?.dispose();
    this.growth.dispose();
  }
}

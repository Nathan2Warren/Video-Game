import * as THREE from 'three/webgpu';
import {
  attribute,
  cos,
  float,
  length,
  mix,
  mx_noise_float,
  positionGeometry,
  positionWorld,
  sin,
  smoothstep,
  time,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { miamiToWorld, WATER_LEVEL, type MiamiGroundField } from '@game/shared';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { parkSteps, BayfrontBuilder, PEPPER, TORCH, type BayfrontBatch } from '@game/shared/miami-bayfront';
import { groundPieces } from '@game/shared/miami-ground';
import { districtMapId, MIAMI_MAP_USES, readMiamiMap, type MiamiMapLayer } from '@game/shared/miami-tables';
import { arcMesh, geyserMesh, GRAVITY, mirrorWaterMaterial, type Arc, type Geyser } from '../fountain-water';
import { MarineGrowth } from '../water/marine-growth';
import { lampGeometry } from './miami-lamps-view';
import { marketView } from './bayside-market-view';
import { browserInflate, MiamiTablesClient } from './miami-tables';
import type { District } from './district';

export function bayfrontGeometry(batch: BayfrontBatch): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const rgb = new Float32Array(batch.xyz.length);
  const color = new THREE.Color();
  batch.colors.forEach((hex, i) => color.setHex(hex).toArray(rgb, 3 * i));
  g.setAttribute('position', new THREE.Float32BufferAttribute(batch.xyz, 3));
  g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(batch.glow, 1));
  g.setIndex(batch.indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** Triangulate the full pedestrian relation (including all 18 lawn holes)
 * before cutting its triangles to the ground field. The district map is MIAT,
 * fetched only while downtown is resident. */
export function parkPaving(layer: MiamiMapLayer, field: MiamiGroundField | null): THREE.BufferGeometry {
  const xyz: number[] = [],
    uv: number[] = [],
    idx: number[] = [];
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
      groundPieces(field, plan, (points, ys) => {
        const first = xyz.length / 3;
        points.forEach(([x, z], j) => {
          xyz.push(x, ys[j]! + 0.044, z);
          uv.push((x + z) * 0.18, (z - x) * 0.18);
        });
        for (let j = 1; j + 1 < points.length; j++) idx.push(first, first + j + 1, first + j);
      });
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class BayfrontParkView {
  private readonly night = uniform(0);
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
    stone.emissiveNode = rgb.mul(attribute('glow', 'float')).mul(this.night);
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
    const post = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.56 });
    post.emissiveNode = vec3(1, 0.77, 0.49).mul(attribute('glow', 'float')).mul(this.night).mul(3);
    const lamps = new THREE.InstancedMesh(lampGeometry('park-lantern'), post, b.lamps.length);
    b.lamps.forEach((p, i) => lamps.setMatrixAt(i, new THREE.Matrix4().makeTranslation(...p)));
    lamps.name = 'bayfront-lanterns';
    this.add(lamps, 260);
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
      y = b.ground(...PEPPER) + 0.33;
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
    const band = (radius: number) => smoothstep(0.85, 0.05, r.sub(radius).abs());
    const wall = band(5.4).add(band(13.8)).add(band(21.4));
    const water = mirrorWaterMaterial({
      slope: vec2(sin(p.x.mul(4).add(t)), cos(p.y.mul(3.9).sub(t)))
        .mul(0.045)
        .add(p.div(r.max(0.1)).mul(sin(r.mul(6).sub(t.mul(2))).mul(0.057))),
      foam: band(2).mul(0.45).add(band(13.8).mul(0.25)),
      uplight: mix(float(0.06), float(1), smoothstep(8, 0, r)),
      wall: wall.mul(2.7),
      night: this.night,
      deep: [0.025, 0.195, 0.22],
    });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(23.44, 96).rotateX(-Math.PI / 2), water);
    for (const [i, mesh] of [pool, geyserMesh(jets, low, this.night), arcMesh(arcs, low, this.night)].entries()) {
      mesh.name = ['pepper-water', 'pepper-jets', 'pepper-arcs'][i]!;
      mesh.position.set(center.x, y, center.z);
      mesh.frustumCulled = true;
      mesh.geometry.computeBoundingSphere();
      mesh.geometry.boundingSphere!.radius += 3;
      mesh.renderOrder = i + 1;
      if (mesh.material instanceof THREE.Material) mesh.material.forceSinglePass = true;
      this.add(mesh, i === 2 ? 210 : 370);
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
    flame.position.set(p.x, b.ground(...TORCH) + 6.1, p.z);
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

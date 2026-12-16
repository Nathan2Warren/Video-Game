import * as THREE from 'three/webgpu';
import { attribute, cos, float, fract, fwidth, mix, mx_noise_float, positionWorld, sin, smoothstep, step, texture, time, uniform, vec2, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiToWorld, type MiamiGroundField } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { decodeBlockout } from '@game/shared/miami-blockout-code';
import { BayfrontBuilder, type Plan } from '@game/shared/miami-bayfront';
import { groundPieces } from '@game/shared/miami-ground';
import { centre, lincolnEast, lincolnWest, mallSteps, type LincolnMall } from '@game/shared/miami-lincoln';
import { geyserMesh, mirrorWaterMaterial, type Geyser } from '../fountain-water';
import { bistroSetting } from '../lantern-cafe';
import { lampGeometry } from './miami-lamps-view';
import { binLidOn } from './furniture-view';
import { Kit } from '../kit/kit-view';
import { approachSignals } from './lincoln-signals';
import { theatreScreen } from './lincoln-theatre';
import { bayfrontGeometry } from './site-geometry';
import type { District } from './district';

type Pose = { x: number; z: number; yaw: number };

/** Cut the pavers against the same field triangles as the player's walk. */
export function mallPavers(rings: Plan[][], field: MiamiGroundField | null): THREE.BufferGeometry {
  const xyz: number[] = [], indices: number[] = [];
  for (const ring of rings) {
    const points = ring.map(([x, z]) => {
      const p = miamiToWorld(x, z);
      return [p.x, p.z] as const;
    });
    groundPieces(field, points, (pts, ys) => {
      const first = xyz.length / 3;
      pts.forEach(([x, z], i) => xyz.push(x, ys[i]! + 0.064, z));
      for (let i = 1; i + 1 < pts.length; i++) indices.push(first, first + i, first + i + 1);
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function pavers() {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.84, side: THREE.DoubleSide });
  const x = positionWorld.x, z = positionWorld.z.add(x.mul(0.034));
  const uv = vec2(x.add(z), x.sub(z)).mul(0.72);
  const edge = fract(uv).sub(0.5).abs();
  const joints = smoothstep(0.458, 0.5, edge.x.max(edge.y));
  const diagonal = fract(uv.x.add(uv.y).mul(0.08333)).sub(0.5).abs();
  const band = smoothstep(0.399, 0.413, diagonal).mul(float(1).sub(smoothstep(0.466, 0.48, diagonal)));
  const wear = mx_noise_float(uv.mul(3)).mul(0.1).add(mx_noise_float(uv.floor()).mul(0.13)).add(0.97);
  const colour = mix(vec3(0.65, 0.525, 0.398), vec3(0.29, 0.224, 0.177), band);
  // Lincoln's contrasting stone bands follow the central garden walk. The
  // outer pavement, west mall and the street east of Washington keep the pavers.
  const meridian = miamiToWorld(-476, -1758.5);
  const along = x.sub(meridian.x);
  const across = positionWorld.z.sub(meridian.z).add(along.mul(0.034)).abs();
  const inside = step(0, along).mul(step(along, 469)).mul(smoothstep(1.58, 1.62, across).oneMinus());
  const phase = along.div(1.8);
  const pixel = fwidth(phase).clamp(0.01, 0.24);
  const stripe = smoothstep(float(0.25).sub(pixel), float(0.25).add(pixel), fract(phase).sub(0.5).abs());
  const inlay = mix(vec3(0.065, 0.063, 0.061), vec3(0.77, 0.735, 0.655), stripe);
  m.colorNode = mix(colour, inlay, inside).mul(wear).mul(float(1).sub(joints.mul(0.24)));
  return m;
}

function shopSigns(b: BayfrontBuilder, shops: LincolnMall['shops'], night: THREE.Node<'float'>) {
  const canvas = document.createElement('canvas');
  const rows = Math.ceil(shops.length / 4);
  canvas.width = 2048;
  canvas.height = rows * 96;
  const ctx = canvas.getContext('2d')!;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const planes: THREE.BufferGeometry[] = [];
  for (const [i, s] of shops.entries()) {
    const col = i % 4, row = Math.floor(i / 4), u = col * 512, v = row * 96;
    ctx.fillStyle = ['#184b4c', '#79413a', '#294251', '#634631'][col]!;
    ctx.fillRect(u, v, 512, 96);
    ctx.fillStyle = '#ffeacc';
    ctx.font = ['bold 49px Georgia', 'italic 52px Georgia', 'bold 43px sans-serif', '44px Georgia'][col]!;
    ctx.fillText(col % 2 ? s.name : s.name.toUpperCase(), u + 256, v + 51, 468);
    const g = new THREE.PlaneGeometry(Math.min(6, s.w * 0.94), 0.84);
    const uv = g.getAttribute('uv');
    for (let j = 0; j < uv.count; j++) uv.setXY(j, (col + 0.01 + uv.getX(j) * 0.98) / 4, (rows - 1 - row + 0.04 + uv.getY(j) * 0.92) / rows);
    const p = miamiToWorld(s.x + 0.395 * Math.sin(s.yaw), s.z + 0.395 * Math.cos(s.yaw));
    g.rotateY(s.yaw).translate(p.x, b.ground(s.x, s.z) + 3.42, p.z);
    planes.push(g);
  }
  const map = new THREE.CanvasTexture(canvas);
  map.name = 'miami-owned/south-beach/lincoln';
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const m = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.6 });
  m.emissiveNode = texture(map).rgb.mul(night.mul(1.3).add(0.12));
  const mesh = new THREE.Mesh(mergeGeometries(planes, false)!, m);
  for (const g of planes) g.dispose();
  return mesh;
}

function water(b: BayfrontBuilder, rings: Plan[][], night: THREE.Node<'float'>, low: boolean) {
  const jets: Geyser[] = [], pools: THREE.BufferGeometry[] = [];
  for (const ring of rings) {
    const y = Math.max(...ring.map(([x, z]) => b.ground(x, z))) + 0.356;
    const [cx, cz] = centre(ring);
    const points = ring.map(([x, z]) => {
      const p = miamiToWorld(x + (cx - x) * 0.025, z + (cz - z) * 0.025);
      return new THREE.Vector2(p.x, -p.z);
    });
    pools.push(new THREE.ShapeGeometry(new THREE.Shape(points)).rotateX(-Math.PI / 2).translate(0, y, 0));
    const width = Math.max(...ring.map(([x]) => x)) - Math.min(...ring.map(([x]) => x));
    const count = width > 15 ? 7 : width < 3 ? 1 : 3;
    for (let j = 0; j < count; j++) {
      const k = j - (count - 1) / 2;
      const p = miamiToWorld(cx + k * width * 0.68 / count, cz - k * 0.075);
      jets.push({ ...p, y, h: k === 0 ? 1.52 : 0.73, r: k === 0 ? 0.095 : 0.065, phase: j / count });
    }
  }
  const ripple = positionWorld.xz.mul(4.2);
  const m = mirrorWaterMaterial({
    slope: vec2(sin(ripple.x.add(time)), cos(ripple.y.sub(time))).mul(0.055),
    foam: float(0.08), uplight: float(0.85), wall: float(0.5), night, deep: [0.03, 0.28, 0.29],
  });
  const pool = new THREE.Mesh(mergeGeometries(pools, false)!, m);
  pools.forEach(g => g.dispose());
  const spray = geyserMesh(jets, low, night);
  spray.frustumCulled = true;
  spray.geometry.computeBoundingSphere();
  spray.geometry.boundingSphere!.radius += 2;
  spray.renderOrder = 2;
  return [pool, spray];
}

export class LincolnView {
  readonly group = new THREE.Group();
  private readonly night = uniform(0);
  private readonly owned = new Set<THREE.BufferGeometry | THREE.Material | THREE.Texture>();
  private readonly ranges: { mesh: THREE.Mesh; distance: number; sphere: THREE.Sphere }[] = [];
  private disposed = false;

  *build(d: District): Generator<void> {
    this.group.name = 'lincoln-road';
    const { field, trees, assets } = d.options;
    const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const b = new BayfrontBuilder(data, field, true);
    const west = lincolnWest(data), east = lincolnEast(data);
    // Share the sign atlas, water and instance buffers along the entire street.
    const layout = {
      paving: [...west.paving, ...east.paving],
      shops: [...west.shops, ...east.shops],
      fountains: [...west.fountains, ...east.fountains],
      lamps: [...west.lamps, ...east.lamps],
      tables: [...west.tables, ...east.tables],
      benches: [...west.benches, ...east.benches],
      bins: [...west.bins, ...east.bins],
    };
    this.add('paving', new THREE.Mesh(mallPavers(layout.paving, field), pavers()), 360);
    yield* mallSteps(b, west);
    yield* mallSteps(b, east, 'east');
    // The game supplies the city kit. The standalone facade preview provides
    // a smaller material source without street geometry.
    const kit = d.options.kit.deco?.kit;
    if (kit instanceof Kit) this.add('signals', approachSignals(b, kit.pieces), 245);
    theatreScreen(b);
    yield;
    const stone = new THREE.MeshStandardNodeMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.79 });
    stone.emissiveNode = attribute('color', 'vec3').mul(attribute('glow', 'float')).mul(this.night);
    for (const batch of b.batches.values()) {
      const mesh = new THREE.Mesh(bayfrontGeometry(batch), stone);
      this.add('site-' + batch.tile, mesh, 260);
      yield;
    }
    const signs = shopSigns(b, layout.shops, this.night);
    this.owned.add(signs.material.map!);
    this.add('signs', signs, 190);
    const low = trees.profile.tier === 'low';
    for (const mesh of water(b, layout.fountains, this.night, low)) this.add('water', mesh, 240);
    yield;
    const lamp = new THREE.MeshStandardNodeMaterial({ vertexColors: true });
    lamp.emissiveNode = vec3(1, 0.74, 0.42).mul(attribute('glow', 'float')).mul(this.night).mul(3.8);
    const fixed = (points: Plan[]) => points.map(([x, z]) => ({ x, z, yaw: 0 }));
    this.instances(b, 'lamps', lampGeometry('ped-pole'), lamp, fixed(layout.lamps));
    for (const seats of [2, 4]) {
      const tables = layout.tables.filter(t => t.chairs.length === seats);
      if (!tables.length) continue;
      const g = bistroSetting(tables[0]!);
      this.instances(b, 'cafe-' + seats, g, new THREE.MeshStandardNodeMaterial({ vertexColors: true }),
        tables.map(t => ({ x: t.x, z: t.z, yaw: t.chairs[0]!.yaw })));
    }
    if (!assets) return;
    for (const [kind, poses] of [['bench', layout.benches], ['bin', fixed(layout.bins)]] as const) {
      const id = 'props/street/' + kind;
      if (!assets.has(id) || !poses.length) continue;
      d.track(assets.gltf(id, low ? 1 : 0).then(({ scene }) => {
        if (this.disposed) return;
        scene.updateMatrixWorld(true);
        scene.traverse(o => {
          if (!(o instanceof THREE.Mesh)) return;
          const lid = kind === 'bin' ? binLidOn(o.geometry, o.matrixWorld) : null;
          const g = lid ?? o.geometry.clone().applyMatrix4(o.matrixWorld);
          this.instances(b, kind, g, o.material, poses, false);
        });
      }));
    }
  }

  private instances(b: BayfrontBuilder, label: string, g: THREE.BufferGeometry, material: THREE.Material, poses: Pose[], owned = true) {
    const mesh = new THREE.InstancedMesh(g, material, poses.length);
    for (const [i, { x, z, yaw }] of poses.entries()) {
      const p = miamiToWorld(x, z);
      mesh.setMatrixAt(i, new THREE.Matrix4().makeRotationY(yaw).setPosition(p.x, b.ground(x, z), p.z));
      if (label === 'bin') mesh.setColorAt(i, new THREE.Color(0x709983));
    }
    this.add(label, mesh, 155, owned);
  }

  private add(label: string, mesh: THREE.Mesh, distance: number, ownMaterial = true) {
    mesh.name = 'lincoln-' + label;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.owned.add(mesh.geometry);
    if (ownMaterial) this.owned.add(mesh.material as THREE.Material);
    const target = mesh instanceof THREE.InstancedMesh ? mesh : mesh.geometry;
    target.computeBoundingSphere();
    this.ranges.push({ mesh, sphere: target.boundingSphere!, distance });
  }

  /** The district residency check counts the sign atlas even beyond the signs' draw distance. */
  warmTextures(renderer: THREE.WebGPURenderer): void {
    for (const item of this.owned) if (item instanceof THREE.Texture) renderer.initTexture(item);
  }

  setNight(value: number): void { this.night.value = value; }

  update(camera: THREE.PerspectiveCamera): void {
    for (const { mesh, sphere, distance } of this.ranges) {
      const { x, z } = camera.position;
      mesh.visible = Math.hypot(x - sphere.center.x, z - sphere.center.z) < distance + sphere.radius;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const { mesh } of this.ranges) if (mesh instanceof THREE.InstancedMesh) mesh.dispose();
    for (const resource of this.owned) resource.dispose();
    this.owned.clear();
    this.ranges.length = 0;
    this.group.clear();
  }
}

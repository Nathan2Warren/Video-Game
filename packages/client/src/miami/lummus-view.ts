import * as THREE from 'three/webgpu';
import { attribute, float, uniform, vec3, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { LUMMUS_CANOPIES, LUMMUS_DRESSING, type LummusDressing } from '@game/shared/miami-lummus';
import { canopy, grassTexture, lounger, paint } from '../beach-view';
import type { QualityProfile } from '../quality';
import { KIT_BUILDERS } from './furniture-kit';
import { LummusRestrooms, parkEdging, parkKiosk } from './lummus-details';
import type { MiamiTreeRecords } from '@game/shared/miami-tables';
import { LummusCourts } from './lummus-courts';
import { LummusPromenade } from './lummus-promenade';
import type { AssetLibrary } from '../assets';
import { LummusWeights } from './lummus-weights';
import { LummusWall } from './lummus-wall';

/**
 * Lummus Park's beach dressing (#1446): dune grass through the heath, an outdoor shower and low path lamps at every
 * walkover, and rental umbrellas with loungers either side of each lifeguard stand (shared lummus.ts places them). All
 * beach furniture, the street kit's bike racks and the park's information shelters use one instanced mesh per part.
 * Instances are picked again round the camera whenever it has moved a few metres (the trees' pattern), so only
 * what is within reach costs triangles.
 */

/** How far each part draws (m), by tier: sets and fixtures are small, the grass smaller still. */
const REACH = { low: { sets: 130, grass: 90, fixtures: 110 }, medium: { sets: 220, grass: 120, fixtures: 180 }, high: { sets: 300, grass: 160, fixtures: 240 } } as const;
const REPICK = 6;
const FRAME = new THREE.Color(0xe6e2d8);
const STEEL = new THREE.Color(0xb9bdc0);
const BRONZE = new THREE.Color(0x2f2b26);
const LAMP = new THREE.Color(0xfff1d0);

interface Kind {
  mesh: THREE.InstancedMesh;
  /** World x, z, ground y, yaw, scale per item. */
  items: Float32Array;
  reach: number;
  /** Per-item colours (r, g, b), where the part is tinted per instance. */
  colours?: Float32Array;
}

export class LummusView {
  readonly group = new THREE.Group();
  private readonly kinds: Kind[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly night = uniform(0);
  private readonly at = new THREE.Vector2(Infinity, Infinity);

  private restrooms: LummusRestrooms | null = null;
  private readonly edging: THREE.Mesh;
  private readonly courts: LummusCourts;
  private readonly promenade: LummusPromenade;
  private readonly wall: LummusWall;
  private readonly weights?: LummusWeights;
  private readonly range: number;

  constructor(private readonly field: MiamiGroundField | null, profile: QualityProfile,
    data: Readonly<LummusDressing> = LUMMUS_DRESSING, assets?: AssetLibrary | null) {
    this.group.name = 'miami-lummus';
    const reach = REACH[profile.tier as keyof typeof REACH] ?? REACH.low;
    this.range = reach.fixtures * 1.5;
    const low = profile.tier === 'low';
    const items = (rows: readonly number[], stride: number, yawAt: number, scaleAt: number): Float32Array => {
      const n = rows.length / stride;
      const out = new Float32Array(n * 5);
      for (let i = 0; i < n; i++) {
        const w = miamiToWorld(rows[i * stride]!, rows[i * stride + 1]!);
        out.set([w.x, w.z, miamiGroundY(w.x, w.z, field), yawAt >= 0 ? rows[i * stride + yawAt]! : 0, scaleAt >= 0 ? rows[i * stride + scaleAt]! : 1], i * 5);
      }
      return out;
    };

    // Concession sets: the umbrella's pole between two loungers (frame), the cushions and canopy (fabric, tinted per set).
    const set = (g: THREE.BufferGeometry, z: number): THREE.BufferGeometry => {
      const n = g.index ? g.toNonIndexed() : g.clone();
      g.dispose();
      n.deleteAttribute('uv');
      return n.translate(0, 0, z);
    };
    const frames: THREE.BufferGeometry[] = [];
    const fabric: THREE.BufferGeometry[] = [];
    for (const z of [-0.9, 0.9]) {
      const k = lounger(low ? 1 : 2);
      for (const f of k.frame) frames.push(paint(set(f, z), FRAME));
      for (const c of k.cushion) fabric.push(paint(set(c, z), new THREE.Color(1, 1, 1)));
      for (const c of k.piping) fabric.push(paint(set(c, z), new THREE.Color(0.92, 0.92, 0.92)));
    }
    const pole = new THREE.CylinderGeometry(0.025, 0.025, 2.3, 6, 1, true).translate(0, 1.15, 0);
    const rod = pole.toNonIndexed();
    rod.deleteAttribute('uv');
    frames.push(paint(rod, new THREE.Color(0xd9d4c7)));
    pole.dispose();
    // The canopy's tinted panels come out white here: the instance colour tints them (its white panels stay near white).
    const top = canopy(new THREE.Color(1, 1, 1));
    top.deleteAttribute('uv');
    fabric.push(top);
    const setItems = items(data.sets, 4, 2, -1);
    const frameMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2, name: 'lummus-frames' }));
    const fabricMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide, name: 'lummus-fabric' }));
    this.kind('lummus-set-frames', this.merge(frames), frameMat, setItems, reach.sets, !low && profile.propShadows);
    const fabricKind = this.kind('lummus-set-fabric', this.merge(fabric), fabricMat, setItems, reach.sets, !low && profile.propShadows);
    const tint = new THREE.Color();
    const n = data.sets.length / 4;
    fabricKind.colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      tint.setHex(LUMMUS_CANOPIES[data.sets[i * 4 + 3]! % LUMMUS_CANOPIES.length]!).toArray(fabricKind.colours, i * 3);
      fabricKind.mesh.setColorAt(i, tint);
    }

    // Sea oats: two crossed cards a tuft, lit from above so their backs aren't dark (beach-view.ts's tufts).
    const quads: THREE.BufferGeometry[] = [];
    for (const turn of [0, Math.PI / 2]) {
      const q = new THREE.PlaneGeometry(1.4, 1, 1, 1).translate(0, 0.5, 0).rotateY(turn);
      const nrm = q.getAttribute('normal');
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      quads.push(q);
    }
    const tex = this.own(grassTexture());
    const grassMat = this.own(new THREE.MeshStandardNodeMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95, name: 'lummus-grass' }));
    this.kind('lummus-grass', this.merge(quads), grassMat, items(data.tufts, 4, 3, 2), reach.grass, false);

    // Showers: a steel column on a round foot, an arm and a rose head at the top, a foot tap low down.
    const steel = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      const n2 = g.index ? g.toNonIndexed() : g;
      if (n2 !== g) g.dispose();
      n2.deleteAttribute('uv');
      return paint(n2, STEEL);
    };
    const shower = this.merge([
      steel(new THREE.CylinderGeometry(0.22, 0.26, 0.08, 12).translate(0, 0.04, 0)),
      steel(new THREE.CylinderGeometry(0.045, 0.05, 2.35, 8).translate(0, 1.2, 0)),
      steel(new THREE.CylinderGeometry(0.022, 0.022, 0.45, 6).rotateX(Math.PI / 2).translate(0, 2.3, 0.22)),
      steel(new THREE.CylinderGeometry(0.1, 0.05, 0.07, 10).translate(0, 2.25, 0.44)),
      steel(new THREE.CylinderGeometry(0.018, 0.018, 0.2, 6).rotateX(Math.PI / 2).translate(0, 0.45, 0.1)),
    ]);
    this.kind('lummus-showers', shower, frameMat, items(data.showers, 3, 2, -1), reach.fixtures, false);

    // Bollards: a bronze post with a frosted lamp band under its cap, which glows at night (emissive only: no light).
    const post = (g: THREE.BufferGeometry, c: THREE.Color, glow: number): THREE.BufferGeometry => {
      const n2 = g.index ? g.toNonIndexed() : g;
      if (n2 !== g) g.dispose();
      n2.deleteAttribute('uv');
      n2.setAttribute('glow', new THREE.Float32BufferAttribute(new Float32Array(n2.getAttribute('position').count).fill(glow), 1));
      return paint(n2, c);
    };
    const bollard = this.merge([
      post(new THREE.CylinderGeometry(0.1, 0.11, 0.72, 10).translate(0, 0.36, 0), BRONZE, 0),
      post(new THREE.CylinderGeometry(0.085, 0.085, 0.14, 10, 1, true).translate(0, 0.79, 0), LAMP, 1),
      post(new THREE.CylinderGeometry(0.12, 0.11, 0.06, 10).translate(0, 0.89, 0), BRONZE, 0),
    ]);
    const lampMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3, name: 'lummus-bollards' }));
    lampMat.emissiveNode = vertexColor().rgb.mul(attribute<'float'>('glow', 'float')).mul(this.night).mul(float(2.2)).add(vec3(0));
    this.kind('lummus-bollards', bollard, lampMat, items(data.bollards, 2, -1, -1), reach.fixtures, false);

    this.kind('lummus-racks', this.own(KIT_BUILDERS['bike-rack']!()), frameMat, items(data.racks, 3, 2, -1), reach.fixtures, false);
    this.kind('lummus-kiosks', this.own(parkKiosk()), frameMat, items(data.kiosks, 3, 2, -1), reach.fixtures, !low && profile.propShadows);
    const border = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
    this.edging = new THREE.Mesh(this.own(parkEdging(data.walks, field)), border);
    this.edging.name = 'lummus-pavers';
    this.edging.receiveShadow = true;
    this.group.add(this.edging);
    if (assets) {
      this.weights = new LummusWeights(assets, field, profile);
      this.group.add(this.weights.group);
    }
    this.courts = new LummusCourts(field, profile);
    this.wall = new LummusWall(field, profile);
    this.promenade = new LummusPromenade(field, profile, data.park);
    this.group.add(this.courts.group, this.wall.group, this.promenade.group);
  }

  attachRestrooms(root: THREE.Group): void {
    this.restrooms = new LummusRestrooms(root, this.field, this.range);
    this.group.add(this.restrooms.group);
  }

  private own<T extends { dispose(): void }>(x: T): T {
    this.owned.push(x);
    return x;
  }

  private merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
    const g = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!g) throw new Error('lummus: parts would not merge');
    g.computeBoundingSphere();
    return this.own(g);
  }

  private kind(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, items: Float32Array, reach: number, shadows: boolean): Kind {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length / 5));
    mesh.name = name;
    mesh.count = 0;
    mesh.visible = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    // Instances span the beach: the picks below keep them near the camera, so the mesh itself isn't culled.
    mesh.frustumCulled = false;
    this.group.add(mesh);
    const k = { mesh, items, reach };
    this.kinds.push(k);
    return k;
  }

  setNight(value: number): void {
    this.night.value = value;
    this.promenade.setNight(value);
  }

  /** Picks each part's instances within its reach of the camera, once it has moved REPICK metres. */
  update(camera: THREE.Vector3, trees?: MiamiTreeRecords): void {
    // A cut or streamed tile can change even when the camera has not moved.
    this.restrooms?.update(camera);
    this.weights?.update(camera.x, camera.z);
    this.courts.update(camera.x, camera.z);
    this.wall.update(camera.x, camera.z);
    this.promenade.update(camera.x, camera.z, trees);
    if (Math.hypot(camera.x - this.at.x, camera.z - this.at.y) < REPICK) return;
    this.at.set(camera.x, camera.z);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const s = new THREE.Vector3();
    const c = new THREE.Color();
    for (const k of this.kinds) {
      const { items, mesh, reach, colours } = k;
      let n = 0;
      for (let i = 0; i < items.length / 5; i++) {
        const x = items[i * 5]!;
        const z = items[i * 5 + 1]!;
        if (Math.hypot(x - camera.x, z - camera.z) > reach) continue;
        const sc = items[i * 5 + 4]!;
        mesh.setMatrixAt(n, m.compose(p.set(x, items[i * 5 + 2]!, z), q.setFromAxisAngle(up, items[i * 5 + 3]!), s.set(sc, sc, sc)));
        if (colours) mesh.setColorAt(n, c.fromArray(colours, i * 3));
        n++;
      }
      mesh.count = n;
      mesh.visible = n > 0;
      mesh.instanceMatrix.needsUpdate = true;
      if (colours) mesh.instanceColor!.needsUpdate = true;
    }
  }

  dispose(): void {
    this.weights?.dispose();
    this.courts.dispose();
    this.wall.dispose();
    this.promenade.dispose();
    this.group.remove(this.courts.group, this.wall.group, this.promenade.group);
    this.restrooms?.dispose();
    this.edging.removeFromParent();
    for (const k of this.kinds) {
      k.mesh.removeFromParent();
      k.mesh.dispose();
    }
    this.kinds.length = 0;
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}

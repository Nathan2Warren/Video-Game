import * as THREE from 'three/webgpu';
import { attribute, float, fract, mix, positionWorld, smoothstep, uniform, vec2, vec3, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiGroundY, miamiToWorld, type MiamiGroundField } from '@game/shared';
import { ESPANOLA_AXIS, ESPANOLA_BOLLARDS, LOST_WEAKEND_DISPLAY as shop, SOUTH_BEACH_CAFES, espanolaAt } from '@game/shared/miami-ocean-drive-cafes';
import type { AssetLibrary } from '../assets';
import type { QualityProfile } from '../quality';
import type { StreetPoses } from '../props-view';
import { POOL_TABLE } from '../venue-props';
import { mallPavers } from './lincoln-view';
import { OceanDriveCafesView } from './ocean-drive-cafes-view';

type Point = [number, number];
const UP = new THREE.Vector3(0, 1, 0);

/** One surface on the street field. Dark central setts, cream margins and the red Washington threshold. */
function paseo(field: MiamiGroundField | null) {
  const ring = [espanolaAt(-109.5, -4.45), espanolaAt(-109.5, 4.45), espanolaAt(-6.35, 4.45), espanolaAt(-6.35, -4.45)];
  const g = mallPavers([ring], field);
  const m = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide, roughness: 0.88 });
  const start = miamiToWorld(...ESPANOLA_AXIS[0]);
  const along = positionWorld.x.sub(start.x);
  const across = positionWorld.z.sub(start.z).add(along.mul(4.35 / 118.49));
  const row = across.mul(4);
  const cell = vec2(along.mul(2.4).add(fract(row.floor().mul(0.5))), row);
  const seam = fract(cell).sub(0.5).abs();
  const mortar = smoothstep(0.443, 0.49, seam.x.max(seam.y));
  const margin = smoothstep(1.65, 1.71, across.abs());
  const warm = mix(vec3(0.173, 0.162, 0.15), vec3(0.63, 0.497, 0.36), margin);
  const tint = mix(warm, vec3(0.458, 0.198, 0.126), smoothstep(105, 105.1, along));
  m.colorNode = tint.mul(float(1).sub(mortar.mul(0.21)));
  return new THREE.Mesh(g, m);
}

/** Colour and emission share the same small solid batch. The district's mapped lanterns and
 * straight strings remain in the lamp pass. The alternating lower strands carry individual bulbs. */
class Trim {
  readonly parts: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry, colour: number, emission = 0) {
    const part = g.index ? g.toNonIndexed() : g;
    if (part !== g) g.dispose();
    part.deleteAttribute('uv');
    const n = part.getAttribute('position').count;
    const rgb = new Float32Array(n * 3);
    const tint = new THREE.Color(colour);
    for (let i = 0; i < n; i++) tint.toArray(rgb, i * 3);
    part.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    part.setAttribute('warmth', new THREE.BufferAttribute(new Float32Array(n).fill(emission), 1));
    this.parts.push(part);
  }

  finish(m: THREE.Material) {
    const geometry = mergeGeometries(this.parts);
    for (const g of this.parts) g.dispose();
    return new THREE.Mesh(geometry, m);
  }
}

function lane(field: MiamiGroundField | null, material: THREE.Material) {
  const batch = new Trim();
  const at = ([x, z]: Point, lift: number) => {
    const w = miamiToWorld(x, z);
    return new THREE.Vector3(w.x, miamiGroundY(w.x, w.z, field) + lift, w.z);
  };
  for (const pt of ESPANOLA_BOLLARDS) {
    const foot = at(pt, 0);
    for (const [r, h, centre, tint] of [[0.135, 0.86, 0.43, 0x222527], [0.158, 0.075, 0.065, 0x15191a], [0.14, 0.045, 0.852, 0x444449]] as const) {
      batch.add(new THREE.CylinderGeometry(r, r, h, 10).translate(foot.x, foot.y + centre, foot.z), tint);
    }
  }
  for (let i = 0; i < 14; i++) {
    const a = at(espanolaAt(-106 + i * 7, i % 2 ? 5.45 : -5.45), 5.05);
    const b = at(espanolaAt(-99 + i * 7, i % 2 ? -5.45 : 5.45), 5.05);
    let last = a;
    for (let k = 1; k <= 12; k++) {
      const t = k / 12;
      const p = a.clone().lerp(b, t);
      p.y -= 1.92 * t * (1 - t);
      const mid = last.clone().lerp(p, 0.5);
      const d = p.clone().sub(last);
      const cable = new THREE.CylinderGeometry(0.012, 0.012, d.length(), 4, 1, true);
      cable.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
      batch.add(cable.translate(mid.x, mid.y, mid.z), 0x30291f);
      if (k < 12) batch.add(new THREE.IcosahedronGeometry(0.058).translate(p.x, p.y - 0.07, p.z), 0xffd49c, 3.1);
      last = p;
    }
  }
  return batch.finish(material);
}

/** Exterior shop window only. The interior of the adjacent club belongs to #1319. */
function arcade(field: MiamiGroundField | null, material: THREE.Material) {
  const window = new THREE.Group();
  const p = miamiToWorld(shop.x, shop.z);
  window.position.set(p.x, miamiGroundY(p.x, p.z, field), p.z);
  window.rotation.y = shop.yaw;
  const parts = new Trim();
  const out = -shop.depth;
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, colour: number, glow = 0) =>
    parts.add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), colour, glow);
  box(0, 0.085, out / 2, shop.width, 0.17, shop.depth, 0x4d3930);
  box(0, 3.025, out / 2, shop.width, 0.15, shop.depth, 0x281f1c);
  for (const side of [-1, 1]) {
    box(side * 2.74, 1.54, out / 2, 0.12, 3.08, shop.depth, 0x532e28);
    box(side * 1.52, 1.54, out, 0.06, 3.08, 0.055, 0x2d2621);
    box(side * 0.58, 2.67, out / 2, 0.024, 0.61, 0.024, 0x251c18);
  }
  box(0, 2.35, out / 2, 1.84, 0.16, 0.43, 0x245541);
  box(0, 2.255, out / 2, 1.81, 0.036, 0.41, 0xffe1a3, 2.7);
  const frame = parts.finish(material);
  window.add(frame);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(shop.width - 0.22, 2.81), new THREE.MeshBasicMaterial({
    color: 0x79acb0, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false,
  }));
  glass.position.set(0, 1.57, out);
  window.add(glass);
  return { window, glass, frame };
}

export class SouthBeachCafesView extends OceanDriveCafesView {
  private readonly brightness = uniform(0);
  private readonly street = new THREE.Group();
  private readonly paving: ReturnType<typeof paseo>;
  private readonly shopfront: ReturnType<typeof arcade>;
  private readonly details: THREE.Mesh;
  private readonly finish = new THREE.MeshStandardNodeMaterial({ roughness: 0.78 });
  private requested = false;
  private ended = false;

  constructor(field: MiamiGroundField | null, profile: QualityProfile, private readonly library: AssetLibrary | null) {
    super(field, profile, library, SOUTH_BEACH_CAFES);
    this.finish.colorNode = vertexColor().rgb;
    this.finish.emissiveNode = vertexColor().rgb.mul(attribute<'float'>('warmth', 'float')).mul(this.brightness.mul(1.8).add(0.12));
    this.paving = paseo(field);
    this.details = lane(field, this.finish);
    this.shopfront = arcade(field, this.finish);
    this.street.add(this.paving, this.details);
    this.street.name = 'espanola-paseo';
    this.shopfront.window.name = 'lost-weakend-window';
    this.street.visible = this.shopfront.window.visible = false;
    this.group.add(this.street, this.shopfront.window);
  }

  override setNight(value: number) {
    super.setNight(value);
    this.brightness.value = value;
  }

  override update(camera: THREE.Vector3, impacts?: StreetPoses) {
    super.update(camera, impacts);
    const c = miamiToWorld(-58, -1357.6);
    this.street.visible = Math.hypot(camera.x - c.x, camera.z - c.z) < 203;
    const w = this.shopfront.window;
    w.visible = Math.hypot(camera.x - w.position.x, camera.z - w.position.z) < 115;
    if (w.visible && !this.requested && this.library?.has(POOL_TABLE)) {
      this.requested = true;
      void this.library.gltf(POOL_TABLE).then(({ scene }) => {
        if (this.ended) return;
        scene.updateMatrixWorld(true);
        // Share the cache's geometry and materials. Only these transform nodes belong to the display.
        const table = new THREE.Group();
        scene.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          const mesh = new THREE.Mesh(node.geometry, node.material);
          mesh.applyMatrix4(node.matrixWorld);
          table.add(mesh);
        });
        const bounds = new THREE.Box3().setFromObject(table);
        const centre = bounds.getCenter(new THREE.Vector3());
        table.position.set(-centre.x, 0.17 - bounds.min.y, -shop.depth / 2 - centre.z);
        w.add(table);
      }).catch((e: unknown) => console.warn('Lost Weakend display failed to load', e));
    }
  }

  override dispose() {
    this.ended = true;
    const { window, glass } = this.shopfront;
    this.details.geometry.dispose();
    this.finish.dispose();
    this.paving.geometry.dispose();
    this.paving.material.dispose();
    glass.geometry.dispose();
    glass.material.dispose();
    this.shopfront.frame.geometry.dispose();
    window.clear();
    super.dispose();
  }
}

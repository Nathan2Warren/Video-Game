import * as THREE from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEACON_RADIUS, DROP_NOISE, dropSite, TICK_HZ, type DropState, type HeliSnapshot } from '@game/shared';
import { paint } from './rental-shack-view';
import { Chain, type Bus } from './audio/chain';
import { placement, PROFILES, type Listener } from './audio/spatial';
import { bearingArrow } from './zombie-ui';
import { litPoolMaterial } from './lit-pool';
import { deliveryPose } from './drop-flight';

const steel = 0x9aa7a9, strap = 0x30352e, amber = 0xe57a19, rubber = 0x172022;
const sides = [-1, 1];

/** Moulded transport case on a skid, steel corner caps, recessed handholds and crossed rescue markings.
 * One static draw shared by all deliveries, with a separate dynamic bridle. */
function loadGeometry(): THREE.BufferGeometry {
  const pieces: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, color: number) => pieces.push(paint(g.index ? g.toNonIndexed() : g, color));
  const block = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) =>
    add(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
  add(new RoundedBoxGeometry(1.16, 0.62, 0.83, 2, 0.055).translate(0, 0.42, 0), 0x58634c);
  add(new RoundedBoxGeometry(1.19, 0.14, 0.86, 2, 0.032).translate(0, 0.77, 0), 0x778360);
  block(0, 0.69, 0, 1.17, 0.03, 0.84, rubber);
  for (const s of sides) {
    block(0, 0.065, s * 0.31, 1.22, 0.13, 0.14, 0x926b43);
    block(0, 0.404, s * 0.418, 0.28, 0.28, 0.012, 0xf2eee1);
    block(0, 0.404, s * 0.426, 0.19, 0.064, 0.01, amber);
    block(0, 0.404, s * 0.426, 0.064, 0.19, 0.01, amber);
    block(s * 0.585, 0.49, 0, 0.019, 0.125, 0.31, rubber);
    block(s * 0.6, 0.51, 0, 0.029, 0.041, 0.24, steel);
    block(s * 0.31, 0.85, 0, 0.078, 0.02, 0.895, amber);
    for (const t of sides) {
      block(s * 0.31, 0.49, t * 0.44, 0.078, 0.735, 0.019, amber);
      block(s * 0.31, 0.56, t * 0.456, 0.103, 0.119, 0.016, steel);
      block(s * 0.31, 0.56, t * 0.468, 0.067, 0.072, 0.012, strap);
      block(s * 0.53, 0.48, t * 0.4, 0.112, 0.72, 0.06, strap);
      for (const y of [0.18, 0.785]) block(s * 0.55, y, t * 0.395, 0.113, 0.092, 0.1, steel);
    }
  }
  const result = mergeGeometries(pieces)!;
  for (const g of pieces) g.dispose();
  return result;
}

function falloffMap() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const fade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, '#fffe');
  fade.addColorStop(0.54, '#fff6');
  fade.addColorStop(1, '#fff0');
  c.fillStyle = fade;
  c.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

function equipment() {
  const group = new THREE.Group();
  const load = new THREE.Mesh(loadGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.17, roughness: 0.64 }));
  load.receiveShadow = true;
  const ropes = new THREE.InstancedMesh(new THREE.CylinderGeometry(1, 1, 1, 6),
    new THREE.MeshStandardMaterial({ color: strap }), 5);
  ropes.frustumCulled = false;
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.084, 0.14, 12),
    new THREE.MeshBasicMaterial({ toneMapped: false }));
  const falloff = falloffMap();
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: falloff, color: 0xff942c,
    depthWrite: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  halo.scale.setScalar(0.63);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5).rotateX(-Math.PI / 2),
    litPoolMaterial({ name: 'supply beacon', warmth: new THREE.Color(1, 0.38, 0.07), gain: 5 }));
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: falloff, color: 0x101319, transparent: true, opacity: 0.74, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 }));
  const contact = shade.clone();
  const housing = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.07, 12),
    new THREE.MeshStandardMaterial({ color: rubber }));
  group.add(load, ropes, shade, contact, housing, lamp, halo, pool);
  return { group, load, ropes, lamp, housing, shade, contact, halo, pool };
}

/** A single looping double chirp, sampled at the server phase even after a late join. */
function beaconSound(bus: Bus, age: number) {
  const ctx = bus.ctx;
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    const t = i / ctx.sampleRate;
    const phase = t < 0.24 ? t : t - 0.24;
    if (phase >= 0.14) continue;
    samples[i] = Math.sin(2 * Math.PI * phase * (t < 0.24 ? 720 : 960)) * Math.sin(Math.PI * phase / 0.14);
  }
  const source = ctx.createBufferSource();
  const chain = new Chain(bus, 0.19);
  chain.input.gain.value = 0;
  source.buffer = buffer;
  source.loop = true;
  source.connect(chain.input);
  source.start(0, age % 1);
  source.stop(ctx.currentTime + Math.max(0, DROP_NOISE / TICK_HZ - age));
  return { source, chain, bus };
}

export class ZombieDelivery {
  readonly group = new THREE.Group();
  private gear?: ReturnType<typeof equipment>;
  private tone: ReturnType<typeof beaconSound> | undefined;
  private line = new THREE.Object3D();
  private up = new THREE.Vector3(0, 1, 0);
  private direction = new THREE.Vector3();
  caption = '';

  private stop(): void {
    if (!this.tone) return;
    const { source, chain } = this.tone;
    source.stop();
    source.disconnect();
    chain.dispose();
    this.tone = undefined;
  }

  reset(): void {
    this.group.visible = false;
    this.caption = '';
    this.stop();
  }

  dispose(): void {
    this.reset();
    if (!this.gear) return;
    const { load, ropes, lamp, housing, shade, halo, pool } = this.gear;
    shade.material.map?.dispose();
    for (const mesh of [load, ropes, lamp, housing, shade, pool]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    ropes.dispose();
    halo.material.dispose();
    this.group.clear();
  }

  private rope(index: number, x: number, y: number, z: number, bx: number, by: number, bz: number) {
    const dir = this.direction.set(bx - x, by - y, bz - z);
    const radius = index ? 0.012 : 0.019;
    this.line.scale.set(radius, dir.length(), radius);
    this.line.position.set((x + bx) / 2, (y + by) / 2, (z + bz) / 2);
    this.line.quaternion.setFromUnitVectors(this.up, dir.normalize());
    this.line.updateMatrix();
    this.gear!.ropes.setMatrixAt(index, this.line.matrix);
  }

  update(d: DropState | undefined, tick: number, steady: boolean, l: Listener, bus?: Bus): HeliSnapshot | undefined {
    if (!d) {
      if (this.group.visible) this.reset();
      return;
    }
    if (!this.gear) {
      this.gear = equipment();
      this.group.add(this.gear.group);
    }
    this.group.visible = true;
    const { load, ropes, lamp, housing, shade, contact, halo, pool } = this.gear;
    const { heli, x, y, z, pulse, noise } = deliveryPose(d, tick, steady);
    const site = dropSite(d.site)!;
    load.visible = contact.visible = !d.opened;
    load.position.set(x, y, z);
    contact.position.set(x, 0.045, z);
    contact.scale.set(2 + y * 0.15, 1, 1.54 + y * 0.15);
    shade.visible = !!heli;
    ropes.visible = !!heli && !d.landed;
    if (heli) {
      shade.position.set(heli.x, 0.038, heli.z);
      shade.scale.set(7.3, 1, 9.7);
      if (!d.landed) {
        this.rope(0, x, y + 1.85, z, heli.x, heli.y + 0.38, heli.z);
        let i = 1;
        for (const s of sides) for (const t of sides) {
          this.rope(i++, x + s * 0.31, y + 0.84, z + t * 0.42, x, y + 1.85, z);
        }
        ropes.instanceMatrix.needsUpdate = true;
      }
    }
    housing.position.set(x + 0.41, y + (d.opened ? 0.038 : 0.88), z);
    lamp.position.copy(housing.position);
    lamp.position.y += 0.104;
    lamp.material.color.setHex(noise ? 0xff9327 : 0x89f7dd).multiplyScalar(pulse * 2.3);
    halo.visible = pool.visible = noise;
    if (noise) {
      halo.position.copy(lamp.position);
      halo.material.opacity = 0.21 + 0.54 * pulse;
      pool.position.set(lamp.position.x, 0.062, z);
      pool.material.opacity = 0.22 + 0.56 * pulse;
    }
    const audible = noise && Math.hypot(l.x - site.x, l.y, l.z - site.z) <= BEACON_RADIUS;
    if (!audible || bus !== this.tone?.bus) this.stop();
    if (audible && bus) {
      const age = (tick - d.landsAt) / TICK_HZ;
      this.tone ??= beaconSound(bus, age);
      this.tone.chain.place(placement(l, site, PROFILES.engine), 0.083, 0.04);
    }
    const cue = audible ? site : heli;
    this.caption = cue ? bearingArrow(cue.x - l.x, cue.z - l.z, l.yaw) + (audible ? ' Drop beacon · Infected approaching' : ' Supply helicopter') : '';
    return heli;
  }
}

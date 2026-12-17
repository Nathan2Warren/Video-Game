import * as THREE from 'three/webgpu';
import { attribute, dot, float, mix, normalView, normalWorld, positionLocal, positionViewDirection, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { createRng, VehicleModel } from '@game/shared';
import { clampPitch, type InputSampler } from './input';
import type { MapUi } from './map-ui';
import type { AircraftPose } from './aircraft-view';
import { HelicopterInstruments } from './helicopter-instruments';
import { helicopterCabin, helicopterLever, HAWK_OFFSET, PANEL_HEIGHT, PANEL_TILT, PANEL_WIDTH, PANEL_Y, PANEL_Z } from './helicopter-cockpit-model';
import { screenOnly } from './screen-only';
import { CockpitMask } from './cockpit-mask';

/** A tile of fine grain stays attached to the moulded surfaces during free look. */
function paintGrain(): THREE.DataTexture {
  const data = new Uint8Array(64 * 64);
  const rng = createRng(2079);
  for (let i = 0; i < data.length; i++) data[i] = rng.next() * 255;
  const map = new THREE.DataTexture(data, 64, 64, THREE.RedFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = map.needsUpdate = true;
  return map;
}

/** The camera already aims along the pilot's world-space command (also the Apache gun aim).
 * Bank about that ray so the cockpit stays upright relative to the airframe, including side glances. */
export function bankCamera(camera: THREE.Camera, pose: AircraftPose): void {
  const offset = camera.rotation.y - pose.yaw;
  camera.rotateZ(-pose.roll * Math.cos(offset) - pose.pitch * Math.sin(offset));
}

/** Only the active local cockpit exists. Both Black Hawk seats look around the same physical panel. */
export class HelicopterCockpit {
  readonly root = new THREE.Group();
  readonly mask = new CockpitMask();
  private readonly paint = new THREE.MeshBasicNodeMaterial();
  private readonly display: HelicopterInstruments;
  private readonly combiner?: THREE.Mesh;
  private readonly grain = paintGrain();
  private readonly glass?: THREE.MeshBasicMaterial;
  private readonly panel: THREE.MeshBasicMaterial;
  private readonly cyclic = new THREE.Group();
  private readonly collective = new THREE.Group();
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly sun = uniform(new THREE.Vector3());
  private readonly daylight = uniform(1);

  constructor(readonly model: number, low: boolean, map: MapUi) {
    this.root.visible = false;
    const hawk = model === VehicleModel.BlackHawk;
    this.root.name = hawk ? 'black-hawk-cockpit' : 'apache-cockpit';
    this.display = new HelicopterInstruments(hawk, map);
    this.panel = new THREE.MeshBasicMaterial({ map: this.display.panel.texture, toneMapped: false, fog: false });
    if (this.display.glass) this.glass = new THREE.MeshBasicMaterial({
      map: this.display.glass.texture, toneMapped: false, fog: false, transparent: true, depthWrite: false,
    });
    // A broad sky reflection catches rolled edges. The dark recesses take on the colour of the panel at night.
    const tint = attribute('color', 'vec3');
    const sky = normalWorld.y.mul(0.5).add(0.5);
    const key = dot(normalWorld, this.sun).max(0);
    const rim = float(1).sub(dot(normalView, positionViewDirection).abs()).pow(3);
    const bounce = hawk ? vec3(0.12, 0.4, 0.61) : vec3(0.18, 0.39, 0.29);
    const daylight = key.mul(0.93).add(sky.mul(0.62)).add(0.19);
    const ambient = mix(bounce.mul(sky.add(0.35)), vec3(daylight), this.daylight);
    const sheen = vec3(0.12, 0.17, 0.23).mul(rim).mul(sky).mul(this.daylight.add(0.32));
    const uv = positionLocal.xy.add(positionLocal.z.mul(vec2(0.52, 0.85))).mul(9);
    const grain = texture(this.grain, uv).r.mul(0.31).add(0.845);
    const lamp = smoothstep(0.58, 0.82, tint.r.max(tint.g));
    this.paint.colorNode = tint.mul(ambient).add(sheen).mul(grain).add(tint.mul(lamp));
    this.paint.toneMapped = this.paint.fog = false;

    const add = (parent: THREE.Group, geometry: THREE.BufferGeometry, material: THREE.Material = this.paint) => {
      const mesh = new THREE.Mesh(geometry, material);
      screenOnly(mesh);
      parent.add(mesh);
      return mesh;
    };
    add(this.root, helicopterCabin(hawk, low));
    this.root.add(this.cyclic, this.collective);
    this.cyclic.position.set(0, -1.05, -0.46);
    this.collective.position.set(-0.3, -0.695, 0.11);
    const screen = new THREE.PlaneGeometry(PANEL_WIDTH, PANEL_HEIGHT);
    if (this.glass) {
      this.combiner = add(this.root, new THREE.PlaneGeometry(0.59, 0.38), this.glass);
      this.combiner.position.set(0, 0.059, -0.95);
      this.combiner.renderOrder = 100;
    }
    const stick = helicopterLever(false, low);
    const lever = helicopterLever(true, low);
    for (const x of hawk ? [-HAWK_OFFSET, HAWK_OFFSET] : [0]) {
      const panel = add(this.root, screen, this.panel);
      panel.position.set(x, PANEL_Y, PANEL_Z);
      panel.rotation.x = PANEL_TILT;
      add(this.cyclic, stick).position.x = x;
      add(this.collective, lever).position.x = x;
    }
  }

  prepareLook(input: InputSampler, pose: AircraftPose, busy: boolean): void {
    input.setCockpit(busy ? 0 : pose.id, this.reduced.matches, 0.62);
    // Carry the gaze with the nose on acceleration and braking. Use only the change since
    // the preceding draw, leaving manual aim, free look and the steering heading intact.
    if (this.root.visible && !this.reduced.matches) {
      input.pitch = clampPitch(input.pitch - (pose.pitch + this.root.rotation.x) * Math.cos(input.yaw - pose.yaw));
    }
  }

  place(camera: THREE.Camera, pose: AircraftPose, seat: number): void {
    this.root.visible = true;
    this.root.rotation.set(-pose.pitch, pose.yaw, -pose.roll, 'YXZ');
    this.root.position.copy(camera.position);
    if (this.combiner) {
      this.combiner.position.x = seat ? -HAWK_OFFSET : HAWK_OFFSET;
      this.root.translateX(-this.combiner.position.x);
    }
    if (!this.reduced.matches) bankCamera(camera, pose);
    this.cyclic.rotation.set(-pose.pitch * 0.42, 0, -pose.roll * 0.43);
    this.collective.rotation.x = 0.12 + Math.max(-0.12, Math.min(0.28, (pose.vy ?? 0) * 0.025));
  }

  update(pose: AircraftPose, altitude: number, speed: number, sun: THREE.Vector3, night: number, dt: number): void {
    this.sun.value.copy(sun);
    this.daylight.value = 1 - night;
    this.display.update(pose, altitude, speed, night, dt);
  }

  dispose(): void {
    this.root.removeFromParent();
    const geometries = new Set<THREE.BufferGeometry>();
    this.root.traverse(o => { if (o instanceof THREE.Mesh) geometries.add(o.geometry); });
    for (const geometry of geometries) geometry.dispose();
    this.paint.dispose();
    this.panel.dispose();
    this.grain.dispose();
    this.glass?.dispose();
    this.display.glass?.texture.dispose();
    this.display.panel.texture.dispose();
  }
}

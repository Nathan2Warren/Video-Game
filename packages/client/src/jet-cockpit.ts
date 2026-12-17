import * as THREE from 'three/webgpu';
import { attribute, cameraProjectionMatrix, dot, float, length, mix, normalView, normalWorld, positionLocal, positionView, positionViewDirection, positionWorld, screenUV, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { aircraftGun, hoverSet, type VehicleState } from '@game/shared';
import { type AircraftPose, AircraftView } from './aircraft-view';
import type { InputSampler } from './input';
import type { MapUi } from './map-ui';
import type { FlightView } from './hud';
import { screenOnly, SCREEN_ONLY_LAYER } from './screen-only';
import { SHADOW_ONLY_LAYER } from './shadow-casters';
import { CockpitDisplay } from './jet-cockpit-display';
import { cabinGeometry, gripGeometry, PANEL_HEIGHT, PANEL_TILT, PANEL_WIDTH, PANEL_Y, PANEL_Z } from './jet-cockpit-model';
import { JetControls, SLEEVE_END } from './jet-cockpit-pose';

/** All close geometry lives in the pilot's moving frame. Render on the main camera only. */
export class JetCockpit {
  readonly root = new THREE.Group();
  readonly controls = new JetControls();
  private readonly display: CockpitDisplay;
  private readonly paint = new THREE.MeshBasicNodeMaterial();
  private readonly left = new THREE.MeshBasicNodeMaterial();
  private readonly right = new THREE.MeshBasicNodeMaterial();
  private readonly shell = new THREE.MeshBasicNodeMaterial();
  private readonly ghosted = new Map<THREE.Mesh, THREE.Material>();
  private readonly glass = new THREE.MeshBasicNodeMaterial();
  private readonly sun = uniform(new THREE.Vector3());
  private readonly daylight = uniform(1);
  private readonly reveal = uniform(0);
  private readonly muzzle = uniform(new THREE.Vector3());
  private readonly flash = uniform(0);
  private readonly eye = new THREE.Vector3();
  private readonly head = new THREE.Euler();
  private readonly inverse = new THREE.Quaternion();
  private readonly masked = new Map<THREE.Object3D, number>();
  private readonly reduced = matchMedia('(prefers-reduced-motion: reduce)');
  private id = 0;

  constructor(private readonly input: InputSampler, map: MapUi, touch: boolean, low: boolean) {
    this.display = new CockpitDisplay(map, touch, input, low);
    this.root.name = 'pilot-cockpit';
    this.root.add(this.controls.stick, this.controls.throttle);
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material = this.paint) => {
      const mesh = new THREE.Mesh(geometry, material);
      screenOnly(mesh);
      mesh.renderOrder = 50;
      parent.add(mesh);
      return mesh;
    };
    // A single sun-facing highlight and cool instrument bounce. No lights or reflection passes.
    const tint = attribute('color', 'vec3');
    const up = normalWorld.y.mul(0.5).add(0.5);
    const light = dot(normalWorld, this.sun).max(0).mul(0.94).add(up.mul(0.35)).add(0.33);
    const day = tint.mul(light);
    const night = tint.mul(vec3(0.19, 0.32, 0.47)).mul(up.add(0.55));
    const rim = float(1).sub(dot(normalView, positionViewDirection).abs()).pow(3);
    const sheen = vec3(0.026, 0.041, 0.05).mul(rim).mul(up.add(0.2));
    // The gun is just behind the pilot on the left. Its light catches the coaming and gloves,
    // leaving the view out of the canopy and the instruments alone.
    const toGun = this.muzzle.sub(positionWorld);
    const reflected = dot(normalWorld, toGun.normalize()).max(0).mul(this.flash).div(dot(toGun, toGun).add(0.4));
    const firelight = tint.add(0.012).mul(vec3(1, 0.32, 0.055)).mul(reflected);
    this.paint.colorNode = mix(night, day, this.daylight).add(sheen).add(tint.mul(smoothstep(0.6, 0.9, tint.r))).add(firelight);
    // A feathered opening across the pilot's lap or the wing, with the frame still visible at the edges.
    const radius = length(screenUV.sub(0.5).mul(vec2(1.55, 1.25)));
    const mask = float(1).sub(this.reveal.mul(float(1).sub(smoothstep(0.39, 0.81, radius))).mul(0.89));
    // Give the original wing its own faint outline when the pilot is looking out to the side.
    // Fade the crude exterior cockpit block completely at the eye, leaving the close-up dash in charge.
    this.shell.colorNode = vec3(0.11, 0.18, 0.2).mul(up.add(0.32)).add(sheen);
    this.shell.transparent = true;
    this.shell.opacityNode = mask.mul(smoothstep(1, 2.2, length(positionView)));
    this.shell.depthWrite = false;
    const stretch = positionLocal.z.sub(0.16).div(SLEEVE_END.z - 0.16).clamp();
    this.left.colorNode = this.right.colorNode = this.paint.colorNode;
    this.left.positionNode = positionLocal.add(uniform(this.controls.leftBend).mul(stretch));
    this.right.positionNode = positionLocal.add(uniform(this.controls.rightBend).mul(stretch));
    for (const m of [this.paint, this.left, this.right, this.glass]) {
      // Reserve the near depth range for the cockpit. Keep the original projections and world
      // transforms for seating, but don't let the exterior model's coarse instrument block poke through.
      m.vertexNode = cameraProjectionMatrix.mul(vec4(positionView.mul(0.48), 1));
      m.toneMapped = false;
      m.fog = false;
      m.transparent = true;
      m.opacityNode = mask;
    }
    this.glass.map = this.display.screen;
    add(this.root, cabinGeometry(low));
    add(this.controls.stick, gripGeometry(true, low), this.right);
    add(this.controls.throttle, gripGeometry(false, low), this.left);
    const panel = add(this.root, new THREE.PlaneGeometry(PANEL_WIDTH, PANEL_HEIGHT), this.glass);
    panel.position.set(0, PANEL_Y, PANEL_Z);
    panel.rotation.x = PANEL_TILT;
    panel.renderOrder = 51;
  }

  /** The local trigger also drives the cannon sound. Let the light decay between shots. */
  cannonShot(): void {
    if (this.id) this.flash.value = 2.8;
  }

  place(camera: THREE.PerspectiveCamera, pose: AircraftPose, v: VehicleState, chaseHeading: number | null, dt: number, busy: boolean): void {
    if (this.id !== v.id) this.hide();
    this.id = v.id;
    this.root.visible = true;
    this.root.position.copy(camera.position);
    this.root.rotation.set(-pose.pitch, pose.yaw, -pose.roll, 'YXZ');
    const input = this.input;
    input.setCockpit(busy ? 0 : hoverSet(v) ? -v.id : v.id, this.reduced.matches);
    if (!this.reduced.matches) {
      if (chaseHeading !== null) {
        // Retain the heading the pilot chose, without applying the chase camera's attitude lag to the seat.
        this.head.set(input.cockpitPitch - 0.08, input.viewYaw - chaseHeading, 0, 'YXZ');
        camera.quaternion.setFromEuler(this.head).premultiply(this.root.quaternion);
      } else camera.rotateZ(-pose.roll);
    }
    AircraftView.modelPoint(pose, 0, 0, 0, this.eye);
    this.eye.subVectors(camera.position, this.eye).applyQuaternion(this.inverse.copy(this.root.quaternion).invert());
    this.controls.update(v, this.eye, dt);
    this.reveal.value = input.visorBlend;
  }

  update(camera: THREE.PerspectiveCamera, pose: AircraftPose, v: VehicleState, flight: FlightView, sun: THREE.Vector3, night: number, dt: number, busy: boolean): void {
    this.sun.value.copy(sun);
    this.daylight.value = 1 - night;
    const mount = aircraftGun(pose)!.muzzle;
    AircraftView.modelPoint(pose, mount.right, mount.up, -mount.forward, this.muzzle.value);
    this.display.update(camera, pose, v, flight, this.reveal.value, dt, busy);
    this.flash.value *= Math.exp(-dt * 18);
  }

  hide(): void {
    if (!this.id) return;
    this.id = 0;
    this.flash.value = 0;
    this.root.visible = false;
    this.input.setCockpit(0, false);
    this.controls.reset();
    this.display.hide();
  }

  /** Keep shadows and reflection layers intact. The close-up body replaces only our own main-view avatar. */
  maskLocal(body: THREE.Object3D | undefined, plane: THREE.Object3D | null): void {
    const mask = (o: THREE.Object3D) => {
      if (!(o as THREE.Mesh).isMesh && !(o as THREE.Sprite).isSprite) return;
      const layers = o.layers;
      this.masked.set(o, layers.mask);
      if (layers.isEnabled(0)) layers.enable(SHADOW_ONLY_LAYER);
      layers.disable(0);
      layers.disable(SCREEN_ONLY_LAYER);
    };
    body?.traverse(mask);
    if (this.reveal.value > 0) plane?.traverse(o => {
      if (o instanceof THREE.Mesh && o.layers.isEnabled(0) && !Array.isArray(o.material) && !o.material.transparent) {
        this.ghosted.set(o, o.material);
        o.material = this.shell;
      } else mask(o);
    });
  }

  restore(): void {
    for (const [mesh, mask] of this.masked) mesh.layers.mask = mask;
    this.masked.clear();
    for (const [mesh, original] of this.ghosted) mesh.material = original;
    this.ghosted.clear();
  }

  dispose(): void {
    this.hide();
    this.root.removeFromParent();
    this.root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.paint.dispose();
    this.glass.dispose();
    this.shell.dispose();
    this.right.dispose();
    this.left.dispose();
    this.display.dispose();
  }
}

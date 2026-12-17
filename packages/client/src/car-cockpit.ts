import * as THREE from 'three/webgpu';
import { attribute, dot, float, mix, normalView, normalWorld, positionLocal, positionViewDirection, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { carClassIndex, fuelOf, isArmoredTruckId, type VehicleSnapshot, type VehicleState } from '@game/shared';
import { engineVoiceFor, topSpeedFor } from './audio/car-voices';
import type { GameAudio } from './audio/game-audio';
import type { CarFleet, CarPose } from './car-fleet';
import { POLICE_STYLE, STYLES, type CarStyle } from './car-styles';
import { screenOnly } from './screen-only';
import type { SpeedUnit } from './speedometer';
import { HELM_TURN, SeatKind } from './vehicle-seat';
import { Instruments, type Panel, CarDisplay } from './car-display';
import { SteeringGrip } from './car-grip';
import { supercarModel } from './supercar-model';
import { roadCarModel } from './road-car-model';

// Keep the trim and instruments of the actual car, even on tiers using a simpler exterior.
export function cockpitStyle(car: CarPose): CarStyle {
  return car.police ? POLICE_STYLE : STYLES[carClassIndex(car.id)]!;
}

export function cockpitCar(id: number, cars: readonly CarPose[]): CarPose | undefined {
  return cars.find(c => c.id === id && !c.wrecked && !c.crushed && !isArmoredTruckId(c.id));
}

export function wheelTurn(steer: number): number {
  return -THREE.MathUtils.clamp(steer, -1, 1) * HELM_TURN[SeatKind.Wheel];
}

// Fine grain in model space, mipmapped so the trim stays quiet as the player looks around.
function leatherGrain(): THREE.DataTexture {
  const data = new Uint8Array(128 * 128);
  let seed = 447;
  for (let i = 0; i < data.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    data[i] = seed >>> 24;
  }
  const grain = new THREE.DataTexture(data, 128, 128, THREE.RedFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = true;
  grain.needsUpdate = true;
  return grain;
}

interface CabinFrame {
  driver: boolean;
  throttle: number;
  audio: Pick<GameAudio, 'stationName' | 'songTitle' | 'carEngine'>;
  unit: SpeedUnit;
  sun: THREE.Vector3;
  night: number;
  dt: number;
}

/** Only one cabin, carried by the local occupant's rendered car. No traffic instances. */
export class CarCockpit {
  readonly root = new THREE.Group();
  readonly wheel = new THREE.Group();
  readonly grip = new SteeringGrip(this.wheel);
  private readonly paint = new THREE.MeshBasicNodeMaterial();
  private readonly glass = new THREE.MeshBasicNodeMaterial();
  private readonly grain = leatherGrain();
  private readonly sun = uniform(new THREE.Vector3());
  private readonly daylight = uniform(1);
  private readonly display: CarDisplay;
  private readonly tilt: number;
  private instruments?: Instruments;
  private id = 0;
  panel?: Panel;

  constructor(readonly style: CarStyle, readonly shell: CarStyle) {
    const model = style.id === 'cheetah' ? supercarModel() : roadCarModel(style, shell);
    this.tilt = model.tilt;
    this.display = new CarDisplay(style.id);
    this.root.name = style.id + '-cockpit';
    this.root.matrixAutoUpdate = false;
    const trim = attribute('color', 'vec3');
    const up = normalWorld.y.mul(0.5).add(0.5);
    const light = dot(normalWorld, this.sun).max(0).mul(0.82).add(up.mul(0.44)).add(0.41);
    const edge = float(1).sub(dot(normalView, positionViewDirection).abs()).pow(3);
    const tint = mix(vec3(0.21, 0.32, 0.5), vec3(1), this.daylight);
    const metal = smoothstep(0.06, 0.28, trim.b);
    const glint = dot(normalView, vec3(-0.38, 0.52, 0.76)).max(0).pow(12);
    const uv = positionLocal.xy.add(positionLocal.z.mul(vec2(0.41, 0.93))).mul(6);
    const rough = texture(this.grain, uv).r.sub(0.5);
    const sheen = glint.mul(metal.mul(0.41).add(0.019)).add(edge.mul(0.053));
    this.paint.colorNode = tint.mul(trim.mul(light).add(sheen).mul(rough.mul(0.34).add(1))).add(trim.mul(smoothstep(0.46, 0.98, trim.r)).mul(0.65));
    this.glass.map = this.display.texture;
    for (const material of [this.paint, this.glass]) {
      material.toneMapped = false;
      material.fog = false;
    }
    const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material = this.paint) => {
      const mesh = new THREE.Mesh(geometry, material);
      screenOnly(mesh);
      parent.add(mesh);
    };
    add(this.root, model.dash);
    add(this.root, model.screens, this.glass);
    this.root.add(this.wheel);
    this.wheel.position.copy(model.hub);
    add(this.wheel, model.wheel);
  }

  update(fleet: CarFleet, car: CarPose, v: VehicleState | VehicleSnapshot, frame: CabinFrame): void {
    const { driver, throttle, audio, unit, sun, night, dt } = frame;
    fleet.bodyMatrix(car, this.root.matrix);
    this.root.matrixWorldNeedsUpdate = true;
    this.root.visible = true;
    this.sun.value.copy(sun);
    this.daylight.value = 1 - night;
    this.wheel.rotation.set(this.tilt, 0, wheelTurn(v.steer));
    if (this.id !== car.id || !this.instruments) {
      this.id = car.id;
      this.instruments = new Instruments(topSpeedFor(v), engineVoiceFor(v));
    }
    this.panel = this.instruments.read(v.speed, throttle, fuelOf(v), unit, driver ? audio.stationName : '', driver ? audio.songTitle : '', dt, audio.carEngine(car.id));
    this.display.update(this.panel, dt, !!v.siren);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse(o => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    this.paint.dispose();
    this.glass.dispose();
    this.grain.dispose();
    this.display.texture.dispose();
  }
}

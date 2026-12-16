import * as THREE from 'three/webgpu';
import { Buttons, flyInput, hoverSet, knots, power, VehicleModel, type InputCommand, type VehicleState } from '@game/shared';
import { pilotSeat } from './vehicle-seat';

/** Pilot-eye space, in metres. Both the grip and the wrist are children of each moving control. */
export const STICK_PIVOT = new THREE.Vector3(0.319, -0.442, -0.568);
export const STICK_GRIP = new THREE.Vector3(0, 0.205, 0);
export const THROTTLE_GRIP = new THREE.Vector3(0, 0, 0);
export const WRIST = new THREE.Vector3(0, -0.027, 0.083);
// The wrist follows the grip exactly. The fabric stretches toward an elbow fixed beside the seat.
export const SLEEVE_END = new THREE.Vector3(0, -0.19, 0.493);
export const ELBOW = new THREE.Vector3(0.305, -0.415, -0.075);
const FLY_KEYS = { rise: Buttons.Rise, dive: Buttons.Dive, nozzle: Buttons.Switch, gear: Buttons.Reload };
const unit = (v: number) => Math.max(-1, Math.min(1, v));

export function flightNumbers(speed: number, altitude: number, vy: number) {
  return { kt: Math.round(knots(speed)), ft: Math.round(Math.max(0, altitude) / 0.3048), fpm: Math.round(vy * 60 / 0.3048) };
}

export function jetHeading(yaw: number, pitch: number, previous: number | null): number | null {
  if (Math.abs(Math.cos(pitch)) < 0.001) return previous;
  return ((Math.round(-yaw * 180 / Math.PI) % 360) + 360) % 360;
}

export class JetControls {
  readonly stick = new THREE.Object3D();
  readonly throttle = new THREE.Object3D();
  readonly seat = { ...pilotSeat(VehicleModel.F35B)!, hands: { left: new THREE.Vector3(), right: new THREE.Vector3() } };
  readonly rightBend = new THREE.Vector3();
  readonly leftBend = new THREE.Vector3();
  private readonly inverse = new THREE.Matrix4();
  private id = 0;
  side = 0;
  pull = 0;
  thrust = 0;

  /** Retain the command actually sent, including keyboard and touch lift, until the next simulation tick. */
  sample(v: VehicleState, cmd: InputCommand): void {
    const input = flyInput(cmd, FLY_KEYS);
    this.id = v.id;
    this.side = input.side;
    this.pull = hoverSet(v) ? -input.forward : unit((input.stick ?? 0) + input.lift);
  }

  update(v: VehicleState, eyeInModel: THREE.Vector3, dt: number): void {
    const fresh = this.id !== v.id;
    if (fresh) this.pull = this.side = 0;
    this.thrust = power(v);
    const follow = fresh ? 1 : 1 - Math.exp(-dt * 28);
    const stick = this.stick;
    stick.position.copy(STICK_PIVOT);
    stick.rotation.x += (this.pull * 0.28 - stick.rotation.x) * follow;
    stick.rotation.z += (-this.side * 0.25 - stick.rotation.z) * follow;
    this.throttle.position.set(-0.326, -0.242 - 0.012 * Math.cos(this.thrust * Math.PI), -0.495 - this.thrust * 0.137);
    this.throttle.rotation.x = 0.12 - this.thrust * 0.27;
    stick.updateMatrix();
    this.throttle.updateMatrix();
    this.rightBend.copy(ELBOW).applyMatrix4(this.inverse.copy(stick.matrix).invert()).sub(STICK_GRIP).sub(SLEEVE_END);
    this.leftBend.set(-ELBOW.x, ELBOW.y, ELBOW.z).applyMatrix4(this.inverse.copy(this.throttle.matrix).invert()).sub(THROTTLE_GRIP).sub(SLEEVE_END);
    // The seated rig reaches the wrist, while the close-up flight gloves close around the grips.
    this.seat.hands.right.copy(STICK_GRIP).add(WRIST).applyMatrix4(stick.matrix).add(eyeInModel);
    this.seat.hands.left.copy(THROTTLE_GRIP).add(WRIST).applyMatrix4(this.throttle.matrix).add(eyeInModel);
  }

  reset(): void {
    this.id = this.pull = this.side = 0;
    this.stick.rotation.set(0, 0, 0);
  }
}

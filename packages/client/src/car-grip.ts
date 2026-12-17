import * as THREE from 'three/webgpu';
import { riderRig } from './ride-pose';
import { RIM_RADIUS } from './car-fittings';
import type { Seat } from './vehicle-seat';

// In the wheel's own frame, the wrist sits above the leather and a palm's
// length toward the driver. On the Bip01 rig +X points to the knuckles and +Y curls in.
function grip(side: -1 | 1) {
  const angle = 0.26 * side;
  const radius = RIM_RADIUS - 0.006;
  return {
    wrist: new THREE.Vector3(side * radius * Math.cos(angle), side * radius * Math.sin(angle), 0.08),
    rotation: new THREE.Quaternion().setFromEuler(new THREE.Euler(-side * Math.PI / 2, Math.PI / 2 - side * 0.48, angle, 'ZYX')),
  };
}
const left = grip(-1);
const right = grip(1);

interface Joint {
  bone: THREE.Object3D;
  saved: THREE.Quaternion;
  pose: THREE.Quaternion;
}

const fingers = new WeakMap<THREE.Object3D, Joint[]>();

function curled(hand: THREE.Object3D, side: 'L' | 'R'): Joint[] {
  const known = fingers.get(hand);
  if (known) return known;
  const joints: Joint[] = [{ bone: hand, pose: side === 'L' ? left.rotation : right.rotation, saved: new THREE.Quaternion() }];
  for (let i = 1; i <= 4; i++) {
    for (const [suffix, bend] of [['', 1.14], ['1', 1.1], ['2', 0.92]] as const) {
      const bone = hand.getObjectByName(`Bip01_${side}_Finger${i}${suffix}`);
      if (!bone) continue;
      const pose = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, bend));
      joints.push({ bone, pose, saved: new THREE.Quaternion() });
    }
  }
  fingers.set(hand, joints);
  return joints;
}

/** Position the seated player's own wrists with the arm IK. Curl only for the close-up draw. */
export class SteeringGrip {
  private readonly wrists = { left: new THREE.Vector3(), right: new THREE.Vector3() };
  private readonly wheelWorld = new THREE.Quaternion();
  private readonly posed: Joint[] = [];
  constructor(private readonly wheel: THREE.Object3D) {}

  fit(seat: Seat): void {
    this.wrists.left.copy(left.wrist).applyQuaternion(this.wheel.quaternion).add(this.wheel.position);
    this.wrists.right.copy(right.wrist).applyQuaternion(this.wheel.quaternion).add(this.wheel.position);
    seat.hands = this.wrists;
    // Let the outer shoulder follow the high hand without pulling the neck across the view.
    const reach = seat.hip.z - this.wheel.position.z;
    seat.lean = (reach > 0.38 ? 0.07 : 0.035) * Math.abs(this.wheel.rotation.z);
  }

  hold(avatar: THREE.Object3D): void {
    const rig = riderRig(avatar);
    if (!rig) return;
    this.wheel.getWorldQuaternion(this.wheelWorld);
    for (const side of ['L', 'R'] as const) {
      const hand = rig.arms[side]?.[2];
      if (!hand?.parent) continue;
      for (const joint of curled(hand, side)) {
        joint.saved.copy(joint.bone.quaternion);
        if (joint.bone === hand) {
          hand.parent.getWorldQuaternion(hand.quaternion).invert().multiply(this.wheelWorld).multiply(joint.pose);
        } else joint.bone.quaternion.copy(joint.pose);
        this.posed.push(joint);
      }
    }
  }

  restore(): void {
    for (const { bone, saved } of this.posed) bone.quaternion.copy(saved);
    this.posed.length = 0;
  }
}

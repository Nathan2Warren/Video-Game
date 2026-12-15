import * as THREE from 'three/webgpu';
import { STOMP_DOG_DISTANCE } from '@game/shared';
import { aimBone, turnBone } from './seated-pose';
import { solveElbow } from './weapons';
import { bootGoal, gripWeight, poseWeight, stompBody } from './stomp-view';

/**
 * The head-stomp's body, laid over whatever the clips do: both hands down on the dog's scruff, the trunk folded over
 * it, then the right boot up over its head and down on it (stomp-view.ts has the timing). Like the burning pose
 * (burn-pose.ts) it is applied after the mixer each frame and taken off before the next update, so nothing stacks, and
 * eased in and out by a weight so the body comes out of its clip and back into it.
 */

type Chain = [THREE.Object3D, THREE.Object3D, THREE.Object3D];
interface Rig {
  pelvis: THREE.Object3D | null;
  basePosition: THREE.Vector3;
  spine: THREE.Object3D;
  spine1: THREE.Object3D | null;
  head: THREE.Object3D | null;
  arms: { L: Chain | null; R: Chain | null };
  legs: { L: Chain | null; R: Chain | null };
  /** The bones the pose moves, parents first, with the rotation each had before it. */
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  if (rigs.has(avatar)) return rigs.get(avatar)!;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const chain = (a: string, b: string, c: string): Chain | null => {
    const x = get(a);
    const y = get(b);
    const z = get(c);
    return x && y && z ? [x, y, z] : null;
  };
  const spine = get('Bip01_Spine');
  // Not loaded yet (or a dev capsule): ask again next frame.
  if (!spine) return null;
  const rig: Rig = {
    pelvis: get('Bip01_Pelvis'),
    basePosition: new THREE.Vector3(),
    spine,
    spine1: get('Bip01_Spine1'),
    head: get('Bip01_Head'),
    arms: { L: chain('Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand'), R: chain('Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand') },
    legs: { L: chain('Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot'), R: chain('Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot') },
    bones: [],
    base: [],
    posed: false,
  };
  const all = [rig.pelvis, rig.spine, rig.spine1, rig.head, ...(rig.arms.L ?? []).slice(0, 2), ...(rig.arms.R ?? []).slice(0, 2), ...(rig.legs.L ?? []), ...(rig.legs.R ?? [])];
  for (const b of all) {
    if (!b) continue;
    rig.bones.push(b);
    rig.base.push(new THREE.Quaternion());
  }
  rigs.set(avatar, rig);
  return rig;
}

const v = {
  fwd: new THREE.Vector3(),
  right: new THREE.Vector3(),
  up: new THREE.Vector3(0, 1, 0),
  a: new THREE.Vector3(),
  b: new THREE.Vector3(),
  c: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  pole: new THREE.Vector3(),
  child: new THREE.Vector3(),
  ground: new THREE.Vector3(),
  support: new THREE.Vector3(),
  leftFoot: new THREE.Quaternion(),
  rightFoot: new THREE.Quaternion(),
  parent: new THREE.Quaternion(),
  pitch: new THREE.Quaternion(),
};

function savePose(rig: Rig): void {
  if (rig.pelvis) rig.basePosition.copy(rig.pelvis.position);
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
}

/** Restores the bones after either two-handed pose. Call before the mixer update each frame. */
export function unposeStomp(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  if (rig.pelvis) rig.pelvis.position.copy(rig.basePosition);
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  rig.posed = false;
}

/** The body went limp (a ragdoll owns the bones now): nothing to put back. */
export function dropStompPose(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (rig) rig.posed = false;
}

/** Solve from the new hip while keeping the sole's orientation independent of the calf. */
function placeLeg(leg: Chain, sole: THREE.Quaternion, side: number): void {
  const [thigh, calf, foot] = leg;
  const hip = thigh.getWorldPosition(v.a);
  const knee = calf.getWorldPosition(v.b);
  const upper = hip.distanceTo(knee);
  const lower = knee.distanceTo(foot.getWorldPosition(v.c));
  v.pole.copy(v.fwd).addScaledVector(v.up, 0.35).addScaledVector(v.right, 0.22 * side);
  const { elbow, reach } = solveElbow(hip, v.goal, upper, lower, v.pole);
  aimBone(thigh, knee, elbow);
  aimBone(calf, foot.getWorldPosition(v.child), reach);
  foot.quaternion.copy(foot.parent!.getWorldQuaternion(v.parent).invert()).multiply(sole);
}

/** Apply after the mixer. The avatar root stays on its network mark throughout the step. */
export function poseStomp(avatar: THREE.Object3D, yaw: number, t: number): void {
  const rig = rigOf(avatar);
  const weight = poseWeight(t);
  if (!rig || weight <= 0.001) return;
  savePose(rig);
  avatar.updateMatrixWorld(true);
  avatar.getWorldPosition(v.ground);
  v.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  v.right.set(-v.fwd.z, 0, v.fwd.x);
  // Rocketbox parents both legs under the spine. Save the standing foot before moving the trunk.
  const { L, R } = rig.legs;
  if (L) {
    L[2].getWorldPosition(v.support);
    L[2].getWorldQuaternion(v.leftFoot);
  }
  if (R) R[2].getWorldQuaternion(v.rightFoot);
  const body = stompBody(t);
  if (rig.pelvis?.parent) {
    const hip = rig.pelvis.getWorldPosition(v.a);
    hip.addScaledVector(v.right, body.right).addScaledVector(v.fwd, body.forward);
    hip.y -= body.drop;
    rig.pelvis.position.copy(rig.pelvis.parent.worldToLocal(hip));
  }
  turnBone(rig.pelvis ?? rig.spine, v.right, -body.lean * 0.64);
  const chest = rig.spine1 ?? rig.spine;
  turnBone(chest, v.right, -body.lean * 0.36);
  turnBone(chest, v.up, -body.twist);
  if (rig.head) {
    turnBone(rig.head, v.up, body.twist);
    turnBone(rig.head, v.right, 0.35 * body.lean - 0.37);
  }
  if (L) {
    v.goal.copy(v.support);
    placeLeg(L, v.leftFoot, -1);
  }
  if (R) {
    const boot = bootGoal(t);
    v.goal.copy(v.ground).addScaledVector(v.fwd, boot.fwd).addScaledVector(v.up, boot.up).addScaledVector(v.right, boot.right);
    v.rightFoot.premultiply(v.pitch.setFromAxisAngle(v.right, boot.pitch));
    placeLeg(R, v.rightFoot, 1);
  }
  // Meet the neck of the pinned clip, then split the arms for balance instead of dropping back into idle mid-lift.
  const grip = gripWeight(t);
  for (const side of ['L', 'R'] as const) {
    const arm = rig.arms[side];
    if (!arm) continue;
    const sign = side === 'L' ? -1 : 1;
    const swing = sign * body.swing;
    v.goal.copy(v.ground)
      .addScaledVector(v.fwd, 0.18 - 0.37 * swing + body.forward)
      .addScaledVector(v.right, sign * (0.32 + 0.13 * Math.abs(swing)) + body.right)
      .addScaledVector(v.up, 0.97 - body.drop - 0.18 * swing);
    v.a.copy(v.ground).addScaledVector(v.fwd, STOMP_DOG_DISTANCE - 0.48).addScaledVector(v.up, 0.4).addScaledVector(v.right, sign * 0.11);
    v.goal.lerp(v.a, grip);
    placeArm(arm, sign);
  }
  if (rig.pelvis) rig.pelvis.position.lerp(rig.basePosition, 1 - weight);
  rig.bones.forEach((b, i) => b.quaternion.slerp(rig.base[i]!, 1 - weight));
  avatar.updateMatrixWorld(true);
}

function placeArm(arm: Chain, sign: number): void {
  const [upper, fore, hand] = arm;
  const shoulder = upper.getWorldPosition(v.a);
  const elbow0 = fore.getWorldPosition(v.b);
  const upperLen = shoulder.distanceTo(elbow0);
  const lowerLen = elbow0.distanceTo(hand.getWorldPosition(v.c));
  const d = v.goal.distanceTo(shoulder);
  const max = (upperLen + lowerLen) * 0.98;
  if (d > max) v.goal.sub(shoulder).multiplyScalar(max / d).add(shoulder);
  v.pole.copy(v.up).multiplyScalar(-0.3).addScaledVector(v.right, sign * 0.9).addScaledVector(v.fwd, -0.3);
  const { elbow } = solveElbow(shoulder, v.goal, upperLen, lowerLen, v.pole);
  aimBone(upper, elbow0, elbow);
  aimBone(fore, hand.getWorldPosition(v.child), v.goal);
}

/** Reach down from the crouch clip. Aim at the simulated body even as it swings around a corner. */
export function poseRescue(avatar: THREE.Object3D, patient: THREE.Vector3, drag: boolean): void {
  const rig = rigOf(avatar);
  if (!rig || rig.posed) return;
  savePose(rig);
  avatar.updateMatrixWorld(true);
  const yaw = avatar.rotation.y;
  v.fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  v.right.set(-v.fwd.z, 0, v.fwd.x);
  const fold = drag ? 0.3 : 0.49;
  turnBone(rig.spine, v.right, -fold * 0.6);
  if (rig.spine1) turnBone(rig.spine1, v.right, -fold * 0.4);
  v.ground.copy(patient).addScaledVector(v.up, drag ? 0.05 : 0.14);
  for (const side of ['L', 'R'] as const) {
    const arm = rig.arms[side];
    if (!arm) continue;
    const sign = side === 'L' ? -1 : 1;
    v.goal.copy(v.ground).addScaledVector(v.right, sign * (drag ? 0.2 : 0.09));
    placeArm(arm, sign);
  }
  avatar.updateMatrixWorld(true);
}

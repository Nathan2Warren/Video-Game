import * as THREE from 'three/webgpu';
import { CHEETAH, JACK_EJECT, JACK_SPOTS, jackBeats, span } from '@game/shared';
import { aimBone, leanSpine, turnBone, type DriverFit } from './seated-pose';
import { reach, riderRig } from './ride-pose';

/**
 * The carjack drawn from its progress (shared carjack.ts): where the thief stands and turns, and how the driver is
 * hauled out of their seat. Everything here is a pure function of the progress and the car's seat, so every client
 * draws the same moment from the same snapshot, and the local thief draws it from their own prediction.
 */

const smooth = (t: number): number => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** The shorter way round from angle `a` to `b`, `t` of the way. */
export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Facing the car's side (its +x), in the car's frame (yaw 0 faces its nose, -z). */
const FACE_CAR = -Math.PI / 2;
/** Facing the open doorway from where the thief hauls. */
const FACE_DOORWAY = Math.atan2(-(JACK_SPOTS.doorway.x - JACK_SPOTS.haul.x), -(JACK_SPOTS.doorway.z - JACK_SPOTS.haul.z));
/** The twist the throw puts into the thief: round toward where the driver goes. */
const FACE_THROW = 0.55;
/** How far into the way in (`enter`) the thief's weight goes onto the seat: from there the seated pose takes over. */
export const SIT_AT = 0.2;
/** Facing at the sill as the hip goes over it: part of the way from side-on to forward. */
const SIT_YAW = -0.7;

export interface ThiefPose {
  /** Feet, in the car's frame (x right, z back), and facing (0 to the car's nose). */
  x: number;
  z: number;
  yaw: number;
  /** The door pull clip's progress (Locomotion.doorPull), or null once they've let go. */
  pull: number | null;
  /** Dropping onto the seat: null until their weight goes onto it, then 0..1 from standing at the sill to sitting at the wheel. */
  sit: number | null;
}

/** Where the thief is at progress `u` through the pull, for a car whose driver's seat is `fit`. */
export function thiefPose(u: number, fit: DriverFit): ThiefPose {
  const b = jackBeats(u);
  const S = JACK_SPOTS;
  let x: number = S.haul.x;
  let z: number = S.haul.z;
  let yaw = FACE_CAR;
  if (u < 0.07) {
    // A lunge to the handle.
    const t = smooth(span(u, 0, 0.07));
    x = lerp(S.haul.x, S.handle.x, t);
    z = lerp(S.haul.z, S.handle.z, t);
  } else if (u < 0.2) {
    // Backing off with the handle as the door swings out, turning to the opening.
    const t = smooth(span(u, 0.07, 0.2));
    x = lerp(S.handle.x, S.haul.x, t);
    z = lerp(S.handle.z, S.haul.z, t);
    yaw = lerpAngle(FACE_CAR, FACE_DOORWAY, t);
  } else if (u < 0.55) {
    // Step in to grab, plant the back foot outside the driver's path, then pivot with the pull.
    const grab = smooth(span(u, 0.2, 0.3));
    const back = smooth(span(u, 0.38, JACK_EJECT));
    const recover = smooth(span(u, JACK_EJECT, 0.55));
    x += 0.31 * grab * (1 - back) - 0.18 * back * (1 - recover);
    z += -0.16 * grab * (1 - back) + 0.24 * back * (1 - recover);
    yaw = lerpAngle(FACE_DOORWAY, FACE_THROW, smooth(span(u, 0.37, JACK_EJECT)) * (1 - recover));
  } else {
    // Into the doorway, square to the car, then ducking in.
    const t = b.step;
    const door = S.doorway;
    x = lerp(S.haul.x, door.x, t);
    z = lerp(S.haul.z, lerp(door.z, fit.hip.z + 0.1, 0.5), t);
    yaw = lerpAngle(FACE_DOORWAY, FACE_CAR, smooth(span(u, 0.55, 0.6)));
    if (b.enter > 0) {
      const e = Math.min(1, b.enter / SIT_AT);
      // Feet to the sill's edge under the hip, turning toward the front as the hip goes over the sill.
      x = lerp(x, -CHEETAH.halfWidth - 0.19, smooth(e));
      z = lerp(z, fit.hip.z + 0.05, smooth(e));
      yaw = lerpAngle(FACE_CAR, SIT_YAW, smooth(e));
    }
  }
  const sit = b.enter >= SIT_AT ? smooth(span(b.enter, SIT_AT, 1)) : null;
  return { x, z, yaw, pull: b.pull, sit };
}

/** A point of a car's frame in the world (flat: the car's yaw only). */
export function carToWorld(car: { x: number; y: number; z: number; yaw: number }, lx: number, lz: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(car.yaw);
  const s = Math.sin(car.yaw);
  // Right is (cos, -sin), back is (sin, cos).
  return out.set(car.x + c * lx + s * lz, car.y, car.z - s * lx + c * lz);
}

/** The hips accelerate out behind the shoulders and dip as the knees give way. */
export function haulPose(u: number, fit: DriverFit, stand: number, out = new THREE.Vector3()) {
  const { haul, flinch } = jackBeats(u);
  const t = span(u, 0.3, JACK_EJECT);
  const o = JACK_SPOTS.out;
  // Keep the head under the roof until the leading shoulder clears it.
  const lift = smooth(span(haul, 0.22, 0.85));
  out.set(
    lerp(fit.hip.x, o.x, haul),
    lerp(fit.hip.y, stand * 0.84, lift) + 0.08 * Math.sin(Math.PI * haul),
    lerp(fit.hip.z, o.z, haul),
  );
  const yaw = -0.14 * flinch * (1 - t) + Math.PI / 2 * smooth(t);
  return { flinch, haul, hip: out, yaw };
}

/**
 * Bake two poses once, on this driver's own skeleton in model space. No wait for optional clips, even
 * on the first carjack. The arms leave the wheel before the hips move. At release the chest leads,
 * the near foot has dropped and the far knee is still coming over the sill.
 */
export class DriverHaul {
  private readonly joints: { bone: THREE.Object3D; seated: THREE.Quaternion; guard: THREE.Quaternion; release: THREE.Quaternion; leg: boolean }[] = [];
  private readonly seatedScale: number;
  private readonly hipAt = new THREE.Vector3();
  private readonly v = new THREE.Vector3();
  private readonly hand = new THREE.Vector3();
  private readonly grip = new THREE.Vector3();

  constructor(readonly body: THREE.Object3D, readonly dead: boolean) {
    this.seatedScale = body.scale.x;
    const rig = riderRig(body);
    if (!rig) return;
    const parent = body.parent;
    body.removeFromParent();
    body.position.set(0, 0, 0);
    body.quaternion.identity();
    body.scale.setScalar(1);
    body.updateMatrixWorld(true);
    const hip = rig.pelvis.getWorldPosition(new THREE.Vector3());
    const pole = new THREE.Vector3();
    const goal = new THREE.Vector3();
    const chest = body.getObjectByName('Bip01_Spine1') ?? body.getObjectByName('Bip01 Spine1');
    const joints = [rig.spine, chest, rig.head, ...(rig.arms.L ?? []), ...(rig.arms.R ?? []), ...(rig.legs.L ?? []), ...(rig.legs.R ?? [])];
    for (const bone of joints) {
      if (!bone) continue;
      const seated = bone.quaternion.clone();
      this.joints.push({ bone, seated, guard: seated.clone(), release: seated.clone(), leg: /Thigh|Calf|Foot/.test(bone.name) });
    }
    // Hands snap back towards the face, elbows tucked. A slumped driver stays limp.
    if (!dead) {
      for (const side of ['L', 'R'] as const) {
        const arm = rig.arms[side];
        const sign = side === 'L' ? -1 : 1;
        if (arm) reach(arm, goal.set(sign * 0.14, side === 'L' ? 0.59 : 0.47, -0.15).add(hip), pole.set(sign, -1, 0.25));
      }
      for (const j of this.joints) j.guard.copy(j.bone.quaternion);
    }
    // Start from the model's bind rotations, not the car's recline or the dead driver's slump.
    for (const [bone, rotation] of body.userData.bindPose as [THREE.Object3D, THREE.Quaternion][]) {
      if (this.joints.some((j) => j.bone === bone)) bone.quaternion.copy(rotation);
    }
    body.updateMatrixWorld(true);
    const across = new THREE.Vector3(1, 0, 0);
    turnBone(rig.spine, across, -0.38);
    if (chest) {
      turnBone(chest, across, -0.31);
      turnBone(chest, new THREE.Vector3(0, 0, 1), 0.2);
    }
    if (rig.head) turnBone(rig.head, across, dead ? -0.35 : 0.25);
    for (const side of ['L', 'R'] as const) {
      const near = side === 'L';
      const sign = near ? -1 : 1;
      const leg = rig.legs[side];
      if (leg) {
        const ankle = goal.set(sign * 0.16, near ? -0.74 : -0.48, near ? 0.1 : 0.36).add(hip);
        reach(leg, ankle, pole.set(sign * 0.22, 0, -1));
        const toe = leg[2].children.find((b) => /Toe0$/.test(b.name));
        if (toe) aimBone(leg[2], toe.getWorldPosition(this.v), ankle.add(pole.set(0, near ? -0.04 : -0.14, -0.13)));
      }
      const arm = rig.arms[side];
      if (arm) {
        const hand = dead ? goal.set(sign * 0.26, -0.18, -0.32)
          : near ? goal.set(-0.49, 0.02, -0.65) : goal.set(0.42, 0.28, -0.78);
        reach(arm, hand.add(hip), pole.set(sign, -0.7, 0.5));
      }
    }
    for (const j of this.joints) j.release.copy(j.bone.quaternion);
    parent?.add(body);
  }

  /** Both hands follow the near shoulder and upper arm as the thief takes a step backwards. */
  grab(avatar: THREE.Object3D, u: number): void {
    const weight = smooth(span(u, 0.18, 0.29)) * (1 - smooth(span(u, 0.47, JACK_EJECT)));
    if (!weight) return;
    const driver = riderRig(this.body);
    const thief = riderRig(avatar);
    if (!thief || !driver?.arms.L) return;
    // Both thighs hang from Spine. Bend above them to keep the feet planted.
    avatar.updateWorldMatrix(true, false);
    const chest = thief.spine.children.find((b) => /Spine1$/.test(b.name));
    const right = this.v.set(1, 0, 0).transformDirection(avatar.matrixWorld);
    if (chest) leanSpine(chest, right, -0.58 * weight * (1 - smooth(span(u, 0.4, 0.48))));
    for (const side of ['L', 'R'] as const) {
      const arm = thief.arms[side];
      if (!arm) continue;
      arm[2].getWorldPosition(this.hand);
      driver.arms.L[side === 'L' ? 1 : 0].getWorldPosition(this.grip);
      this.grip.lerpVectors(this.hand, this.grip, weight);
      reach(arm, this.grip, this.v.set(side === 'L' ? -0.65 : 0.65, -1, 0.15).transformDirection(avatar.matrixWorld));
    }
  }

  apply(u: number, fit: DriverFit, hipLocal: THREE.Vector3): void {
    const pose = haulPose(u, fit, hipLocal.y, this.hipAt);
    const upper = smooth(span(u, 0.25, 0.47));
    const legs = smooth(span(u, 0.34, JACK_EJECT));
    for (const j of this.joints) {
      j.bone.quaternion.copy(j.seated).slerp(j.guard, pose.flinch).slerp(j.release, j.leg ? legs : upper);
    }
    const scale = lerp(this.seatedScale, 1, pose.haul);
    this.body.scale.setScalar(scale);
    this.body.rotation.set(0, pose.yaw, 0);
    this.body.position.copy(pose.hip).sub(this.v.copy(hipLocal).multiplyScalar(scale).applyQuaternion(this.body.quaternion));
    this.body.updateMatrixWorld(true);
  }
}

/** Seconds a called-off carjack's door takes to swing shut again. */
const DOOR_LET_GO = 0.45;
/** Snap a car's drawn carjack to the snapshot's when it's this far out of step (a late join, a lost packet). */
const JACK_RESYNC = 0.08;

/**
 * Each carjack's progress as drawn: run on smoothly at real time between the 30 Hz ticks it arrives in, snapping only
 * when it falls well out of step. A carjack that stops before the thief is in lets its door swing shut.
 */
export class JackClock {
  private jacks = new Map<number, { thief: number; u: number; door: number; live: boolean }>();

  constructor(private seconds: number) {}

  /** `targets`: each car being jacked this frame, by car id, with its thief and their progress (0..1). */
  update(targets: ReadonlyMap<number, { thief: number; u: number }>, dt: number): void {
    for (const [car, t] of targets) {
      const j = this.jacks.get(car);
      if (!j || !j.live || j.thief !== t.thief) {
        this.jacks.set(car, { thief: t.thief, u: t.u, door: jackBeats(t.u).door, live: true });
        continue;
      }
      // Never runs past the next tick's progress by more than a tick, and never backwards.
      const next = Math.min(1, j.u + dt / this.seconds);
      j.u = Math.abs(next - t.u) > JACK_RESYNC ? t.u : Math.max(j.u, Math.min(next, t.u + 1.5 / (this.seconds * 30)));
      j.door = jackBeats(j.u).door;
    }
    for (const [car, j] of this.jacks) {
      if (targets.has(car)) continue;
      j.live = false;
      j.door = Math.max(0, j.door - dt / DOOR_LET_GO);
      if (j.door <= 0) this.jacks.delete(car);
    }
  }

  /** The carjack on car `id` drawn this frame: who and how far through, or null. */
  get(id: number): { thief: number; u: number } | null {
    const j = this.jacks.get(id);
    return j?.live ? j : null;
  }

  /** How far open car `id`'s driver's door is drawn, 0..1 (0 when nobody's at it). */
  door(id: number): number {
    return this.jacks.get(id)?.door ?? 0;
  }

  /** Every car whose driver's door is drawn open this frame (a carjack's, or one swinging shut after it), by car id. */
  doors(): Map<number, number> {
    const out = new Map<number, number>();
    for (const [car, j] of this.jacks) out.set(car, j.door);
    return out;
  }

  /** Every carjack in progress (car id, thief, progress). */
  *live(): IterableIterator<{ car: number; thief: number; u: number }> {
    for (const [car, j] of this.jacks) if (j.live) yield { car, thief: j.thief, u: j.u };
  }

  get size(): number {
    return this.jacks.size;
  }

  clear(): void {
    this.jacks.clear();
  }
}

/**
 * Dropping into the seat: the body as it stood at the sill (held from the frame before it sat) blended into the seated
 * pose the vehicle seating puts on it, bone by bone, with the root carried from one to the other.
 */
export class EntryBlend {
  private bones = new WeakMap<THREE.Object3D, THREE.Bone[]>();
  private held = new WeakMap<THREE.Object3D, { pose: THREE.Quaternion[]; at: THREE.Vector3; turn: THREE.Quaternion; scale: number }>();
  private q = new THREE.Quaternion();

  private bonesOf(avatar: THREE.Object3D): THREE.Bone[] {
    let list = this.bones.get(avatar);
    if (!list) {
      list = [];
      avatar.traverse((o) => {
        if ((o as THREE.Bone).isBone) list!.push(o as THREE.Bone);
      });
      this.bones.set(avatar, list);
    }
    return list;
  }

  /** Holds the avatar's pose as it stands (called every frame until it sits). */
  hold(avatar: THREE.Object3D): void {
    const bones = this.bonesOf(avatar);
    const h = this.held.get(avatar) ?? { pose: bones.map(() => new THREE.Quaternion()), at: new THREE.Vector3(), turn: new THREE.Quaternion(), scale: 1 };
    bones.forEach((b, i) => h.pose[i]!.copy(b.quaternion));
    h.at.copy(avatar.position);
    h.turn.copy(avatar.quaternion);
    h.scale = avatar.scale.x;
    this.held.set(avatar, h);
  }

  /** After the seating posed it: `k` (0..1) of the way from the held standing pose to the seated one. */
  blend(avatar: THREE.Object3D, k: number): void {
    const h = this.held.get(avatar);
    if (!h || k >= 1) return;
    const bones = this.bonesOf(avatar);
    // Fold and drop at the sill before sliding under the roof.
    const drop = 1 - (1 - k) ** 2;
    bones.forEach((b, i) => b.quaternion.copy(this.q.copy(h.pose[i]!).slerp(b.quaternion, drop)));
    const y = lerp(h.at.y, avatar.position.y, drop);
    avatar.position.lerpVectors(h.at, avatar.position, k * k).setY(y);
    avatar.quaternion.copy(this.q.copy(h.turn).slerp(avatar.quaternion, k));
    avatar.scale.setScalar(lerp(h.scale, avatar.scale.x, drop));
    avatar.updateMatrixWorld(true);
  }

  /** Forgets an avatar that is no longer getting in. */
  drop(avatar: THREE.Object3D): void {
    this.held.delete(avatar);
  }
}

const shut = {
  hand: new THREE.Vector3(),
  goal: new THREE.Vector3(),
  pole: new THREE.Vector3(),
};

/**
 * How far the thief's left hand has gone from the wheel to the door's pull handle at progress `u`: reaching out as
 * they land in the seat, hauling it shut, and back to the wheel as it slams.
 */
export function doorReach(u: number): number {
  return smooth(span(u, 0.79, 0.85)) * (1 - smooth(span(u, 0.96, 1)));
}

/**
 * The thief, sat at the wheel, reaches out for the open door's pull handle and drags it shut: two-bone IK on the left
 * arm, over the seated pose, toward the handle as the door swings (car frame: `hinge` its hinge line, `door` its
 * outline, `swing` its opening now in rad). `matrix` places the car's frame in the world.
 */
export function pullDoorShut(avatar: THREE.Object3D, matrix: THREE.Matrix4, hinge: { x: number; z: number }, door: { front: number; rear: number; sill: number; top: number }, swing: number, weight: number): void {
  const rig = riderRig(avatar);
  const arm = rig?.arms.L;
  if (!arm || weight <= 0) return;
  // The pull handle: inboard of the skin, about two thirds back along the door, at the armrest.
  const along = (door.rear - door.front) * 0.62;
  const inboard = 0.14;
  const hx = inboard * Math.cos(swing) - along * Math.sin(swing);
  const hz = inboard * Math.sin(swing) + along * Math.cos(swing);
  shut.goal.set(hinge.x + hx, door.sill + (door.top - door.sill) * 0.42, hinge.z + hz).applyMatrix4(matrix);
  arm[2].getWorldPosition(shut.hand);
  shut.goal.lerpVectors(shut.hand, shut.goal, weight);
  // Elbow out and down, toward the door.
  shut.pole.set(-1, -0.6, 0.3).transformDirection(matrix).add(arm[1].getWorldPosition(shut.hand));
  reach(arm, shut.goal, shut.pole);
}

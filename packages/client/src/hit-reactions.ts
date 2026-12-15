import * as THREE from 'three/webgpu';
import { aimBone, turnBone } from './seated-pose';
import { solveElbow } from './weapons';

export const REACTION_TIME = 0.65;
type Region = 'head' | 'arm' | 'torso' | 'leg';
interface Impact {
  infected: boolean;
  region: Region;
  side: number;
  back: number;
  across: number;
}

const still = { pitch: 0, twist: 0, roll: 0, neck: 0, tilt: 0, left: 0, right: 0, protect: 0 };
type Pose = typeof still;
const smooth = THREE.MathUtils.smoothstep;
const pulse = (t: number, start: number, peak: number, end: number) =>
  smooth(t, start, peak) * (1 - smooth(t, peak, end));

/** Angles in the character's frame. An infected head initially lags the shoulders, then overtakes them. */
export function response(hit: Impact, t: number): Pose {
  const { infected, region, side, back, across } = hit;
  const head = region === 'head';
  const leg = region === 'leg';
  const snap = pulse(t, 0, infected ? 0.07 : 0.092, infected ? 0.24 : 0.22);
  const follow = pulse(t, 0.065, 0.17, 0.39);
  const curl = infected ? 0 : pulse(t, 0.09, 0.29, REACTION_TIME);
  const shake = infected ? Math.sin((t - 0.19) * 32) * pulse(t, 0.19, 0.29, REACTION_TIME) : 0;
  const drive = (infected ? 0.52 : 0.32) * (leg ? 0.5 : head ? 0.72 : 1);
  const shoulder = (region === 'arm' ? 1.3 : leg ? 0.3 : 1) *
    (infected ? -0.47 * snap + 0.55 * follow + 0.17 * shake : -0.36 * snap + 0.22 * curl);
  return {
    pitch: back * drive * snap - (leg ? 0.48 : 0.33) * curl - (infected ? 0.2 * follow + 0.045 * shake : 0),
    twist: side * (-(infected ? 0.49 : 0.31) * snap + 0.18 * (infected ? follow : curl) + 0.07 * shake),
    roll: -across * drive * snap + side * ((leg ? 0.36 : 0.15) * snap - 0.16 * curl + 0.1 * shake),
    neck: (head ? 1.35 : 1) * (infected ? -0.22 * snap + 0.48 * follow - 0.13 * shake :
      (head ? 0.37 : 0.09) * snap - 0.26 * curl),
    tilt: side * (infected ? -0.24 * snap + 0.32 * follow + 0.19 * shake : -0.16 * curl),
    left: side < 0 ? shoulder : 0,
    right: side > 0 ? shoulder : 0,
    protect: region === 'torso' || region === 'arm' ? side * curl : 0,
  };
}

interface Reaction {
  hit: Impact;
  age: number;
  from: Pose;
  pose: Pose;
  saved: Map<THREE.Object3D, THREE.Quaternion>;
}

const up = new THREE.Vector3(0, 1, 0);
const right = new THREE.Vector3();
const front = new THREE.Vector3();
const point = new THREE.Vector3();
const shoulder = new THREE.Vector3();
const elbow = new THREE.Vector3();
const wrist = new THREE.Vector3();
const pole = new THREE.Vector3();

/** One local pose per body. Never move the root, pelvis or foot chain. */
export class HitReactions {
  private active = new Map<string, Reaction>();

  constructor(private gestures: boolean, private torsoOnly = false) {}

  get count(): number { return this.active.size; }

  age(key: string): number | undefined { return this.active.get(key)?.age; }

  hit(key: string, model: THREE.Object3D, infected: boolean, part: string, at: readonly number[], direction: readonly number[]): void {
    const local = model.worldToLocal(point.fromArray(at));
    const side = part.startsWith('L') ? -1 : part.startsWith('R') ? 1 : local.x < 0 ? -1 : 1;
    const region: Region = part === 'head' ? 'head' : part.endsWith('arm') ? 'arm' :
      part.endsWith('thigh') || part.endsWith('calf') ? 'leg' : 'torso';
    const dir = point.fromArray(direction).transformDirection(model.matrixWorld.clone().invert());
    const hit = { infected, region, side, back: dir.z, across: dir.x };
    const prior = this.active.get(key);
    this.active.set(key, { hit, age: 0, from: prior?.pose ?? still, pose: prior?.pose ?? still, saved: prior?.saved ?? new Map() });
  }

  step(dt: number): void {
    for (const [key, r] of this.active) {
      r.age += Math.max(0, dt);
      if (r.age >= REACTION_TIME && !r.saved.size) this.active.delete(key);
    }
  }

  /** Track the body first. Physics must see the last displayed pose, including a partial recoil. */
  beforeClips(key: string, mode: 'anim' | 'limp' | 'blend'): void {
    const r = this.active.get(key);
    if (!r) return;
    if (mode !== 'limp') {
      for (const [bone, q] of r.saved) bone.quaternion.copy(q);
    }
    r.saved.clear();
    if (mode !== 'anim' || r.age >= REACTION_TIME) this.active.delete(key);
  }

  stop(key: string): void {
    this.beforeClips(key, 'blend');
  }

  clear(): void {
    for (const key of this.active.keys()) this.stop(key);
  }

  /** Run over the final gait or infected stance, before occupied-hand IK. */
  apply(key: string, root: THREE.Object3D, blocked = false, handsBusy = false): void {
    const r = this.active.get(key);
    if (!r) return;
    if (blocked) {
      this.stop(key);
      return;
    }
    const bone = (name: string) => {
      const b = root.getObjectByName('Bip01_' + name);
      if (b && !r.saved.has(b)) r.saved.set(b, b.quaternion.clone());
      return b;
    };
    const spine = bone('Spine1');
    if (!spine) return;
    const p = response(r.hit, r.age);
    const blend = smooth(r.age, 0, 0.065);
    for (const k of Object.keys(p) as (keyof Pose)[]) p[k] += (r.from[k] - p[k]) * (1 - blend);
    r.pose = p;
    root.updateWorldMatrix(true, false);
    right.set(1, 0, 0).transformDirection(root.matrixWorld);
    front.crossVectors(up, right).normalize();
    const amount = handsBusy ? 0.38 : 1;
    turnBone(spine, right, p.pitch * amount);
    turnBone(spine, up, p.twist * amount);
    turnBone(spine, front, p.roll * amount);
    if (this.torsoOnly) return;
    const head = bone('Head');
    if (head) {
      turnBone(head, right, p.neck * amount);
      turnBone(head, front, p.tilt * amount);
    }
    if (handsBusy) return;
    for (const side of ['L', 'R'] as const) {
      const angle = side === 'L' ? p.left : p.right;
      if (angle === 0) continue;
      const arm = bone(side + '_UpperArm');
      if (arm) turnBone(arm, right, angle);
    }
    if (!this.gestures || Math.abs(p.protect) < 0.001) return;
    // The opposite arm reaches round the torso. Keep the elbow outside and ease the wrist back to the clip.
    const side = p.protect < 0 ? 'R' : 'L';
    const arm = bone(side + '_UpperArm');
    const forearm = bone(side + '_Forearm');
    const hand = root.getObjectByName('Bip01_' + side + '_Hand');
    if (!arm || !forearm || !hand) return;
    arm.getWorldPosition(shoulder);
    forearm.getWorldPosition(elbow);
    hand.getWorldPosition(wrist);
    const sign = Math.sign(p.protect);
    const t = Math.abs(p.protect);
    const goal = spine.getWorldPosition(point).addScaledVector(right, -sign * 0.053)
      .addScaledVector(front, 0.21).addScaledVector(up, 0.057);
    goal.lerp(wrist, 1 - t).addScaledVector(front, Math.sin(Math.PI * t) * 0.14);
    pole.copy(up).negate().addScaledVector(right, -sign * 0.65).addScaledVector(front, 0.24);
    const ik = solveElbow(shoulder, goal, shoulder.distanceTo(elbow), elbow.distanceTo(wrist), pole);
    aimBone(arm, elbow, ik.elbow);
    aimBone(forearm, hand.getWorldPosition(wrist), ik.reach);
  }
}

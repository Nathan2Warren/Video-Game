import * as THREE from 'three/webgpu';
import { HORDE_CAP, ZOMBIE_BRUTE_LOOK, ZOMBIE_LOOK, ZOMBIE_SPAWN_FAR, type InfectedRole, type PedSnapshot } from '@game/shared';
import { BRUTE_SIZE } from './infected';
import type { InfectedFit } from './infected-outfits';

const SHIRTS = [0x514341, 0x574439, 0x363e45, 0x606156, 0x57474b, 0x3b4540];
const TROUSERS = [0x292c36, 0x302f29, 0x232630, 0x403b35];
const SKIN = [0x8c8370, 0x6e6553, 0x68584b, 0x928573];
const UP = new THREE.Vector3(0, 1, 0);
const PARTS = 21; // Seven head and torso volumes plus seven per side.
const BRUTE_EXTRA = 6; // Paired pecs, deltoids and lats in the same crowd draw.

function anchor(): THREE.Object3D {
  const node = new THREE.Object3D();
  node.matrixAutoUpdate = false;
  return node;
}

/** A distant body keeps the same mount frames as a full character. The existing
 * strain meshes and warning cues then follow it across the detail boundary. */
class Pose {
  id = -1;
  x = 0;
  z = 0;
  stride = 0;
  moving = 0;
  readonly fit = {
    head: anchor(), chest: anchor(), belly: anchor(), leftArm: anchor(), rightArm: anchor(), leftForearm: anchor(), rightForearm: anchor(),
  } satisfies InfectedFit;
}

/** Also used to reserve the same people in Miami's combined crowd budget. */
export function distantThreat(p: PedSnapshot, camera: THREE.Vector3, range: number): boolean {
  const radius = Math.max(range, ZOMBIE_SPAWN_FAR + 10);
  return p.look >= ZOMBIE_LOOK && p.health > 0 && (p.x - camera.x) ** 2 + (p.z - camera.z) ** 2 <= radius * radius;
}

/** A single dynamic draw for living infected outside the expensive animated cast.
 * All parts use the same rounded, indexed geometry. No second skeleton, shadow
 * pass, per-person materials or texture downloads. Local forward is -Z. */
export class DistantInfected {
  readonly mesh = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 7, 5),
    new THREE.MeshLambertNodeMaterial({ emissive: 0x080808 }),
    HORDE_CAP * (PARTS + BRUTE_EXTRA),
  );
  private readonly poses: Pose[] = [];
  private readonly active = new Map<number, Pose>();
  private readonly body = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();
  private readonly position = new THREE.Vector3();
  private readonly scale = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly tilt = new THREE.Euler();
  private readonly axis = new THREE.Vector3();
  private readonly tint = new THREE.Color();

  constructor() {
    this.mesh.name = 'Distant infected';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, this.tint);
    this.mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
  }

  get count(): number { return this.active.size; }
  ids(): Iterable<number> { return this.active.keys(); }
  fit(id: number): InfectedFit | null { return this.active.get(id)?.fit ?? null; }

  update(peds: readonly PedSnapshot[], near: ReadonlySet<number>, roles: ReadonlyMap<number, InfectedRole>,
    camera: THREE.Vector3, range: number, seconds: number, dt: number): void {
    const mesh = this.mesh;
    // One cycle of the male walk covers 1.50 metres before scaling.
    const brutePhasePerMetre = 2 * Math.PI / (1.50 * BRUTE_SIZE.z);
    mesh.count = 0;
    this.active.clear();
    for (const p of peds) {
      if (!distantThreat(p, camera, range) || near.has(p.id)) continue;
      const i = this.active.size;
      if (i === HORDE_CAP) break;
      const pose = this.poses[i] ??= new Pose();
      if (pose.id !== p.id) {
        pose.id = p.id;
        pose.stride = p.id * 2.4;
        pose.moving = 0;
      } else {
        const distance = Math.min(0.4, Math.hypot(p.x - pose.x, p.z - pose.z));
        pose.stride += distance * (p.look === ZOMBIE_BRUTE_LOOK ? brutePhasePerMetre : p.running ? 3.4 : 5.1);
        pose.moving += (Math.min(1, distance / Math.max(0.001, dt)) - pose.moving) * Math.min(1, 10 * dt);
      }
      pose.x = p.x;
      pose.z = p.z;
      this.active.set(p.id, pose);
      this.draw(p, pose, roles.get(p.id), seconds);
    }
    mesh.visible = mesh.count > 0;
    if (mesh.visible) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** A rounded volume, or an articulated segment between two joints. */
  private part(color: number, x: number, y: number, z: number, w: number, h: number, d: number,
    mount?: THREE.Object3D, endX?: number, endY = 0, endZ = 0): void {
    this.turn.identity();
    if (endX !== undefined) {
      this.axis.set(endX - x, endY - y, endZ - z);
      const length = this.axis.length();
      this.turn.setFromUnitVectors(UP, this.axis.normalize());
      if (mount) {
        this.local.compose(this.position.set(x, y, z), this.turn, this.scale.set(1, length / 0.28, 1));
        mount.matrix.multiplyMatrices(this.body, this.local);
        mount.matrixWorldNeedsUpdate = true;
      }
      x = (x + endX) / 2;
      y = (y + endY) / 2;
      z = (z + endZ) / 2;
      h = length / 2 + 0.045;
    } else if (mount) {
      mount.matrix.copy(this.body).multiply(this.local.makeTranslation(x, y, z));
      mount.matrixWorldNeedsUpdate = true;
    }
    this.local.compose(this.position.set(x, y, z), this.turn, this.scale.set(w, h, d)).premultiply(this.body);
    this.mesh.setMatrixAt(this.mesh.count, this.local);
    this.mesh.setColorAt(this.mesh.count++, this.tint.setHex(color));
  }

  private draw(p: PedSnapshot, pose: Pose, role: InfectedRole | undefined, seconds: number): void {
    const { fit, stride, moving } = pose;
    const brute = p.look === ZOMBIE_BRUTE_LOOK;
    const boomer = role?.strain === 'boomer';
    const low = p.crawl || p.down;
    const pounce = !low && role?.strain === 'vault' && role.action === 'leap';
    const windup = p.bite || role?.action === 'windup';
    const phase = p.id * 0.73 + seconds * 2.2;
    const swing = pounce ? 0 : Math.sin(stride) * moving;
    const sway = (Math.sin(phase) * 0.035 + swing * 0.04) * (brute ? 0.4 : 1);
    const lean = windup ? 0.3 : p.running ? 0.2 : 0.12;
    const size = brute ? BRUTE_SIZE.y : 0.96 + (p.id % 9) * 0.01;
    const width = brute ? BRUTE_SIZE.x : 0.93 + (p.look % 6) * 0.034;
    const depth = brute ? BRUTE_SIZE.z : size;
    const lift = low ? (brute ? 0.31 * depth : 0.31) : Math.abs(swing) * (brute ? 0.014 : 0.035);
    this.turn.setFromEuler(this.tilt.set(low ? -Math.PI / 2 : 0, p.yaw, low ? 0 : sway, 'YXZ'));
    this.body.compose(this.position.set(p.x, p.y + lift, p.z), this.turn, this.scale.set(width, size, depth));
    if (boomer) return this.drawBoomer(pose, !!low, !!windup, lean, sway, swing, phase);
    // Rotate a prone body around its centre so it remains over the network position.
    if (low) this.body.multiply(this.local.makeTranslation(0, -0.86, 0));
    const skin = brute ? 0x857b6c : SKIN[p.look % SKIN.length]!;
    const shirt = brute ? skin : SHIRTS[p.look % SHIRTS.length]!;
    const pants = brute ? 0x272527 : TROUSERS[p.id % TROUSERS.length]!;
    const chin = low ? 0.12 : -lean - 0.09;
    const chest = low ? 0 : -lean;
    this.part(pants, 0, 0.9, 0, 0.181, 0.17, 0.14);
    this.part(shirt, 0, 0.94, 0, 0.178, 0, 0.132, undefined, 0, 1.29, chest);
    this.part(brute ? 0x925e53 : shirt, 0, 1.35, chest, brute ? 0.31 : 0.245, 0.204, brute ? 0.19 : 0.154, fit.chest);
    this.part(skin, 0, 1.48, chest, 0.085, 0, 0.083, undefined, sway, 1.6, chin);
    this.part(skin, sway, 1.61, chin, 0.108, 0.151, 0.116, fit.head);
    this.part(brute ? skin : 0x251f1e, sway, 1.69, chin + 0.027, 0.114, 0.089, 0.117);
    this.part(0x472a26, sway, 1.55, chin - 0.092, 0.047, 0.036, 0.022);
    for (let side = -1; side <= 1; side += 2) {
      const x = side * 0.096;
      // Ease out at the ends but keep the planted shoe travelling at nearly constant speed.
      const step = side * swing * (brute ? 0.24 + 0.09 * swing * swing : p.running ? 0.36 : 0.22);
      // The server moves the Vault through the air. Tuck both legs instead of cycling the run.
      const knee = pounce ? -0.33 : step * 0.54 - 0.065;
      const kneeY = pounce ? 0.72 : 0.49;
      // Local forward is -Z. The Brute lifts his advancing foot and plants the one moving back.
      const foot = pounce ? 0.39 : 0.085 + Math.max(0, side * Math.cos(stride) * (brute ? -0.11 : 0.16)) * moving;
      this.part(pants, x, 0.9, 0, 0.099, 0, 0.105, undefined, x, kneeY, knee);
      this.part(pants, x, kneeY, knee, 0.076, 0, 0.083, undefined, 1.2 * x, foot, step);
      this.part(0x201e22, 1.2 * x, foot, step - 0.055, 0.079, 0.075, 0.157);
      if (brute) {
        this.part(0x9d5649, side * .115, 1.35, chest - .114, .148, .122, .11);
        this.part(0x8e6b5f, side * 0.27, 1.42, chest, .14, .145, .16);
        this.part(0x837765, side * .21, 1.37, chest + .05, .094, 0, .118, undefined, side * .11, 1.08, chest * .5);
      }
      const shoulder = side * (brute ? 0.28 : 0.214);
      const elbow = side * ((brute ? 0.41 : 0.289) + sway);
      const reach = pounce || windup || low ? 1 : 0.48 + 0.21 * side + 0.12 * Math.sin(phase + side);
      const y = brute && windup && !low ? 1.74 : 1.07 + reach * 0.23;
      const z = chest - reach * 0.26 - step * 0.43;
      const wrist = elbow * 0.79;
      const wy = low ? y - 0.2 : y - 0.25 + reach * 0.34;
      const wz = low ? 0.24 : z - 0.26;
      this.part(shirt, shoulder, 1.4, chest, brute ? .128 : .083, 0, brute ? .14 : .086, side < 0 ? fit.leftArm : fit.rightArm, elbow, y, z);
      this.part(skin, elbow, y, z, brute ? .104 : .062, 0, brute ? .102 : .059, side < 0 ? fit.leftForearm : fit.rightForearm, wrist, wy, wz);
      this.part(skin, wrist, wy - 0.055, wz - 0.04, brute ? .07 : .043, .084, brute ? .075 : .059);
      this.part(0xe1d0a3, sway + side * 0.043, 1.63, chin - 0.107, 0.016, 0.011, 0.012);
    }
  }

  /** Same 21 parts as a walker, with a hanging hem, thick sleeves and a wider stride. */
  private drawBoomer(pose: Pose, low: boolean, windup: boolean, lean: number, sway: number, swing: number, phase: number): void {
    const { fit, stride, moving } = pose;
    if (low) {
      this.body.elements[13]! += .23; // Clearance for the deeper torso when prone.
      this.body.multiply(this.local.makeTranslation(0, -0.86, 0));
    }
    const shirt = 0x465557, pants = 0x423a36, skin = 0x756959;
    const chest = low ? 0 : -lean;
    const chin = low ? 0.12 : chest - 0.09;
    this.part(shirt, 0, 1.04, chest * .75 - .035, .48, .35, .416);
    this.part(0x84755c, 0, .934, chest - .23, .351, .179, .245);
    this.part(shirt, 0, 1.32, chest, 0.408, 0.298, 0.337, fit.chest);
    // The crowd shirt is shallower than the animated hoodie. Seat the sacs against its surface.
    fit.belly.matrix.copy(fit.chest.matrix).scale(this.scale.set(1, 1, 0.88));
    fit.belly.matrixWorldNeedsUpdate = true;
    fit.chest.matrix.scale(this.scale.set(1, 1.15, 1.12));
    this.part(skin, 0, 1.48, chest, 0.12, 0, 0.12, undefined, sway, 1.6, chin);
    this.part(skin, sway, 1.61, chin, 0.12, 0.151, 0.116, fit.head);
    this.part(shirt, sway, 1.65, chin + 0.055, 0.143, 0.135, 0.135);
    this.part(0x472a26, sway, 1.55, chin - 0.092, 0.047, 0.036, 0.022);
    for (let side = -1; side <= 1; side += 2) {
      const x = side * 0.17, step = side * swing * 0.22;
      const knee = step * 0.54 - 0.065;
      const foot = 0.085 + Math.max(0, side * Math.cos(stride)) * moving * 0.16;
      this.part(pants, x, 0.9, 0, 0.18, 0, 0.19, undefined, x, 0.49, knee);
      this.part(pants, x, 0.49, knee, 0.11, 0, 0.12, undefined, x * 1.2, foot, step);
      this.part(0x201e22, x * 1.2, foot, step - 0.055, 0.086, 0.075, 0.157);
      const reach = windup || low ? 1 : 0.48 + 0.21 * side + 0.12 * Math.sin(phase + side);
      const y = 1.07 + reach * 0.23, z = chest - reach * 0.26 - step * 0.43;
      const wrist = side * (windup || low ? 0.26 : 0.66);
      const wy = low ? y - 0.2 : y - 0.25 + reach * 0.34;
      const wz = low ? 0.24 : z - 0.26;
      this.part(shirt, side * 0.31, 1.4, chest, 0.15, 0, 0.15, side < 0 ? fit.leftArm : fit.rightArm, side * 0.5, y, z);
      this.part(shirt, side * 0.5, y, z, 0.11, 0, 0.105, side < 0 ? fit.leftForearm : fit.rightForearm, wrist, wy, wz);
      this.part(skin, wrist, wy - 0.055, wz - 0.04, 0.052, 0.084, 0.059);
      this.part(0xe1d0a3, sway + side * 0.043, 1.63, chin - 0.107, 0.016, 0.011, 0.012);
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.dispose();
    this.active.clear();
    this.poses.length = 0;
  }
}

import * as THREE from 'three/webgpu';
import type { PedSnapshot } from '@game/shared';
import { turnBone } from './seated-pose';

const CONTACT = 0.18;
const RELEASE = 0.29;
const DROP = 0.4;
const RECOVER = 0.64;
const smooth = THREE.MathUtils.smoothstep;

export type BiteSpray = (at: THREE.Vector3, direction: THREE.Vector3, strength: number) => void;

/** One witnessed conversion. Keep the victim on the clips for the catch, then hand that pose to physics. */
export class NeckBite {
  private age = 0;
  private beats = 0;
  private readonly right: THREE.Vector3;
  private readonly forward: THREE.Vector3;
  private readonly point = new THREE.Vector3();
  private readonly mouth = new THREE.Vector3();
  private readonly spray = new THREE.Vector3();
  private readonly spineRest = new THREE.Quaternion();
  private readonly headRest = new THREE.Quaternion();
  private readonly anchor: THREE.Vector3;
  private readonly braceAxis: THREE.Vector3;
  private readonly arms: { bone: THREE.Object3D; rest: THREE.Quaternion; bend: number }[] = [];
  private posed = false;

  private constructor(
    readonly attacker: number,
    readonly yaw: number,
    victim: PedSnapshot,
    body: THREE.Object3D,
    private side: number,
    private jaw: THREE.Object3D,
    private back: THREE.Object3D,
    private neck: THREE.Object3D,
    private spine: THREE.Object3D,
    private head: THREE.Object3D,
  ) {
    this.forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    this.right = new THREE.Vector3(-this.forward.z, 0, this.forward.x);
    this.anchor = new THREE.Vector3(victim.x, victim.y, victim.z).addScaledVector(this.forward, -0.73);
    this.spray.copy(this.right).multiplyScalar(side * 0.8).addScaledVector(this.forward, 1).setY(0.77).normalize();

    // A reflexive guard comes up in front of the victim even when caught from behind.
    this.braceAxis = new THREE.Vector3(Math.cos(victim.yaw), 0, -Math.sin(victim.yaw));
    for (const arm of ['L', 'R']) {
      const upper = body.getObjectByName('Bip01_' + arm + '_UpperArm');
      const fore = body.getObjectByName('Bip01_' + arm + '_Forearm');
      if (upper && fore) {
        this.arms.push({ bone: upper, rest: new THREE.Quaternion(), bend: arm === 'L' ? 0.68 : 0.36 },
          { bone: fore, rest: new THREE.Quaternion(), bend: 1.15 });
      }
    }
  }

  static start(a: PedSnapshot, b: PedSnapshot, attacker: THREE.Object3D, victim: THREE.Object3D): NeckBite | undefined {
    if (!b.down || b.health <= 0 || a.crawl || a.down || a.health <= 0) return;
    const distance = Math.hypot(b.x - a.x, b.z - a.z);
    if (distance < 0.35 || distance > 1.55 || Math.abs(a.y - b.y) > 0.4) return;
    const jaw = attacker.getObjectByName('Bip01_Head');
    const back = attacker.getObjectByName('Bip01_Spine1');
    const neck = victim.getObjectByName('Bip01_Neck');
    const spine = victim.getObjectByName('Bip01_Spine1');
    const head = victim.getObjectByName('Bip01_Head');
    if (!jaw || !back || !neck || !spine || !head) return;
    return new NeckBite(a.id, Math.atan2(a.x - b.x, a.z - b.z), b, victim, a.id % 2 ? -1 : 1, jaw, back, neck, spine, head);
  }

  /** Leave a visible contact frame even if the initial ragdoll or particle warm-up ran long. */
  step(dt: number): boolean {
    this.age += Math.min(dt, 0.08);
    return this.age < RECOVER;
  }

  get holding(): boolean {
    return this.age < DROP;
  }

  get biting(): boolean {
    return this.age < RELEASE;
  }

  get latch(): number {
    return smooth(this.age, 0, CONTACT) * (1 - smooth(this.age, RELEASE, DROP));
  }

  /** Keep the attacker planted even if the server has already picked a new direction. */
  plant(position: THREE.Vector3): void {
    const weight = smooth(this.age, 0, CONTACT) * (1 - smooth(this.age, RELEASE, RECOVER));
    position.x += (this.anchor.x - position.x) * weight;
    position.z += (this.anchor.z - position.z) * weight;
  }

  /** Restore only while standing. On release, the ragdoll needs the very last displayed pose. */
  unpose(): void {
    if (!this.posed) return;
    this.spine.quaternion.copy(this.spineRest);
    this.head.quaternion.copy(this.headRest);
    for (const arm of this.arms) arm.bone.quaternion.copy(arm.rest);
    this.posed = false;
  }

  /** Both mixers have finished, independent of which participant the crowd drew first. */
  pose(attacker: THREE.Object3D, emit?: BiteSpray): void {
    if (!this.holding) return;
    this.spineRest.copy(this.spine.quaternion);
    this.headRest.copy(this.head.quaternion);
    this.posed = true;
    const grab = smooth(this.age, 0, CONTACT);
    const recoil = smooth(this.age, CONTACT, RELEASE);
    turnBone(this.spine, this.right, grab * 0.41 - recoil * 0.15);
    turnBone(this.spine, this.forward, -this.side * grab * 0.12);
    turnBone(this.head, this.right, -grab * 0.62 - recoil * 0.18);
    turnBone(this.head, this.forward, -this.side * grab * 0.38);
    const guard = smooth(this.age, 0.04, RELEASE) * (1 - 0.45 * smooth(this.age, RELEASE, DROP));
    for (const arm of this.arms) {
      arm.rest.copy(arm.bone.quaternion);
      turnBone(arm.bone, this.braceAxis, guard * arm.bend);
    }

    // Measure the exposed side of the neck on this body, not a fixed height above the road.
    this.neck.getWorldPosition(this.point).lerp(this.head.getWorldPosition(this.mouth), 0.25)
      .addScaledVector(this.right, this.side * 0.075).addScaledVector(this.forward, -0.06);
    // Tip tall attackers down over shorter victims. The infected pose already saves this spine.
    const height = this.jaw.getWorldPosition(this.mouth).y - this.point.y;
    turnBone(this.back, this.right, -THREE.MathUtils.clamp(3 * height, -0.16, 0.38) * this.latch);
    this.jaw.getWorldPosition(this.mouth).addScaledVector(this.forward, 0.075);
    this.mouth.subVectors(this.point, this.mouth).setY(0).clampLength(0, 0.22);
    attacker.position.addScaledVector(this.mouth, this.latch);
    attacker.updateMatrixWorld(true);

    if (this.age >= CONTACT && !this.beats) {
      this.beats++;
      emit?.(this.point, this.spray, 1);
    } else if (this.age >= RELEASE && this.beats === 1) {
      this.beats++;
      emit?.(this.point, this.spray, 0.6);
    }
  }
}

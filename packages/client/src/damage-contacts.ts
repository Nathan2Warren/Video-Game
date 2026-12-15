import * as THREE from 'three/webgpu';
import { DOOR_SWING, offWheels, Pane, paneLevel, SHATTERED } from '@game/shared';
import { strideFor } from './audio/footsteps';
import { PoolAtlas } from './pool-atlas';
import { poolLifetime } from './pool-aging';
import { BloodTransfer } from './blood-transfer';
import type { CarFleet, CarPose } from './car-fleet';
import { cabinFor } from './car-styles';
import { panePoint } from './car-glass-view';
import type { FixedLookup } from './contact-receivers';
import type { Gore, GorePolicy } from './gore';
import type { Rig } from './ragdoll/rig';

export function enableContact(gore: Gore, policy: GorePolicy, lookup: FixedLookup) {
  if (!policy.wounds) return;
  const lifetime = poolLifetime(policy);
  gore.enableSurfaces(lookup, lifetime, policy.tier === 'low' ? undefined : new PoolAtlas(gore.profile.pools, lookup, lifetime));
  if (policy.tier === 'low') return;
  const transfer = new BloodTransfer(policy, gore.cast, lookup, gore.poolPixels);
  gore.transfer = transfer;
  gore.group.add(transfer.marks.mesh);
  return transfer;
}

function joints(rig: Rig) {
  return ['L', 'R'].map(side => ({
    side, foot: rig.model.getObjectByName('Bip01_' + side + '_Foot'),
    hand: rig.model.getObjectByName('Bip01_' + side + '_Hand'),
  }));
}

const v = () => new THREE.Vector3();
const at = v();
const forward = v();
const offset = v();
const rotation = new THREE.Quaternion();
const world = new THREE.Matrix4();
const panel = new THREE.Matrix4();
const local = new THREE.Matrix4();

/** The skeleton is sampled after animation and ragdolls. Keep no strong references to retired rigs. */
export class BodyContacts {
  private cache = new WeakMap<Rig, ReturnType<typeof joints>>();
  private strides = new WeakMap<Rig, { at: THREE.Vector3; id: string; travel: number; next: number }>();
  readonly fresh: THREE.Vector3[] = [];

  sample(t: BloodTransfer, id: string, rig: Rig, walking: boolean, cuts: readonly string[], dt: number) {
    let pair = this.cache.get(rig);
    if (!pair) this.cache.set(rig, pair = joints(rig));
    if (!walking) {
      // The lowest point of each posed torso capsule can pick up blood even without an open wound.
      const scale = rig.model.getWorldScale(offset).x;
      for (const part of rig.parts) {
        if (part.def.name !== 'pelvis' && part.def.name !== 'chest') continue;
        const { bone, capsule } = part;
        bone.getWorldQuaternion(rotation).multiply(part.restInv);
        at.copy(capsule.center).applyQuaternion(rotation).multiplyScalar(scale).add(bone.getWorldPosition(offset));
        offset.set(0, 1, 0).applyQuaternion(capsule.rotation).applyQuaternion(rotation);
        at.addScaledVector(offset, -Math.sign(offset.y) * capsule.halfHeight * scale);
        at.y -= capsule.radius * scale;
        t.drag(id + '/' + part.def.name, at, false);
      }
    }
    rig.model.getWorldDirection(forward).negate().setY(0).normalize();
    for (const { side, foot, hand } of pair) {
      if (walking && foot && !cuts.includes(side + 'calf') && !cuts.includes(side + 'thigh')) {
        foot.getWorldPosition(at).addScaledVector(forward, 0.055);
        at.y -= 0.085;
        t.foot(id + '/foot' + side, at, forward);
      }
      if (hand && t.extreme && !cuts.includes(side + 'forearm') && !cuts.includes(side + 'upperarm')) {
        hand.getWorldPosition(at);
        t.hand(id + '/hand' + side, at, this.fresh.some(p => p.distanceToSquared(at) < 0.0064));
      }
    }
    if (!walking || pair.some(p => p.foot) || dt <= 0) return;
    rig.model.getWorldPosition(at);
    let s = this.strides.get(rig);
    if (!s || s.id !== id || dt > 0.25 || s.at.distanceTo(at) > 12 * dt + 0.1) {
      this.strides.set(rig, s = { at: at.clone(), id, travel: 0, next: 0 });
    }
    const distance = s.at.distanceTo(at);
    s.at.copy(at);
    s.travel += distance;
    const step = strideFor(distance / dt);
    const land = s.travel >= step;
    for (let i = 0; i < 2; i++) {
      const x = (i ? 1 : -1) * 0.095;
      t.foot(id + '/stride' + i, at.set(s.at.x - forward.z * x, s.at.y, s.at.z + forward.x * x), forward, land && s.next === i);
    }
    if (land) {
      s.travel %= step;
      s.next = 1 - s.next;
    }
  }
}

/** Only resident fitted cars qualify. Boats, aircraft and armour are rendered by different views. */
export function carContacts(t: BloodTransfer, fleet: CarFleet, car: CarPose) {
  const hubs = fleet.contactHubs(car.id);
  if (!hubs || car.crushed || fleet.warming || !fleet.group.visible) return;
  const id = 'car/' + fleet.style.id + '/' + car.id + '/';
  if (car.vy === undefined && !offWheels({ pitch: car.pitch ?? 0, roll: car.roll ?? 0 })) {
    fleet.bodyMatrix(car, world, true);
    for (const [corner, hub] of hubs) {
      t.wheel(id + corner, at.copy(hub.at).setY(0).applyMatrix4(world), hub.width);
    }
  }
  if (!t.extreme || car.wrecked || car.dents?.some(Boolean)) return;
  const { door } = fleet.style;
  const { x, z } = fleet.hinge;
  const cabin = cabinFor(fleet.style);
  fleet.bodyMatrix(car, world);
  // Match the vertex shader's hinge rotation. Reject deformed panels without a rigid local frame.
  const swing = -(car.door ?? 0) * DOOR_SWING;
  const hinge = panel.makeTranslation(x, 0, z).multiply(local.makeRotationY(swing)).multiply(local.makeTranslation(-x, 0, -z));
  hinge.premultiply(world);
  const h = cabin.belt - door.sill;
  local.makeRotationY(-Math.PI / 2).setPosition(x - 0.016, door.sill + h / 2, (door.front + door.rear) / 2);
  t.panels.register(id + 'door', 'metal', local.premultiply(hinge), door.rear - door.front - 0.08, h - 0.06);
  for (const pane of [Pane.FrontLeft, Pane.FrontRight, Pane.RearLeft, Pane.RearRight]) {
    if (paneLevel(car.glass ?? 0, pane) === SHATTERED) continue;
    const spot = panePoint(cabin, pane, 0.5, 0.5);
    const width = Math.abs(panePoint(cabin, pane, 1, 0.5).p[2] - panePoint(cabin, pane, 0, 0.5).p[2]);
    local.makeRotationY(spot.n[0] * Math.PI / 2).setPosition(at.fromArray(spot.p));
    t.panels.register(id + pane, 'glass', local.premultiply(pane === Pane.FrontLeft ? hinge : world), width, (cabin.roof - cabin.belt) * 0.72);
  }
}

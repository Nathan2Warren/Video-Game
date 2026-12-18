import { PILE_BRACE, PILE_CLIMB, TICK_HZ, ZOMBIE_BRUTE_SCALE, ZOMBIE_BRUTE_WIDTH, ZOMBIE_LUNGE_TICKS, type PedSnapshot } from '@game/shared';
import * as THREE from 'three/webgpu';
import { abs, color, dot, float, materialColor, max, mix, positionGeometry, smoothstep, texture, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { bruteMaterial, dressBrute } from './brute-body';
import { aimBone, turnBone } from './seated-pose';
import { solveElbow } from './weapons';
import type { Decay } from './damage-events';
import { decayAmount, infectedWear } from './infected-wear';

/** Scale the whole scan about its planted feet, including the skeleton and mutation mounts. */
export const BRUTE_SIZE = new THREE.Vector3(ZOMBIE_BRUTE_WIDTH, ZOMBIE_BRUTE_SCALE, 1.15 * ZOMBIE_BRUTE_SCALE);

const cache = new WeakMap<THREE.Material, THREE.Material>();
type Grade = 'palette' | 'detail';
const palette = new WeakMap<THREE.Material, THREE.Material>();
const progressive = new WeakMap<THREE.Material, THREE.Material>();
const intact = new WeakMap<THREE.Material, THREE.Material>();

/** One stained, threadbare version of each street body, shared by the horde. */
export function infectedMaterial(source: THREE.Material, bruteSkins?: Map<THREE.Material, THREE.Material>, wounds = true, graded?: Grade): THREE.Material {
  const skins = bruteSkins ?? (!wounds ? intact : graded === 'palette' ? palette : graded ? progressive : cache);
  const hit = skins.get(source);
  if (hit) return hit;
  const src = source as THREE.MeshStandardMaterial;
  if (bruteSkins && src.name === 'm023_body') {
    const body = bruteMaterial(src, wounds);
    bruteSkins.set(source, body);
    return body;
  }
  const m = new THREE.MeshStandardNodeMaterial({ opacity: src.opacity, alphaMap: src.alphaMap, normalMap: src.normalMap, roughness: src.roughness, metalness: src.metalness, side: src.side, transparent: src.transparent, alphaTest: src.alphaTest });
  m.name = src.name;
  // Sample the atlas here and leave m.map empty. Otherwise materialColor multiplies the atlas in a
  // second time, hiding details on dark fabrics. Preserve its cutout alpha on the hair cards.
  const tint = materialColor.rgb;
  const texel = src.map ? texture(src.map) : vec4(1);
  // A civilian's garment dye lives in the node graph, not the glTF atlas.
  // Reuse its existing uniforms when turning the dressed model in place.
  const dye = graded && src.name.endsWith('_body') && source instanceof THREE.MeshStandardNodeMaterial
    ? source.colorNode as THREE.Node<'vec3'> | null : null;
  const base = dye ?? texel.rgb.mul(color(src.color));
  const grey = dot(base, vec3(0.3, 0.59, 0.11));
  if (src.name.endsWith('_opacity')) {
    m.colorNode = vec4(mix(base, vec3(grey), 0.68).mul(vec3(0.58, 0.62, 0.48)).mul(tint), texel.a);
    skins.set(source, m);
    return m;
  }

  // All Rocketbox bodies share this A-pose. Project the larger marks before skinning, so the collar
  // stays at the neck even when the body crumples or climbs stairs. Shift and mirror by outfit.
  const id = (Number.parseInt(src.name.slice(1, 4), 10) || 0) + (src.name.startsWith('f') ? 5 : 0);
  const variation = uniform(new THREE.Vector4(id & 4 ? -1 : 1, id & 1 ? 0.75 : 0.25, id & 2 ? 0.75 : 0.25, id * 0.173));
  const p = positionGeometry;
  const mask = infectedWear();
  const grain = texture(mask, uv().mul(1.08).add(variation.w));
  const mottling = texture(mask, uv().mul(0.076).add(variation.w));
  const noise = grain.b.sub(0.5).add(mottling.b.sub(0.5).mul(0.65));

  // The original atlases bake cloth and skin together. Pick out the warm complexion and count the
  // outstretched hands even in deep shadow. Veins interrupt a waxy, bruised pallor.
  const hands = smoothstep(0.54, 0.636, abs(p.x));
  const warm = smoothstep(0.003, 0.079, base.r.sub(base.g.mul(1.35))).mul(smoothstep(-0.009, 0.027, base.g.mul(0.885).sub(base.b)));
  const skin = max(hands, warm);
  const pallor = mix(vec3(0.4, 0.32, 0.37), vec3(0.742, 0.84, 0.671), smoothstep(0.13, 0.58, mottling.b.add(noise.mul(0.2))));
  const flesh = pallor.mul(grey.mul(0.72).add(0.037)).mul(float(1).sub(grain.a.mul(0.66)));
  const cloth = mix(base, vec3(grey), 0.56).mul(vec3(0.68, 0.74, 0.65)).add(0.01);
  let out = mix(cloth, flesh, skin).mul(noise.mul(0.51).add(0.97));

  // Dirt accumulates in the lower hems. An old stain darkens the weave around the red, wetter centre.
  const mud = smoothstep(0.22, 0.97, p.y.negate().add(noise.mul(0.5)));
  out = mix(out, out.mul(0.34).add(vec3(0.038, 0.026, 0.015)), mud);
  // The intact variant keeps the pallor, dirt and role tint, without the stain or torn fabric layers.
  if (!wounds) {
    m.colorNode = vec4(out.mul(tint), texel.a);
    m.roughnessNode = float(0.94).sub(skin.mul(0.136));
    skins.set(source, m);
    return m;
  }
  const clean = out;
  const xy = vec2(p.x.mul(variation.x).add(p.z.mul(0.18)), p.y.add(p.z.mul(0.27)));
  const wear = texture(mask, xy.mul(0.25).add(variation.yz).add(noise.mul(0.0029)));
  const wet = smoothstep(0.43, 0.9, wear.r.add(noise.mul(0.32)));
  const sweat = smoothstep(0.23, 0.6, p.y).mul(float(1).sub(mottling.b));
  out = out.mul(float(1).sub(wear.r.mul(0.67)).sub(sweat.mul(0.31)));
  out = mix(out, vec3(0.085, 0.005, 0.003).mul(noise.add(0.88)), wet.mul(0.94));

  // Raised, pale threads catch the light around a split. Its dark inner edge casts a thin shadow.
  const split = wear.g.mul(noise.mul(0.29).add(1));
  const fringe = smoothstep(0.08, 0.31, split).mul(float(1).sub(smoothstep(0.3, 0.5, split)));
  out = out.add(vec3(0.125, 0.111, 0.086).mul(fringe).mul(grain.b));
  out = mix(out, vec3(0.042, 0.008, 0.007), smoothstep(0.19, 0.61, split));
  out = mix(out, vec3(0.173, 0.032, 0.019).mul(noise.add(0.71)), smoothstep(0.62, 0.97, split));
  // Short strands of light-coloured weft still bridge parts of the opening.
  const fibres = smoothstep(0.725, 0.92, texture(mask, vec2(uv().x.mul(0.062), uv().y.mul(1.15))).b);
  out = out.add(vec3(0.194, 0.161, 0.102).mul(fibres).mul(split).mul(float(1).sub(skin)));
  if (graded === 'palette') {
    // Low uses only the original samples, with a different colour balance per life.
    const age = decayAmount();
    out = mix(mix(base, clean, max(skin, 0.34)), out, age.mul(0.84).add(0.16));
  } else if (graded) {
    // Keep fresh fabric legible. The same authored splits grow darker and spread
    // through the weave with age. The shiny, newly wet layer belongs to wound art.
    const age = decayAmount();
    const heavy = smoothstep(0.5, 1, age);
    const speckle = mottling.b.add(noise.mul(0.22));
    const edge = smoothstep(0.54, 0.68, speckle);
    const flake = smoothstep(0.64, 0.7, speckle);
    const peeling = mix(clean.mul(0.29), vec3(0.26, 0.216, 0.142).mul(grain.b), flake);
    const fresh = mix(base, clean, max(skin, age.add(0.26).min(1)));
    const faded = mix(fresh, peeling, edge.mul(skin).mul(age));
    const old = texture(mask, xy.mul(vec2(-0.28, 0.30)).add(variation.yz).add(noise.mul(0.006)));
    const stain = smoothstep(0.15, 0.85, old.r.add(speckle.mul(0.48)));
    out = mix(faded, out, age.mul(0.76).add(0.16));
    out = mix(out, out.mul(vec3(0.4, 0.16, 0.12)).add(vec3(0.024, 0.008, 0.004)), stain.mul(heavy));
    out = mix(out, vec3(0.026, 0.006, 0.004), smoothstep(0.21, 0.55, old.g).mul(heavy));
    out = out.add(fibres.mul(old.g).mul(heavy).mul(vec3(0.18, 0.13, 0.087)));
  }
  m.colorNode = vec4(out.mul(tint), texel.a);
  const dry = float(0.94).sub(skin.mul(0.136));
  m.roughnessNode = graded ? dry : dry.sub(sweat.mul(0.11)).sub(wet.mul(0.27));
  skins.set(source, m);
  return m;
}

/** Gives a body the infected skin in place (the materials are shared, so nothing is cloned or needs freeing per body). */
export function infect(model: THREE.Object3D, bruteSkins?: Map<THREE.Material, THREE.Material>, wounds = true, appearance?: { decay: Decay; low?: boolean }): void {
  if (bruteSkins) model.scale.multiply(BRUTE_SIZE);
  const grade = wounds && appearance ? (appearance.low ? 'palette' : 'detail') : undefined;
  const skin = (m: THREE.Material) => infectedMaterial(m, bruteSkins, wounds, grade);
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.gore) return;
    if (grade && appearance) {
      mesh.userData.decay = appearance.decay;
      mesh.userData.paletteOnly = grade === 'palette';
    }
    if (bruteSkins && (mesh as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(mesh.material) && mesh.material.name === 'm023_body') {
      dressBrute(mesh as THREE.SkinnedMesh);
    }
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(skin) : skin(mesh.material);
  });
}

/** Frees the shared skins (when the pedestrian view goes). */
export function disposeInfected(sources: Iterable<THREE.Material>): void {
  for (const s of sources) {
    cache.get(s)?.dispose();
    progressive.get(s)?.dispose();
    palette.get(s)?.dispose();
    intact.get(s)?.dispose();
  }
}

const SIDES = ['L', 'R'] as const;
type Side = typeof SIDES[number];
interface Rig {
  stance: Stance | null;
  previous: Stance | null;
  changedAt: number;
  spine: THREE.Object3D;
  chest: THREE.Object3D | null;
  hips: THREE.Object3D | null;
  hipStart: THREE.Vector3;
  stepping: boolean;
  legs: Record<Side, [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null>;
  fingers: { joint: THREE.Object3D; curl: THREE.Quaternion }[];
  head: THREE.Object3D | null;
  arms: Record<Side, [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null>;
  /** Every bone the pose turns, and each one's rotation as the clips left it before the pose (restored by unposeInfected). */
  bones: THREE.Object3D[];
  base: THREE.Quaternion[];
  /** Whether the bones carry the pose now (and `base` holds what to put back). */
  posed: boolean;
}

const rigs = new WeakMap<THREE.Object3D, Rig | null>();

function rigOf(avatar: THREE.Object3D): Rig | null {
  const known = rigs.get(avatar);
  if (known) return known;
  const get = (name: string): THREE.Object3D | null => avatar.getObjectByName(name) ?? avatar.getObjectByName(name.replace(/_/g, ' ')) ?? null;
  const chain = (a: string, b: string, c: string): [THREE.Object3D, THREE.Object3D, THREE.Object3D] | null => {
    const x = get(a);
    const y = get(b);
    const z = get(c);
    return x && y && z ? [x, y, z] : null;
  };
  // The thighs are children of Spine on the street rigs. Bend above them so both feet keep the clip's contact.
  const spine = get('Bip01_Spine1') ?? get('Bip01_Spine');
  if (!spine) return null;
  const rig: Rig = {
    stance: null, previous: null, changedAt: 0,
    spine,
    chest: get('Bip01_Spine2'),
    hips: get('Bip01'),
    hipStart: new THREE.Vector3(),
    stepping: false,
    legs: { L: chain('Bip01_L_Thigh', 'Bip01_L_Calf', 'Bip01_L_Foot'), R: chain('Bip01_R_Thigh', 'Bip01_R_Calf', 'Bip01_R_Foot') },
    fingers: [],
    head: get('Bip01_Head'),
    arms: { L: chain('Bip01_L_UpperArm', 'Bip01_L_Forearm', 'Bip01_L_Hand'), R: chain('Bip01_R_UpperArm', 'Bip01_R_Forearm', 'Bip01_R_Hand') },
    bones: [],
    base: [],
    posed: false,
  };
  // Fan the knuckles and curl the two finger hinges. The run clip already makes a fist, the walk clip doesn't.
  for (const side of SIDES) {
    for (let finger = 1; finger <= 4; finger++) {
      const knuckle = get(`Bip01_${side}_Finger${finger}`);
      if (knuckle) {
        const sign = side === 'L' ? -1 : 1;
        const spread = new THREE.Euler(sign * finger * 0.07, sign * (finger - 2.5) * 0.12, 0.13 * finger - 0.22);
        rig.fingers.push({ joint: knuckle, curl: new THREE.Quaternion().setFromEuler(spread) });
      }
      for (let hinge = 1; hinge <= 2; hinge++) {
        const joint = get(`Bip01_${side}_Finger${finger}${hinge}`);
        if (!joint) continue;
        const angle = (hinge === 1 ? 0.58 : 0.24) + finger * 0.11;
        rig.fingers.push({ joint, curl: new THREE.Quaternion().setFromAxisAngle(v.z, angle) });
      }
    }
  }
  for (const b of [rig.spine, rig.chest, rig.head, ...(rig.arms.L ?? []), ...(rig.arms.R ?? []),
    ...(rig.legs.L ?? []), ...(rig.legs.R ?? []), ...rig.fingers.map(f => f.joint)]) {
    if (!b) continue;
    rig.bones.push(b);
    rig.base.push(new THREE.Quaternion());
  }
  rigs.set(avatar, rig);
  return rig;
}

const v = {
  z: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0),
  fwd: new THREE.Vector3(), right: new THREE.Vector3(), a: new THREE.Vector3(), b: new THREE.Vector3(),
  shift: new THREE.Vector3(), foot: new THREE.Quaternion(), parent: new THREE.Quaternion(),
  goal: new THREE.Vector3(), grip: new THREE.Vector3(), pole: new THREE.Vector3(), elbow: new THREE.Vector3(),
};

const BITE_SECONDS = ZOMBIE_LUNGE_TICKS / TICK_HZ;
const RECOVERY = 0.42;

/** The bite flag times the warning. Only a confirmed pedestrian hit gives us a body to grab. */
export class BiteMotion {
  windup = 0;
  release = 0;
  target: Pick<PedSnapshot, 'x' | 'y' | 'z' | 'down'> | undefined;

  reset(): void {
    this.windup = this.release = 0;
    this.target = undefined;
  }

  land(victim: PedSnapshot): void {
    // The event can arrive before the interpolated bite flag drops, or after a missed frame.
    this.target = { x: victim.x, y: victim.y, z: victim.z, down: victim.down || victim.health <= 0 };
    this.windup = 1;
    this.release = 0;
  }

  facing(p: Pick<PedSnapshot, 'x' | 'z' | 'yaw'>, contactYaw?: number): number {
    if (!this.target) return p.yaw;
    const turn = (contactYaw ?? Math.atan2(p.x - this.target.x, p.z - this.target.z)) - p.yaw;
    return p.yaw + Math.atan2(Math.sin(turn), Math.cos(turn)) * (1 - THREE.MathUtils.smoothstep(this.release, 0.12, RECOVERY));
  }

  step(biting: boolean, dt: number): void {
    if (biting) {
      this.windup = Math.min(1, this.windup + dt / BITE_SECONDS);
    } else if (this.windup) {
      if (this.windup < 0.5) return this.reset();
      this.windup = 1;
      this.release += dt;
      if (this.release >= RECOVERY) this.reset();
    }
  }
}

/** What the pose needs each frame. */
export interface InfectedFrame {
  /** The way the body faces (the snapshot yaw: forward is -Z turned by it). */
  yaw: number;
  /** Seconds, and a per-zombie offset so a crowd doesn't sway in step. */
  time: number;
  seed: number;
  /** 0..1: how far into a lunge it is (0 when not lunging). */
  lunge: number;
  bite?: BiteMotion;
  /** Weight of the close hold at a turning pedestrian's neck. */
  neck?: number;
  /** A runner stoops further and keeps its arms lower. */
  running: boolean;
  /** The Brute rears up and lifts both arms before the impact. */
  stomp?: boolean;
  inhale?: number;
  pile?: number;
  strain?: import('@game/shared').InfectedStrain;
  action?: import('@game/shared').InfectedAction;
}

/**
 * Puts back the bones poseInfected turned, as the clips left them. Call before the mixer update each frame: three's
 * mixer only writes a bone when its keyframed value changes, so on a clip that holds a bone still (the idle holds the
 * spine) the pose would stack frame on frame, folding the body flat and then over.
 */
export function unposeInfected(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (!rig?.posed) return;
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.base[i]!));
  if (rig.stepping) {
    rig.hips!.position.copy(rig.hipStart);
    rig.stepping = false;
  }
  rig.posed = false;
}

/** The body went limp (a ragdoll owns the bones now): there's no pose to put back when it gets up. */
export function dropInfectedPose(avatar: THREE.Object3D): void {
  const rig = rigs.get(avatar);
  if (rig) {
    rig.posed = rig.stepping = false;
    rig.stance = null;
  }
}

/** Wrist positions from the shoulder, in arm lengths. Stay inside full reach so the elbow can bend. */
type Reach = readonly [forward: number, drop: number, outward: number];
interface Stance { stoop: number; lead: Reach; trailing: Reach; gaze?: number; sway?: number; swing?: number }
const shamble: Stance = { stoop: 0.53, lead: [0.77, 0.14, 0.14], trailing: [0.14, 0.84, 0.19] };
const clutch: Stance = { stoop: 0.4, lead: [0.57, -0.02, 0.26], trailing: [0.45, 0.62, 0.12] };
const sprint: Stance = { stoop: 0.63, lead: [0.58, 0.29, 0.08], trailing: [0.23, 0.66, 0.26], swing: 0.28 };
const heavy: Stance = { stoop: 0.46, lead: [0.44, 0.59, 0.32], trailing: [0.28, 0.76, 0.32], sway: 0.55 };
// Keep both hands outside the Boomer's belly through its slow walk.
const boomer: Stance = { stoop: 0.31, lead: [0.50, 0.64, 0.61], trailing: [0.16, 0.75, 0.62], sway: 0.38, gaze: 0.14 };
const pin: Stance = { stoop: 0.93, lead: [0.62, 0.69, 0.24], trailing: [0.6, 0.72, 0.18], sway: 0.15 };
const ambush: Stance = { stoop: 0.76, lead: [0.54, 0.58, 0.28], trailing: [0.25, 0.73, 0.35] };
const dormant: Stance = { stoop: 0.5, lead: [0.1, 0.9, 0.1], trailing: [0, 0.88, 0.16], gaze: 0.35, sway: 0.2 };
const hook: Stance = { stoop: 0.32, lead: [0.75, -0.04, 0.09], trailing: [0.38, 0.51, -0.12] };
const charge: Stance = { stoop: 0.58, lead: [0.52, 0.18, -0.19], trailing: [0.09, 0.64, 0.31] };
const bellow: Stance = { stoop: 0.2, lead: [0.35, 0.24, 0.6], trailing: [0.32, 0.41, 0.53], gaze: -0.2 };

const brace: Stance = { stoop: 0.5, lead: [0.25, -0.65, 0.22], trailing: [0.25, -0.65, 0.22], swing: 0, sway: 0.25 };
const climb: Stance = { stoop: 0.26, lead: [0.58, -0.4, 0.17], trailing: [0.58, -0.4, 0.17], swing: 0, gaze: -0.35 };

function stanceFor(f: InfectedFrame): Stance {
  if (f.pile === PILE_CLIMB) return climb;
  if (f.pile === PILE_BRACE) return brace;
  if (f.action === 'call' || (f.strain === 'seep' && f.action === 'windup')) return bellow;
  if (f.strain === 'boomer') return boomer;
  if (f.stomp || f.strain === 'brute' || f.strain === 'bloom') return heavy;
  if (f.action === 'rest' || f.action === 'wander') return dormant;
  if (f.strain === 'vault' && f.action === 'pin') return pin;
  if (f.strain === 'vault' || f.strain === 'hitch') return ambush;
  if (f.strain === 'ram' || f.strain === 'guard') return charge;
  if (f.strain === 'reeler') return hook;
  if (f.running) return sprint;
  return f.seed % 4 < 2 ? shamble : clutch;
}

/** Drive weight over one advancing foot. Keep the trailing sole on its clip and the network root in place. */
function biteStep(rig: Rig, lead: number, weight: number, neck: number): void {
  const hips = rig.hips;
  if (!hips?.parent || !rig.legs.L || !rig.legs.R) return;
  rig.stepping = true;
  rig.hipStart.copy(hips.position);
  v.shift.copy(v.fwd).multiplyScalar(0.34 * weight).addScaledVector(v.up, -0.11 * weight + 0.10 * neck);
  hips.position.copy(hips.parent.worldToLocal(hips.getWorldPosition(v.a).add(v.shift)));
  hips.updateMatrixWorld(true);
  for (const side of SIDES) {
    const [thigh, calf, foot] = rig.legs[side]!;
    const sign = side === 'L' ? -1 : 1;
    const hip = v.a.setFromMatrixPosition(thigh.matrixWorld);
    const knee = v.b.setFromMatrixPosition(calf.matrixWorld);
    const goal = v.goal.setFromMatrixPosition(foot.matrixWorld);
    const upper = hip.distanceTo(knee), lower = knee.distanceTo(goal);
    foot.getWorldQuaternion(v.foot);
    goal.sub(v.shift);
    if (sign === lead) goal.addScaledVector(v.fwd, 0.48 * weight).addScaledVector(v.up, 0.10 * Math.sin(Math.PI * weight));
    v.pole.copy(v.fwd).addScaledVector(v.right, sign * 0.16);
    solveElbow(hip, goal, upper, lower, v.pole, v.elbow);
    aimBone(thigh, knee, v.elbow);
    aimBone(calf, v.b.setFromMatrixPosition(foot.matrixWorld), goal);
    foot.quaternion.copy(calf.getWorldQuaternion(v.parent).invert().multiply(v.foot));
  }
}

/** Layer a stagger and an asymmetric grasp over the current clip. Call unposeInfected before the next mixer update. */
export function poseInfected(avatar: THREE.Object3D, f: InfectedFrame): void {
  const rig = rigOf(avatar);
  if (!rig) return;
  rig.bones.forEach((b, i) => rig.base[i]!.copy(b.quaternion));
  rig.posed = true;
  avatar.updateMatrixWorld(true);
  v.fwd.set(-Math.sin(f.yaw), 0, -Math.cos(f.yaw));
  v.right.set(-v.fwd.z, 0, v.fwd.x);

  // Crossfade only the resting stance. The attack still tracks the existing wind-up clock exactly.
  const stance = stanceFor(f);
  if (rig.stance !== stance) {
    rig.previous = rig.stance;
    rig.stance = stance;
    rig.changedAt = f.time;
  }
  const from = rig.previous ?? stance;
  const blend = THREE.MathUtils.smoothstep(f.time - rig.changedAt, 0, 0.18);
  const { lerp } = THREE.MathUtils;
  const lead = f.seed % 2 ? -1 : 1;
  const phase = f.time * (stance === heavy || stance === boomer ? 1.6 : 2.5) + f.seed * 4.1;
  const sway = Math.sin(phase);
  const stagger = 0.62 * sway + 0.38 * Math.sin(2.4 * phase);
  // Measure foot separation in clip space. The Brute's much longer stride would
  // otherwise hit the clamp halfway through the step and hold his shoulders still.
  const brute = f.stomp || f.strain === 'brute';
  const strideScale = brute ? BRUTE_SIZE.z : 1;
  const stride = rig.legs.L && rig.legs.R
    ? THREE.MathUtils.clamp(v.a.setFromMatrixPosition(rig.legs.L[2].matrixWorld).sub(v.b.setFromMatrixPosition(rig.legs.R[2].matrixWorld)).dot(v.fwd) * 1.6 / strideScale, -1, 1)
    : 0;
  // Open the shoulders first. Hands catch ahead of the head, then rake down on the release.
  const smooth = THREE.MathUtils.smoothstep;
  const t = f.bite?.windup ?? 0;
  const after = f.bite?.release ?? 0;
  const victim = f.bite?.target;
  const gather = t ? smooth(t, 0, 0.36) * (1 - smooth(t, 0.36, 0.78)) : 0;
  const grasp = t ? smooth(t, 0.32, 0.88) * (1 - smooth(after, victim ? 0.14 : 0.04, RECOVERY)) : 0;
  const snap = t ? smooth(t, 0.58, 1) * (1 - smooth(after, 0.09, 0.34)) : 0;
  const drag = after ? smooth(after, 0, 0.16) * (1 - smooth(after, 0.16, RECOVERY)) : 0;
  const neck = f.neck ?? 0;
  if (grasp) biteStep(rig, lead, grasp, neck);
  const loose = (1 - f.lunge) * (1 - gather) * (1 - grasp) * lerp(from.sway ?? 1, stance.sway ?? 1, blend);
  const roll = (lead * 0.115 + stagger * 0.13 + stride * 0.05) * loose + lead * (0.15 * gather - 0.14 * snap);
  const stoop = lerp(from.stoop, stance.stoop, blend) + 0.07 * stagger * loose + f.lunge * (f.stomp ? -0.47 : 0.18)
    - 0.32 * gather + 0.32 * snap + (victim?.down ? 0.33 : 0.14) * drag - 0.4 * neck;
  // Running and gathering for a leap already pitch the spine forward. Add only the missing bend.
  let lean = stoop - (f.action === 'rest' ? (f.inhale ?? 0) * 0.065 : 0);
  if (rig.head) {
    const trunk = v.a.setFromMatrixPosition(rig.head.matrixWorld).sub(v.b.setFromMatrixPosition(rig.spine.matrixWorld));
    lean -= Math.atan2(trunk.dot(v.fwd), trunk.y);
  }
  turnBone(rig.spine, v.right, -lean * (rig.chest ? 0.65 : 1));
  turnBone(rig.spine, v.fwd, roll);
  const twist = lead * (0.22 * loose + 0.09 * f.lunge - 0.38 * gather + 0.26 * grasp - 0.36 * drag) + stride * loose * 0.11;
  if (rig.chest) {
    rig.chest.rotateX(twist);
    turnBone(rig.chest, v.right, -lean * 0.35);
  }
  if (rig.head) {
    // The street heads look along local +Y, 9 degrees toward +X in bind pose. Keep their eyes on the target.
    const face = v.a.set(0.15, 0.989, 0).transformDirection(rig.head.matrixWorld);
    const down = lerp(from.gaze ?? 0.07, stance.gaze ?? 0.07, blend) + sway * 0.05 * loose
      - 0.18 * gather + 0.21 * snap + (victim?.down ? 0.48 : 0.16) * drag - 0.25 * neck;
    if (rig.chest) rig.head.rotateX(-twist);
    turnBone(rig.head, v.right, -Math.atan2(face.y, face.dot(v.fwd)) - down);
    turnBone(rig.head, v.fwd, -roll + loose * (lead * 0.22 + Math.sin(phase * 1.7) * 0.07) + lead * 0.42 * neck);
  }
  for (const { joint, curl } of rig.fingers) joint.quaternion.copy(curl);
  for (const side of SIDES) {
    const arm = rig.arms[side];
    if (!arm) continue;
    const [upper, fore, hand] = arm;
    const sign = side === 'L' ? -1 : 1;
    const shoulder = v.a.setFromMatrixPosition(upper.matrixWorld);
    const elbow0 = v.b.setFromMatrixPosition(fore.matrixWorld);
    const upperLen = shoulder.distanceTo(elbow0);
    const lowerLen = elbow0.distanceTo(v.goal.setFromMatrixPosition(hand.matrixWorld));
    const length = upperLen + lowerLen;

    const leading = sign === lead;
    const start = leading ? from.lead : from.trailing;
    const end = leading ? stance.lead : stance.trailing;
    // Let the heavy arms counter-swing with the opposite foot, fading out for the stomp.
    const swing = sign * stride * (brute && stance === heavy ? 0.34 : lerp(from.swing ?? 0.11, stance.swing ?? 0.11, blend));
    const lift = swing * 0.65 + (leading ? stagger : -sway) * 0.09;
    const reach = lerp(start[0], end[0], blend) + swing * loose;
    // Alternate overhead grips as the climber pulls up the supporting bodies.
    const pull = stance === climb ? sign * Math.sin(f.time * 7 + f.seed) * 0.48 * blend : 0;
    const height = -lerp(start[1], end[1], blend) + lift * loose + pull;
    // Clear the Brute's wider pecs without spreading the other heavy strains' arms.
    const width = f.strain === 'brute' ? 0.42 : lerp(start[2], end[2], blend);
    // Sweep the heavy hands out in front before raising them overhead.
    const arc = f.stomp ? 0.36 * Math.sin(Math.PI * f.lunge) : 0;
    const extend = lerp(reach, f.stomp ? 0.25 : leading ? 0.94 : 0.82, f.lunge) + arc;
    const raise = lerp(height, f.stomp ? 0.8 : leading ? 0.07 : -0.15, f.lunge);
    const spread = lerp(width, f.stomp ? 0.35 : -0.07, f.lunge);
    v.goal.copy(v.fwd).multiplyScalar(lerp(extend, leading ? 0.24 : 0.48, gather))
      .addScaledVector(v.up, lerp(raise, leading ? 0.48 : 0.13, gather))
      .addScaledVector(v.right, sign * lerp(spread, 0.58, gather)).multiplyScalar(length);
    if (grasp) {
      // Aim either side of the chest, even on a side-on grab. Keep elbows bent on a fleeing target.
      if (victim) {
        v.grip.set(victim.x, victim.y + (leading ? 1.41 : 1.22), victim.z).sub(shoulder)
          .addScaledVector(v.right, sign * 0.16).addScaledVector(v.fwd, -0.14);
      } else {
        v.grip.copy(v.fwd).multiplyScalar(length).addScaledVector(v.up, leading ? 0.14 : -0.04);
      }
      v.goal.lerp(v.grip, grasp).addScaledVector(v.up, -(victim?.down ? 0.48 : 0.23) * drag)
        .addScaledVector(v.fwd, -0.20 * drag);
    }
    v.goal.clampLength(0, 0.96 * length).add(shoulder);
    v.pole.copy(v.up).negate().addScaledVector(v.fwd, -0.65).addScaledVector(v.right, sign * 0.7);
    const { elbow } = solveElbow(shoulder, v.goal, upperLen, lowerLen, v.pole, v.elbow);
    const sag = brute ? 0.22 : leading ? 0.72 : 0.38;
    hand.rotation.set(sign * (brute ? 0.76 : leading ? 0.5 : 1.17), 0, sag * loose + 0.12 + 0.35 * drag);
    aimBone(upper, elbow0, elbow);
    aimBone(fore, v.b.setFromMatrixPosition(hand.matrixWorld), v.goal);
  }
}

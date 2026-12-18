import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { PACK_MODELS, CARBINE_SIGHT_MODEL, GUN_AT, STINGER_LENGTH, Weapons, aimedHold, bendBone, boneBend, driveByHand, driveByReach, driveByReadyDir, HOLDS, type Hold, sightEye, settleShoulder, solveElbow, SQUARE_MAX, squareTwist } from './weapons';
import { loadGlb } from './test/glb';
import { avatar } from './ragdoll/test-avatar';
import { footCameraEye } from './first-person-camera';
import { AIM_HEIGHT, AIM_HEIGHTS, footViewRay, TICK_DT, Weapon, WEAPONS } from '@game/shared';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe('solveElbow', () => {
  it('keeps both bone lengths and lands the hand on a reachable target', () => {
    const shoulder = v(0.2, 1.4, 0);
    const target = v(0.1, 1.3, -0.4);
    const { elbow, reach } = solveElbow(shoulder, target, 0.28, 0.26, v(1, -1, 0.3));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 5);
    expect(elbow.distanceTo(target)).toBeCloseTo(0.26, 5);
    expect(reach.distanceTo(target)).toBeCloseTo(0, 5);
  });

  it('bends the elbow toward the pole', () => {
    const shoulder = v(0, 1.4, 0);
    const target = v(0, 1.4, -0.35);
    const down = solveElbow(shoulder, target, 0.28, 0.26, v(0, -1, 0)).elbow;
    const out = solveElbow(shoulder, target, 0.28, 0.26, v(1, 0, 0)).elbow;
    expect(down.y).toBeLessThan(1.4);
    expect(Math.abs(down.x)).toBeLessThan(1e-6);
    expect(out.x).toBeGreaterThan(0);
  });

  it('straightens the arm toward a target out of reach instead of stretching it', () => {
    const shoulder = v(0, 1.4, 0);
    const target = v(0, 1.4, -2);
    const { elbow, reach } = solveElbow(shoulder, target, 0.28, 0.26, v(0, -1, 0));
    expect(elbow.distanceTo(shoulder)).toBeCloseTo(0.28, 5);
    expect(reach.distanceTo(shoulder)).toBeCloseTo(0.54, 3);
    expect(reach.z).toBeLessThan(0);
  });

  it('copes with the pole lying along the arm', () => {
    const { elbow } = solveElbow(v(0, 0, 0), v(0, 0, -0.4), 0.28, 0.26, v(0, 0, -1));
    expect(Number.isFinite(elbow.x + elbow.y + elbow.z)).toBe(true);
    expect(elbow.length()).toBeCloseTo(0.28, 5);
  });
});

describe('the Stinger hold', () => {
  it('carries the gripstock and box at the front, the tube back past the head, the right hand on the grip', () => {
    const h = HOLDS[9]!;
    // The missile leaves the front end, which is ahead of the shoulder; the rear end is behind the head.
    expect(h.muzzle[2]).toBeLessThan(-0.5);
    expect(h.muzzle[2] + STINGER_LENGTH).toBeGreaterThan(0.5);
    // The pistol grip (0.45 m from the front end) is under the box, the right hand on it and the left ahead of it.
    const gripZ = h.muzzle[2] + (0.76 - 0.31);
    expect(Math.abs(h.right[2] - gripZ)).toBeLessThan(0.05);
    expect(h.left[2]).toBeLessThan(h.right[2]);
  });
});

describe('HOLDS', () => {
  it('swaps in the G19 without interrupting aim and shares its meshes with later drivers', () => {
    const weapons = new Weapons({ light: false, shadows: true });
    const shooter = rig().avatar;
    const driver = rig().avatar;
    const requested: number[] = [];
    weapons.onWant = (weapon) => requested.push(weapon);
    weapons.pose(1, shooter, Weapon.Sidearm, 0, false, 1, false, { on: true, aimHeight: AIM_HEIGHT, firstPerson: true });
    const held = shooter.getObjectByName('gun-root')!.children[Weapon.Sidearm]!;
    const raised = held.position.clone();
    const standIn = held.children[0]!;
    const model = new THREE.Group();
    const mesh = new THREE.Mesh();
    mesh.name = 'G19';
    model.add(mesh);
    weapons.setSidearm(model);
    expect(standIn.parent).toBeNull();
    expect(held.visible).toBe(true);
    expect(held.position).toEqual(raised);
    const drawn = held.getObjectByName('G19') as THREE.Mesh;
    expect(drawn.castShadow).toBe(true);
    weapons.driveBy(2, driver, 0, 0, 1 / 60);
    const other = driver.getObjectByName('G19') as THREE.Mesh;
    expect(requested).toEqual([Weapon.Sidearm, Weapon.Sidearm]);
    expect(other).not.toBe(drawn);
    expect(other.geometry).toBe(drawn.geometry);
    expect(other.material).toBe(drawn.material);
    weapons.dispose();
  });

  it('only attaches the Survival model on equip and shares one mesh geometry across players', () => {
    const weapons = new Weapons({ light: false });
    const players = [rig().avatar, rig().avatar];
    const models = players.map((avatar, index) => {
      weapons.pose(index, avatar, Weapon.Sidearm, 0, false, 1 / 60);
      expect(avatar.getObjectByName('survival-knife')).toBeUndefined();
      weapons.pose(index, avatar, Weapon.Knife, 0, false, 1 / 60);
      const model = avatar.getObjectByName('survival-knife')!;
      expect(model.visible).toBe(true);
      expect(model.children).toHaveLength(1);
      weapons.pose(index, avatar, Weapon.Bat, 0, false, 1 / 60);
      expect(model.visible).toBe(false);
      return (model.children[0] as THREE.Mesh).geometry;
    });
    expect(models[0]).toBe(models[1]);
    let disposed = 0;
    models[0]!.addEventListener('dispose', () => disposed++);
    weapons.dispose();
    expect(disposed).toBe(1);
  });

  it('puts every muzzle ahead of both hands', () => {
    for (const h of HOLDS) {
      expect(h.muzzle[2]).toBeLessThan(h.right[2]);
      expect(h.muzzle[2]).toBeLessThan(h.left[2]);
    }
  });
});

describe('bendBone', () => {
  const rig = () => {
    const hips = new THREE.Bone();
    const spine = new THREE.Bone();
    spine.position.set(0, 0.2, 0);
    hips.add(spine);
    hips.rotation.y = 0.8;
    hips.updateMatrixWorld(true);
    return { hips, spine };
  };
  const right = v(1, 0, 0);

  it('does not add up when nothing re-poses the bone between frames (the chest spun in circles)', () => {
    const { spine } = rig();
    const state = boneBend();
    bendBone(spine, state, right, 0.3);
    const once = spine.quaternion.clone();
    for (let i = 0; i < 100; i++) bendBone(spine, state, right, 0.3);
    expect(spine.quaternion.angleTo(once)).toBeLessThan(1e-6);
    // Back to level: the bone returns to the pose it had before any bend.
    bendBone(spine, state, right, 0);
    expect(spine.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6);
  });

  it('bends on top of a fresh animation pose each frame', () => {
    const { spine } = rig();
    const state = boneBend();
    const clip = new THREE.Quaternion().setFromAxisAngle(v(0, 0, 1), 0.2);
    spine.quaternion.copy(clip);
    bendBone(spine, state, right, 0.3);
    const bent = spine.quaternion.clone();
    // The clip writes its pose again, then we bend again: the same result, not twice the bend.
    spine.quaternion.copy(clip);
    bendBone(spine, state, right, 0.3);
    expect(spine.quaternion.angleTo(bent)).toBeLessThan(1e-6);
    expect(spine.quaternion.angleTo(clip)).toBeCloseTo(0.3, 5);
  });
});

describe('drive-by hand', () => {
  it('shoots out of the driver window with the left hand, and across the cabin with the right', () => {
    expect(driveByHand(Math.PI / 2)).toBe(-1);
    expect(driveByHand(2.6)).toBe(-1);
    expect(driveByHand(-Math.PI / 2)).toBe(1);
    expect(driveByHand(-2.6)).toBe(1);
  });

  it('held ready, hangs out of the seat\'s own window, low and a little ahead, with the hand on that side (#778)', () => {
    for (const side of [-1, 1] as const) {
      const [x, y, z] = driveByReadyDir(side);
      expect(Math.sign(x)).toBe(side);
      expect(y).toBeLessThan(0);
      expect(z).toBeLessThan(0);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
      // The hand on the window's side: the left out of a left-hand seat's window.
      expect(driveByHand(Math.atan2(-x, -z))).toBe(side);
    }
  });

  it('reaches full stretch out of its own window, bent inside the glass forward, back and across (#778)', () => {
    const left = { ready: false, seatSide: -1 } as const;
    const right = { ready: false, seatSide: 1 } as const;
    expect(driveByReach(Math.PI / 2, left)).toBeCloseTo(0.6, 6);
    expect(driveByReach(-Math.PI / 2, right)).toBeCloseTo(0.6, 6);
    expect(driveByReach(-Math.PI / 2, left)).toBeLessThan(0.5);
    expect(driveByReach(0, left)).toBeLessThan(0.5);
    expect(driveByReach(Math.PI, right)).toBeLessThan(0.5);
    expect(driveByReach(1, { ready: true, seatSide: -1 })).toBeLessThan(0.6);
  });
});

describe('aiming down the sights', () => {
  it('looks through the carbine\'s holographic sight, above its iron sights and behind its window', () => {
    const at = HOLDS[0]!.sight!.at;
    expect(CARBINE_SIGHT_MODEL).toBe('holo-sight');
    expect(at[0]).toBeCloseTo(0, 2);
    // The old rear aperture sat 66 mm over the bore; the optic's window is a hand's depth higher.
    expect(at[1]).toBeGreaterThan(0.1);
    expect(at[1]).toBeLessThan(0.14);
  });

  it('moves every gun you aim down up to the eye with its hold, each model placed by its own weapon id', () => {
    // A list in weapon order once fell a place behind when the mortar was added: the LMG had no entry, so its model
    // stayed at the hip while the hold and camera came up to the eye, and the camera sat inside the receiver.
    expect(GUN_AT).toHaveLength(WEAPONS.length);
    HOLDS.forEach((h, i) => { if (h.sight) expect(GUN_AT[i], WEAPONS[i]!.name).not.toBeNull(); });
    expect(GUN_AT[Weapon.Mortar]).toBeNull();
    // The C4 brick and the mine sit between the hands of their own holds, and the robot dog's remote with the drones'.
    expect(GUN_AT[Weapon.C4]![0]).toBeCloseTo(HOLDS[Weapon.C4]!.muzzle[0], 5);
    expect(GUN_AT[Weapon.Mine]![0]).toBeCloseTo(HOLDS[Weapon.Mine]!.muzzle[0], 5);
    expect(GUN_AT[Weapon.RobotDog]).toEqual(GUN_AT[Weapon.CameraDrone]);
  });

  it('centres the raised SMG model on the shot, with the front post just below it', async () => {
    const bytes = readFileSync(resolve(import.meta.dirname, '../../../assets/models/smg-mp5.glb'));
    const { scene } = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const weapons = new Weapons({ light: false });
    weapons.setFlatGun(Weapon.Smg, scene);
    const avatar = new THREE.Group();
    const yaw = 0.7;
    const pitch = -0.25;
    avatar.rotation.y = yaw;
    weapons.pose(1, avatar, Weapon.Smg, pitch, false, 1, false, { on: true, aimHeight: AIM_HEIGHT, firstPerson: true });
    avatar.updateMatrixWorld(true);
    const smg = avatar.getObjectByName('gun-root')!.children[Weapon.Smg]!;
    const ray = footViewRay({ x: 0, y: 0, z: 0 }, { yaw, pitch }, true);
    const up = v(0, 1, 0).applyEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
    // Sample either side of the centre line. The rear notch must leave the front post visible.
    const cast = (dy: number) => new THREE.Raycaster(v(ray.ox, ray.oy, ray.oz).addScaledVector(up, dy), v(ray.dx, ray.dy, ray.dz)).intersectObject(smg);
    expect(cast(0.0003)).toHaveLength(0);
    expect(cast(-0.0003)[0]?.distance).toBeCloseTo(0.65, 2);
    weapons.dispose();
  });

  it('places all 22 pack models at the tip of their own hold, including after a late download', async () => {
    const weapons = new Weapons({ light: false });
    const avatar = new THREE.Group();
    const wanted = new Set<number>();
    weapons.onWant = (w) => wanted.add(w);
    expect(PACK_MODELS.size).toBe(22);
    for (const [w, asset] of PACK_MODELS) {
      weapons.pose(1, avatar, w, 0, false, 1);
      expect(wanted.has(w)).toBe(true);
      const { scene: model } = await loadGlb(`models/${asset}.glb`);
      const box = new THREE.Box3().setFromObject(model);
      model.name = asset;
      weapons.setPackModel(w, model);
      weapons.pose(1, avatar, w, 0, false, 1);
      const held = avatar.getObjectByName(asset)!;
      expect(held.parent!.visible).toBe(true);
      expect(held.position.z + held.parent!.position.z + box.min.z).toBeCloseTo(HOLDS[w]!.muzzle[2], 4);
      if (WEAPONS[w]!.ads?.view === 'sights') {
        const { at, relief } = HOLDS[w]!.sight!;
        const eye = v(...at).add(v(0, 0, relief));
        held.updateMatrixWorld(true);
        expect(new THREE.Raycaster(eye, v(0, 0, -1)).intersectObject(held), asset).toHaveLength(0);
      }
    }
    weapons.dispose();
  });

  it('gives every gun a sight, and none to melee', () => {
    HOLDS.forEach((h, i) => expect(!!h.sight).toBe(WEAPONS[i]!.kind === 'gun'));
  });

  it('puts each gun\'s sight line straight out from the eye, the hands moving with the gun', () => {
    const eye = sightEye(1.5);
    HOLDS.forEach((hold) => {
      if (!hold.sight) return;
      const out = { ...hold } as Hold;
      const shift = aimedHold(hold, 1, eye, out);
      // The rear sight lands on the root's -Z axis (the aim), `relief` ahead of the pivot, which is the eye.
      expect(out.pivot).toEqual([eye.x, eye.y, eye.z]);
      const at = hold.sight.at;
      expect(at[0] + shift.x).toBeCloseTo(0, 9);
      expect(at[1] + shift.y).toBeCloseTo(0, 9);
      expect(at[2] + shift.z).toBeCloseTo(-hold.sight.relief, 9);
      expect(out.right[2] - hold.right[2]).toBeCloseTo(shift.z, 9);
      expect(out.muzzle[1] - hold.muzzle[1]).toBeCloseTo(shift.y, 9);
      // Half way up, half way between.
      const half = { ...hold } as Hold;
      aimedHold(hold, 0.5, eye, half);
      expect(half.pivot[1]).toBeCloseTo((hold.pivot[1] + eye.y) / 2, 9);
    });
  });
});

describe('carbine model', () => {
  it('drops the scan\'s stray edge lines, which cost a draw in each pass and show nothing', () => {
    const weapons = new Weapons({ light: false });
    const model = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
    model.add(body, edges);
    weapons.setCarbine(model);
    expect(model.children).toEqual([body]);
  });
});

/**
 * A Bip01 body facing -Z: hips, a three-bone spine, neck, collarbones and two arms (0.28 m upper, 0.26 m forearm), the
 * right shoulder where the characters' idle clip puts it.
 */
function rig(size = { shoulder: 0.15, upper: 0.28, fore: 0.26 }): { avatar: THREE.Group; pelvis: THREE.Bone; spine: THREE.Bone; clavicles: THREE.Bone[] } {
  const avatar = new THREE.Group();
  const bone = (name: string, x: number, y: number, z: number, parent: THREE.Object3D): THREE.Bone => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const pelvis = bone('Bip01_Pelvis', 0, 0.95, 0.02, avatar);
  const spine = bone('Bip01_Spine', 0, 0.1, 0, pelvis);
  const spine1 = bone('Bip01_Spine1', 0, 0.12, 0, spine);
  const spine2 = bone('Bip01_Spine2', 0, 0.12, 0, spine1);
  const neck = bone('Bip01_Neck', 0, 0.1, 0, spine2);
  bone('Bip01_Head', 0, 0.1, 0, neck);
  const clavicles: THREE.Bone[] = [];
  for (const [s, side] of [['R', 1], ['L', -1]] as const) {
    const clav = bone(`Bip01_${s}_Clavicle`, side * 0.03, -0.01, 0, neck);
    clavicles.push(clav);
    const upper = bone(`Bip01_${s}_UpperArm`, side * size.shoulder, 0, 0, clav);
    const fore = bone(`Bip01_${s}_Forearm`, 0, -size.upper, 0, upper);
    bone(`Bip01_${s}_Hand`, 0, -size.fore, 0, fore);
  }
  return { avatar, pelvis, spine, clavicles };
}

describe('downed sidearm', () => {
  const down = { downed: true, on: false, aimHeight: AIM_HEIGHTS[2], firstPerson: false };

  it('keeps one hand crawling and the other on a level, raised or lowered pistol across the stride', () => {
    const weapons = new Weapons({ light: false });
    const { avatar, pelvis } = rig({ shoulder: 0.15, upper: 0.25, fore: 0.24 });
    avatar.position.set(4, 6, -7);
    avatar.rotation.y = 1.3;
    pelvis.rotation.x = -Math.PI / 2;
    const left = avatar.getObjectByName('Bip01_L_Hand')!;
    const right = avatar.getObjectByName('Bip01_R_Hand')!;
    for (const height of [0.16, 0.34]) {
      pelvis.position.y = height;
      for (const pitch of [-1.4, -0.4, 0, 0.4, 1.4]) {
        const before = left.getWorldPosition(new THREE.Vector3());
        weapons.pose(1, avatar, Weapon.Sidearm, pitch, false, 1 / 60, true, down);
        const root = avatar.getObjectByName('gun-root')!;
        const grip = root.localToWorld(v(...HOLDS[Weapon.Sidearm]!.right));
        expect(left.getWorldPosition(new THREE.Vector3()).distanceTo(before)).toBeLessThan(0.001);
        expect(right.getWorldPosition(new THREE.Vector3()).distanceTo(grip)).toBeLessThan(0.001);
        const muzzle = avatar.worldToLocal(weapons.muzzle(1)!);
        expect(muzzle.y).toBeGreaterThan(0.04);
        if (!pitch) expect(muzzle.y).toBeCloseTo(down.aimHeight, 2);
        const look = v(0, Math.sin(pitch), -Math.cos(pitch)).applyQuaternion(avatar.quaternion);
        expect(weapons.pointing(1)!.distanceTo(look)).toBeLessThan(0.001);
      }
    }
    weapons.dispose();
  });

  it('lowers the sights, kicks, tucks for a reload and resumes the ordinary two-handed grip after revival', () => {
    const weapons = new Weapons({ light: false });
    const { avatar, pelvis } = rig();
    const standing = { on: true, aimHeight: AIM_HEIGHT, firstPerson: false };
    weapons.pose(1, avatar, Weapon.Sidearm, 0, false, 1, false, standing);
    expect(weapons.aimedDown(1)).toBe(1);
    pelvis.position.y = 0.18;
    pelvis.rotation.x = -Math.PI / 2;
    const pose = (dt: number, reload = false) => weapons.pose(1, avatar, Weapon.Sidearm, 0, reload, dt, true, down);
    pose(1 / 60);
    expect(weapons.aimedDown(1)).toBe(0);
    const ready = weapons.muzzle(1)!;
    weapons.fire(1);
    pose(1 / 60);
    expect(weapons.muzzle(1)!.y).toBeGreaterThan(ready.y);
    pose(0.2);
    expect(weapons.muzzle(1)!.distanceTo(ready)).toBeLessThan(0.001);
    pose(1, true);
    expect(weapons.muzzle(1)!.z).toBeGreaterThan(ready.z + 0.1);
    pelvis.position.y = 0.95;
    pelvis.rotation.x = 0;
    weapons.pose(1, avatar, Weapon.Sidearm, 0, false, 1);
    const support = avatar.getObjectByName('Bip01_L_Hand')!.getWorldPosition(new THREE.Vector3());
    const target = avatar.getObjectByName('gun-root')!.localToWorld(v(...HOLDS[Weapon.Sidearm]!.left));
    expect(support.distanceTo(target)).toBeLessThan(0.001);
    weapons.dispose();
  });
});

describe('bat swing on the rig', () => {
  it('places the handle inside the curled palms, clear of the wrists', () => {
    const bat = HOLDS[Weapon.Bat]!;
    for (const [wrist, fingers, thumb, side] of [[bat.right, bat.grip[0], bat.grip[1], 1], [bat.left, bat.grip[2], bat.grip[3], -1]] as const) {
      // Bip01 measures about 9 cm from wrist to middle knuckle. The curled fingers
      // enclose the handle slightly behind that knuckle, on the palm side.
      const along = v(...fingers).normalize();
      const palm = v(...thumb).cross(along).normalize().multiplyScalar(side);
      const grip = v(...wrist).addScaledVector(along, 0.085).addScaledVector(palm, 0.026);
      expect(Math.hypot(grip.x, grip.y)).toBeLessThan(0.0125);
      expect(grip.z).toBeGreaterThan(-0.29);
      expect(grip.z).toBeLessThan(-0.04);
    }
  });

  it('keeps both wrists attached through the whole arc on a moving, rotated avatar', () => {
    const weapons = new Weapons({ light: false });
    const { avatar, pelvis, spine } = rig();
    avatar.rotation.y = 1.2;
    avatar.scale.setScalar(1.12);
    weapons.pose(1, avatar, Weapon.Bat, 0, false, 0);
    weapons.swing(1);
    const root = avatar.getObjectByName('gun-root')!;
    const bat = HOLDS[Weapon.Bat]!;
    const duration = WEAPONS[Weapon.Bat]!.interval * TICK_DT;
    for (let frame = 0; frame < duration * 120; frame++) {
      avatar.position.z -= 0.03;
      pelvis.position.y = 0.95 + 0.05 * Math.sin(frame / 9);
      spine.rotation.y = 0.3 * Math.sin(frame / 6);
      weapons.pose(1, avatar, Weapon.Bat, 0, false, 1 / 120);
      for (const [side, grip] of [['R', bat.right], ['L', bat.left]] as const) {
        const hand = avatar.getObjectByName(`Bip01_${side}_Hand`)!.getWorldPosition(new THREE.Vector3());
        expect(root.worldToLocal(hand).distanceTo(v(...grip))).toBeLessThan(0.001);
      }
    }
    weapons.dispose();
  });

  it('clears the impulse between swings and restores the spine when changing equipment', () => {
    const weapons = new Weapons({ light: false });
    const { avatar, spine } = rig();
    const pose = (dt: number) => weapons.pose(1, avatar, Weapon.Bat, 0, false, dt);
    const strike = WEAPONS[Weapon.Bat]!.windup! * TICK_DT;
    pose(0);
    weapons.swing(1);
    pose(strike);
    weapons.batHit(1, 'vehicle');
    pose(0.05);
    const hit = weapons.pointing(1)!;
    weapons.swing(1);
    pose(strike + 0.05);
    expect(weapons.pointing(1)!.angleTo(hit)).toBeGreaterThan(0.4);
    expect(Math.abs(spine.rotation.y)).toBeGreaterThan(0.2);
    weapons.pose(1, avatar, Weapon.Sidearm, 0.4, false, 1 / 60);
    expect(spine.rotation.y).toBeCloseTo(0);
    expect(avatar.getObjectByName('Bip01_Spine1')!.rotation.x).toBeCloseTo(0.4 * 0.45);
    weapons.dispose();
  });
});

/** The elbow (forearm bone) in the gun root's frame. */
function elbowInGun(avatar: THREE.Object3D, side: 'R' | 'L'): THREE.Vector3 {
  const root = avatar.children.find((c) => c instanceof THREE.Group)!;
  const elbow = avatar.getObjectByName(`Bip01_${side}_Forearm`)!.getWorldPosition(new THREE.Vector3());
  return root.worldToLocal(elbow);
}

describe('long guns on the run (#719)', () => {
  /**
   * Poses a carbine over `frames` of a run stride the way a run clip moves the body: the hips bob, the chest twists and
   * the collarbones swing every step, while the body moves forward at `speed`. Returns each frame's elbows in the gun's frame.
   */
  function stride(frames: number, speed: number, weapons = new Weapons({ light: false }), body = rig(), weapon: number = Weapon.Carbine): { right: THREE.Vector3[]; left: THREE.Vector3[]; body: ReturnType<typeof rig>; weapons: Weapons } {
    const dt = 1 / 60;
    const right: THREE.Vector3[] = [];
    const left: THREE.Vector3[] = [];
    for (let f = 0; f < frames; f++) {
      const phase = (f * dt * Math.PI * 2) / 0.7;
      const k = speed > 0 ? 1 : 0;
      // What the mixer writes each frame, before the arms are posed.
      body.pelvis.position.y = 0.95 + k * 0.05 * Math.abs(Math.sin(phase));
      body.spine.quaternion.setFromEuler(new THREE.Euler(k * 0.25, k * 0.35 * Math.sin(phase), 0, 'YXZ'));
      body.clavicles.forEach((c, i) => c.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), k * 0.2 * Math.sin(phase + i * Math.PI)));
      body.avatar.position.z -= speed * dt;
      body.avatar.updateMatrixWorld(true);
      weapons.pose(1, body.avatar, weapon, 0, false, dt);
      body.avatar.updateMatrixWorld(true);
      right.push(elbowInGun(body.avatar, 'R'));
      left.push(elbowInGun(body.avatar, 'L'));
    }
    return { right, left, body, weapons };
  }
  const spread = (points: THREE.Vector3[]) => new THREE.Box3().setFromPoints(points).getSize(new THREE.Vector3()).length();
  const step = (points: THREE.Vector3[]) => Math.max(...points.slice(1).map((p, i) => p.distanceTo(points[i]!)));

  it('keeps both elbows still against the gun through a sprint stride', () => {
    // Standing first (the rest pose is learnt standing still), then two strides at a sprint.
    const still = stride(30, 0);
    const run = stride(84, 7, still.weapons, still.body);
    for (const elbows of [run.right, run.left]) {
      // Before #719 the right elbow wandered 10 cm over this stride (and 10-40 cm in the game).
      expect(spread(elbows)).toBeLessThan(0.01);
      expect(step(elbows)).toBeLessThan(0.002);
    }
  });

  it('keeps the elbows still against the gun for a body first seen running', () => {
    const run = stride(120, 7);
    for (const elbows of [run.right.slice(30), run.left.slice(30)]) expect(spread(elbows)).toBeLessThan(0.03);
  });

  // Shoulder launchers are carried on the shoulder like a long gun, so they ride the stride the same way (#1073).
  // Before, the tube stayed put in the body's frame and the elbows wandered 10-17 cm over this stride. The mortar is
  // carried tipped up (MORTAR_CARRY_PITCH), which leans the chest a little after the shoulder is measured: like a
  // carbine aimed that high, a centimetre or so is left (its right arm is folded tight, so the elbow feels it most).
  for (const [weapon, most] of [[Weapon.Launcher, 0.01], [Weapon.Stinger, 0.01], [Weapon.Mortar, 0.02]] as const) {
    it(`keeps both elbows still against the ${WEAPONS[weapon]!.name} through a sprint stride (#1073)`, () => {
      const still = stride(30, 0, undefined, undefined, weapon);
      const run = stride(84, 7, still.weapons, still.body, weapon);
      for (const elbows of [run.right, run.left]) {
        expect(spread(elbows)).toBeLessThan(most);
        expect(step(elbows)).toBeLessThan(0.002);
      }
    });
  }
});

describe('settleShoulder', () => {
  it('learns the shoulder standing still and holds it while moving or crouched', () => {
    const rest = settleShoulder(undefined, v(0.18, 1.38, 0.02), 'still', 1 / 60);
    expect(rest.seen).toBe(true);
    settleShoulder(rest, v(0.18, 1.2, -0.1), 'moving', 1);
    settleShoulder(rest, v(0.18, 0.75, -0.05), 'low', 1);
    expect(rest.y).toBeCloseTo(1.38, 5);
  });

  it('starts from a standing shoulder for a body first seen crouched, and never settles onto the crouch', () => {
    const standing = v(0.18, 1.376, 0.02);
    const rest = settleShoulder(undefined, v(0.2, 0.75, -0.05), 'low', 1 / 60, standing);
    for (let i = 0; i < 600; i++) settleShoulder(rest, v(0.2, 0.75, -0.05), 'low', 1 / 60, standing);
    expect(rest.distanceTo(standing)).toBeLessThan(1e-9);
    // Once seen standing, that's where it rests.
    settleShoulder(rest, v(0.19, 1.4, 0.02), 'still', 1 / 60);
    expect(rest.y).toBeCloseTo(1.4, 5);
  });
});

describe('settleShoulder without drift', () => {
  it('holds the standing value for a body first seen moving, until it stands still', () => {
    const standing = v(-0.33, 0, 0);
    const rest = settleShoulder(undefined, v(-0.3, 0, 0.12), 'moving', 1 / 60, standing, false);
    for (let i = 0; i < 300; i++) settleShoulder(rest, v(-0.3, 0, 0.12), 'moving', 1 / 60, standing, false);
    expect(rest.distanceTo(standing)).toBeLessThan(1e-9);
    settleShoulder(rest, v(-0.32, 0, 0.01), 'still', 1 / 60, standing, false);
    expect(rest.z).toBeCloseTo(0.01, 6);
  });
});

describe('squareTwist', () => {
  it('turns the chest back by the clip\'s twist, up to SQUARE_MAX', () => {
    const rest = v(-0.36, 0, 0);
    const twisted = rest.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.3);
    expect(twisted.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), squareTwist(rest, twisted)).angleTo(rest)).toBeLessThan(1e-6);
    expect(squareTwist(rest, rest.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 1.2))).toBeCloseTo(-SQUARE_MAX, 6);
  });
});

describe('the support hand on a long gun', () => {
  // The characters' own build: shoulders 33 cm apart, 25 cm upper arm and 24 cm forearm to the wrist.
  const build = { shoulder: 0.135, upper: 0.253, fore: 0.24 };
  for (const weapon of [Weapon.Carbine, Weapon.Rifle, Weapon.Shotgun, Weapon.Smg, Weapon.Lmg]) {
    it(`reaches ${WEAPONS[weapon]!.name}'s handguard with the elbow bent, the head still facing the aim`, () => {
      const weapons = new Weapons({ light: false });
      const body = rig(build);
      for (let f = 0; f < 10; f++) {
        body.avatar.updateMatrixWorld(true);
        weapons.pose(1, body.avatar, weapon, 0, false, 1 / 60);
      }
      body.avatar.updateMatrixWorld(true);
      const root = body.avatar.children.find((c) => c instanceof THREE.Group)!;
      const target = root.localToWorld(v(...HOLDS[weapon]!.left));
      const hand = body.avatar.getObjectByName('Bip01_L_Hand')!.getWorldPosition(new THREE.Vector3());
      const shoulder = body.avatar.getObjectByName('Bip01_L_UpperArm')!.getWorldPosition(new THREE.Vector3());
      // On the handguard (before, the long guns' hands stopped up to 18 cm short with the arm locked straight).
      expect(hand.distanceTo(target)).toBeLessThan(0.005);
      expect(shoulder.distanceTo(target) / (build.upper + build.fore)).toBeLessThan(0.97);
      // The gun's butt stays at the shooting shoulder however the chest turned.
      const butt = root.worldToLocal(body.avatar.getObjectByName('Bip01_R_UpperArm')!.getWorldPosition(new THREE.Vector3()));
      expect(Math.hypot(butt.x - 0.05, butt.z)).toBeLessThan(0.03);
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(body.avatar.getObjectByName('Bip01_Head')!.getWorldQuaternion(new THREE.Quaternion()));
      expect(Math.abs(Math.atan2(forward.x, -forward.z))).toBeLessThan(0.02);
    });
  }
});

it('keeps the shotgun and wrists below the reticle at full pitch, clear of the ground even when prone', () => {
  const { root, bones } = avatar(1, true);
  const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.03, 500);
  const weapons = new Weapons({ light: false });
  const shoulder = bones.get('L_UpperArm')!;
  const rest = shoulder.position.clone();
  const restScale = shoulder.scale.clone();
  root.position.set(12, 3, -10);
  for (const height of AIM_HEIGHTS) {
    for (const pitch of [-1.4, 0, 1.4]) {
      const yaw = pitch + 0.8;
      root.rotation.y = yaw;
      footCameraEye(root.position.clone().add(v(0, height, 0)), height, yaw, camera.position);
      camera.rotation.set(pitch, yaw, 0, 'YXZ');
      camera.updateMatrixWorld();
      weapons.pose(1, root, Weapon.Shotgun, pitch, false, 1, height < AIM_HEIGHT, {
        on: false, aimHeight: height, firstPerson: true, eye: camera.position,
      });
      const muzzle = weapons.muzzle(1)!;
      expect(muzzle.y).toBeGreaterThan(root.position.y);
      const tip = muzzle.project(camera);
      expect(tip.x).toBeGreaterThan(0.1);
      expect(tip.x).toBeLessThan(0.5);
      expect(tip.y).toBeGreaterThan(-0.6);
      expect(tip.y).toBeLessThan(-0.1);
      for (const side of ['L', 'R']) {
        const wrist = bones.get(side + '_Hand')!.getWorldPosition(new THREE.Vector3()).project(camera);
        expect(wrist.y).toBeLessThan(-0.2);
      }
      weapons.restoreEyeHold();
      expect(shoulder.position).toEqual(rest);
      expect(shoulder.scale).toEqual(restScale);
      expect(root.getObjectByName('gun-root')!.scale.toArray()).toEqual([1, 1, 1]);
    }
  }
  weapons.dispose();
});

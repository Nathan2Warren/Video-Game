import { Vector3, type Object3D } from 'three';
import { aimBone, solveElbow, turnBone } from '../../../packages/client/src/limb-ik';

export const beachLoops = {
  eat: 6, serveTable: 4, bump: 2, jumpSet: 2, pullUp: 3, dip: 3, squat: 3, press: 3,
} as const;
export type BeachLoop = keyof typeof beachLoops;

const pos = (o: Object3D) => o.getWorldPosition(new Vector3());
const x = new Vector3(1, 0, 0), y = new Vector3(0, 1, 0);

/** Bake in the Rocketbox frame (forward -Z). Start each sample from the same sit
 * or idle, preserving the original finger, shoulder and facial articulation.
 * Return palm centres for props, sampled at exactly the same times as the joints. */
export function beachPose(body: Object3D, act: BeachLoop, phase: number): number[] {
  const bone = (part: string) => body.getObjectByName('Bip01_' + part)!;
  const hip = bone('Pelvis'), head = bone('Head'), spine = bone('Spine');
  const wave = Math.sin(2 * Math.PI * phase);
  const rep = (1 - Math.cos(2 * Math.PI * phase)) / 2;
  const peak = (centre: number, width: number) => {
    const t = Math.min(1, Math.abs(phase - centre) / width);
    return 1 - t * t * (3 - 2 * t);
  };
  const bite = peak(.34, .22);
  const contact = peak(.5, .22);
  const set = act === 'jumpSet', volley = set || act === 'bump';
  const jump = set ? Math.max(0, .41 - 4.9 * ((phase - .5) * beachLoops.jumpSet) ** 2) : 0;
  const squat = act === 'squat' ? rep : 0;
  const crouch = volley ? .09 + (set ? .12 * (peak(.31, .12) + peak(.69, .12)) : .12 * contact) : 0;
  const move = (dy: number, dz: number) => {
    body.position.set(0, dy, dz);
    body.updateMatrixWorld(true);
  };
  if (act === 'eat') {
    move(.57 - pos(hip).y, .035);
    turnBone(spine, x, -.11 * bite + .025 * wave);
    turnBone(head, x, -.14 * peak(.13, .1) + .05 * wave);
    turnBone(head, y, .19 * wave * (1 - bite));
  } else if (act === 'serveTable') {
    turnBone(spine, x, -.12 * rep);
    turnBone(head, x, -.26 + .055 * wave);
    turnBone(head, y, .36 * wave);
  } else if (act === 'pullUp') {
    // Local origin is the horizontal bar. Bring the chin just over it.
    move(-pos(head).y - .43 + .49 * rep, .13);
  } else if (act === 'dip') {
    move(-pos(hip).y + .12 - .235 * rep, .04);
    turnBone(spine, x, -.17 - .16 * rep);
  } else {
    move(jump - .36 * squat - crouch, .21 * squat + .48 * crouch);
    turnBone(spine, x, -.55 * squat - crouch * 1.65);
    turnBone(head, x, .32 * squat + (volley ? .32 + .24 * contact : 0));
  }

  const grips: number[] = [];
  for (const side of [-1, 1]) {
    const part = (name: string) => bone((side < 0 ? 'L_' : 'R_') + name);
    const reach = (a: Object3D, b: Object3D, end: Object3D, to: Vector3, pole: Vector3) => {
      const start = pos(a), mid = pos(b);
      const { elbow } = solveElbow(start, to, start.distanceTo(mid), mid.distanceTo(pos(end)), pole);
      aimBone(a, mid, elbow);
      aimBone(b, pos(end), to);
    };
    if (volley || act === 'squat' || act === 'pullUp' || act === 'dip') {
      const foot = part('Foot');
      const hang = act === 'pullUp' || act === 'dip';
      const ankle = hang ? pos(hip).add(new Vector3(.1 * side, -.55, .39)) :
        new Vector3(side * (volley ? .305 : .26), .1 + jump, .045 * side);
      reach(part('Thigh'), part('Calf'), foot, ankle, new Vector3(side * .4, 0, -1));
      aimBone(foot, pos(part('Toe0')), ankle.clone().add(new Vector3(.035 * side, hang ? -.18 : -.085, -.14)));
    }

    const wrist = part('Hand'), finger = part('Finger2');
    const target = new Vector3(), fingers = new Vector3(0, 0, -1);
    const pole = new Vector3(side * .55, -1, .35);
    switch (act) {
      case 'eat':
        if (side > 0) {
          target.set(.16, .84, -.325).lerp(pos(head).add(new Vector3(.085, -.04, -.24)), bite);
          fingers.set(-.65, bite, -.65 + bite * 1.6);
        } else {
          const talk = peak(.77, .15);
          target.set(-.185 - .08 * talk, .835 + .21 * talk, -.37 + .085 * talk);
          fingers.set(.35, .7 * talk, -1);
        }
        break;
      case 'serveTable':
        if (side < 0) target.set(-.31, 1.18, -.305);
        else target.set(.22 - .095 * rep, 1.02 - .045 * rep, -.14 - .27 * rep);
        break;
      case 'bump':
      case 'jumpSet':
        target.set(.24 * side, 1 + jump, -.285);
        target.lerp(set ? new Vector3(.105 * side, 1.865 + jump, -.235) :
          new Vector3(.045 * side, 1.01, -.675), contact);
        if (set) fingers.set(-side * .35, contact, -1 + contact * .8);
        break;
      case 'squat':
        target.set(.065 * side, pos(head).y - .24, -.35);
        fingers.set(-side, .55, -.1);
        break;
      case 'press':
        target.set(side * (.35 - .12 * rep), 1.44 + .45 * rep, -.13);
        fingers.set(0, 1, 0);
        pole.set(side, -1, .15);
        break;
      case 'pullUp':
        target.set(side * .29, -.065, .03);
        fingers.set(0, 1, -.5);
        pole.set(side, -.4, .35);
        break;
      case 'dip':
        target.set(side * .305, .055, .035);
        fingers.set(0, -.55, -1);
        pole.set(side * .3, 0, 1);
        break;
    }
    reach(part('UpperArm'), part('Forearm'), wrist, target, pole);
    aimBone(wrist, pos(finger), pos(wrist).add(fingers));
    if (act === 'press' || (act === 'eat' && side > 0) || (act === 'serveTable' && side < 0)) {
      grips.push(...pos(wrist).lerp(pos(finger), .85).toArray().map(v => Math.round(v * 1000) / 1000));
    }
  }
  return grips;
}

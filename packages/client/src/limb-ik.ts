import * as THREE from 'three/webgpu';

const tmp = {
  s: new THREE.Vector3(),
  v0: new THREE.Vector3(),
  v1: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  pq: new THREE.Quaternion(),
  wq: new THREE.Quaternion(),
};

/** Turns `bone` so the direction from it to `childPos` points at `goal` instead (all world space). */
export function aimBone(bone: THREE.Object3D, childPos: THREE.Vector3, goal: THREE.Vector3): void {
  bone.getWorldPosition(tmp.s);
  tmp.v0.subVectors(childPos, tmp.s).normalize();
  tmp.v1.subVectors(goal, tmp.s).normalize();
  tmp.q.setFromUnitVectors(tmp.v0, tmp.v1);
  bone.getWorldQuaternion(tmp.wq).premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

/** Rotates `bone` by `angle` about a world axis, keeping its position. */
export function turnBone(bone: THREE.Object3D, axis: THREE.Vector3, angle: number): void {
  tmp.q.setFromAxisAngle(axis, angle);
  bone.getWorldQuaternion(tmp.wq).premultiply(tmp.q);
  bone.parent!.getWorldQuaternion(tmp.pq);
  bone.quaternion.copy(tmp.pq.invert().multiply(tmp.wq));
  bone.updateMatrixWorld(true);
}

/** Analytic two-bone IK: the elbow position for a shoulder, a target and bone lengths, bent toward `pole`. Exported for tests. */
export function solveElbow(shoulder: THREE.Vector3, target: THREE.Vector3, upper: number, lower: number, pole: THREE.Vector3, out = new THREE.Vector3()): { elbow: THREE.Vector3; reach: THREE.Vector3 } {
  const d = new THREE.Vector3().subVectors(target, shoulder);
  const len = d.length() || 1e-6;
  const dir = d.divideScalar(len);
  const c = Math.min(Math.max(len, Math.abs(upper - lower) + 1e-4), upper + lower - 1e-4);
  const cosA = THREE.MathUtils.clamp((upper * upper + c * c - lower * lower) / (2 * upper * c), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).addScaledVector(dir, dir.y);
  perp.normalize();
  out.copy(shoulder).addScaledVector(dir, upper * cosA).addScaledVector(perp, upper * sinA);
  return { elbow: out, reach: shoulder.clone().addScaledVector(dir, c) };
}

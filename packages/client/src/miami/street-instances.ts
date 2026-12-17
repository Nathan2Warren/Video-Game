import * as THREE from 'three/webgpu';
import type { StreetPose, StreetPoses } from '../props-view';

interface Slot {
  mesh: THREE.InstancedMesh;
  index: number;
  pose: StreetPose;
  local?: THREE.Matrix4 | undefined;
}

/** Rebind fallen props when a camera pick renumbers instances. Between picks,
 * touch only slots that are still moving. Keep imported model transforms. */
export class StreetInstances {
  private revision = 0;
  private readonly moving: Slot[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly unit = new THREE.Vector3(1, 1, 1);

  repick(street: StreetPoses | undefined, moved: boolean): boolean {
    if (moved || this.revision !== (street?.revision ?? 0)) {
      this.revision = street?.revision ?? 0;
      this.moving.length = 0;
      return true;
    }
    for (let i = this.moving.length - 1; i >= 0; i--) {
      const slot = this.moving[i]!;
      this.write(slot);
      if (slot.pose.settled) this.moving.splice(i, 1);
    }
    return false;
  }

  bind(mesh: THREE.InstancedMesh, index: number, pose: StreetPose, local?: THREE.Matrix4): void {
    const slot = { mesh, index, pose, local };
    this.write(slot);
    if (!pose.settled) this.moving.push(slot);
  }

  private write({ mesh, index, pose, local }: Slot): void {
    const { x, y, z, qx, qy, qz, qw } = pose;
    this.m.compose(this.p.set(x, y, z), this.q.set(qx, qy, qz, qw), this.unit);
    if (local) this.m.multiply(local);
    mesh.setMatrixAt(index, this.m);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.frustumCulled) mesh.boundingSphere = null;
  }
}

import * as THREE from 'three/webgpu';

/** One hinge on the lower edge of a skinned opening. All vertices share its
 * interpolated weights. The last rows of the existing detail mesh are the strip. */
export class LooseStrip {
  angle = 0.38;
  private speed = 0;
  private lastTilt?: number;
  private direction = new THREE.Vector3();
  private right = new THREE.Vector3();

  constructor(private start: number, private pivot: THREE.Vector3, private up: THREE.Vector3,
    private normal: THREE.Vector3, private scale: number, private length: number) {}

  update(mesh: THREE.Mesh, tilt: number, dt: number): void {
    if (dt <= 0) return;
    // The root's change in pitch kicks the strip. Gravity pulls it out when face down.
    const kick = THREE.MathUtils.clamp((tilt - (this.lastTilt ?? tilt)) / dt, -6, 6);
    this.lastTilt = tilt;
    const rest = THREE.MathUtils.clamp(0.28 - tilt * 0.75, 0.13, 1.06);
    const previous = this.angle;
    for (let left = Math.min(dt, 0.1); left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120);
      this.speed += ((rest - this.angle) * 104 - this.speed * 11 - kick * 7) * h;
      this.angle = THREE.MathUtils.clamp(this.angle + this.speed * h, 0.1, 1.18);
    }
    if (Math.abs(this.angle - previous) < 0.000001) return;
    this.pose(mesh);
  }

  pose(mesh: THREE.Mesh): void {
    const pos = mesh.geometry.getAttribute('position');
    this.direction.copy(this.normal).multiplyScalar(Math.sin(this.angle)).addScaledVector(this.up, -Math.cos(this.angle));
    const right = this.right.crossVectors(this.up, this.normal);
    for (let i = this.start; i < pos.count; i++) {
      const t = Math.floor((i - this.start) / 3) / 7;
      const side = (i - this.start) % 3 - 1;
      const along = t * this.length * (1 - 0.12 * side * t) / this.scale;
      const across = (side * (0.12 - t * 0.06 + 0.023 * Math.cos(15 * t)) + 0.045 * Math.sin(t * 6)) * this.length / this.scale;
      const fold = (side === 0 ? 0.002 : 0) / this.scale;
      pos.setXYZ(i,
        this.pivot.x + right.x * across + this.direction.x * along + this.normal.x * fold,
        this.pivot.y + right.y * across + this.direction.y * along + this.normal.y * fold,
        this.pivot.z + right.z * across + this.direction.z * along + this.normal.z * fold);
    }
    pos.needsUpdate = true;
  }
}

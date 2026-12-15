import { Line3, Plane, Quaternion, Vector3 } from 'three/webgpu';
import type { Rig } from './ragdoll/rig';

export interface Socket {
  at: Vector3;
  right: Vector3;
  up: Vector3;
  out: Vector3;
}

export interface Volume { axis: Line3; radius: number }

const STEP = 1 / 60;
const CLEARANCE = 0.019;
const v = () => new Vector3();
const q = new Quaternion(), axis = v(), centre = v(), delta = v(), guide = v(), along = v();

/** Sample the same posed capsules as placeHit, including the pelvis during a roll. */
export function volumes(rig: Rig) {
  const scale = rig.model.getWorldScale(v()).x;
  const parts = rig.parts.filter(p => ['pelvis', 'abdomen', 'chest', 'Lthigh', 'Rthigh'].includes(p.def.name));
  const shapes = parts.map(p => ({ axis: new Line3(), radius: p.capsule.radius * scale }));
  return () => {
    for (const [i, p] of parts.entries()) {
      const c = p.capsule;
      p.bone.getWorldQuaternion(q).multiply(p.restInv);
      centre.copy(c.center).multiplyScalar(scale).applyQuaternion(q).add(p.bone.getWorldPosition(delta));
      axis.set(0, 1, 0).applyQuaternion(c.rotation).applyQuaternion(q).multiplyScalar(c.halfHeight * scale);
      shapes[i]!.axis.start.copy(centre).sub(axis);
      shapes[i]!.axis.end.copy(centre).add(axis);
    }
    return shapes;
  };
}

/** Position-based dynamics in metres. Nothing here participates in Rapier or plays back a hit. */
export class SpillMotion {
  readonly chains: Vector3[][];
  readonly length: number;
  private previous: Vector3[][];
  private anchor = v();
  private facing = v();
  private remainder = 0;
  private still = 0;
  compact = true;
  asleep = false;
  touching = false;
  readonly contact = v();

  constructor(extreme: boolean) {
    this.length = extreme ? 0.103 : 0.098;
    this.chains = Array.from({ length: extreme ? 2 : 1 }, () => Array.from({ length: 6 }, v));
    this.previous = this.chains.map(chain => chain.map(v));
  }

  update(frame: Socket, plane: Plane | null, body: Volume[], dt: number): void {
    const { at, out } = frame;
    const travel = this.anchor.distanceToSquared(at);
    const reset = !plane || dt >= 0.25 || travel > 0.25 ** 2;
    if (this.asleep && !reset && travel < 0.001 ** 2 && this.facing.dot(out) > 0.9999) return;
    if (this.asleep || travel > (0.03 * STEP) ** 2) this.still = 0;
    this.asleep = false;
    this.anchor.copy(at);
    this.facing.copy(out);
    if (reset || this.compact) {
      this.fold(frame);
      if (reset) return;
      this.compact = false;
    }
    this.remainder += Math.max(dt, 0);
    const steps = Math.min(3, Math.floor(this.remainder / STEP));
    if (steps === 3) this.remainder = 0;
    else this.remainder -= STEP * steps;
    for (let step = 0; step < steps; step++) {
      this.touching = false;
      let speed2 = 0;
      for (let n = 0; n < this.chains.length; n++) {
        speed2 = Math.max(speed2, this.solve(n, frame, plane, body));
      }
      if (!Number.isFinite(speed2)) {
        this.fold(frame);
        return;
      }
      this.still = speed2 < (0.03 * STEP) ** 2 ? this.still + STEP : 0;
      this.asleep = this.still >= 0.5;
    }
  }

  private fold({ at, right, out, up }: Socket) {
    this.compact = true;
    this.asleep = this.touching = false;
    this.remainder = this.still = 0;
    // The compact render uses just the seated interior. Start each chain folded in a short arc.
    for (const [n, chain] of this.chains.entries()) {
      chain[0]!.copy(at);
      for (let i = 1; i < chain.length; i++) {
        const a = i * 0.82 - 1.65;
        guide.copy(right).multiplyScalar((n ? 1 : -1) * Math.sin(a))
          .addScaledVector(out, i === 1 ? 1 : 0.14).addScaledVector(up, -Math.cos(a)).normalize();
        chain[i]!.copy(chain[i - 1]!).addScaledVector(guide, this.length);
        this.previous[n]![i]!.copy(chain[i]!);
      }
    }
  }

  private solve(n: number, frame: Socket, plane: Plane, body: Volume[]): number {
    const { at, right, out, up } = frame;
    const chain = this.chains[n]!, old = this.previous[n]!;
    chain[0]!.copy(at);
    const side = n ? 1 : -1;
    const horizontal = Math.abs(out.y);
    for (let i = 1; i < chain.length; i++) {
      const p = chain[i]!, last = old[i]!;
      const grounded = plane.distanceToPoint(p) <= CLEARANCE + 0.001;
      delta.subVectors(p, last).multiplyScalar(grounded ? 0.18 : 0.86);
      last.copy(p);
      // Tissue close to the socket resists pulling straight down through the body.
      p.add(delta).addScaledVector(right, side * (i <= 2 ? 0.00024 + horizontal * 0.00156 : 0.0001))
        .addScaledVector(out, i === 1 ? 0.0027 : 0).addScaledVector(up, -0.0003);
      p.y -= 9.81 * STEP * STEP;
    }
    // Relax from the tip, then pin each link from the socket. Limit reversals at a fold.
    for (let i = chain.length - 1; i > 1; i--) {
      const a = chain[i - 1]!, b = chain[i]!;
      delta.subVectors(b, a);
      delta.multiplyScalar(0.5 * (1 - this.length / Math.max(1e-6, delta.length())));
      a.add(delta);
      b.sub(delta);
    }
    let speed2 = 0;
    for (let i = 1; i < chain.length; i++) {
      const p = chain[i]!, prev = chain[i - 1]!;
      if (i === 1) {
        guide.copy(out).multiplyScalar(0.65 - 0.59 * horizontal)
          .addScaledVector(right, side * (0.19 + horizontal * 0.54)).addScaledVector(up, -0.58 + horizontal * 0.23);
        p.lerp(delta.copy(prev).addScaledVector(guide, this.length), 0.42);
      } else {
        along.subVectors(prev, chain[i - 2]!).normalize();
        const bend = delta.subVectors(p, prev).normalize().dot(along);
        if (bend < -0.36) p.addScaledVector(along, (-0.36 - bend) * this.length);
      }
      for (const shape of body) {
        shape.axis.closestPointToPoint(p, true, centre);
        delta.subVectors(p, centre);
        if (delta.lengthSq() < (shape.radius + CLEARANCE) ** 2) {
          p.copy(centre).addScaledVector(delta.normalize(), shape.radius + CLEARANCE);
        }
      }
      // Project onto the intersection of the support half-space and the link sphere.
      delta.subVectors(p, prev).normalize();
      const low = (CLEARANCE - plane.distanceToPoint(prev)) / this.length;
      if (delta.dot(plane.normal) < low) {
        if (low >= 1) return Infinity;
        delta.projectOnPlane(plane.normal);
        if (delta.lengthSq() < 1e-8) delta.copy(right).projectOnPlane(plane.normal).multiplyScalar(side);
        delta.setLength(Math.sqrt(1 - low * low)).addScaledVector(plane.normal, low);
      }
      p.copy(prev).addScaledVector(delta, this.length);
      if (Math.abs(p.distanceToSquared(prev) / this.length ** 2 - 1) > 0.18) return Infinity;
      if (plane.distanceToPoint(p) <= CLEARANCE + 0.001) {
        this.touching = true;
        this.contact.copy(p);
      }
      speed2 = Math.max(speed2, p.distanceToSquared(old[i]!));
    }
    return speed2;
  }
}
